import assert from "node:assert";
import { normalizePlanText, tokenizePlanLine, type PlanSpan } from "../../src/lib/plan-markdown";

/** The pieces of a line must concatenate back to that line exactly. */
const text = (spans: PlanSpan[]) => spans.map((s) => s.text).join("");

// Round-trip a wide corpus: one dropped character would shift the caret while typing.
for (const line of [
  "",
  "   ",
  "Monday",
  "Monday ",
  "  - indented item",
  "## Monday",
  "### Groceries",
  "###### too many hashes",
  "#NoSpace",
  "1 roti **with ghee**",
  "café *and* tea",
  "a * b * c",
  "unclosed **bold",
  "**",
  "* Breakfast: oats",
  "1) 30 min walk",
  "> rest day",
  "---",
  "-----",
  "| Meal | Food | kcal |",
  "| --- | --- | --- |",
  "Breakfast: Poha (350 kcal)",
  "Dinner: Dal, rice, salad",
  "Snack: roasted chana",
  "Lunch: 2 roti, dal",
  "Snacks: fruit",
  "Workout: Upper body 45 min",
  "Exercise: Pull-ups 3x8",
  "**Workout:** Rows 3x8",
  "Monday - Upper Body",
  "午夜 Monday",
  "Daily total: 1,650 kcal",
]) {
  assert.equal(text(tokenizePlanLine(line)), line, `round trip: ${JSON.stringify(line)}`);
}

// Headings: hash markers are muted, the words bold.
assert.deepEqual(tokenizePlanLine("## Monday"), [
  { text: "## ", soft: true },
  { text: "Monday", weight: "700" },
]);
assert.deepEqual(tokenizePlanLine("Monday"), [{ text: "Monday", weight: "700" }]);
assert.deepEqual(tokenizePlanLine("### Groceries"), [
  { text: "### ", soft: true },
  { text: "Groceries", weight: "700" },
]);

// Days, in full, abbreviated or ordinal — the same spellings the parser accepts.
for (const day of ["Mon", "Tue", "thurs", "SUNDAY", "Day 3"]) {
  assert.deepEqual(tokenizePlanLine(day), [{ text: day, weight: "700" }], day);
}
// A day heading followed by real content is not a weekday-only line.
assert.deepEqual(tokenizePlanLine("Monday - Upper Body"), [{ text: "Monday - Upper Body" }]);

// Slot labels take that slot's hue at weight 600; the food after them stays ordinary.
assert.deepEqual(tokenizePlanLine("Breakfast: Poha (350 kcal)"), [
  { text: "Breakfast:", weight: "600", hue: "amber" },
  { text: " Poha (350 kcal)" },
]);
assert.equal(tokenizePlanLine("Lunch: 2 roti")[0].hue, "green");
assert.equal(tokenizePlanLine("Snack: roasted chana")[0].hue, "blue");
assert.equal(tokenizePlanLine("Snacks: fruit")[0].hue, "blue");
assert.equal(tokenizePlanLine("Dinner: Dal, rice")[0].hue, "sleep");
assert.equal(tokenizePlanLine("Workout: Upper body 45 min")[0].hue, "blue");
assert.equal(tokenizePlanLine("Exercise: Pull-ups 3x8")[0].hue, "blue");
// A bare slot word on its own line is a section label too, but only when it stands alone.
assert.deepEqual(tokenizePlanLine("Breakfast"), [{ text: "Breakfast", weight: "600", hue: "amber" }]);
assert.deepEqual(tokenizePlanLine("Workout"), [{ text: "Workout", weight: "600", hue: "blue" }]);
// Without a colon and with more after it, it is just words.
assert.deepEqual(tokenizePlanLine("Breakfast oats, milk"), [{ text: "Breakfast oats, milk" }]);

// Bold on a chat-style bulleted label line, with both markers muted.
assert.deepEqual(tokenizePlanLine("**Workout:** Rows 3x8"), [
  { text: "**", soft: true },
  { text: "Workout:", weight: "600", hue: "blue" },
  { text: "**", soft: true },
  { text: " Rows 3x8" },
]);

// Lists: the marker is muted, the item stays plain.
assert.deepEqual(tokenizePlanLine("- Poha"), [{ text: "- ", soft: true }, { text: "Poha" }]);
assert.deepEqual(tokenizePlanLine("1) 30 min walk"), [{ text: "1) ", soft: true }, { text: "30 min walk" }]);
// A starred bullet on a slot line: marker muted, the label still styled.
assert.deepEqual(tokenizePlanLine("* Breakfast: oats"), [
  { text: "* ", soft: true },
  { text: "Breakfast:", weight: "600", hue: "amber" },
  { text: " oats" },
]);

// Quotes: muted marker, dim italic text.
assert.deepEqual(tokenizePlanLine("> rest day"), [
  { text: "> ", soft: true },
  { text: "rest day", hue: "dim", italic: true },
]);

// Bold and italic inline, markers visible but muted.
assert.deepEqual(tokenizePlanLine("1 roti **with ghee**"), [
  { text: "1 roti " },
  { text: "**", soft: true },
  { text: "with ghee", weight: "700" },
  { text: "**", soft: true },
]);
assert.equal(tokenizePlanLine("café *and* tea").find((s) => s.text === "and")?.italic, true);
// Unmatched markers stay literal rather than styling the rest of the line.
assert.deepEqual(tokenizePlanLine("unclosed **bold"), [{ text: "unclosed **bold" }]);

// Horizontal rules render faint.
assert.deepEqual(tokenizePlanLine("---"), [{ text: "---", faint: true }]);
assert.deepEqual(tokenizePlanLine("* * *"), [{ text: "* * *", faint: true }]);

// Tables: pipes are muted, separator rows faint, a slot name in a cell still styled.
assert.deepEqual(tokenizePlanLine("| --- | --- |"), [{ text: "| --- | --- |", faint: true }]);
const row = tokenizePlanLine("| Breakfast | Oats |");
assert.equal(row.filter((s) => s.text === "|").length, 3);
assert.ok(row.every((s) => s.text === "|" ? s.soft === true : true));
assert.deepEqual(
  row.find((s) => s.text === "Breakfast"),
  { text: "Breakfast", weight: "600", hue: "amber" },
);

// Indented lines keep their whitespace in a plain span of their own.
assert.deepEqual(tokenizePlanLine("  Monday"), [
  { text: "  " },
  { text: "Monday", weight: "700" },
]);

// Pastes arrive with CRLF, tabs and zero-width noise; all of it is made plain.
assert.equal(normalizePlanText("a\r\nb\rc"), "a\nb\nc");
assert.equal(normalizePlanText("2\troti"), "2  roti");
assert.equal(normalizePlanText("da\u200Bl\uFEFF rice"), "dal rice");

console.log("plan-markdown ok");
