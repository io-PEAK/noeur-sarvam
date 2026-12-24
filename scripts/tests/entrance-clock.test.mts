import assert from "node:assert";
import { decideClockAction, resolveCountOptions } from "../../src/lib/entrance-clock";
import { formatCount } from "../../src/lib/count-format";

// The entrance clock's decisions, pinned before the interface shrinks to named options:
// arrive runs, a returning page holds, an explicit replay recounts, hidden resets unless one-shot.

// Defaults match the old positional signature exactly.
{
  const o = resolveCountOptions();
  assert.equal(o.duration, 900);
  assert.equal(o.delay, 0);
  assert.equal(o.replay, 0);
  assert.equal(o.replayDuration, 700);
  assert.equal(o.instant, false);
  assert.equal(o.start, 0);
  assert.equal(o.once, undefined, "once stays unset so the pager default applies");
  assert.equal(o.easing, undefined, "easing defaults at the hook, where the curve lives");
}

// Supplied values pass through untouched.
{
  const o = resolveCountOptions({ duration: 750, delay: 120, replay: 2, replayDuration: 400, instant: true, start: 0.5, once: false });
  assert.deepEqual(
    { duration: o.duration, delay: o.delay, replay: o.replay, replayDuration: o.replayDuration, instant: o.instant, start: o.start, once: o.once },
    { duration: 750, delay: 120, replay: 2, replayDuration: 400, instant: true, start: 0.5, once: false },
  );
}

{
  const base = { on: 1, prevOn: null, replayChanged: false, didRun: false, instant: false, oneShot: false };
  // First arrival runs.
  assert.equal(decideClockAction(base), "run");
  // Arrival after being hidden runs when it has not run yet.
  assert.equal(decideClockAction({ ...base, prevOn: 0 }), "run");
  // A returning one-shot page holds the finished value.
  assert.equal(decideClockAction({ ...base, prevOn: 0, didRun: true, oneShot: true }), "hold");
  // A returning replayable page recounts.
  assert.equal(decideClockAction({ ...base, prevOn: 0, didRun: true, oneShot: false }), "run");
  // An explicit replay recounts even on a one-shot page.
  assert.equal(decideClockAction({ ...base, prevOn: 1, replayChanged: true, didRun: true, oneShot: true }), "runReplay");
  assert.equal(decideClockAction({ ...base, prevOn: 1, replayChanged: true }), "runReplay");
  // Staying visible without a replay change does nothing.
  assert.equal(decideClockAction({ ...base, prevOn: 1, didRun: true }), "none");
  // Instant numbers never move.
  assert.equal(decideClockAction({ ...base, instant: true }), "none");
  assert.equal(decideClockAction({ ...base, on: 0, prevOn: 1, instant: true }), "none");
  // Hidden resets a replayable clock and merely stops a one-shot one (value held).
  assert.equal(decideClockAction({ ...base, on: 0, prevOn: 1 }), "reset");
  assert.equal(decideClockAction({ ...base, on: 0, prevOn: 1, oneShot: true }), "stop");
  assert.equal(decideClockAction({ ...base, on: 0, prevOn: 0 }), "reset");
}

// The formatter: thousands commas, decimals, sign, and rounding.
{
  assert.equal(formatCount(0, 0), "0");
  assert.equal(formatCount(999, 0), "999");
  assert.equal(formatCount(1234, 0), "1,234");
  assert.equal(formatCount(1234567, 0), "1,234,567");
  assert.equal(formatCount(1234.5, 0), "1,235");
  assert.equal(formatCount(1234.567, 2), "1,234.57");
  assert.equal(formatCount(12.25, 1), "12.3");
  assert.equal(formatCount(-1234.5, 1), "-1,234.5");
  assert.equal(formatCount(0.04, 1), "0.0");
}

console.log("entrance clock ok");
