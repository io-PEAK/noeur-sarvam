import assert from "node:assert";
import { splitFoods } from "../../src/lib/foods";
import { foodIconKey } from "../../src/data/food-icons";

// Commas separate foods; a comma inside a food's own parentheses does not.
assert.deepEqual(splitFoods("1 banana, 60 g oats, 250 ml milk, 20 g peanut butter"), [
  "1 banana",
  "60 g oats",
  "250 ml milk",
  "20 g peanut butter",
]);

// A bracketed note is one food, however many commas it holds.
assert.deepEqual(splitFoods("Dal, rice (1 katori)"), ["Dal", "rice (1 katori)"]);
assert.deepEqual(splitFoods("2 roti, dal, sabzi, curd"), ["2 roti", "dal", "sabzi", "curd"]);
assert.deepEqual(splitFoods("Paneer (100 g)"), ["Paneer (100 g)"]);

// Empty parts, stray separators and punctuation-only fragments are dropped.
assert.deepEqual(splitFoods(""), []);
assert.deepEqual(splitFoods(undefined), []);
assert.deepEqual(splitFoods(", , ,"), []);
assert.deepEqual(splitFoods("Oats, , milk"), ["Oats", "milk"]);

// A packaged title's trailing qualifier must not hide the food noun before it.
assert.equal(foodIconKey("Kissan Tomato Sauce"), "ketchup");
assert.equal(foodIconKey("Maggi 2-Minute Noodles Masala"), "noodle bowl");
assert.equal(foodIconKey("Oreo Chocolate Cookies"), "chocolate chip cookie");
assert.equal(foodIconKey("Amul Cheese Slices"), "cottage cheese");
assert.equal(foodIconKey("Kellogg's Corn Flakes"), "breakfast cereal");
assert.equal(foodIconKey("Sprite"), null, "an unknown title takes the general icon");

console.log("foods ok");
