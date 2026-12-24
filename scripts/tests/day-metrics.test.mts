import assert from "node:assert/strict";
import { dayEaten, planMealNumbers, unshadowedPlanMeals } from "../../src/lib/day-metrics";
import { mealItemStates } from "../../src/lib/meal-items";
import type { PlanMeal } from "../../src/data/plan";

const meal = (over: Partial<PlanMeal>): PlanMeal => ({
  id: "m",
  slot: "Snack",
  text: "",
  ...over,
});

const diary = (over: {
  label: string;
  title: string;
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}) => ({ kcal: 0, protein: 0, carbs: 0, fat: 0, ...over });

// Diary alone, no plan: the day is exactly what was logged.
const alone = dayEaten({ diary: [diary({ label: "Lunch", title: "Rice bowl", kcal: 412 })], planMeals: [], tickedIds: [] });
assert.equal(alone.kcal, 412);

// A plan meal without stated numbers prices itself ("2 rotis" = the curated roti table).
const rotis = planMealNumbers(meal({ text: "2 rotis" }));
assert.equal(rotis.kcal, 224);
assert.equal(rotis.protein, 5.9);

// Stated numbers win over the estimator for every field.
const stated = planMealNumbers(meal({ text: "2 rotis", kcal: 300, protein: 9 }));
assert.equal(stated.kcal, 300);
assert.equal(stated.protein, 9);

// Text the estimator cannot price returns zeros.
assert.deepEqual(planMealNumbers(meal({ text: "quiet hour" })), { kcal: 0, protein: 0, carbs: 0, fat: 0 });

// A tick made in the app has its own diary entry; count it once, from the entry.
const ticked_and_logged = dayEaten({
  diary: [diary({ label: "Snack", title: "Poha", kcal: 269 })],
  planMeals: [meal({ id: "p1", slot: "Snack", text: "Poha" })],
  tickedIds: ["p1"],
});
assert.equal(ticked_and_logged.kcal, 269);

// A tick made on the Plans page carries no diary entry: it counts from the meal's own numbers.
const ticked_only = dayEaten({
  diary: [diary({ label: "Lunch", title: "Rice bowl", kcal: 412 })],
  planMeals: [meal({ id: "p1", slot: "Snack", text: "2 rotis" })],
  tickedIds: ["p1"],
});
assert.equal(ticked_only.kcal, 412 + 224);

// Same words in different slots count separately: the diary entry and the estimated tick.
const cross_slot = dayEaten({
  diary: [diary({ label: "Lunch", title: "Buttermilk", kcal: 110 })],
  planMeals: [meal({ id: "p1", slot: "Snack", text: "Buttermilk" })],
  tickedIds: ["p1"],
});
assert.equal(cross_slot.kcal, 110 + estimateButtermilk());

function estimateButtermilk(): number {
  const one = dayEaten({ diary: [], planMeals: [meal({ id: "p2", slot: "Snack", text: "Buttermilk" })], tickedIds: ["p2"] });
  return one.kcal;
}

// Two ticks with the same text: one pairs with the diary entry, the other is estimated.
const twins = dayEaten({
  diary: [diary({ label: "Snack", title: "Tea", kcal: 60 })],
  planMeals: [
    meal({ id: "t1", slot: "Snack", text: "Tea" }),
    meal({ id: "t2", slot: "Lunch", text: "Tea" }),
  ],
  tickedIds: ["t1", "t2"],
});
assert.equal(twins.kcal, 60 + estimateTea());

function estimateTea(): number {
  const one = dayEaten({ diary: [], planMeals: [meal({ id: "t3", slot: "Lunch", text: "Tea" })], tickedIds: ["t3"] });
  return one.kcal;
}

// Unticked plan meals never count.
const skipped = dayEaten({
  diary: [],
  planMeals: [meal({ id: "p1", slot: "Snack", text: "2 rotis" })],
  tickedIds: [],
});
assert.equal(skipped.kcal, 0);

// A partly eaten plate counts only its crossed rows, each priced as a standalone meal.
const plate = meal({ id: "p1", slot: "Dinner", text: "4 rotis, 1 serving vegetable sabzi, ~35 g paneer, 1 bowl dal" });
const rows = mealItemStates(plate, undefined);
const one = (text: string): number =>
  dayEaten({ diary: [], planMeals: [meal({ id: "pX", slot: "Dinner", text })], tickedIds: ["pX"] }).kcal;
const partial = dayEaten({ diary: [], planMeals: [plate], tickedIds: [], tickedItemIds: [rows[0].id] });
assert.equal(partial.kcal, one("4 rotis"));

// Two crossed rows count twice, in plate order.
const two = dayEaten({ diary: [], planMeals: [plate], tickedIds: [], tickedItemIds: [rows[0].id, rows[3].id] });
assert.equal(two.kcal, one("4 rotis") + one("1 bowl dal"));

// Crossing every row matches the whole-meal figure; rows and plate share one estimator.
const rowsAll = dayEaten({ diary: [], planMeals: [plate], tickedIds: [], tickedItemIds: rows.map((r) => r.id) });
const whole = dayEaten({ diary: [], planMeals: [plate], tickedIds: ["p1"] });
assert.equal(rowsAll.kcal, whole.kcal);
assert.equal(rowsAll.protein, whole.protein);

// A whole tick plus complete item ticks counts once.
const both = dayEaten({ diary: [], planMeals: [plate], tickedIds: ["p1"], tickedItemIds: rows.map((r) => r.id) });
assert.equal(both.kcal, whole.kcal);

// unshadowedPlanMeals must pick exactly the same ticks as dayEaten above.
const roster = unshadowedPlanMeals({
  diary: [diary({ label: "Snack", title: "Tea", kcal: 60 })],
  planMeals: [
    meal({ id: "t1", slot: "Snack", text: "Tea" }),
    meal({ id: "t2", slot: "Lunch", text: "Tea" }),
  ],
  tickedIds: ["t1", "t2", "t3"],
});
assert.deepEqual(roster.map((m) => m.id), ["t2"]);

console.log("day-metrics ok");
