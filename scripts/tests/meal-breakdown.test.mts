import {
  dayBreakdown,
  kcalShares,
  periodBreakdown,
  slotA11yLabel,
  toBreakdownItems,
  type BreakdownItem,
} from "../../src/lib/meal-breakdown";
import assert from "node:assert";

const item = (
  slot: BreakdownItem["slot"],
  title: string,
  kcal: number,
  macros: { protein: number; carbs: number; fat: number },
  loggedAt?: number,
): BreakdownItem => ({
  id: `${slot}-${title}`,
  slot,
  title,
  kcal,
  protein: macros.protein,
  carbs: macros.carbs,
  fat: macros.fat,
  loggedAt,
});

// Shares follow calories: 25g protein (100) / 50g carbs (200) / 11g fat (99) ≈ 25 / 50 / 25.
const shares = kcalShares(25, 50, 100 / 9);
assert.ok(Math.abs(shares.protein - 0.25) < 0.01);
assert.ok(Math.abs(shares.carbs - 0.5) < 0.01);
assert.ok(Math.abs(shares.protein + shares.carbs + shares.fat - 1) < 1e-9);
assert.deepEqual(kcalShares(0, 0, 0), { protein: 0, carbs: 0, fat: 0 });

// A day always returns four rows, earliest first.
const day = dayBreakdown(
  [
    item("Lunch", "Rajma chawal", 600, { protein: 20, carbs: 90, fat: 12 }, 2000),
    item("Breakfast", "Idli", 300, { protein: 12, carbs: 54, fat: 3 }, 1000),
    item("Breakfast", "Chai", 80, { protein: 2, carbs: 12, fat: 2 }, 2000),
  ],
  2000,
);
assert.equal(day.length, 4);
const [breakfast, lunch, snack, dinner] = day;
assert.equal(breakfast.slot, "Breakfast");
assert.equal(breakfast.items[0].title, "Idli");
assert.equal(breakfast.macros.kcal, 380);
assert.equal(breakfast.pctOfGoal, 19);
assert.equal(lunch.macros.kcal, 600);
assert.equal(lunch.pctOfGoal, 30);
assert.equal(snack.items.length, 0);
assert.equal(snack.caption, "Nothing logged");
assert.equal(dinner.items.length, 0);
assert.equal(slotA11yLabel(breakfast), "Breakfast, 380 kilocalories, 19 percent of goal, protein 14 grams, carbs 66 grams, fats 5 grams");
assert.equal(slotA11yLabel(snack), "Snack, nothing logged");

// Averages divide by the days that slot was logged on, so no-dinner days don't drag it down.
const period = periodBreakdown(
  [
    { date: "2026-10-01", items: [item("Dinner", "Paneer bhurji", 400, { protein: 22, carbs: 30, fat: 20 })] },
    { date: "2026-10-02", items: [item("Dinner", "Dal", 200, { protein: 10, carbs: 30, fat: 4 })] },
    { date: "2026-10-03", items: [] },
  ],
  2000,
);
const dinnerAvg = period.find((r) => r.slot === "Dinner")!;
assert.equal(dinnerAvg.macros.kcal, 300);
assert.equal(dinnerAvg.pctOfGoal, 15);
assert.equal(dinnerAvg.caption, "Avg over 2 days");
assert.equal(dinnerAvg.items.length, 2);
assert.equal(dinnerAvg.items[0].title, "Paneer bhurji", "heaviest first");

// Same title on both days merges into one row carrying the per-day average.
const merged = periodBreakdown(
  [
    { date: "2026-10-01", items: [item("Breakfast", "Idli", 200, { protein: 8, carbs: 36, fat: 2 })] },
    { date: "2026-10-02", items: [item("Breakfast", "Idli", 300, { protein: 10, carbs: 54, fat: 3 })] },
  ],
  2000,
);
const breakfastAvg = merged.find((r) => r.slot === "Breakfast")!;
assert.equal(breakfastAvg.items.length, 1);
assert.equal(breakfastAvg.items[0].kcal, 250);

// Logs outside the four slots are dropped rather than silently bucketed.
const mapped = toBreakdownItems([
  { id: "1", label: "Brunch", title: "Odd meal", kcal: 100, protein: 1, carbs: 1, fat: 1 },
  { id: "2", label: "Dinner", title: "Dal", kcal: 200, protein: 10, carbs: 30, fat: 4 },
]);
assert.equal(mapped.length, 1);
assert.equal(mapped[0].slot, "Dinner");

console.log("meal breakdown ok");