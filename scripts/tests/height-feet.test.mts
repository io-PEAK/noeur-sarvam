import assert from "node:assert";
import { feetInchesToInches, sanitizeDecimal } from "../../src/lib/decimal";

// Height input resolves common notations to total inches: apostrophes, primes, ft/feet, spaces,
// and decimal feet.
const feet = (raw: string, inches: number, note: string) =>
  assert.equal(feetInchesToInches(raw), inches, note);

feet("5'10", 70, "the plain apostrophe");
feet("5’10", 70, "the_colon lands as the phone's smart prime");
feet("5′10", 70, "the unicode prime");
feet("5'10\"", 70, "the trailing inch sign drops");
feet("5 ft 10", 70, "feet in words with spaces");
feet("5feet10", 70, "feet in words without spaces");
feet("5 ft 10.5", 70.5, "a half inch survives");
feet("5'", 60, "a blurred entry with no inches reads as whole feet");
feet("6'0", 72, "six feet on the dot");
feet("5.10", 70, "the dot as people actually say height");
feet("5.5", 65, "five point five means five and a half feet");
feet("6.2", 74, "same for six");
feet("5 10", 70, "a space standing in for the apostrophe");
feet("5ft 11", 71, "feet in words typed on a phone exactly as said");
feet("5'14", 74, "an inch typo past eleven still carries its feet");

// Plain numbers keep being plain numbers: the parser invents no feet out of decimals.
assert.equal(feetInchesToInches("70.9"), null, "a big decimal is inches, untouched");
assert.equal(feetInchesToInches("70"), null, "a whole inch count needs no rescue");
assert.equal(feetInchesToInches("5"), null, "a lone small digit stays plain, the range check speaks");
assert.equal(feetInchesToInches("0.5"), null, "zero feet is not a height");
assert.equal(feetInchesToInches("70 9"), null, "seventy in and nine in is not feet-inches");
assert.equal(feetInchesToInches(""), null, "an empty box has nothing to say");

// In inch mode sanitizeDecimal preserves height grammar; other fields still strip to digits.
assert.equal(sanitizeDecimal("5'10", 3, true), "5'10", "the marks survive typing in inch mode");
assert.equal(sanitizeDecimal("5  10", 3, true), "5 10", "a doubled space collapses");
assert.equal(sanitizeDecimal("5'10)", 3, true), "5'10", "stray junk drops, the grammar stays");
assert.equal(sanitizeDecimal("70.9", 3), "70.9", "plain decimal typing is untouched");
assert.equal(sanitizeDecimal("5'10", 3), "510", "without the flag the old squeeze stands");

console.log("height feet ok");
