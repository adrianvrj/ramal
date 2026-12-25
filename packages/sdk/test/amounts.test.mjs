import assert from "node:assert/strict";
import { test } from "node:test";
import { checkShares, formatAmount, parseAmount, quote } from "../dist/index.js";

const A = `G${"A".repeat(55)}`;
const B = `G${"B".repeat(55)}`;

test("quote matches the contract: fee first, remainder to the last recipient", () => {
  // Same numbers as `fee_is_taken_before_the_split` in contracts/router.
  assert.deepEqual(quote(1_000_0000000n, [6000, 4000], 25), { fee: 2_5000000n, payouts: [598_5000000n, 399_0000000n] });
  assert.deepEqual(quote(100n, [3333, 3333, 3334], 0), { fee: 0n, payouts: [33n, 33n, 34n] });
});

test("quote never loses or creates a unit", () => {
  for (let amount = 0n; amount < 3000n; amount += 7n) {
    const { fee, payouts } = quote(amount, [1234, 4321, 4445], 25);
    assert.equal(payouts.reduce((a, b) => a + b, fee), amount);
  }
});

test("amounts round-trip and reject garbage", () => {
  assert.equal(parseAmount("1,234.5"), 1234_5000000n);
  assert.equal(formatAmount(1234_5000000n), "1,234.5");
  for (const bad of ["", ".", "1e5", "-1", "1.23456789"]) assert.throws(() => parseAmount(bad));
});

test("checkShares reports what the contract would reject", () => {
  assert.deepEqual(checkShares([{ address: A, percent: 60 }, { address: B, percent: 40 }]), []);
  assert.equal(checkShares([]).length, 2);
  assert.match(checkShares([{ address: A, percent: 50 }, { address: A, percent: 50 }])[0], /twice/);
  assert.match(checkShares([{ address: A, percent: 90 }])[0], /90%/);
});
