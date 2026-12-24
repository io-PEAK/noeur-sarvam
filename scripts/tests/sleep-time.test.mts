import assert from "node:assert";
import {
  MAX_SLEEP_MINUTES,
  MIN_SLEEP_MINUTES,
  clampSleepMinutes,
  formatSleepGoal,
  joinSleep,
  normalizeSleepGoal,
  selectSleepHour,
  selectSleepMinute,
  splitSleep,
} from "../../src/lib/sleep-time";

// The wheels use a 5-minute grid; stored values snap to it and never land on the 0h 00m floor row.

// 6.4 h = 384 min → 385 → 6h 25m.
assert.deepEqual(splitSleep(6.4), { h: 6, m: 25 });
// 7h 59m = 479 min. Minutes round 59 → 60, which has to carry into the hour.
assert.deepEqual(splitSleep(7 + 59 / 60), { h: 8, m: 0 });
// Just under the hour (418.98 min) rounds up to 7h 00m.
assert.deepEqual(splitSleep(6.983), { h: 7, m: 0 });
assert.deepEqual(splitSleep(7.5), { h: 7, m: 30 });
// Nothing logged and below the floor both clamp up to half an hour, so 0h 00m can't be saved.
assert.deepEqual(splitSleep(0), { h: 0, m: 30 });
assert.deepEqual(splitSleep(0.2), { h: 0, m: 30 });
// Above the ceiling (25 h) → 24 h.
assert.deepEqual(splitSleep(25), { h: 24, m: 0 });

// Wheel values to stored hours.
assert.equal(joinSleep(6, 25), 385 / 60);
assert.equal(joinSleep(7, 30), 7.5);
assert.equal(joinSleep(14, 0), 14);
// The floor also applies on output.
assert.equal(joinSleep(0, 0), 0.5);
assert.equal(joinSleep(0, 10), 0.5);
assert.equal(joinSleep(0, 30), 0.5);
assert.equal(joinSleep(25, 0), 24);

assert.deepEqual(selectSleepHour({ h: 23, m: 55 }, 24), { h: 24, m: 0 });
assert.deepEqual(selectSleepMinute({ h: 24, m: 0 }, 55), { h: 24, m: 0 });
assert.deepEqual(selectSleepHour({ h: 1, m: 0 }, 0), { h: 0, m: 30 });
assert.deepEqual(selectSleepMinute({ h: 0, m: 30 }, 0), { h: 0, m: 30 });

assert.equal(clampSleepMinutes(0), MIN_SLEEP_MINUTES);
assert.equal(clampSleepMinutes(9999), MAX_SLEEP_MINUTES);

// Sleep goal: 8h by default, then snapped to the wheel's 5-minute grid.
assert.equal(normalizeSleepGoal(undefined), 8);
assert.equal(normalizeSleepGoal(7.5), 7.5);
assert.equal(normalizeSleepGoal(7.2), 430 / 60);
assert.equal(normalizeSleepGoal(4), 4);
assert.equal(normalizeSleepGoal(0), 0.5);
assert.equal(formatSleepGoal(8), "8h");
assert.equal(formatSleepGoal(7.5), "7h 30m");
assert.equal(formatSleepGoal(8 * 7), "56h");
assert.equal(formatSleepGoal(7.5 * 7), "52h 30m");
// With `padMinutes`, the goal badge keeps a two-digit minute field.
assert.equal(formatSleepGoal(8, true), "8h 00m");
assert.equal(formatSleepGoal(7.5, true), "7h 30m");

console.log("sleep-time ok");
