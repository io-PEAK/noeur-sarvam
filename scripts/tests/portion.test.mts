import { macrosFor, parseQuery } from "../../src/lib/portion";
import assert from "node:assert";
const dal = { kcal100: 100, carbs100: 15, protein100: 6, fat100: 2 };
assert.equal(Math.round(macrosFor(dal, 150).kcal), 150);
assert.equal(Math.round(macrosFor(dal, 150, 2).kcal), 240);
assert.equal(macrosFor(dal, 150, 2).fat, 3 + 10);
assert.deepEqual(parseQuery("2 katori dal"), { text: "dal", qty: 2, unit: "katori", size: null, oilTsp: null });
assert.deepEqual(parseQuery("2 roti"), { text: "roti", qty: 2, unit: "serving", size: null, oilTsp: null });
assert.deepEqual(parseQuery("150g rice"), { text: "rice", qty: 150, unit: "g", size: null, oilTsp: null });
assert.deepEqual(parseQuery("paneer"), { text: "paneer", qty: null, unit: null, size: null, oilTsp: null });
// Millilitres of a liquid, and a portion that arrived in brackets after a comma.
assert.deepEqual(parseQuery("250 ml milk"), { text: "milk", qty: 250, unit: "ml", size: null, oilTsp: null });
assert.deepEqual(parseQuery("rice (1 katori)"), { text: "rice", qty: 1, unit: "katori", size: null, oilTsp: null });
assert.deepEqual(parseQuery("2 slices toast"), { text: "toast", qty: 2, unit: "serving", size: null, oilTsp: null });
// A bracket that names no measure is an annotation, not a portion.
assert.equal(parseQuery("paneer bhurji (est.)").unit, null);

// A size word sets the serving and is stripped from the food text so search still matches.
assert.deepEqual(parseQuery("large plate dal"), { text: "dal", qty: null, unit: "serving", size: "large", oilTsp: null });
assert.deepEqual(parseQuery("2 small rotis"), { text: "rotis", qty: 2, unit: "serving", size: "small", oilTsp: null });
assert.deepEqual(parseQuery("medium bowl of dal"), { text: "dal", qty: null, unit: "katori", size: "medium", oilTsp: null });
// A word that is only a size is still a word to search for.
assert.equal(parseQuery("large").text, "large");

// Added oil is a portion, not a food: it is lifted out and priced in teaspoons.
assert.deepEqual(parseQuery("dal with 2 tsp oil"), { text: "dal", qty: null, unit: null, size: null, oilTsp: 2 });
assert.deepEqual(parseQuery("2 rotis with 1 tbsp ghee"), { text: "rotis", qty: 2, unit: "serving", size: null, oilTsp: 3 });
assert.deepEqual(parseQuery("dal with oil"), { text: "dal", qty: null, unit: null, size: null, oilTsp: 1 });
console.log("portion ok");
