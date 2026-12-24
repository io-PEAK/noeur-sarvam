import { SLOTS, type Slot } from "@/data/slots";
import type { PlanMeal } from "@/data/plan";

/**
 * When the day's meals usually happen, and which one the card should show.
 *
 * The four times live on the profile, so the card follows the person's own rhythm. Kept free of
 * React and native imports so the node test runner can exercise it.
 */

/** The four slots' times, as "HH:MM" on the 24-hour clock. */
export type MealTimes = Record<Slot, string>;

/** 8:00, 13:00, 17:00, 20:30 — a plain day's rhythm, replaced by the person's own in Settings. */
export const MEAL_TIMES_DEFAULT: MealTimes = {
  Breakfast: "08:00",
  Lunch: "13:00",
  Snack: "17:00",
  Dinner: "20:30",
};

/** A meal is due from an hour before its time… */
export const DUE_BEFORE = 60;
/** …to 90 minutes after it. Late dinner must not wrap past midnight. */
export const CLOSE_AFTER = 90;
export const LAST_MINUTE = 23 * 60 + 59;

/** Minutes past midnight for "HH:MM"; null when the string is not a time. */
export function minutesOfDay(value: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((value ?? "").trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function timeOfMinutes(minutes: number): string {
  const clamped = Math.max(0, Math.min(LAST_MINUTE, Math.round(minutes)));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

/** The stretch of the day a meal is due over. Null when its time cannot be read. */
export function mealWindow(value: string): { open: number; close: number } | null {
  const at = minutesOfDay(value);
  if (at === null) return null;
  return { open: Math.max(0, at - DUE_BEFORE), close: Math.min(at + CLOSE_AFTER, LAST_MINUTE) };
}

/** The full times table, with anything unreadable falling back to the default for that slot. */
export function readTimes(times?: Partial<MealTimes> | null): MealTimes {
  const out = { ...MEAL_TIMES_DEFAULT };
  for (const slot of SLOTS) {
    const value = times?.[slot];
    if (typeof value === "string" && minutesOfDay(value) !== null) out[slot] = value;
  }
  return out;
}

/** Null when all four times read and sit at least an hour apart; otherwise why they do not. */
export function mealTimesError(times: Partial<MealTimes>): string | null {
  const parsed = SLOTS.map((slot) => ({ slot, at: minutesOfDay(times[slot]) }));
  const missing = parsed.find((p) => p.at === null);
  if (missing) return `Set a time for ${missing.slot.toLowerCase()}.`;
  const sorted = [...parsed].sort((a, b) => (a.at as number) - (b.at as number));
  for (let i = 1; i < sorted.length; i++) {
    const gap = (sorted[i].at as number) - (sorted[i - 1].at as number);
    if (gap < 60) {
      return `${sorted[i - 1].slot} and ${sorted[i].slot} are less than an hour apart.`;
    }
  }
  return null;
}

/** The day's meals in the order their slots happen, whatever order they were written in. */
export function mealsInTimeOrder(meals: PlanMeal[], times: MealTimes): PlanMeal[] {
  return [...meals].sort((a, b) => {
    const at = (m: PlanMeal) => minutesOfDay(times[m.slot]) ?? 24 * 60;
    return at(a) - at(b);
  });
}

export interface DayFlow {
  /** The meal the card shows: the one due now, else the next one, else the earliest missed one. */
  meal: PlanMeal | null;
  /** True while `meal` sits inside its window — the card's live state. */
  due: boolean;
  /** True when `meal`'s window has closed unticked: the red "You missed this meal" state. */
  missed: boolean;
  /** True when every meal of the day is ticked. */
  done: boolean;
}

/**
 * Which meal the day is on, from the person's own times.
 *
 * The first unticked meal whose window has not closed is the one to show: a meal is on the card
 * from an hour before its time to 90 minutes after. Once every remaining window closes, the
 * earliest missed meal wears the red state.
 */
export function dayFlow(
  meals: PlanMeal[],
  tickedIds: readonly string[],
  minutesNow: number,
  times: MealTimes,
): DayFlow {
  const unticked = mealsInTimeOrder(meals, times).filter((m) => !tickedIds.includes(m.id));
  if (!unticked.length) return { meal: null, due: false, missed: false, done: true };
  for (const meal of unticked) {
    const window = mealWindow(times[meal.slot]);
    if (!window) continue;
    if (minutesNow < window.open) return { meal, due: false, missed: false, done: false };
    if (minutesNow <= window.close) return { meal, due: true, missed: false, done: false };
  }
  return { meal: unticked[0], due: false, missed: true, done: false };
}

export type StackSide = "meal" | "workout";

/**
 * Which card belongs in front. The meal card leads while a meal is left to log. Once every meal
 * is ticked the session takes the front, and a person's swipe keeps it there across meal windows
 * until they log or unlog a meal; the tick drops that pin (see plan-context's toggleMeal).
 */
export function frontCard(input: {
  /** Every meal of the day is ticked: nothing is left to log. */
  allMealsDone: boolean;
  /** The person swiped the workout to the front and has not logged a meal since. */
  workoutOpen: boolean;
}): StackSide {
  return input.allMealsDone || input.workoutOpen ? "workout" : "meal";
}
