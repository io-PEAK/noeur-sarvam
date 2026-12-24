import assert from "node:assert";
import { INDIAN_FOODS } from "../../src/data/indian-foods";
import {
  activeFilterCount,
  applyFilters,
  DEFAULT_FILTERS,
  dietOf,
  servingOf,
  unitsIn,
  weightBandOf,
  type FoodFilters,
} from "../../src/lib/food-filters";

const byName = (needle: string) => INDIAN_FOODS.find((f) => f.name.toLowerCase().includes(needle))!;

// A serving is the databank's own serving, not an abstract 100 g.
const chapati = byName("chapati");
const s = servingOf(chapati);
assert.equal(Math.round(s.grams), chapati.unitGrams);
assert.equal(Math.round(s.kcal), Math.round((chapati.kcal100 * chapati.unitGrams) / 100));

// The diet is read from the dish's own name.
assert.equal(dietOf("Chana dal"), "vegan");
assert.equal(dietOf("Paneer curry"), "veg");
assert.equal(dietOf("Plain omelette/omlet"), "egg");
assert.equal(dietOf("Butter chicken"), "meat");
assert.notEqual(dietOf("Dal makhani"), "meat"); // ghee is invisible in a name

// The weight bands follow the data's own spread: 15 g to 596 g a serving.
assert.equal(weightBandOf(40), "light");
assert.equal(weightBandOf(168), "regular");
assert.equal(weightBandOf(400), "heavy");

const withFilter = (patch: Partial<FoodFilters>): FoodFilters => ({ ...DEFAULT_FILTERS, ...patch });

// The serving size narrows to the light and the heavy.
const lightWeight = applyFilters(INDIAN_FOODS, withFilter({ weight: "light" }));
assert.ok(lightWeight.length > 0);
assert.ok(lightWeight.every((f) => f.unitGrams < 100));

// Calories are counted per serving, and the filter keeps the light dishes.
const light = applyFilters(INDIAN_FOODS, withFilter({ maxKcal: 150 }));
assert.ok(light.length > 0);
assert.ok(light.every((f) => servingOf(f).kcal <= 150));

// Protein is a floor, not a ceiling.
const protein = applyFilters(INDIAN_FOODS, withFilter({ minProtein: 10 }));
assert.ok(protein.length > 0);
assert.ok(protein.every((f) => servingOf(f).protein >= 10));

// Vegetarian keeps the dishes with no meat and no egg, and drops the rest.
const veg = applyFilters(INDIAN_FOODS, withFilter({ diet: "veg" }));
assert.ok(veg.length > 0);
assert.ok(veg.every((f) => dietOf(f.name) !== "meat" && dietOf(f.name) !== "egg"));
const noMeat = applyFilters(INDIAN_FOODS, withFilter({ diet: "noMeat" }));
assert.ok(noMeat.length > 0);
assert.ok(noMeat.every((f) => dietOf(f.name) !== "meat"));
assert.ok(noMeat.length > veg.length);

// Ordering follows the chosen key.
const byProtein = applyFilters(INDIAN_FOODS, withFilter({ sort: "protein" }));
for (let i = 1; i < byProtein.length; i++) {
  assert.ok(servingOf(byProtein[i - 1]).protein >= servingOf(byProtein[i]).protein);
}
const byKcal = applyFilters(INDIAN_FOODS, withFilter({ sort: "kcal" }));
for (let i = 1; i < byKcal.length; i++) {
  assert.ok(servingOf(byKcal[i - 1]).kcal <= servingOf(byKcal[i]).kcal);
}

// No filters means every row, in the order it came in.
assert.equal(applyFilters(INDIAN_FOODS, DEFAULT_FILTERS).length, INDIAN_FOODS.length);

// The badge counts what is on.
assert.equal(activeFilterCount(DEFAULT_FILTERS), 0);
assert.equal(activeFilterCount(withFilter({ weight: "light" })), 1);
assert.equal(activeFilterCount(withFilter({ weight: "light", maxKcal: 250, diet: "veg" })), 3);

// The plate sizes offered are the ones the search actually matched.
const units = unitsIn(INDIAN_FOODS, 5);
assert.equal(units.length, 5);
assert.ok(units.includes("bowl"));


console.log("food filters ok");
