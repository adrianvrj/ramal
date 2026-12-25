// Two contracts that pay into a router without knowing anything about splits:
// the example storefront and a Trustless Work escrow (fork with the receive hook).
import { randomBytes, sv } from "@ramal/sdk";
import type { xdr } from "@stellar/stellar-sdk";
import { config, ramal } from "./ramal";
import type { Signer } from "./wallet";

const { rpc } = ramal;

export const storefront = {
  buy: (s: Signer) => rpc.invoke<number>(s, config.contracts.storefront, "buy", [sv.address(s.address)]),
};

export type EscrowDraft = { amount: bigint; platformFeeBps: number; token: string; receiver: string; owner: string };

function escrowVal(d: EscrowDraft): xdr.ScVal {
  // One wallet plays every role so a single person can walk the whole flow.
  const owner = sv.address(d.owner);
  return sv.struct({
    engagement_id: sv.str(`ramal-${Date.now()}`),
    title: sv.str("Ramal demo"),
    description: sv.str("Escrow that pays a router on release"),
    amount: sv.i128(d.amount),
    platform_fee: sv.u32(d.platformFeeBps),
    receiver_memo: sv.u32(0),
    roles: sv.struct({
      approver: owner,
      service_provider: owner,
      platform: owner,
      release_signer: owner,
      dispute_resolver: owner,
      receiver: sv.address(d.receiver),
    }),
    milestones: sv.vec([
      sv.struct({
        description: sv.str("Work delivered"),
        status: sv.str("Pending"),
        evidence: sv.str(""),
        approved: sv.bool(false),
      }),
    ]),
    flags: sv.struct({ disputed: sv.bool(false), released: sv.bool(false), resolved: sv.bool(false) }),
    trustline: sv.struct({ address: sv.address(d.token) }),
  });
}

const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));

export const escrow = {
  /** Atomic deploy + initialize through the deployer instance (Trustless Work pattern). */
  async deploy(s: Signer, draft: EscrowDraft) {
    const res = await rpc.invoke<[string, unknown]>(s, config.contracts.escrowDeployer, "tw_new_single_release_escrow", [
      sv.address(s.address),
      sv.bytes(fromHex(config.wasmHashes.escrow)),
      sv.bytes(randomBytes()),
      sv.sym("initialize_escrow"),
      sv.vec([escrowVal(draft)]),
      sv.vec([]),
    ]);
    return { ...res, escrowId: res.value[0] };
  },
  async fund(s: Signer, id: string, amount: bigint) {
    // The contract wants the stored escrow back verbatim as `expected_escrow`.
    const { raw } = await rpc.read(id, "get_escrow");
    return rpc.invoke(s, id, "fund_escrow", [sv.address(s.address), raw, sv.i128(amount)]);
  },
  complete: (s: Signer, id: string) =>
    rpc.invoke(s, id, "change_milestone_status", [
      sv.u32(0),
      sv.str("Completed"),
      sv.str("ipfs://demo-evidence"),
      sv.address(s.address),
    ]),
  approve: (s: Signer, id: string) => rpc.invoke(s, id, "approve_milestone", [sv.u32(0), sv.address(s.address)]),
  // Trustless Work's own fee address. On testnet our deployer stands in for it.
  release: (s: Signer, id: string) =>
    rpc.invoke(s, id, "release_funds", [sv.address(s.address), sv.address(config.deployer)]),
};
