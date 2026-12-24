import assert from "node:assert";
import { copyDay, dayHasContent, formatDayNames } from "../../src/lib/copy-day";
import { emptyPlan, newId, type Plan, type PlanDay } from "../../src/data/plan";

// Build a small plan with two source meals and a workout, on Monday.
const plan: Plan = {
  id: "p",
  name: "Test",
  createdAt: 0,
  source: "manual",
  days: [
    { meals: [{ id: "m0", slot: "Breakfast", text: "Oats", kcal: 300 }, { id: "m1", slot: "Lunch", text: "Dal, rice", kcal: 500 }], workout: { title: "Upper", exercises: [{ id: "e0", text: "Push-ups x15" }, { id: "e1", text: "Plank" }] } },
    { meals: [], workout: undefined },
    { meals: [{ id: "m2", slot: "Breakfast", text: "Poha", kcal: 350 }], workout: { title: "Legs", exercises: [{ id: "e2", text: "Squats" }] } },
    { meals: [], workout: undefined },
    { meals: [], workout: undefined },
    { meals: [], workout: undefined },
    { meals: [], workout: undefined },
  ],
};

// Copying Monday to Tue (1) and Wed (2) with both toggles: meals and workout land on both.
const r1 = copyDay(plan, 0, [1, 2], { meals: true, workout: true });
assert.equal(r1.plan.days[1].meals.length, 2, "meals copied");
assert.equal(r1.plan.days[1].meals[0].text, "Oats");
assert.equal(r1.plan.days[1].workout?.title, "Upper");
assert.equal(r1.plan.days[1].workout?.exercises?.length, 2);
assert.equal(r1.plan.days[2].meals.length, 2, "meals overwrite existing content");
assert.equal(r1.plan.days[2].workout?.title, "Upper", "workout overwrites existing content");

// New ids: nothing in the targets shares an id with the source.
const srcMealIds = new Set(plan.days[0].meals.map((m) => m.id));
const srcExIds = new Set(plan.days[0].workout?.exercises?.map((e) => e.id) ?? []);
for (const i of [1, 2]) {
  for (const m of r1.plan.days[i].meals) assert.ok(!srcMealIds.has(m.id), "meal id is fresh");
  for (const e of r1.plan.days[i].workout?.exercises ?? []) assert.ok(!srcExIds.has(e.id), "exercise id is fresh");
}

// Meals-only: target's workout is untouched.
const r2 = copyDay(plan, 0, [3], { meals: true, workout: false });
assert.equal(r2.plan.days[3].meals.length, 2, "meals copied");
assert.equal(r2.plan.days[3].workout, undefined, "workout left alone");

// Workout-only: target's meals are untouched.
const r3 = copyDay(plan, 0, [3], { meals: false, workout: true });
assert.equal(r3.plan.days[3].meals.length, 0, "meals left alone");
assert.equal(r3.plan.days[3].workout?.title, "Upper", "workout copied");

// Source day is not overwritten by the copy.
assert.equal(r1.plan.days[0].meals.length, 2, "source untouched");

// Snapshot restores the original.
assert.deepEqual(r1.snapshot.days[1].meals, plan.days[1].meals, "snapshot holds the previous target");
assert.deepEqual(r1.snapshot.days[2].workout, plan.days[2].workout, "snapshot holds the previous target workout");

// dayHasContent
assert.equal(dayHasContent({ meals: [], workout: undefined }), false);
assert.equal(dayHasContent({ meals: [{ id: "x", slot: "Breakfast", text: "a" }], workout: undefined }), true);
assert.equal(dayHasContent({ meals: [], workout: { title: "t", exercises: [] } }), true);

// formatDayNames
assert.equal(formatDayNames([1, 3]), "Tue, Thu");
assert.equal(formatDayNames([1]), "Tue");
assert.equal(formatDayNames([]), "");

console.log("copy day ok");
