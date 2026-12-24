import { newId, type PlanDay } from "@/data/plan";
import { splitFoods } from "@/lib/foods";
import type { Slot } from "@/data/slots";

/** Which week a move lands in. "this" keeps the plan as it stands; "next" starts a new one. */
export type MoveWeek = "this" | "next";

/** A food line on a day: which slot, which line, and which duplicate of that line. */
export interface FoodSpot {
  /** Monday = 0, the way a plan stores its week. */
  dayIndex: number;
  slot: Slot;
  /** 0-based index into the slot's split foods. */
  index: number;
}

/** Local YYYY-MM-DD, built from the wall clock so no timezone can shift the day. */
export function localKey(d: Date): string {
  const month = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

/** The Monday of the week holding `date`, as a local YYYY-MM-DD key. */
export function mondayOf(date: Date): string {
  const offset = date.getDay() === 0 ? -6 : 1 - date.getDay();
  return localKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset));
}

/** The Monday after `date`'s week, as a local YYYY-MM-DD key. */
export function nextMondayOf(date: Date): string {
  const offset = date.getDay() === 0 ? -6 : 1 - date.getDay();
  return localKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset + 7));
}

/**
 * Which week a move into `targetIndex` lands in. A weekday already lived this week cannot be
 * moved into, so the move belongs to the plan's next occurrence. Today still counts as this week.
 */
export function weekForDay(targetIndex: number, todayIndex: number): MoveWeek {
  return targetIndex < todayIndex ? "next" : "this";
}

/** True when the target day is still ahead, so both weeks are honest answers. */
export function asksWhichWeek(targetIndex: number, todayIndex: number): boolean {
  return targetIndex > todayIndex;
}

/** The slot's lines without one of them; an emptied plate leaves the day. */
function withoutLine(day: PlanDay, slot: Slot, index: number): PlanDay {
  const meal = day.meals.find((m) => m.slot === slot);
  if (!meal) return day;
  const foods = splitFoods(meal.text);
  if (!foods[index]) return day;
  foods.splice(index, 1);
  const text = foods.join(", ");
  const meals = day.meals
    .map((m) => (m.slot === slot ? { ...m, text } : m))
    .filter((m) => m.text.trim() || m.userKcal != null);
  return { ...day, meals };
}

/** The slot's lines with `food` added at the end, or a new plate when the slot is empty. */
function withLine(day: PlanDay, slot: Slot, food: string): PlanDay {
  const exists = day.meals.some((m) => m.slot === slot);
  const meals = exists
    ? day.meals.map((m) =>
        m.slot === slot ? { ...m, text: [...splitFoods(m.text), food].join(", ") } : m,
      )
    : [...day.meals, { id: newId(), slot, text: food }];
  return { ...day, meals };
}

/**
 * Move one planned food line to another meal, optionally another day.
 *
 * A plan line has no identity beyond its words, so the caller names it by position; the duplicate
 * the person long-pressed is the one that leaves. The target plate keeps what it held: a move
 * adds there and removes here, never replaces.
 */
export function moveFoodLine(
  days: PlanDay[],
  from: FoodSpot,
  to: { dayIndex: number; slot: Slot },
): PlanDay[] {
  if (from.dayIndex === to.dayIndex && from.slot === to.slot) return days;
  const source = days[from.dayIndex];
  if (!source) return days;
  const meal = source.meals.find((m) => m.slot === from.slot);
  const food = meal ? splitFoods(meal.text)[from.index] : undefined;
  if (!food) return days;

  const next = days.slice();
  const emptied = withoutLine(source, from.slot, from.index);
  if (from.dayIndex === to.dayIndex) {
    next[to.dayIndex] = withLine(emptied, to.slot, food);
  } else {
    next[from.dayIndex] = emptied;
    next[to.dayIndex] = withLine(days[to.dayIndex] ?? { meals: [] }, to.slot, food);
  }
  return next;
}
