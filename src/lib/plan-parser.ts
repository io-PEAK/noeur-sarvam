import { SLOTS } from "@/data/meals";
import { WEEKDAYS, emptyPlan, newId, type Plan, type PlanDay, type PlanMeal, type PlanWorkout } from "@/data/plan";
import { estimateMeal, unpricedItems } from "@/lib/nutrition-estimator";
import { tidy } from "@/lib/plan-text";
import { splitWorkoutItems, WEEKDAY_HEAD } from "@/lib/workout-items";

type Slot = (typeof SLOTS)[number];

export interface ParseResult {
  plan: Plan;
  /** Lines that looked like content but could not be placed. Shown so nothing is silently dropped. */
  skipped: string[];
  /** True when the same day stands for every day: a template, or a week that repeats itself. */
  dailyTemplate: boolean;
}

const DAY_WORDS: [RegExp, number][] = [
  [/^(monday|mon)\b/i, 0], [/^(tuesday|tue|tues)\b/i, 1], [/^(wednesday|wed)\b/i, 2], [/^(thursday|thu|thur|thurs)\b/i, 3],
  [/^(friday|fri)\b/i, 4], [/^(saturday|sat)\b/i, 5], [/^(sunday|sun)\b/i, 6],
];

const SLOT_WORDS: [RegExp, Slot][] = [
  [/^(early morning|breakfast|morning|brunch|pre[- ]?workout)\b/i, "Breakfast"],
  [/^(lunch|afternoon|mid[- ]?day)\b/i, "Lunch"],
  [/^(evening snack|snacks?|evening|tea time|post[- ]?workout|mid[- ]?morning|midmorning)\b/i, "Snack"],
  [/^(dinner|supper|night|bed ?time)\b/i, "Dinner"],
];

// Anchored at start but allows a leading qualifier, so "Home Exercise" / "Daily Training"
// still reads as a workout section.
const WORKOUT_RE =
  /^(home\s+|daily\s+)?(workout|exercise|exercises|exercising|training|gym|cardio|yoga|walk|run|routine|hiit|strength)\b/i;
const REST_RE = /^rest( day)?\b/i;
/** "Daily total", "Total calories" — a summary heading, not a meal. */
const TOTAL_RE = /^(daily\s+|weekly\s+)?total\b/i;
/** "Protein: ~20-22 g" — a macro annotation, not a food. */
const MACRO_RE = /^(protein|calories?|carbs?|carbohydrates?|fat|fats|fibre|fiber|macros?)\s*[:\-–—]/i;

/** Strip markdown, bullets, numbering and emoji-ish decoration from the start of a line. */
function clean(line: string): string {
  return line
    .replace(/[*_`#>]+/g, "")
    .replace(/^\s*(?:[-•–—·●▪◦]|\d+[.)])\s+/, "")
    .replace(/^[\p{Extended_Pictographic}️\s]+/u, "")
    .trim();
}

/** Repairs a bracket left unbalanced by a stripped annotation ("(≈350 kcal, est.)" → ", est.)"). */
function balanceParens(t: string): string {
  let s = t;
  const count = (ch: string) => s.split(ch).length - 1;
  while (count(")") > count("(")) s = s.replace(")", " ");
  while (count("(") > count(")")) s = s.replace("(", " ");
  return s;
}

/** "350–400 kcal" is an estimate; a stated range has no single number, so take its middle. */
function kcalIn(text: string): { text: string; kcal?: number; estimated?: boolean } {
  const m = text.match(/\(?\s*(~|≈|approx\.?)?\s*(\d{2,4})\s*(?:[–—-]\s*(\d{2,4})\s*)?(?:kcal|cal|calories)\s*\)?/i);
  if (!m) return { text };
  const lo = parseInt(m[2], 10);
  const hi = m[3] ? parseInt(m[3], 10) : undefined;
  const kcal = hi ? Math.round((lo + hi) / 2) : lo;
  return {
    text: tidy(text.replace(m[0], "")),
    kcal,
    ...(m[1] || hi ? { estimated: true } : {}),
  };
}

function nutritionIn(text: string): { text: string; protein?: number; carbs?: number; fat?: number; nutritionEstimated?: boolean } {
  const values: { protein?: number; carbs?: number; fat?: number } = {};
  // "P ~20 g", "P ≈20 g" and "P 20–25 g" (midpoint) all count: AI plans write them every which way.
  let fromRange = false;
  const rest = text.replace(/\b(protein|carbs?|carbohydrates?|fat|fats|p|c|f)\s*[:=]?\s*([~≈]?)\s*(\d+(?:\.\d+)?)\s*(?:[–—-]\s*(\d+(?:\.\d+)?)\s*)?g\b/gi, (_match, name: string, tilde: string, value: string, hi?: string) => {
    const normalized = name.toLowerCase();
    const key = normalized === "p" || normalized.startsWith("protein")
      ? "protein"
      : normalized === "c" || normalized.startsWith("carb")
        ? "carbs"
        : "fat";
    values[key] = hi ? Math.round((Number(value) + Number(hi)) / 2) : Number(value);
    if (tilde || hi) fromRange = true;
    return "";
  }).replace(/\s{2,}/g, " ").trim();
  const nutritionEstimated = fromRange || /\b(?:estimated?|approx(?:imate)?|rough)\b|\best\./i.test(text);
  return {
    text: tidy(
      balanceParens(
        rest
          .replace(/\b(?:estimated?|approx(?:imate)?|rough)\b/gi, "")
          .replace(/\best\./gi, "")
          // Leftover empty parentheses only. Eating utensils and portions live in real ones —
          // "Dal, rice (1 katori)" must keep both its comma and its bracket.
          .replace(/\(\s*\)/g, " "),
      ),
    ),
    ...values,
    ...(nutritionEstimated ? { nutritionEstimated: true } : {}),
  };
}

function dayOf(line: string, seq: { n: number }): { idx: number; rest: string } | null {
  const l = line.replace(/^(day\s*\d+\s*[-–:]?\s*)(?=(monday|tuesday|wednesday|thursday|friday|saturday|sunday))/i, "");
  for (const [re, idx] of DAY_WORDS) {
    const m = l.match(re);
    if (m) return { idx, rest: l.slice(m[0].length).replace(/^[\s:–—-]+/, "") };
  }
  const d = l.match(/^day\s*(\d+)\b[\s:–—-]*(.*)$/i);
  if (d) {
    const n = parseInt(d[1], 10);
    if (n >= 1 && n <= 7) return { idx: n - 1, rest: d[2] };
  }
  void seq;
  return null;
}

export interface ParseOptions {
  /**
   * True when the numbers came from a model rather than the user. Chat plans are priced
   * on-device so the same text always yields the same totals.
   */
  estimated?: boolean;
}

/** The plan's own heading, else its first title-like line, falling back to "My week". */
export function planNameFromText(raw: string): string {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const heading = (line: string) => line.replace(/^#+\s*/, "").replace(/[*_`]/g, "").trim();
  for (const line of lines.slice(0, 12)) {
    if (/^#\s+\S/.test(line)) {
      const t = heading(line);
      if (t.length > 1 && t.length <= 60) return t;
    }
  }
  for (const line of lines.slice(0, 12)) {
    if (/^#{2,6}\s+\S/.test(line)) {
      const t = heading(line);
      if (t.length > 1 && t.length <= 60) return t;
    }
  }
  const first = lines.find((l) => !/^[-*•\d|]/.test(l));
  if (first) {
    const t = heading(first);
    if (t.length > 1 && t.length <= 60) return t;
  }
  return "My week";
}

/** One slot while the text is still being read: its bullets join the same meal as they arrive. */
interface OpenMeal {
  meal: PlanMeal;
  /** A stated total has landed, so per-item numbers from here on would double-count it. */
  sealed: boolean;
}

/**
 * Turn a workout block into a stored session: optional title and duration, plus exercises with
 * ids minted here so ticks survive edits and reorders. A short first line without separators is
 * the title; a lone title becomes its own exercise.
 */
function buildWorkout(lines: string[]): PlanWorkout {
  const hasContent = (t: string) => /[\p{L}\p{N}]/u.test(t);
  const first = (lines[0] ?? "").trim();
  const isTitle = hasContent(first) && !/[;,•·]/.test(first);
  const title = isTitle ? first : "";
  const exerciseLines = isTitle ? lines.slice(1) : lines;
  const durationMatch = title.match(/(\d+)\s*min/i);
  const exercises = splitWorkoutItems(exerciseLines.join("; ")).map((p) => ({
    id: newId(),
    text: p.text,
    ...(p.group ? { group: p.group } : {}),
  }));
  if (isTitle && !exercises.length) {
    // A lone line is the whole session ("30 min brisk walk"), but only when it is one: "Rest day"
    // and "Sunday — Rest" must stay rests instead of becoming tickable rows.
    for (const part of splitWorkoutItems(title)) {
      if (!WEEKDAY_HEAD.test(part.text)) exercises.push({ id: newId(), text: part.text });
    }
  }
  return {
    title,
    ...(durationMatch ? { duration: parseInt(durationMatch[1], 10) } : {}),
    ...(exerciseLines.length ? { details: exerciseLines.join("; ") } : {}),
    exercises,
  };
}

/** A day (or the loose template) under construction. */
interface Bucket {
  meals: PlanMeal[];
  /** One meal per slot: everything under "Breakfast" becomes that one meal, not a row each. */
  bySlot: Map<Slot, OpenMeal>;
  workout: string[];
}

const bucket = (): Bucket => ({ meals: [], bySlot: new Map(), workout: [] });

/** Stated calories and macros that disagree by more than 15%, so one of them is wrong. */
function disagrees(v: { kcal?: number; protein?: number; carbs?: number; fat?: number }): boolean {
  if (v.kcal === undefined || v.protein === undefined || v.carbs === undefined || v.fat === undefined) return false;
  return Math.abs(4 * v.protein + 4 * v.carbs + 9 * v.fat - v.kcal) > v.kcal * 0.15;
}

export function parsePlanText(raw: string, name = "Pasted plan", opts: ParseOptions = {}): ParseResult {
  const plan = emptyPlan(name, "pasted");
  const skipped: string[] = [];
  // Extracted file text joins slots with semicolons on one line; split them back out.
  const normalized = raw.replace(/;\s*(?=(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Breakfast|Lunch|Snack|Snacks|Dinner)\b)/gi, "\n");
  const lines = normalized.split(/\r?\n/);
  /** The document's opening heading is the plan's title, not a line that failed to place. */
  const title = clean(lines.find((l) => l.trim()) ?? "");
  const seq = { n: 0 };
  let dayIdx: number | null = null;
  let heldSlot: Slot | null = null; // "Breakfast:" on its own line, bullets follow
  let inWorkout = false;
  /** True once a workout block heading is seen, so day headings inside it are workout days. */
  let workoutSection = false;
  let sawDay = false;
  /** The last line was a "Daily total" heading, so a macro line under it belongs to the whole day. */
  let pendingTotal = false;
  const days: Bucket[] = WEEKDAYS.map(bucket);
  // Content before any day heading is a candidate "daily template".
  const loose = bucket();
  const target = () => (dayIdx === null ? loose : days[dayIdx]);

  /** The plan's stated figure for a day, kept to cross-check the on-device estimate. */
  const captureTotals = (text: string) => {
    const { text: withoutKcal, kcal } = kcalIn(text);
    const { protein, carbs, fat } = nutritionIn(withoutKcal);
    const stated = { ...plan.stated };
    if (kcal !== undefined) stated.kcal = kcal;
    if (protein !== undefined) stated.protein = protein;
    if (carbs !== undefined) stated.carbs = carbs;
    if (fat !== undefined) stated.fat = fat;
    plan.stated = stated;
  };

  /**
   * One food line under a slot. Items join the slot's meal instead of stacking rows. A numbers-only
   * line ("~480 kcal", "P 21 g, C 55 g, F 18 g") is the meal's stated total, never a food.
   */
  const addLine = (slot: Slot, line: string, annotation = false) => {
    const { text: withoutKcal, kcal, estimated: kcalEstimated } = kcalIn(line);
    const { text, protein, carbs, fat, nutritionEstimated } = nutritionIn(withoutKcal);
    const hasNumbers =
      kcal !== undefined || protein !== undefined || carbs !== undefined || fat !== undefined;
    // After the annotations are gone there must still be a word in it, or it is not a food.
    const food = !annotation && /[\p{L}\p{N}]/u.test(text);

    const b = target();
    let open = b.bySlot.get(slot);
    if (!open) {
      open = { meal: { id: newId(), slot, text: "" }, sealed: false };
      b.bySlot.set(slot, open);
      b.meals.push(open.meal);
    }
    const meal = open.meal;
    if (food) meal.text = meal.text ? `${meal.text}, ${text}` : text;
    if (!hasNumbers) return;

    // A chat plan's numbers are the model's estimate however plainly they are written.
    if (kcalEstimated || nutritionEstimated || opts.estimated) meal.nutritionEstimated = true;
    if (food) {
      // Numbers written on the food line itself ("Poha with peanuts (350 kcal)") add up across the
      // items; a stated total that arrives on its own line overrides them.
      if (open.sealed) return;
      if (kcal !== undefined) meal.kcal = (meal.kcal ?? 0) + kcal;
      if (protein !== undefined) meal.protein = (meal.protein ?? 0) + protein;
      if (carbs !== undefined) meal.carbs = (meal.carbs ?? 0) + carbs;
      if (fat !== undefined) meal.fat = (meal.fat ?? 0) + fat;
      return;
    }
    if (kcal !== undefined) meal.kcal = kcal;
    if (protein !== undefined) meal.protein = protein;
    if (carbs !== undefined) meal.carbs = carbs;
    if (fat !== undefined) meal.fat = fat;
    open.sealed = true;
  };

  for (const original of lines) {
    if (!original.trim() || /^[\s|:-]+$/.test(original)) continue;
    // Markdown table row: | Breakfast | Oats | 350 |
    let line = original;
    if (/^\s*\|/.test(line)) {
      const cells = line.split("|").map((c) => clean(c)).filter(Boolean);
      // "| Meal | Food | kcal |" is the table's header, not a meal called "Meal".
      if (/^(meal|food|foods|day|slot|item|items|kcal|calories)$/i.test(cells[0] ?? "")) continue;
      if (cells.length >= 3 && /^\d{2,4}$/.test(cells[cells.length - 1])) cells[cells.length - 1] += " kcal";
      if (cells.length >= 2) line = `${cells[0]}: ${cells.slice(1).join(", ")}`;
    }
    line = clean(line);
    if (!line) continue;
    const afterTotal = pendingTotal;
    pendingTotal = false;

    const day = dayOf(line, seq);
    if (day) {
      sawDay = true;
      dayIdx = day.idx;
      heldSlot = null;
      // "Monday — Upper Body" inside a workout block is a workout day, not a meal day.
      inWorkout = workoutSection;
      line = day.rest ? clean(day.rest) : "";
      if (!line) continue;
      if (workoutSection) {
        target().workout.push(line);
        continue;
      }
    }

    // Summary headings and macro annotations close the current slot without adding a meal.
    if (TOTAL_RE.test(line)) {
      captureTotals(line);
      pendingTotal = true;
      heldSlot = null;
      inWorkout = false;
      continue;
    }
    if (MACRO_RE.test(line)) {
      // "Protein: ~20-22 g" beside the foods is part of that meal's numbers, not a line of its own.
      if (heldSlot) addLine(heldSlot, line, true);
      // Under a "Daily total" heading it is the plan's own figure for the whole day.
      else if (afterTotal) captureTotals(line);
      continue;
    }

    // Split "Label: body" / "Label – body" / "Label - body". The spaced forms are deliberate:
    // a bare hyphen inside a word ("Mid-morning", "Pre-workout") is not a separator.
    const m = line.match(/^([A-Za-z][A-Za-z \-/]{1,28}?)\s*(?:\([^)]*\))?\s*(?:[:–—]\s*|\s+[-–—]\s+)(.*)$/);
    const label = (m ? m[1] : line).trim();
    const body = m ? m[2].trim() : "";

    if (REST_RE.test(label) && !body) {
      inWorkout = false;
      heldSlot = null;
      continue;
    }
    if (WORKOUT_RE.test(label)) {
      const opensSection = !workoutSection;
      inWorkout = true;
      workoutSection = true;
      heldSlot = null;
      // "Home Exercise — 3 Days/Week" is a note about the schedule, not a session for whichever
      // day happened to come last: a plain "Workout: Upper body 45 min" still belongs to its day.
      const schedule = opensSection && /^\d+\s*days?\b|\bper week\b|\/\s*week/i.test(body);
      if (body && !schedule) target().workout.push(body);
      else if (!m) target().workout.push(line);
      continue;
    }
    const slotHit = SLOT_WORDS.find(([re]) => re.test(label));
    if (slotHit && (m || label.split(" ").length <= 3)) {
      inWorkout = false;
      workoutSection = false;
      // The slot stays open either way: bullets under an inline "Lunch: dal, rice" are its items.
      heldSlot = slotHit[1];
      if (body) addLine(slotHit[1], body);
      continue;
    }
    if (inWorkout) {
      target().workout.push(line);
      continue;
    }
    // "Junk: (:, , , )" is a label with nothing after it: not a food, not worth a row.
    if (m && !/[\p{L}\p{N}]/u.test(body)) continue;
    if (heldSlot) {
      addLine(heldSlot, line);
      continue;
    }
    if (line.length > 3 && line !== title) skipped.push(original.trim());
  }

  // Work out totals on-device from the food table, not the text. Chat plans always go through it
  // because model figures vary between runs; a plan with no calories does too, so meals still
  // read as "about 600 kcal".
  const everyMeal = [...loose.meals, ...days.flatMap((d) => d.meals)];
  const compute = !!opts.estimated || !everyMeal.some((m) => m.kcal !== undefined);
  const priced = new WeakMap<PlanMeal, PlanMeal>();
  const finalize = (m: PlanMeal): PlanMeal => {
    let base = m;
    if (compute) {
      const cached = priced.get(m);
      if (cached) base = cached;
      else {
        const stated: NonNullable<PlanMeal["stated"]> = {
          ...(m.kcal !== undefined ? { kcal: m.kcal } : {}),
          ...(m.protein !== undefined ? { protein: m.protein } : {}),
          ...(m.carbs !== undefined ? { carbs: m.carbs } : {}),
          ...(m.fat !== undefined ? { fat: m.fat } : {}),
        };
        const hasStated = Object.keys(stated).length > 0;
        const estimate = estimateMeal(m.text);
        const unpriced = unpricedItems(m.text).length;
        base = estimate
          ? {
              ...m,
              kcal: estimate.kcal,
              protein: Math.round(estimate.protein),
              carbs: Math.round(estimate.carbs),
              fat: Math.round(estimate.fat),
              nutritionEstimated: true,
              nutritionKcalMin: estimate.kcalMin,
              nutritionKcalMax: estimate.kcalMax,
              nutritionConfidence: estimate.confidence,
              ...(hasStated ? { stated } : {}),
              ...(unpriced ? { unpricedItems: unpriced } : {}),
            }
          : { ...m, ...(hasStated ? { stated } : {}), ...(unpriced ? { unpricedItems: unpriced } : {}) };
        priced.set(m, base);
      }
    }
    // Whoever wrote the numbers, they are the ones to check against each other.
    return disagrees(base.stated ?? base) ? { ...base, nutritionMismatch: true } : base;
  };

  const finish = (b: Bucket): PlanDay => ({
    meals: b.meals.filter((m) => m.text).map(finalize),
    ...(b.workout.length ? { workout: buildWorkout(b.workout) } : {}),
  });

  const usedLoose = !sawDay
    ? loose.meals.length > 0 || loose.workout.length > 0
    : loose.meals.length > 0;
  let week: PlanDay[];
  if (!sawDay) {
    // No day headings: the text describes one day, which stands for all of them.
    week = usedLoose ? WEEKDAYS.map(() => finish(loose)) : days.map(finish);
  } else if (loose.meals.length) {
    // A daily meal template combined with per-weekday workouts: "eat this every day, train on
    // Mon/Wed/Fri". The day headings own the workouts; the loose meals are the shared baseline.
    week = days.map((d) => finish({ ...d, meals: d.meals.length ? d.meals : loose.meals }));
  } else {
    week = days.map(finish);
  }

  /** A day's content, ignoring ids: the same words seven times over are one day. */
  const content = (d: PlanDay) =>
    JSON.stringify([
      d.meals.map((m) => [m.slot, m.text, m.kcal ?? null, m.protein ?? null, m.carbs ?? null, m.fat ?? null, !!m.nutritionEstimated]),
      d.workout ? [d.workout.title, d.workout.details ?? ""] : null,
    ]);
  const repeats = week.every(
    (d) => (d.meals.length > 0 || !!d.workout) && content(d) === content(week[0]),
  );
  // A week that repeats itself is stored once. Per-weekday workouts keep the days apart, so a
  // plan that trains Mon/Wed/Fri stays seven days even though the meals are the same each day.
  plan.days = repeats ? [week[0]] : week;
  plan.dailyTemplate = repeats;
  return { plan, skipped, dailyTemplate: usedLoose || repeats };
}

export interface PlanStats {
  /** Days with something planned. A day that stands for the whole week counts once. */
  days: number;
  /** Meals those days hold. A repeating day is not counted seven times. */
  meals: number;
  /** Meals in the average day, for "4 meals a day, same every day". */
  mealsPerDay: number;
  /** Sessions a week once applied (a repeating day lands on every day). */
  workouts: number;
  /** Weekday initials with a session, in week order — "Mon, Wed, Fri". */
  workoutDays: string[];
  /** True when one day stands for the whole week. */
  template: boolean;
  /** Days the plan fills when applied. */
  weekDays: number;
  /** Meals written when applied: a repeating day lands on all seven. */
  appliedMeals: number;
  /**
   * Average over days that state the nutrient, so a half-annotated plan is not read as half-fed;
   * null when never stated.
   */
  avgKcal: number | null;
  /** The low and high ends of the estimate band, averaged the same way. */
  avgKcalMin: number | null;
  avgKcalMax: number | null;
  avgProtein: number | null;
  avgCarbs: number | null;
  avgFat: number | null;
  /** Meals whose numbers came from the model or a range, not from the user. */
  estimatedMeals: number;
  /** Meals with no kilocalories and no macros at all, counted once per distinct day. */
  mealsMissingNumbers: number;
  /** Meals whose stated kcal and macros disagree by more than 15%. */
  mismatchedMeals: number;
  /** The plan's own calorie figure for a day: its stated daily total, else the sum of its meals. */
  statedKcal: number | null;
  /** The plan's own protein figure: its stated daily total, else the sum of its per-meal notes. */
  statedProtein: number | null;
  /** True when the device's estimate is more than 15% away from the plan's own calorie figure. */
  kcalMismatch: boolean;
  /** True when the device's estimate is more than 15% away from the plan's own protein figure. */
  proteinMismatch: boolean;
  /** Food items no food-table entry matched, counted once per distinct day: the total is low. */
  unpricedItems: number;
}

/** A meal's content, ignoring its id and estimate flag: what makes two days the same day. */
const mealContent = (m: PlanMeal) =>
  JSON.stringify([m.slot, m.text, m.kcal ?? null, m.protein ?? null, m.carbs ?? null, m.fat ?? null]);

export function planStats(plan: Plan): PlanStats {
  const template = !!plan.dailyTemplate;
  const all = plan.days.flatMap((d) => d.meals);
  const avg = (pick: (m: PlanMeal) => number | undefined) => {
    const perDay = plan.days
      .filter((d) => d.meals.some((m) => pick(m) !== undefined))
      .map((d) => d.meals.reduce((s, m) => s + (pick(m) ?? 0), 0));
    return perDay.length ? Math.round(perDay.reduce((s, v) => s + v, 0) / perDay.length) : null;
  };
  const days = plan.days.filter((d) => d.meals.length || d.workout).length;
  const workouts = template
    ? plan.days[0]?.workout
      ? 7
      : 0
    : plan.days.filter((d) => d.workout).length;
  const workoutDays = template
    ? plan.days[0]?.workout
      ? WEEKDAYS.map((w) => w.slice(0, 3))
      : []
    : plan.days.flatMap((d, i) => (d.workout ? [WEEKDAYS[i].slice(0, 3)] : []));
  // Count missing / estimated meals once per distinct day, so "2 meals have no calories" never
  // becomes "14" just because the same day repeats seven times.
  const variants = new Map<string, PlanMeal[]>();
  for (const d of plan.days) {
    if (d.meals.length) variants.set(d.meals.map(mealContent).join("|"), d.meals);
  }
  const counted = [...variants.values()].flat();
  const avgKcal = avg((m) => m.kcal);
  const avgProtein = avg((m) => m.protein);
  // The plan's own figures for a day: its "daily total" line when it has one, else what its meals
  // each claim added up.
  const statedKcalSum = counted.reduce((sum, m) => sum + (m.stated?.kcal ?? 0), 0);
  const statedProteinSum = counted.reduce((sum, m) => sum + (m.stated?.protein ?? 0), 0);
  const statedKcal = plan.stated?.kcal ?? (statedKcalSum > 0 ? statedKcalSum : null);
  const statedProtein = plan.stated?.protein ?? (statedProteinSum > 0 ? statedProteinSum : null);
  // Only where the app priced the meals itself are there two sets of numbers to hold against
  // each other: a pasted plan's own figures would just be compared with themselves.
  const priced = counted.some((m) => m.nutritionEstimated);
  const disagreesWith = (ours: number | null, stated: number | null) =>
    priced && ours !== null && stated !== null && Math.abs(ours - stated) > stated * 0.15;
  return {
    days,
    meals: all.length,
    mealsPerDay: days ? Math.round(all.length / days) : 0,
    workouts,
    workoutDays,
    template,
    weekDays: template ? 7 : days,
    appliedMeals: template ? all.length * 7 : all.length,
    avgKcal,
    avgKcalMin: avg((m) => m.nutritionKcalMin),
    avgKcalMax: avg((m) => m.nutritionKcalMax),
    avgProtein,
    avgCarbs: avg((m) => m.carbs),
    avgFat: avg((m) => m.fat),
    estimatedMeals: counted.filter((m) => m.nutritionEstimated).length,
    mealsMissingNumbers: counted.filter(
      (m) => m.kcal === undefined && m.protein === undefined && m.carbs === undefined && m.fat === undefined,
    ).length,
    mismatchedMeals: counted.filter((m) => m.nutritionMismatch).length,
    statedKcal,
    statedProtein,
    kcalMismatch: disagreesWith(avgKcal, statedKcal),
    proteinMismatch: disagreesWith(avgProtein, statedProtein),
    unpricedItems: counted.reduce((sum, m) => sum + (m.unpricedItems ?? 0), 0),
  };
}

/**
 * The "what we found" line for the Paste screen, computed with the same parser the Read button
 * runs. `found` is false when there is nothing to apply yet.
 */
export function summarizeParse(raw: string): { found: boolean; text: string } {
  const stats = planStats(parsePlanText(raw).plan);
  if (stats.meals === 0 && stats.workouts === 0) {
    return {
      found: false,
      text: "Couldn’t find any days.",
    };
  }
  const parts = [
    `${stats.weekDays} day${stats.weekDays === 1 ? "" : "s"}`,
    `${stats.appliedMeals} meal${stats.appliedMeals === 1 ? "" : "s"}`,
  ];
  if (stats.workouts > 0) parts.push(`${stats.workouts} workout${stats.workouts === 1 ? "" : "s"}`);
  return { found: true, text: `Found ${parts.join(", ")}` };
}

export type TargetFitTier = "fits" | "near" | "far";

/**
 * How a plan's calories sit against the daily target. The estimate is rough (a meal can be 30%
 * off either way), so "fits" only when the band straddles the target, "at least X over" when the
 * low end is above it, and "at most X under" when the high end is below. Nothing changes here;
 * the card offers "adjust my target" or "make the plan fit".
 *
 * `planKcal` is the band midpoint, `band` its low and high ends; without `band`, midpoint-only
 * behaviour is kept.
 */
export function targetFit(
  planKcal: number,
  target: number,
  band?: { low: number; high: number },
): { tier: TargetFitTier; message: string } {
  const off = planKcal - target;
  const rounded = Math.abs(Math.round(off / 10) * 10);
  // Even the lowest estimate is above target: the plan is definitely over.
  if (band && band.low > target) {
    const minOver = Math.round((band.low - target) / 10) * 10;
    return {
      tier: "near",
      message: `This plan is at least ${minOver.toLocaleString()} kcal above your ${target.toLocaleString()} target (est. range ${band.low.toLocaleString()}–${band.high.toLocaleString()} kcal).`,
    };
  }
  // Even the highest estimate is below target: the plan is definitely under.
  if (band && band.high < target) {
    const maxUnder = Math.round((target - band.high) / 10) * 10;
    return {
      tier: "near",
      message: `This plan is at most ${maxUnder.toLocaleString()} kcal below your ${target.toLocaleString()} target (est. range ${band.low.toLocaleString()}–${band.high.toLocaleString()} kcal).`,
    };
  }
  // The band straddles the target: the plan could land on either side — say so plainly.
  if (band && band.low <= target && target <= band.high) {
    return {
      tier: "fits",
      message: `This plan lands around your ${target.toLocaleString()} target (est. range ${band.low.toLocaleString()}–${band.high.toLocaleString()} kcal).`,
    };
  }
  // No band (or a degenerate one): fall back to the midpoint-only behaviour.
  const share = Math.abs(off) / Math.max(target, 1);
  if (share <= 0.1) return { tier: "fits", message: `This plan fits your ${target.toLocaleString()} target.` };
  if (share <= 0.25)
    return {
      tier: "near",
      message: `This plan is about ${rounded.toLocaleString()} kcal ${off > 0 ? "above" : "below"} your ${target.toLocaleString()} target.`,
    };
  return {
    tier: "far",
    message:
      `This plan is far from your target. Either the plan is much ${off > 0 ? "bigger" : "smaller"} than you need, ` +
      "or our estimate is wrong. Check the meals, or change your target.",
  };
}
