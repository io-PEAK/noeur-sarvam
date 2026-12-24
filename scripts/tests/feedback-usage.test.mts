import assert from "node:assert";
import {
  feedbackUsageIsEligible,
  recordFeedbackUsageDay,
} from "../../src/data/feedback-usage";

let raw: string | null = null;
for (let day = 1; day <= 6; day += 1) {
  const result = recordFeedbackUsageDay(raw, `2026-12-0${day}`);
  assert.equal(result.eligible, false);
  raw = result.value;
}
assert.equal(feedbackUsageIsEligible(raw), false);

const repeatedDay = recordFeedbackUsageDay(raw, "2026-12-06");
assert.equal(repeatedDay.eligible, false);
assert.equal(JSON.parse(repeatedDay.value).length, 6);

const seventhDay = recordFeedbackUsageDay(raw, "2026-12-07");
assert.equal(seventhDay.eligible, true);
assert.equal(feedbackUsageIsEligible(seventhDay.value), true);
assert.throws(() => recordFeedbackUsageDay("invalid", "2026-12-08"));

console.log("feedback usage ok");
