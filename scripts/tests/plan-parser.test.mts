import { parsePlanText, planNameFromText, planStats, summarizeParse, targetFit } from "../../src/lib/plan-parser";
import assert from "node:assert";
const a = `**Monday**
- Breakfast: Poha with peanuts (350 kcal)
- Lunch: 2 roti, dal, sabzi, curd
- Snack: Roasted chana
- Dinner: Paneer bhurji with 1 roti (400 cal)
- Workout: Upper body strength 45 min

## Tuesday
Breakfast:
- Idli x3 with sambar
- Chai
Lunch: Rajma chawal
Exercise:
- 30 min brisk walk
- Stretching
Rest day`;
const r = parsePlanText(a);
console.log(JSON.stringify(r.plan.days.slice(0,2),null,0).slice(0,900), r.skipped);
assert.equal(r.plan.days[0].meals.length, 4);
assert.equal(r.plan.days[0].meals[0].kcal, 350);
assert.equal(r.plan.days[0].meals[0].text, "Poha with peanuts");
assert.equal(r.plan.days[0].workout?.title, "Upper body strength 45 min");
// Two bullets under "Breakfast:" are two items of one meal, not two meals.
assert.equal(r.plan.days[1].meals.length, 2);
assert.equal(r.plan.days[1].meals[0].text, "Idli x3 with sambar, Chai");
assert.equal(r.plan.days[1].meals[0].slot, "Breakfast");
assert.equal(r.plan.days[1].workout?.title, "30 min brisk walk");
const t = `| Meal | Food | kcal |\n|---|---|---|\n| Breakfast | Oats, banana | 300 |\n| Dinner | Dal, rice | 500 |`;
const r2 = parsePlanText(t); console.log(r2.dailyTemplate, planStats(r2.plan), r2.skipped);
const r3 = parsePlanText("Day 1: Breakfast: egg bhurji\nDay 2 - Lunch: khichdi");
assert.equal(r3.plan.days[0].meals.length,1); assert.equal(r3.plan.days[1].meals[0].slot,"Lunch");
// A common AI plan shape: one daily meal block with no day headings (annotated with protein
// totals), followed by a workout block with weekday headings.
const ai = `### Breakfast

- 1 banana
- 60 g oats
- **Protein: ~20–22 g**

### Mid-morning

- 4 whole eggs

### Daily total

**Protein: ~115–125 g**

---

# Home Exercise — 3 Days/Week

### Monday — Upper Body

- Push-ups: 3 × 6–15
- Plank: 3 × 30–60 sec

### Wednesday — Legs

- Squats: 3 × 10–20

### Friday — Full Body

- Push-ups: 3 × 6–15
`;
const r4 = parsePlanText(ai);
assert.equal(r4.skipped.length, 0, "nothing should be dropped");
assert.equal(r4.dailyTemplate, true);
// Two slots a day, each one meal — not one row per bullet.
assert.equal(r4.plan.days[0].meals.length, 2);
assert.equal(r4.plan.days[0].meals[0].slot, "Breakfast");
assert.equal(r4.plan.days[0].meals[0].text, "1 banana, 60 g oats");
// The plan states protein, not calories: the device prices the meals and retains the stated
// figure for comparison.
assert.equal(r4.plan.days[0].meals[0].stated?.protein, 21, "the macro annotation lands on the meal above it");
assert.notEqual(r4.plan.days[0].meals[0].protein, 21, "the figure shown is the device's, not the plan's");
assert.equal(r4.plan.days[0].meals[1].slot, "Snack");
assert.equal(r4.plan.days[0].meals[1].text, "4 whole eggs");
assert.equal(r4.plan.days[0].meals[1].protein, 25, "4 whole eggs, priced from the food table");
assert.equal(r4.plan.stated?.protein, 120, "the daily total line is the plan's own figure");
// Every day gets the daily meals; only Mon/Wed/Fri get a workout, so the week stays seven days.
assert.equal(planStats(r4.plan).meals, 14);
assert.equal(planStats(r4.plan).workouts, 3);
assert.equal(planStats(r4.plan).mealsPerDay, 2);
assert.equal(planStats(r4.plan).weekDays, 7);
assert.equal(planStats(r4.plan).appliedMeals, 14);
assert.deepEqual(planStats(r4.plan).workoutDays, ["Mon", "Wed", "Fri"]);
assert.equal(r4.plan.days[0].workout?.title, "Upper Body");
assert.equal(r4.plan.days[1].workout, undefined, "Tuesday has no session");
assert.equal(r4.plan.days[2].workout?.title, "Legs");
assert.equal(r4.plan.days[4].workout?.title, "Full Body");
// Two items cannot reach the plan's stated 120 g, so the mismatch is flagged.
assert.equal(planStats(r4.plan).proteinMismatch, true, "the plan's own protein held against the device's");
// No stated calories, so there is no calorie mismatch.
assert.equal(planStats(r4.plan).kcalMismatch, false);

// Chat plans: ranges become midpoints, "P ~20 g" is read, and real parentheses in a name survive.
const chat = `# Daily Weight-Gain Plan

### Breakfast
- 1 banana (120–140 kcal)
- Dal, rice (1 katori) — P ~20 g, C 40 g, F 8 g

### Lunch
- 4 rotis
- Paneer bhurji (≈350 kcal, est.)
`;
const r5 = parsePlanText(chat, "My week", { estimated: true });
assert.equal(r5.plan.days[0].meals.length, 2, "one meal per slot");
assert.equal(r5.plan.days[0].meals[0].text, "1 banana, Dal, rice (1 katori)", "items joined, commas and real brackets kept");
// Chat-plan numbers belong to the model: kept for comparison, not displayed. The device prices
// the meals itself.
assert.equal(r5.plan.days[0].meals[0].stated?.kcal, 130, "the range midpoint, as the plan wrote it");
assert.equal(r5.plan.days[0].meals[0].stated?.protein, 20);
assert.equal(r5.plan.days[0].meals[0].kcal, 466, "the food table's number, not the text's");
assert.notEqual(r5.plan.days[0].meals[0].kcal, 130);
assert.equal(r5.plan.days[0].meals[0].nutritionEstimated, true);
assert.equal(r5.plan.days[0].meals[1].text, "4 rotis, Paneer bhurji");
assert.equal(r5.plan.days[0].meals[1].unpricedItems, 1, "no paneer bhurji in the table: said, not swallowed");
const s5 = planStats(r5.plan);
assert.equal(s5.days, 1, "a plan with no day names is one day, stored once");
assert.equal(s5.template, true);
assert.equal(s5.weekDays, 7);
assert.equal(s5.appliedMeals, 14, "one stored day still lands on all seven");
assert.equal(s5.avgKcal, 914, "the device's own day, added up");
assert.equal(s5.avgKcalMin, 777, "and its ends, for the range the card shows");
assert.equal(s5.avgKcalMax, 1050);
assert.equal(s5.estimatedMeals, 2);
// 130 kcal against 20/40/8 g of macros: the two figures contradict each other.
assert.equal(s5.mismatchedMeals, 1, "kcal and macros that disagree are flagged");
// The model's total (480 kcal) against the device's (914): report the mismatch instead of showing
// both numbers for the user to pick from.
assert.equal(s5.kcalMismatch, true);
assert.equal(s5.statedKcal, 480);
assert.equal(s5.unpricedItems, 1);
assert.equal(planNameFromText(chat), "Daily Weight-Gain Plan");
assert.equal(planNameFromText("- 1 banana\n- 2 eggs"), "My week", "bullets are not a title");

// Punctuation left where the annotations were stripped must not survive into the food text.
const tidyCase = parsePlanText(
  `Monday\nBreakfast: Oats, milk (450–500 kcal · P ~20 g, C 60 g, F 12 g)\nSnack: Peanut butter toast (≈320 kcal, est. · P 12 g, C 30 g, F 16 g)`,
);
assert.equal(tidyCase.plan.days[0].meals[0].text, "Oats, milk");
assert.equal(tidyCase.plan.days[0].meals[0].kcal, 475);
assert.equal(tidyCase.plan.days[0].meals[1].text, "Peanut butter toast");
assert.equal(tidyCase.plan.days[0].meals[1].kcal, 320);

const r6 = parsePlanText(`Monday\nBreakfast: 2 eggs (200 kcal)\nLunch: dal (P 20-25 g)`);
assert.equal(r6.plan.days[0].meals[1].protein, 23, "macro ranges take the midpoint");
assert.equal(r6.plan.days[0].meals[1].text, "dal");
assert.equal(planStats(r6.plan).avgKcal, 200);
assert.equal(planStats(r6.plan).mismatchedMeals, 0, "only some macros stated: nothing to contradict");
// A section heading's "3 Days/Week" note is a schedule, not a session for the last day named.
const r7 = parsePlanText(`### Sunday
- Breakfast: 2 eggs

# Home Exercise — 3 Days/Week

### Monday — Upper Body
- Push-ups: 3 × 6–15
`);
assert.equal(r7.plan.days[6].workout, undefined, "Sunday did not train 3 days a week");
assert.equal(r7.plan.days[0].workout?.title, "Upper Body");
assert.equal(planStats(r7.plan).workouts, 1);

// A plan with junk rows: one meal per slot, an estimate line under the foods.
const week = `# 7-Day Weight Loss

### Breakfast

- 1 banana
- 60 g oats
- 250 ml milk
- 20 g peanut butter

**Estimated: (~480 kcal, P 21 g, C 55 g, F 18 g)**

### Lunch

- 2 rotis
- 150 g paneer bhurji
- salad

**Estimated: (~650 kcal, P 30 g, C 60 g, F 30 g)**

Junk: (:, , , )

# Home Exercise — 3 Days/Week

### Monday — Upper Body

- Push-ups: 3 × 6–15

### Wednesday — Legs

- Squats: 3 × 10–20
`;
const r8 = parsePlanText(week, "My week", { estimated: true });
assert.equal(r8.plan.days[0].meals.length, 2, "two slots, two meals — not 18 rows");
assert.equal(r8.plan.days[0].meals[0].text, "1 banana, 60 g oats, 250 ml milk, 20 g peanut butter");
assert.equal(r8.plan.days[0].meals[0].kcal, 611, "the meal's own words, priced on the device");
assert.equal(r8.plan.days[0].meals[0].stated?.kcal, 480, "the model's estimate line is kept for the comparison");
assert.equal(r8.plan.days[0].meals[0].protein, 22);
assert.equal(r8.plan.days[0].meals[0].nutritionMismatch, undefined, "466 vs 480 kcal is within 15%");
for (const d of r8.plan.days) {
  for (const m of d.meals) assert.match(m.text, /[\p{L}\p{N}]/u, "no punctuation-only meals");
}
const s8 = planStats(r8.plan);
assert.equal(s8.meals, 14, "two meals a day across the week");
assert.equal(s8.mealsPerDay, 2);
assert.equal(s8.workouts, 2);
assert.equal(s8.avgKcal, 931, "the day's two meals add up");
assert.equal(s8.mealsMissingNumbers, 0);
assert.equal(s8.mismatchedMeals, 0);
assert.equal(s8.unpricedItems, 1, "the food table has no paneer bhurji");

// A plan with no numbers anywhere is still priced on the device, and marked as an estimate.
const plain = `Monday\nBreakfast: 2 eggs and toast\nLunch: dal, rice, salad`;
const r9 = parsePlanText(plain);
const s9 = planStats(r9.plan);
assert.equal(s9.avgKcal, 687);
assert.equal(s9.mealsMissingNumbers, 0);
assert.equal(s9.estimatedMeals, 2);
assert.equal(s9.proteinMismatch, false, "no stated protein, nothing to disagree with");
// Five meals a day, protein per meal and as a daily total. Parses must be deterministic; earlier
// runs read 2,380 and 1,780 kcal.
const gain = `# Daily Weight-Gain Plan

### Breakfast

- 1 banana
- 60 g oats
- 250 ml milk
- 20 g Pintola peanut butter
- **Protein: ~20–22 g**

### Mid-morning

- 4 whole eggs
- **Protein: ~24–26 g**

### Lunch

- 4 rotis
- 1 bowl dal
- 1 serving vegetable sabzi
- **Protein: ~20–25 g**

### Evening

- 50 g dry soya chunks
- **Protein: ~25 g**

### Dinner

- 4 rotis
- 1 serving vegetable sabzi
- ~35 g paneer
- 1 bowl dal
- **Protein: ~25–30 g**

### Daily total

**Protein: ~115–125 g**

---

# Home Exercise — 3 Days/Week

### Monday — Upper Body

- Push-ups: 3 × 6–15

### Wednesday — Legs

- Squats: 3 × 10–20

### Friday — Full Body

- Push-ups: 3 × 6–15
`;
const runs = Array.from({ length: 5 }, () => planStats(parsePlanText(gain, "My week", { estimated: true }).plan));
assert.deepEqual(runs[4], runs[0], "five runs of the same plan give the same totals");
const sg = runs[0];
assert.ok(
  sg.avgKcal !== null && sg.avgKcal >= 2300 && sg.avgKcal <= 2900,
  `a hand count says 2,300–2,800 for this plan, got ${sg.avgKcal}`,
);
assert.ok(
  sg.avgKcalMin !== null && sg.avgKcalMax !== null && sg.avgKcalMax - sg.avgKcalMin > 100,
  "a band, not one figure",
);
assert.equal(sg.statedProtein, 120, "the plan's own daily total protein");
assert.ok(
  sg.avgProtein !== null && Math.abs(sg.avgProtein - 120) <= 120 * 0.15,
  `the plan states ~120 g protein, the app got ${sg.avgProtein}`,
);
assert.equal(sg.proteinMismatch, false, "priced protein agrees with the plan's own");
assert.equal(sg.kcalMismatch, false, "the plan states no daily calories to disagree with");
assert.equal(sg.unpricedItems, 0, "every staple in this plan has a price");
assert.equal(sg.mealsPerDay, 4, "mid-morning and evening are the app's one Snack slot");
assert.deepEqual(sg.workoutDays, ["Mon", "Wed", "Fri"]);

// Calorie fit against the goal, per card tier.
assert.equal(targetFit(sg.avgKcal!, 2180).tier, "near");
assert.match(targetFit(2600, 2180).message, /about 420 kcal above your 2,180 target/);
assert.equal(targetFit(2180, 2180).tier, "fits");
assert.match(targetFit(2180, 2180).message, /fits your 2,180 target/);
assert.equal(targetFit(1000, 2180).tier, "far", "1,000 kcal a day is not a rounding error");
assert.equal(targetFit(3000, 2180).tier, "far");
assert.match(targetFit(1000, 2180).message, /far from your target/);

// With an estimate band, the tier is limited by the band's range.
assert.equal(targetFit(2660, 2180, { low: 2261, high: 3058 }).tier, "near");
assert.match(targetFit(2660, 2180, { low: 2261, high: 3058 }).message, /at least 80 kcal above/);
assert.equal(targetFit(2000, 2180, { low: 1800, high: 2200 }).tier, "fits");
assert.match(targetFit(2000, 2180, { low: 1800, high: 2200 }).message, /lands around your 2,180 target/);
assert.equal(targetFit(1500, 2180, { low: 1200, high: 1700 }).tier, "near");
assert.match(targetFit(1500, 2180, { low: 1200, high: 1700 }).message, /at most 480 kcal below/);

// Paste screen summary, from the parser the Read button runs.
assert.deepEqual(summarizeParse(""), { found: false, text: "Couldn’t find any days." });
assert.deepEqual(summarizeParse("hello world"), { found: false, text: "Couldn’t find any days." });
const found = summarizeParse(gain);
assert.equal(found.found, true);
assert.match(found.text, /^Found 7 days, \d+ meals, 3 workouts$/);

// A parsed workout stores its exercises with ids generated once, so a tick survives an edit.
const parsed = parsePlanText("Monday\nWorkout: Upper Body\n- Push-ups x15\n- Plank");
const exercises = parsed.plan.days[0].workout?.exercises;
assert.ok(exercises && exercises.length === 2, "the session's exercises are stored");
assert.ok(exercises.every((e) => e.id && e.text), "each exercise carries a stable id");
assert.deepEqual(exercises.map((e) => e.text), ["Push-ups x15", "Plank"]);

console.log("parser ok");
