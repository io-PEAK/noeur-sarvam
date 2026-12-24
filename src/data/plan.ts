import { SLOTS } from "@/data/slots";
import { exerciseProgress, workoutItems, type WorkoutItem } from "@/lib/workout-items";
import { tidy } from "@/lib/plan-text";

/** Monday-first, matching the Plans screen. */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export interface PlanMeal {
  id: string;
  slot: (typeof SLOTS)[number];
  /** What to eat, in the user's words. */
  text: string;
  /** Optional, only when the plan states it or the user fills it in. */
  kcal?: number;
  /** The user's own figure for this meal, overriding the estimate when set. */
  userKcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  /** Nutrition inferred from the meal description rather than supplied by the user. */
  nutritionEstimated?: boolean;
  /** Stated kcal and macros disagree by more than 15%: one of the two numbers was invented. */
  nutritionMismatch?: boolean;
  nutritionKcalMin?: number;
  nutritionKcalMax?: number;
  nutritionConfidence?: "high" | "medium" | "low";
  /** Numbers as the plan text wrote them when the app substituted its own estimate, kept for
   *  comparison. */
  stated?: { kcal?: number; protein?: number; carbs?: number; fat?: number };
  /** Items of this meal that no food-table entry matched, so the estimate is on the low side. */
  unpricedItems?: number;
}

export interface PlanExercise {
  /** Generated once at parse time and stored, so a tick survives an edit or a reorder. */
  id: string;
  text: string;
  group?: string;
}

export interface PlanWorkout {
  title: string;
  /** Minutes, when the plan states one ("Upper body 45 min"). */
  duration?: number;
  /** Legacy free-text form, kept so older stored plans still read. Superseded by `exercises`. */
  details?: string;
  /** The session's exercises with stable ids. The source of truth for editing and ticking. */
  exercises?: PlanExercise[];
}

export interface PlanDay {
  meals: PlanMeal[];
  workout?: PlanWorkout;
}

export interface Plan {
  id: string;
  name: string;
  createdAt: number;
  source: "manual" | "pasted";
  /** One entry, or seven (Monday first) when the week differs day by day. */
  days: PlanDay[];
  /** True when `days` holds a single day that applies to every day of the week. */
  dailyTemplate?: boolean;
  /**
   * Figures the plan text states for a day ("Daily total: ~2,400 kcal, P 120 g"), kept so the
   * device estimate can be checked against them.
   */
  stated?: { kcal?: number; protein?: number; carbs?: number; fat?: number };
  /**
   * Weekly templates keyed by their first date, oldest first. Edits that start next week are
   * written here so past weeks keep the meals they had. Absent on plans never edited by this build.
   */
  versions?: PlanVersion[];
}

/** A weekly template and the first local date it governs. */
export interface PlanVersion {
  /** Local YYYY-MM-DD. */
  from: string;
  days: PlanDay[];
  dailyTemplate?: boolean;
}

/** One weekday replaced in the template that is in force on a date. */
export interface PlanDayChange {
  /** Monday = 0. */
  index: number;
  day: PlanDay;
}

/** Older than any diary date, so the original week answers for everything before the first edit. */
const VERSION_FLOOR = "0001-01-01";

/** The day that applies on a weekday index; a repeating plan stores its one day once. */
export function planDayFor(plan: Plan | null | undefined, dayIndex: number): PlanDay | undefined {
  if (!plan) return undefined;
  return plan.dailyTemplate ? plan.days[0] : plan.days[dayIndex];
}

/** The weekly template in force on a local date. */
export function planVersionOn(plan: Plan | null | undefined, dateKey: string): PlanVersion | undefined {
  if (!plan) return undefined;
  if (!plan.versions?.length) {
    return { from: VERSION_FLOOR, days: plan.days, dailyTemplate: plan.dailyTemplate };
  }
  let chosen = plan.versions[0];
  for (const version of plan.versions) {
    if (version.from <= dateKey) chosen = version;
  }
  return chosen;
}

/** The day that applies on a local date, following any versioned plan edits. */
export function planDayOn(plan: Plan | null | undefined, dateKey: string): PlanDay | undefined {
  const version = planVersionOn(plan, dateKey);
  if (!version) return undefined;
  return version.dailyTemplate ? version.days[0] : version.days[weekdayIndex(dateKey)];
}

/** Keep the last half-year of edits; the oldest kept version answers for everything before it. */
function pruneVersions(versions: PlanVersion[]): PlanVersion[] {
  if (versions.length <= 26) return versions;
  const kept = versions.slice(versions.length - 26);
  kept[0] = { ...kept[0], from: VERSION_FLOOR };
  return kept;
}

/**
 * Write changes to the weekly template starting on `from` (a Monday), leaving other versions
 * alone. Only named weekdays move, so scheduling next week does not drag the rest of it along.
 */
export function planWithDays(plan: Plan, changes: PlanDayChange[], from: string): Plan {
  const versions = (plan.versions?.length
    ? plan.versions
    : [{ from: VERSION_FLOOR, days: plan.days, dailyTemplate: plan.dailyTemplate }]
  ).map((version) => ({ ...version }));
  const current =
    [...versions].reverse().find((version) => version.from <= from) ?? versions[0];
  const days = current.days.map((day, index) => {
    const change = changes.find((c) => c.index === index);
    return change ? change.day : day;
  });
  const at = versions.findIndex((version) => version.from === from);
  if (at >= 0) {
    versions[at] = { ...versions[at], days, dailyTemplate: plan.dailyTemplate };
  } else {
    versions.push({ from, days, dailyTemplate: plan.dailyTemplate });
    versions.sort((a, b) => (a.from < b.from ? -1 : 1));
  }
  const latest = versions[versions.length - 1];
  return {
    ...plan,
    days: latest.days,
    dailyTemplate: latest.dailyTemplate,
    versions: pruneVersions(versions),
  };
}

/** What was ticked, per local date (YYYY-MM-DD). */
export interface DayTicks {
  meals: string[];
  /** Ids of the day's ticked meal items (see lib/meal-items). A meal ticked whole by an older
   *  build keeps its meal id and none of these — the whole plate reads as eaten. */
  mealItems?: string[];
  /** Ids of the day's ticked exercises (see lib/workout-items). Ids the plan no longer holds are ignored. */
  exercises: string[];
  /** True once a completed workout's card has been cleared away for the day. */
  workoutCleared?: boolean;
  /**
   * The day's front card was swiped to the workout. It stays until the session finishes, is
   * swiped back, or a meal is logged/unlogged. Only the pin's presence is read.
   */
  workoutFront?: { mealId: string | null; due: boolean };
}
export type TicksByDate = Record<string, DayTicks>;

/** The shape older builds wrote: one workout tick for the day, and no per-exercise ids. */
export interface StoredDayTicks {
  meals?: string[];
  mealItems?: string[];
  workout?: boolean;
  exercises?: string[];
  workoutCleared?: boolean;
  workoutFront?: { mealId?: string | null; due?: boolean };
}

/** The day's exercises, in order, each with its own stable id. */
export function dayWorkoutItems(day: PlanDay | undefined, dayIndex: number): WorkoutItem[] {
  return workoutItems(day?.workout, dayIndex);
}

/**
 * Read ticks written by an older build. The old single workout tick meant "session done", so
 * every exercise counts as done. Dates outside the plan keep what they had; history is not
 * rewritten by a shape change.
 */
export function migrateTicks(
  stored: Record<string, StoredDayTicks> | null | undefined,
  plan: Plan | null,
): TicksByDate {
  const out: TicksByDate = {};
  for (const [dateKey, raw] of Object.entries(stored ?? {})) {
    if (!raw || typeof raw !== "object") continue;
    const meals = (Array.isArray(raw.meals) ? raw.meals : []).filter((id): id is string => typeof id === "string");
    const mealItems = (Array.isArray(raw.mealItems) ? raw.mealItems : []).filter(
      (id): id is string => typeof id === "string",
    );
    let exercises = (Array.isArray(raw.exercises) ? raw.exercises : []).filter(
      (id): id is string => typeof id === "string",
    );
    if (raw.workout === true && !Array.isArray(raw.exercises) && plan) {
      const index = weekdayIndex(dateKey);
      const ids = dayWorkoutItems(planDayOn(plan, dateKey), index).map((i) => i.id);
      exercises = [...new Set([...exercises, ...ids])];
    }
    const workoutCleared = raw.workoutCleared === true;
    const front = raw.workoutFront;
    const workoutFront =
      front && typeof front === "object"
        ? { mealId: typeof front.mealId === "string" ? front.mealId : null, due: front.due === true }
        : undefined;
    if (meals.length || mealItems.length || exercises.length || workoutCleared || workoutFront) {
      out[dateKey] = {
        meals,
        exercises,
        ...(mealItems.length ? { mealItems } : {}),
        ...(workoutCleared ? { workoutCleared: true } : {}),
        ...(workoutFront ? { workoutFront } : {}),
      };
    }
  }
  return out;
}

const sum = (a: number | undefined, b: number | undefined) =>
  a === undefined ? b : b === undefined ? a : a + b;

/** One meal that holds every row an older parser listed under its slot. */
function coalesceSlot(meals: PlanMeal[]): PlanMeal {
  const first = meals[0];
  const merged: PlanMeal = {
    ...first,
    text: meals
      .map((m) => m.text.trim())
      .filter(Boolean)
      .join(", "),
  };
  for (const m of meals.slice(1)) {
    merged.kcal = sum(merged.kcal, m.kcal);
    merged.protein = sum(merged.protein, m.protein);
    merged.carbs = sum(merged.carbs, m.carbs);
    merged.fat = sum(merged.fat, m.fat);
    merged.unpricedItems = sum(merged.unpricedItems, m.unpricedItems);
    merged.nutritionEstimated = merged.nutritionEstimated || m.nutritionEstimated;
    merged.nutritionMismatch = merged.nutritionMismatch || m.nutritionMismatch;
    if (m.nutritionKcalMin !== undefined) {
      merged.nutritionKcalMin = Math.min(merged.nutritionKcalMin ?? m.nutritionKcalMin, m.nutritionKcalMin);
    }
    if (m.nutritionKcalMax !== undefined) {
      merged.nutritionKcalMax = Math.max(merged.nutritionKcalMax ?? m.nutritionKcalMax, m.nutritionKcalMax);
    }
    if (m.stated) {
      merged.stated = {
        kcal: sum(merged.stated?.kcal, m.stated.kcal),
        protein: sum(merged.stated?.protein, m.stated.protein),
        carbs: sum(merged.stated?.carbs, m.stated.carbs),
        fat: sum(merged.stated?.fat, m.stated.fat),
      };
    }
  }
  return merged;
}

/**
 * Repair a stored plan as it is read: fold bullets an older build parsed as one meal each back
 * into their slots, and drop empty annotations from meal names. Both repairs are idempotent and
 * skipped when there is nothing to do.
 */
export function repairPlan(plan: Plan): Plan {
  let changed = false;
  const days = plan.days.map((day) => {
    const folded = day.meals.length > SLOTS.length ? foldBySlot(day.meals) : day.meals;
    const tidied: PlanMeal[] = folded.map((meal) => {
      const text = tidy(meal.text);
      return text === meal.text ? meal : { ...meal, text };
    });
    const untouched = folded === day.meals && tidied.every((m, i) => m === folded[i]);
    if (untouched) return day;
    changed = true;
    return { ...day, meals: tidied };
  });
  return changed ? { ...plan, days } : plan;
}

/** One meal per slot, in the order the slots first appeared, with the rows' numbers summed. */
function foldBySlot(meals: PlanMeal[]): PlanMeal[] {
  const order: string[] = [];
  const bySlot = new Map<string, PlanMeal[]>();
  for (const meal of meals) {
    const group = bySlot.get(meal.slot);
    if (group) group.push(meal);
    else {
      bySlot.set(meal.slot, [meal]);
      order.push(meal.slot);
    }
  }
  return order.map((slot) => coalesceSlot(bySlot.get(slot) as PlanMeal[]));
}

export const emptyPlan = (name: string, source: Plan["source"] = "manual"): Plan => ({
  id: `plan-${Date.now().toString(36)}`,
  name,
  createdAt: Date.now(),
  source,
  days: WEEKDAYS.map(() => ({ meals: [] })),
});

export const newId = () => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** Monday = 0 … Sunday = 6, from a local YYYY-MM-DD key. */
export function weekdayIndex(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
}

export interface DayAdherence {
  planned: number;
  done: number;
  workoutPlanned: boolean;
  workoutDone: boolean;
  /** 0–1, or null when nothing was planned that day. Meals and workout count equally per item. */
  ratio: number | null;
}

export function adherenceFor(plan: Plan | null, dateKey: string, ticks: TicksByDate): DayAdherence {
  const index = weekdayIndex(dateKey);
  const day = planDayOn(plan, dateKey);
  const t = ticks[dateKey];
  if (!day) return { planned: 0, done: 0, workoutPlanned: false, workoutDone: false, ratio: null };
  const mealIds = new Set(day.meals.map((m) => m.id));
  const doneMeals = (t?.meals ?? []).filter((id) => mealIds.has(id)).length;
  const items = dayWorkoutItems(day, index);
  const progress = exerciseProgress(items, t?.exercises ?? []);
  const workoutPlanned = items.length > 0;
  const workoutDone = progress.complete;
  const total = day.meals.length + (workoutPlanned ? 1 : 0);
  const done = doneMeals + (workoutDone ? 1 : 0);
  return {
    planned: day.meals.length,
    done: doneMeals,
    workoutPlanned,
    workoutDone,
    ratio: total === 0 ? null : done / total,
  };
}

/** Average over days that had something planned; empty days don't count against you. */
export function weekAdherence(plan: Plan | null, dateKeys: string[], ticks: TicksByDate): number | null {
  const vals = dateKeys.map((k) => adherenceFor(plan, k, ticks).ratio).filter((v): v is number => v !== null);
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}
