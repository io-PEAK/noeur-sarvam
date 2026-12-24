import { computeTargets } from "../../src/lib/targets";
import assert from "node:assert";
const base = { sex: "male", age: 30, heightCm: 175, weightKg: 75, activity: "moderate", goal: "recomp", pace: 0.5 } as const;
// Mifflin-St Jeor: 10*75 + 6.25*175 - 5*30 + 5 = 1698.75 ; x1.55 = 2633
const r = computeTargets(base);
assert.equal(r.bmr, 1699); assert.equal(r.tdee, 2633); assert.equal(r.calories, 2630);
assert.ok(Math.abs(r.protein * 4 + r.carbs * 4 + r.fat * 9 - r.calories) < 25);
const loss = computeTargets({ ...base, goal: "fatloss" }); assert.equal(loss.calories, 2080); // 2633 - 550
const gain = computeTargets({ ...base, goal: "muscle" }); assert.equal(gain.calories, 2930); // +300
const small = computeTargets({ sex: "female", age: 40, heightCm: 150, weightKg: 45, activity: "sedentary", goal: "fatloss", pace: 0.75 });
assert.equal(small.calories, 1200); assert.ok(small.note);
const teen = computeTargets({ ...base, age: 16, goal: "fatloss" }); assert.equal(teen.calories, computeTargets({ ...base, age: 16 }).calories); assert.ok(teen.note);

// The split depends on the person: protein follows weight and goal.
assert.equal(r.protein, 143); // 75 kg x 1.9 g/kg (recomp)
assert.equal(loss.protein, 165); // 75 kg x 2.2 g/kg (a deficit holds on to lean mass)
assert.equal(gain.protein, 135); // 75 kg x 1.8 g/kg (muscle)
assert.equal(teen.protein, 105); // a growing body gets the adolescent figure, 1.4 g/kg
const older = computeTargets({ ...base, age: 65 });
assert.equal(older.protein, 158); // 1.9 + 0.2 g/kg, muscle answers to protein less well past 60
assert.equal(older.bmr, 1524); // 750 + 1093.75 - 325 + 5, age still moves the resting energy

// Fat: a quarter of the calories by default, and never more than a third.
assert.equal(r.fat, 73); // 25% of 2630
assert.equal(r.fat * 9 / r.calories <= 0.35, true);

// Carbs take the remainder; the 130 g carb floor is met by reducing fat, never protein.
assert.equal(r.carbs, 350);
assert.equal(small.carbs, 130);
assert.equal(small.fat, 32);
assert.equal(small.protein, 99); // protein is never shaved for the carbs floor
assert.ok(Math.abs(small.protein * 4 + small.carbs * 4 + small.fat * 9 - small.calories) < 25);

// The line under the numbers says where the split came from.
assert.ok(r.basis.includes("1.9 g per kg"));
assert.ok(r.basis.includes("fat 25%"));

// Past BMI 30 protein is sized to the leaner part of the body, not the whole weight.
const heavy = computeTargets({ ...base, heightCm: 180, weightKg: 110, goal: "fatloss" });
assert.equal(heavy.protein, 196); // 2.2 g/kg of the 89 kg adjusted weight, not of 110 kg
assert.ok(heavy.basis.includes("lean-adjusted"));

console.log("targets ok");
