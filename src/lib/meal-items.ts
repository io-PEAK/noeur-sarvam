import type { DayTicks, PlanMeal } from "@/data/plan";
import { hasContent, splitOutsideBrackets, stripLead, textHash } from "@/lib/workout-items";

/**
 * The items inside one meal's text, each with its own tick.
 *
 * A meal arrives as one line ("4 rotis, 1 serving vegetable sabzi, 1 bowl dal") and is eaten item
 * by item, so cards need a row and tick per item. Cut at list separators, never inside brackets:
 * "(1 katori)" is one portion.
 *
 * Every item's id comes from its meal, its position and a hash of its words, so a tick survives a
 * restart but not a re-worded meal: a changed item is a new item.
 */

export interface MealItem {
  id: string;
  /** The item as the plan wrote it, portions and all. */
  text: string;
}

export const mealItemId = (mealId: string, index: number, text: string) =>
  `${mealId}.${index}.${textHash(text)}`;

/** The meal an item id belongs to: everything before its first dot. Meal ids never hold dots. */
export function mealIdOfItem(itemId: string): string {
  const dot = itemId.indexOf(".");
  return dot <= 0 ? itemId : itemId.slice(0, dot);
}

/** A meal's items, in the order the plate lists them. */
export function splitMealItems(meal: PlanMeal): MealItem[] {
  const rows: MealItem[] = [];
  for (const raw of splitOutsideBrackets(meal.text)) {
    const text = stripLead(raw);
    if (!hasContent(text)) continue;
    rows.push({ id: mealItemId(meal.id, rows.length, text), text });
  }
  return rows;
}

/** Every item id a meal holds — the whole plate, by item. */
export function mealAllItemIds(meal: PlanMeal): string[] {
  return splitMealItems(meal).map((i) => i.id);
}

export interface MealItemState {
  id: string;
  text: string;
  done: boolean;
}

/**
 * The day's ticks read against one meal's rows. Newer writes cross items one by one and a complete
 * plate carries every item id; ticks from an older build are the meal id alone, so every item
 * reads done. Whether the meal is done stays the meal id's business (see adherenceFor).
 */
export function mealItemStates(meal: PlanMeal, ticks: DayTicks | undefined): MealItemState[] {
  const items = splitMealItems(meal);
  const ticked = ticks?.mealItems ?? [];
  // A whole-plate tick the items know nothing of is an older build's: hand its tick to every row.
  const legacy = (ticks?.meals.includes(meal.id) ?? false) && !items.some((i) => ticked.includes(i.id));
  return items.map((i) => ({ ...i, done: legacy || ticked.includes(i.id) }));
}
