// A real testnet payment, recorded with the SDK: one router, four recipients.
// Amounts are what each account's balance grew by, in units of 0.0000001 XLM.
export const sample = {
  hash: "ea1bae1cce50b0555d6dac3991097721e606def2d47323d164824f7b63ff0231",
  router: "CDST4GW3YY4XPRC4SXHZDJYARBYGT5C5AYYYC64X4TNOPNPOHICOI45U",
  paid: 10_000_000_000n,
  recipients: [
    { role: "Affiliate", bps: 300, got: 299_850_000n },
    { role: "Shipping", bps: 500, got: 499_750_000n },
    { role: "Marketplace", bps: 1000, got: 999_500_000n },
    { role: "Seller", bps: 8200, got: 8_195_900_000n },
  ],
};
