// A real testnet payment, recorded with the SDK: one router, four recipients.
// Amounts are what each account's balance grew by, in units of 0.0000001 XLM.
export const sample = {
  hash: "42c4b919b072ff18af872f88c68770041eee1cdb56de8f033fce456833bafe0c",
  router: "CDR6FJICBGYD3UBVV5X5UMT5EMMWRU2G3NQWMVXCA3GBYRC72W6SD56W",
  paid: 10_000_000_000n,
  recipients: [
    { role: "Affiliate", bps: 300, got: 299_250_000n },
    { role: "Shipping", bps: 500, got: 498_750_000n },
    { role: "Marketplace", bps: 1000, got: 997_500_000n },
    { role: "Seller", bps: 8200, got: 8_179_500_000n },
  ],
};
