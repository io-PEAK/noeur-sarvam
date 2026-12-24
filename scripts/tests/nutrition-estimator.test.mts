import assert from "node:assert/strict";
import { estimateMeal, unpricedItems } from "../../src/lib/nutrition-estimator";

const medium = estimateMeal("4 rotis");
assert.ok(medium);
assert.equal(medium.kcal, 448);
assert.equal(medium.protein, 11.8);
assert.equal(medium.carbs, 71.6);
assert.equal(medium.fat, 12.8);
// The band is one portion with a smaller or larger range, not the size labels.
assert.equal(medium.kcalMin, 381);
assert.equal(medium.kcalMax, 515);

const ghee = estimateMeal("4 rotis", { portion: "medium", preparation: "ghee" });
assert.ok(ghee);
assert.equal(ghee.kcal, 628);
assert.equal(ghee.assumptions.addedFatTsp, 4);

const large = estimateMeal("4 rotis", { portion: "large" });
assert.ok(large);
assert.ok(large.kcal > medium.kcal);

const banana = estimateMeal("1 banana");
assert.ok(banana);
assert.equal(banana.kcal, 105);
assert.ok(banana.kcal < 200);

// Staples that must price independently; these previously matched nothing or the wrong dish,
// undercounting plans by ~600 kcal.
const staples: [string, number, number][] = [
  ["250 ml milk", 155, 8],
  ["4 whole eggs", 312, 25.2],
  ["60 g oats", 233, 8.1],
  ["20 g peanut butter", 118, 5],
  ["35 g paneer", 104, 6.4],
  ["1 bowl dal", 166, 9.9],
  ["1 serving vegetable sabzi", 117, 3.3],
  ["50 g dry soya chunks", 173, 26],
  ["rice (1 katori)", 195, 4.1],
  ["2 slices toast", 148, 5],
];
for (const [text, kcal, protein] of staples) {
  const e = estimateMeal(text);
  assert.ok(e, `${text} should price`);
  assert.equal(e.kcal, kcal, `${text} kcal`);
  assert.equal(e.protein, protein, `${text} protein`);
}

// The food table owns known dishes: "chicken curry" must not fall back to plain chicken or zero.
const curry = estimateMeal("1 bowl chicken curry");
assert.ok(curry);
assert.equal(curry.source, "database");

// The INDB serving is the medium plate (veg biryani: 174.6 kcal/100 g, 302 g); small and large
// scale it.
const biryaniMedium = estimateMeal("1 plate vegetable biryani");
assert.ok(biryaniMedium);
assert.equal(biryaniMedium.kcal, 527);
const biryaniSmall = estimateMeal("1 plate vegetable biryani", { portion: "small" });
assert.ok(biryaniSmall);
assert.equal(biryaniSmall.kcal, 369);
const biryaniLarge = estimateMeal("1 plate vegetable biryani", { portion: "large" });
assert.ok(biryaniLarge);
assert.equal(biryaniLarge.kcal, 712);
// A weight the text itself states is the portion, whatever the size picker says.
const biryaniWeighed = estimateMeal("300 g vegetable biryani", { portion: "large" });
assert.ok(biryaniWeighed);
assert.equal(biryaniWeighed.kcal, 524);

// What cannot be priced is named, never silently dropped from the total.
assert.deepEqual(unpricedItems("2 rotis, 150 g paneer bhurji, salad"), ["150 g paneer bhurji"]);
assert.deepEqual(unpricedItems("1 banana, 60 g oats, 250 ml milk"), []);

console.log("nutrition estimator ok");
