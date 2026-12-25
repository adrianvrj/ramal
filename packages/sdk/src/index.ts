import { BPS, checkShares, toBps, type Recipient, type Share } from "./amounts.js";
import { ContractError, SorobanRpc, randomBytes, sv, type Signer, type TxResult } from "./rpc.js";
import testnetDeployment from "./deployment.testnet.json" with { type: "json" };

export * from "./amounts.js";
export { ContractError, SorobanRpc, keypairSigner, randomBytes, sv, type Signer, type TxResult } from "./rpc.js";

export type Token = { symbol: string; contract: string; decimals: number; native?: boolean; issuer?: string };

export type Deployment = {
  network: string;
  rpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  friendbotUrl: string;
  deployer: string;
  contracts: { routerFactory: string; escrowDeployer: string; storefront: string; storefrontRouter: string };
  wasmHashes: { escrow: string; router: string };
  fee: { treasury: string; bps: number };
  tokens: Token[];
  deployedAt: string;
};

export const testnet: Deployment = testnetDeployment;

export type RouterInfo = {
  recipients: Recipient[];
  /** Who can change the split. `null` = locked forever. */
  controller: string | null;
  fee: { treasury: string; bps: number };
};

const ROUTER_ERRORS: Record<number, string> = {
  1: "A router needs between 1 and 16 recipients",
  2: "Every recipient needs a share above 0%",
  3: "Shares must add up to exactly 100%",
  4: "The same address appears twice",
  5: "A router can't pay itself",
  6: "This router is locked, so its split can't change",
  7: "There is no pending controller",
  8: "The amount must be greater than 0",
  9: "There is nothing to claim",
  11: "The protocol fee is above the 1% cap",
};

const recipientsVal = (recipients: Recipient[]) =>
  sv.vec(recipients.map((r) => sv.struct({ address: sv.address(r.address), share_bps: sv.u32(r.share_bps) })));

function toRecipients(shares: Share[]): Recipient[] {
  const problems = checkShares(shares);
  if (problems.length) throw new Error(problems.join(". "));
  return shares.map((s) => ({ address: s.address, share_bps: toBps(s.percent) }));
}

/**
 * Client for Ramal routers.
 *
 *   const ramal = new Ramal(testnet);
 *   const { router } = await ramal.createRouter(signer, [
 *     { address: seller, percent: 90 },
 *     { address: platform, percent: 10 },
 *   ]);
 *   await ramal.pay(signer, router, token, amount);
 */
export class Ramal {
  readonly rpc: SorobanRpc;

  constructor(readonly deployment: Deployment = testnet) {
    this.rpc = new SorobanRpc(deployment.rpcUrl, deployment.networkPassphrase);
  }

  /** Deploys a router. Locked by default: pass `controller` to keep it editable. */
  async createRouter(
    signer: Signer,
    shares: Share[],
    options: { controller?: string; salt?: Uint8Array } = {},
  ): Promise<{ router: string; hash: string }> {
    const res = await this.call<string>(signer, this.deployment.contracts.routerFactory, "create", [
      sv.address(signer.address),
      sv.bytes(options.salt ?? randomBytes()),
      sv.option(options.controller ? sv.address(options.controller) : null),
      recipientsVal(toRecipients(shares)),
    ]);
    return { router: res.value, hash: res.hash };
  }

  /** Address `createRouter` will deploy to for this creator and salt. */
  predictAddress(creator: string, salt: Uint8Array): Promise<string> {
    return this.view(this.deployment.contracts.routerFactory, "router_address", [sv.address(creator), sv.bytes(salt)]);
  }

  /** True if the official factory deployed this router. Check it before paying a stranger's router. */
  isVerified(router: string): Promise<boolean> {
    return this.view(this.deployment.contracts.routerFactory, "is_router", [sv.address(router)]);
  }

  async getRouter(router: string): Promise<RouterInfo> {
    const c = await this.view<{
      recipients: Recipient[];
      controller?: string | null;
      fee?: { treasury: string; bps: number };
    }>(router, "get_config");
    if (!c?.recipients || !c.fee) throw new Error("This contract is not a Ramal router");
    return {
      recipients: c.recipients.map((r) => ({ address: r.address, share_bps: Number(r.share_bps) })),
      controller: c.controller ?? null,
      fee: { treasury: c.fee.treasury, bps: Number(c.fee.bps) },
    };
  }

  /** Charges the signer and splits the payment in one transaction. */
  pay(signer: Signer, router: string, token: string, amount: bigint) {
    return this.call<bigint>(signer, router, "pay", [sv.address(signer.address), sv.address(token), sv.i128(amount)]);
  }

  /** Splits funds that arrived by a plain transfer. Anyone can call it. */
  distribute(signer: Signer, router: string, token: string) {
    return this.call<bigint>(signer, router, "distribute", [sv.address(token)]);
  }

  /** Sends a recipient the share that was held for it. Anyone can call it. */
  claim(signer: Signer, router: string, token: string, recipient: string) {
    return this.call<bigint>(signer, router, "claim", [sv.address(token), sv.address(recipient)]);
  }

  /** Replaces the split of an editable router. */
  updateRecipients(signer: Signer, router: string, shares: Share[]) {
    return this.call(signer, router, "update_recipients", [recipientsVal(toRecipients(shares))]);
  }

  /** Gives up control forever. */
  lock(signer: Signer, router: string) {
    return this.call(signer, router, "lock");
  }

  /** Funds waiting for a `distribute`. */
  async distributable(router: string, token: string): Promise<bigint> {
    return BigInt(await this.view<bigint>(router, "distributable", [sv.address(token)]));
  }

  /** Share held for a recipient that couldn't receive. */
  async pending(router: string, token: string, recipient: string): Promise<bigint> {
    return BigInt(await this.view<bigint>(router, "pending", [sv.address(token), sv.address(recipient)]));
  }

  async balance(token: string, holder: string): Promise<bigint> {
    return BigInt(await this.view<bigint>(token, "balance", [sv.address(holder)]));
  }

  private async view<T>(contract: string, method: string, args: Parameters<SorobanRpc["read"]>[2] = []): Promise<T> {
    return (await this.rpc.read<T>(contract, method, args)).value;
  }

  private async call<T>(
    signer: Signer,
    contract: string,
    method: string,
    args: Parameters<SorobanRpc["read"]>[2] = [],
  ): Promise<TxResult<T>> {
    try {
      return await this.rpc.invoke<T>(signer, contract, method, args);
    } catch (e) {
      if (e instanceof ContractError && e.code && ROUTER_ERRORS[e.code]) {
        throw new ContractError(ROUTER_ERRORS[e.code], e.code);
      }
      throw e;
    }
  }
}

export { BPS as BPS_DENOMINATOR };
