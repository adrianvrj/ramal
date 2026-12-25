// Two signers behind one interface:
// - Demo wallet: a testnet keypair kept in localStorage, funded by friendbot.
//   Lets anyone try the whole flow without installing anything.
// - Varial (formerly Freighter): the user's own browser wallet (SEP-43 signTransaction).
import { keypairSigner, type Signer as SdkSigner } from "@ramal/sdk";
import * as freighter from "@stellar/freighter-api";
import { Keypair } from "@stellar/stellar-sdk";
import { config } from "./ramal";
import { SESSION_KEY } from "./session";

export type Signer = SdkSigner & { kind: "demo" | "varial" };

const DEMO_KEY = "ramal:demo-secret";
const BOOK_KEY = "ramal:address-book";

export async function friendbot(address: string) {
  const res = await fetch(`${config.friendbotUrl}?addr=${encodeURIComponent(address)}`);
  // 400 = already funded, which is fine.
  if (!res.ok && res.status !== 400) throw new Error("Testnet's faucet didn't respond. Try again in a minute.");
}

/** False until the account has been created with at least 1 XLM. */
export async function accountExists(address: string) {
  const res = await fetch(`${config.horizonUrl}/accounts/${address}`);
  return res.ok;
}

export async function hasTrustline(address: string, code: string, issuer: string) {
  const res = await fetch(`${config.horizonUrl}/accounts/${address}`);
  if (!res.ok) return false;
  const acc = await res.json();
  return (acc.balances as { asset_code?: string; asset_issuer?: string }[]).some(
    (b) => b.asset_code === code && b.asset_issuer === issuer,
  );
}

const localSigner = (secret: string): Signer => ({ kind: "demo", ...keypairSigner(secret, config.networkPassphrase) });

export async function connectDemo(): Promise<Signer> {
  let secret = localStorage.getItem(DEMO_KEY);
  if (!secret) {
    secret = Keypair.random().secret();
    localStorage.setItem(DEMO_KEY, secret);
  }
  const signer = localSigner(secret);
  if (!(await accountExists(signer.address))) await friendbot(signer.address);
  return signer;
}


export async function connectVarial(): Promise<Signer> {
  const conn = await freighter.isConnected();
  if (!conn.isConnected) throw new Error("Varial (formerly Freighter) is not installed in this browser");
  const access = await freighter.requestAccess();
  if (access.error) throw new Error(String(access.error));
  const net = await freighter.getNetworkDetails();
  if (net.networkPassphrase !== config.networkPassphrase) {
    throw new Error("Switch your wallet to Testnet and connect again");
  }
  return {
    kind: "varial",
    address: access.address,
    sign: async (txXdr) => {
      const res = await freighter.signTransaction(txXdr, {
        networkPassphrase: config.networkPassphrase,
        address: access.address,
      });
      if (res.error) throw new Error(String(res.error));
      return res.signedTxXdr;
    },
  };
}

// Local address book of throwaway testnet wallets used as recipients.
export type BookEntry = { name: string; address: string; secret: string };

export function getBook(): BookEntry[] {
  try {
    return JSON.parse(localStorage.getItem(BOOK_KEY) || "[]");
  } catch {
    return [];
  }
}

const NAMES = ["Ana", "Bruno", "Carla", "Diego", "Elena", "Fabio", "Gala", "Hugo", "Iris", "Joel"];

export function newBookEntry(): BookEntry {
  const book = getBook();
  const kp = Keypair.random();
  const base = NAMES[book.length % NAMES.length];
  const entry = { name: book.length >= NAMES.length ? `${base} ${book.length}` : base, address: kp.publicKey(), secret: kp.secret() };
  localStorage.setItem(BOOK_KEY, JSON.stringify([...book, entry]));
  return entry;
}

export function bookSigner(entry: BookEntry): Signer {
  return localSigner(entry.secret);
}

// Names the user gives to addresses. They never leave this browser.
const NAMES_KEY = "ramal:people";
const names = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(NAMES_KEY) || "{}");
  } catch {
    return {};
  }
};
export const setName = (address: string, name: string) => localStorage.setItem(NAMES_KEY, JSON.stringify({ ...names(), [address]: name }));
export const nameOf = (address: string) => names()[address] || getBook().find((b) => b.address === address)?.name;

export const connect = async (kind: Signer["kind"]) => {
  const signer = await (kind === "demo" ? connectDemo() : connectVarial());
  localStorage.setItem(SESSION_KEY, kind);
  return signer;
};

export const signOut = () => localStorage.removeItem(SESSION_KEY);

/** Signs back in after a reload, without opening the wallet's window. */
export async function restore(): Promise<Signer | null> {
  const kind = localStorage.getItem(SESSION_KEY);
  if (kind === "demo") return connectDemo();
  if (kind === "varial" && (await freighter.isAllowed()).isAllowed) return connectVarial();
  return null;
}
