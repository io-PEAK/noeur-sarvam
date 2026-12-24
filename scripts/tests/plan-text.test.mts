import assert from "node:assert";
import { tidy } from "../../src/lib/plan-text";
import { WEEKDAYS, repairPlan, type Plan, type PlanDay } from "../../src/data/plan";

// Importer placeholders: per-item macros arrive as "(kcal;p,c,f)" and empty items as "(;,,)".
// Neither may reach the card.
assert.equal(tidy("4 whole eggs, (;,,), 50 g dry soya chunks, (;,,)"), "4 whole eggs, 50 g dry soya chunks");
assert.equal(tidy("Oats ( , ), milk"), "Oats, milk");
assert.equal(tidy("Curd (;;)"), "Curd");
assert.equal(tidy("  Lunch (;,,,),  "), "Lunch");

// A bracket with anything else in it is a portion and stays.
assert.equal(tidy("Dal, rice (1 katori)"), "Dal, rice (1 katori)");
assert.equal(tidy("Paneer (100 g)"), "Paneer (100 g)");
assert.equal(tidy("Eggs (2 whole + 2 whites)"), "Eggs (2 whole + 2 whites)");

// Stored plans are cleaned on read; the numbers stored beside the name are kept.
const day = (meals: PlanDay["meals"]): PlanDay => ({ meals });
const plan: Plan = {
  id: "p1",
  name: "Test",
  createdAt: 0,
  source: "pasted",
  days: WEEKDAYS.map((_, i) =>
    i === 0
      ? day([{ id: "m1", slot: "Snack", text: "4 whole eggs, (;,,),  50 g dry soya chunks", kcal: 500 }])
      : day([])
  ),
};
const repaired = repairPlan(plan);
assert.equal(repaired.days[0].meals[0].text, "4 whole eggs, 50 g dry soya chunks");
assert.equal(repaired.days[0].meals[0].kcal, 500);
assert.equal(repaired.days[0].meals[0].slot, "Snack");

// An already-clean plan is returned unchanged.
assert.equal(repairPlan(repaired), repaired);

// Days older builds parsed as one meal per bullet fold back into slots, with macros summed.
const bulletDay: Plan = {
  ...plan,
  days: WEEKDAYS.map((_, i) =>
    i === 0
      ? day([
          { id: "a", slot: "Snack", text: "Roasted chana", kcal: 150 },
          { id: "b", slot: "Dinner", text: "Paneer bhurji", kcal: 300 },
          { id: "c", slot: "Snack", text: "Chai, (;,,)", kcal: 60 },
          { id: "d", slot: "Lunch", text: "Rajma chawal", kcal: 500 },
          { id: "e", slot: "Breakfast", text: "Poha", kcal: 350 },
          { id: "f", slot: "Lunch", text: "Curd", kcal: 80 },
        ])
      : day([])
  ),
};
const folded = repairPlan(bulletDay).days[0].meals;
assert.deepEqual(
  folded.map((m) => [m.slot, m.text, m.kcal]),
  [
    ["Snack", "Roasted chana, Chai", 210],
    ["Dinner", "Paneer bhurji", 300],
    ["Lunch", "Rajma chawal, Curd", 580],
    ["Breakfast", "Poha", 350],
  ]
);

console.log("plan text ok");
