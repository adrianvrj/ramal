import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

/** Anything that can sign a transaction: a browser wallet, a passkey, a server key. */
export type Signer = {
  address: string;
  sign: (transactionXdr: string) => Promise<string>;
};

export type TxResult<T = unknown> = { hash: string; ledger: number; value: T };

/** Explicit encoders, so the XDR always matches the contract types. */
export const sv = {
  address: (a: string) => new Address(a).toScVal(),
  i128: (n: bigint) => nativeToScVal(n, { type: "i128" }),
  u32: (n: number) => nativeToScVal(n, { type: "u32" }),
  str: (s: string) => xdr.ScVal.scvString(s),
  sym: (s: string) => xdr.ScVal.scvSymbol(s),
  bool: (b: boolean) => xdr.ScVal.scvBool(b),
  bytes: (b: Uint8Array) => nativeToScVal(b, { type: "bytes" }),
  vec: (items: xdr.ScVal[]) => xdr.ScVal.scvVec(items),
  option: (v: xdr.ScVal | null) => v ?? xdr.ScVal.scvVoid(),
  /** #[contracttype] struct: a map with symbol keys in lexicographic order. */
  struct: (fields: Record<string, xdr.ScVal>) =>
    xdr.ScVal.scvMap(
      Object.keys(fields)
        .sort()
        .map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: fields[k] })),
    ),
};

export const randomBytes = (n = 32) => globalThis.crypto.getRandomValues(new Uint8Array(n));

// Simulation needs a source account, but never loads or charges it.
const READ_ONLY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export class SorobanRpc {
  readonly server: rpc.Server;
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    rpcUrl: string,
    readonly networkPassphrase: string,
  ) {
    this.server = new rpc.Server(rpcUrl);
  }

  /** Read-only call through simulation. */
  async read<T = unknown>(contract: string, method: string, args: xdr.ScVal[] = []): Promise<{ value: T; raw: xdr.ScVal }> {
    const tx = this.build(new Account(READ_ONLY_SOURCE, "0"), new Contract(contract).call(method, ...args));
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw toError(sim.error);
    const raw = sim.result!.retval;
    return { value: scValToNative(raw) as T, raw };
  }

  /**
   * Simulates, signs, submits and waits for a contract call. Calls from the
   * same account run one after another: in parallel they would reuse the same
   * sequence number and all but one would be dropped.
   */
  invoke<T = unknown>(signer: Signer, contract: string, method: string, args: xdr.ScVal[] = []): Promise<TxResult<T>> {
    const previous = this.queues.get(signer.address) ?? Promise.resolve();
    const run = previous.then(() => this.invokeNow<T>(signer, contract, method, args));
    // The queue only orders calls; each caller handles its own failure.
    this.queues.set(signer.address, run.catch(() => undefined));
    return run;
  }

  private async invokeNow<T>(signer: Signer, contract: string, method: string, args: xdr.ScVal[]): Promise<TxResult<T>> {
    const source = await this.server.getAccount(signer.address);
    const built = this.build(source, new Contract(contract).call(method, ...args));
    const prepared = await this.server.prepareTransaction(built).catch((e) => {
      throw toError(e);
    });
    return this.submit<T>(signer, prepared.toXDR());
  }

  /** Signs and submits a ready transaction, then waits for its result. */
  async submit<T = unknown>(signer: Signer, transactionXdr: string): Promise<TxResult<T>> {
    const signed = TransactionBuilder.fromXDR(await signer.sign(transactionXdr), this.networkPassphrase);
    const sent = await this.server.sendTransaction(signed);
    if (sent.status === "ERROR") throw new Error("The network rejected the transaction. Check your XLM balance.");
    if (sent.status === "TRY_AGAIN_LATER") throw new Error("The network is busy. Try again in a few seconds.");
    for (let i = 0; i < 40; i++) {
      const res = await this.server.getTransaction(sent.hash);
      if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        const value = res.returnValue ? scValToNative(res.returnValue) : undefined;
        return { hash: sent.hash, ledger: res.ledger, value: value as T };
      }
      if (res.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`Transaction ${sent.hash} failed`);
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error(`Transaction ${sent.hash} is still pending. Check it in the explorer before retrying.`);
  }

  private build(source: Account, op: xdr.Operation) {
    return new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: this.networkPassphrase })
      .addOperation(op)
      .setTimeout(120)
      .build();
  }
}

/** Signs with a secret key. For servers, scripts and tests. */
export function keypairSigner(secret: string, networkPassphrase: string): Signer {
  const keypair = Keypair.fromSecret(secret);
  return {
    address: keypair.publicKey(),
    sign: async (transactionXdr) => {
      const tx = TransactionBuilder.fromXDR(transactionXdr, networkPassphrase);
      tx.sign(keypair);
      return tx.toXDR();
    },
  };
}

/** A contract call failed. `code` is the contract's own error number, if it had one. */
export class ContractError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
    this.name = "ContractError";
  }
}

function toError(e: unknown): ContractError {
  const text = e instanceof Error ? e.message : String(e);
  const code = text.match(/Error\(Contract, #(\d+)\)/)?.[1];
  // Token errors first: the SAC reuses the same small numbers as the router.
  if (/trustline entry is missing/i.test(text)) return new ContractError("This account has no trustline for the asset");
  if (/not within the allowed range|balance is not sufficient/i.test(text)) return new ContractError("Not enough balance");
  if (code) return new ContractError(`The contract rejected the call (error #${code})`, Number(code));
  return new ContractError(text.length > 220 ? `${text.slice(0, 220)}…` : text);
}
