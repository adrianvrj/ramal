// Creates a router on testnet and pays through it. Run: npm run example
import { Keypair } from "@stellar/stellar-sdk";
import { Ramal, formatAmount, keypairSigner, parseAmount, testnet } from "@ramal/sdk";

const fund = (address) => fetch(`${testnet.friendbotUrl}?addr=${address}`);

// Throwaway testnet accounts.
const [payer, seller, platform] = [1, 2, 3].map(() => Keypair.random());
await Promise.all([payer, seller, platform].map((k) => fund(k.publicKey())));

const ramal = new Ramal(testnet);
const signer = keypairSigner(payer.secret(), testnet.networkPassphrase);
const xlm = testnet.tokens.find((t) => t.native).contract;

const { router } = await ramal.createRouter(signer, [
  { address: seller.publicKey(), percent: 90 },
  { address: platform.publicKey(), percent: 10 },
]);
console.log("router  ", router);

const balances = () => Promise.all([seller, platform].map((k) => ramal.balance(xlm, k.publicKey())));
const before = await balances();
const { hash } = await ramal.pay(signer, router, xlm, parseAmount("100"));
const after = await balances();

console.log("payment ", `https://stellar.expert/explorer/testnet/tx/${hash}`);
console.log("seller  ", `+${formatAmount(after[0] - before[0])} XLM`);
console.log("platform", `+${formatAmount(after[1] - before[1])} XLM`);
