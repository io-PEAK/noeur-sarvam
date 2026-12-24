import assert from "node:assert";
import type { DayTicks, PlanMeal } from "../../src/data/plan";
import { mealAllItemIds, mealIdOfItem, mealItemStates, splitMealItems } from "../../src/lib/meal-items";

const meal = (text: string, id = "m-dinner"): PlanMeal => ({ id, slot: "Dinner", text });

// The plate cuts at its list marks, brackets and their contents stay together.
assert.deepEqual(splitMealItems(meal("4 rotis, 1 serving vegetable sabzi, ~35 g paneer, 1 bowl dal")).map((i) => i.text), [
  "4 rotis",
  "1 serving vegetable sabzi",
  "~35 g paneer",
  "1 bowl dal",
]);
assert.deepEqual(
  splitMealItems(meal("Dal, rice (1 katori, hot); 1 apple")).map((i) => i.text),
  ["Dal", "rice (1 katori, hot)", "1 apple"],
);
// Line breaks, bullets and numbering a paste left behind are separators and wrappers, not food.
assert.deepEqual(splitMealItems(meal("- 2 rotis\n• 1 bowl dal")).map((i) => i.text), ["2 rotis", "1 bowl dal"]);
assert.deepEqual(splitMealItems(meal(", ,")), []);
assert.deepEqual(splitMealItems(meal("")), []);

// Item ids combine meal, position and words: stable across re-reads; rewording creates a new id.
const plate = splitMealItems(meal("4 rotis, 1 bowl dal"));
assert.deepEqual(mealAllItemIds(meal("4 rotis, 1 bowl dal")), plate.map((i) => i.id));
assert.deepEqual(mealAllItemIds(meal("4 rotis, 1 bowl dal", "m-lunch")).every((id) => id.startsWith("m-lunch.")), true);
assert.notEqual(mealAllItemIds(meal("4 rotis, 1 bowl dal"))[1], mealAllItemIds(meal("4 rotis, 2 bowls dal"))[1]);
assert.notEqual(mealAllItemIds(meal("4 rotis, 1 bowl dal"))[0], plate[1].id);

// The meal an item id belongs to is everything before its first dot — meal ids hold no dots.
const firstId = plate[0].id;
assert.equal(mealIdOfItem(firstId), "m-dinner");

const ticked = (...ids: string[]): DayTicks => ({ meals: [], exercises: [], ...(ids.length ? { mealItems: ids } : {}) });

// Nothing ticked: nothing crossed.
assert.deepEqual(
  mealItemStates(meal("4 rotis, 1 bowl dal"), undefined).map((i) => i.done),
  [false, false],
);

// One item crossed reads on its row; the meal itself stays unticked until the plate is whole.
assert.deepEqual(
  mealItemStates(meal("4 rotis, 1 bowl dal"), ticked(plate[0].id)).map((i) => i.done),
  [true, false],
);

// Every item crossed marks each row done, independent of the whole-meal tick.
assert.deepEqual(
  mealItemStates(meal("4 rotis, 1 bowl dal"), ticked(...plate.map((i) => i.id))).map((i) => i.done),
  [true, true],
);

// A legacy whole-plate tick stores only the meal id; every row still reads done.
const legacy: DayTicks = { meals: ["m-dinner"], exercises: [] };
assert.deepEqual(
  mealItemStates(meal("4 rotis, 1 bowl dal"), legacy).map((i) => i.done),
  [true, true],
);

// A current whole-plate tick stores the meal id and every item id; the same rows read done.
assert.deepEqual(
  mealItemStates(meal("4 rotis, 1 bowl dal"), { meals: ["m-dinner"], exercises: [], mealItems: plate.map((i) => i.id) }).map(
    (i) => i.done,
  ),
  [true, true],
);

// Removed item ids are ignored; an item with the same words at the same position keeps its tick.
const reworded = mealAllItemIds(meal("4 rotis, 1 bowl dal, 1 bowl curd"));
assert.equal(reworded[1], plate[1].id);
assert.deepEqual(
  mealItemStates(meal("4 rotis, 1 bowl dal, 1 bowl curd"), ticked(plate[1].id)).map((i) => i.done),
  [false, true, false],
);

console.log("meal items ok");
