import { acquireDockHold, dockHoldCount, isDockHeld, subscribeDockHold } from "../../src/lib/dock-hold";
import assert from "node:assert";

/** The dock hold counts holders and releases idempotently. */
assert.equal(isDockHeld(), false);
assert.equal(dockHoldCount(), 0);

const seen: boolean[] = [];
const off = subscribeDockHold(() => seen.push(isDockHeld()));

const first = acquireDockHold();
assert.equal(dockHoldCount(), 1);
assert.equal(isDockHeld(), true);

const second = acquireDockHold();
assert.equal(dockHoldCount(), 2);

first();
assert.equal(dockHoldCount(), 1, "one holder left keeps the dock held");
assert.equal(isDockHeld(), true);

first();
assert.equal(dockHoldCount(), 1, "a second release from the same holder is a no-op");

second();
assert.equal(dockHoldCount(), 0);
assert.equal(isDockHeld(), false);

second();
assert.equal(dockHoldCount(), 0, "the count never goes below zero");

assert.deepEqual(seen, [true, true, true, false], "listeners hear each real change once");

off();
const third = acquireDockHold();
assert.equal(seen.length, 4, "an unsubscribed listener hears nothing more");
third();
assert.equal(isDockHeld(), false);

console.log("dock hold ok");
