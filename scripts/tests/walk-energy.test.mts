import assert from "node:assert";
import {
  STEPS_GOAL,
  STRIDE_HEIGHT_RATIO,
  WALK_KCAL_PER_KG_KM,
  estimateWalk,
  formatBurned,
  formatKm,
  formatSteps,
  normalizeStepsGoal,
  stepsToKm,
  strideMeters,
  walkBurnKcal,
} from "../../src/lib/walk-energy";

assert.equal(STEPS_GOAL, 10_000);
assert.equal(normalizeStepsGoal(8000), 8000);
assert.equal(normalizeStepsGoal(null), null);
assert.equal(normalizeStepsGoal(200), null);
assert.equal(strideMeters(170), 1.7 * STRIDE_HEIGHT_RATIO);

const km = stepsToKm(10_000, 170);
assert.ok(km != null && Math.abs(km - 7.055) < 0.01);
assert.equal(stepsToKm(0, 170), null);
assert.equal(stepsToKm(1000, null), null);

const burn = walkBurnKcal(km!, 70);
assert.ok(burn != null && Math.abs(burn - km! * 70 * WALK_KCAL_PER_KG_KM) < 0.001);
assert.equal(walkBurnKcal(5, null), null);

const est = estimateWalk(10_000, 170, 70);
assert.ok(est.km != null && est.burnedKcal != null);

assert.equal(formatSteps(25059), "25,059");
assert.equal(formatKm(1.24), "1.2");
assert.equal(formatKm(15.1), "15");
assert.equal(formatBurned(312.6), "313");

console.log("walk-energy ok");
