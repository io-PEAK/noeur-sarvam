import assert from "node:assert";
import {
  formatQuotaShort,
  quotaElapsedFraction,
} from "../../src/data/quota-store";

const DAY = 86_400_000;
const HOUR = 3_600_000;

// The reference capsule reads 3h 12m left at ~87% elapsed on the 24h window.
assert.equal(quotaElapsedFraction(3 * HOUR + 12 * 60_000), 1 - 11_520_000 / DAY);
assert.equal(quotaElapsedFraction(0), 1);
assert.equal(quotaElapsedFraction(DAY), 0);
assert.equal(quotaElapsedFraction(DAY + HOUR), 0);
assert.equal(quotaElapsedFraction(-1), 1);

assert.equal(formatQuotaShort(3 * HOUR + 12 * 60_000), "3h 12m");
assert.equal(formatQuotaShort(11 * 60_000), "11m");
assert.equal(formatQuotaShort(30_000), "<1m");

console.log("quota timer ok");
