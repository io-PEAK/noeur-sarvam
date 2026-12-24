import type { DayTicks, PlanMeal } from "@/data/plan";
import { estimateMeal } from "@/lib/nutrition-estimator";
import { mealItemStates } from "@/lib/meal-items";

/**
 * Totals for one day's food, used by Home and Analyze. A tick made in the app writes its own diary
 * entry, which shadows the tick and makes it skipped; a Plans-page tick has no entry and counts at
 * the meal's own numbers. A partly crossed plate counts only its crossed rows.
 */

export interface MealNumbers {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

interface DiaryEntry {
  /** The slot the entry was logged in. */
  label: string;
  title: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

const zeros = (): MealNumbers => ({ kcal: 0, protein: 0, carbs: 0, fat: 0 });

/** A plan meal's numbers: the stated values, else the estimator's, never both. */
export function planMealNumbers(meal: PlanMeal): MealNumbers {
  const stated = (meal.userKcal ?? meal.kcal) ?? 0;
  if (stated > 0) {
    return {
      kcal: stated,
      protein: meal.protein ?? 0,
      carbs: meal.carbs ?? 0,
      fat: meal.fat ?? 0,
    };
  }
  const est = estimateMeal(meal.text);
  if (!est) return zeros();
  return { kcal: est.kcal, protein: est.protein, carbs: est.carbs, fat: est.fat };
}

/** Ticked plan meals no diary entry shadows; shared by Home and Analyze. */
export function unshadowedPlanMeals(input: {
  /** Diary entries for the day, any order. */
  diary: readonly DiaryEntry[];
  /** The plan's meals for the day. */
  planMeals: readonly PlanMeal[];
  /** The day's ticked meal ids. */
  tickedIds: readonly string[];
}): PlanMeal[] {
  // A ticked meal with a diary entry of its title in its slot is shadowed; a Plans-page
  // tick has no entry and counts itself.
  const pool = new Map<string, DiaryEntry[]>();
  for (const entry of input.diary) {
    const list = pool.get(entry.title);
    if (list) list.push(entry);
    else pool.set(entry.title, [entry]);
  }
  return input.planMeals.filter(
    (meal) =>
      input.tickedIds.includes(meal.id) &&
      !pool.get(meal.text)?.some((entry) => entry.label === meal.slot),
  );
}

export function dayEaten(input: {
  /** Diary entries for the day, any order. */
  diary: readonly DiaryEntry[];
  /** The plan's meals for the day. */
  planMeals: readonly PlanMeal[];
  /** The day's ticked meal ids. */
  tickedIds: readonly string[];
  /** Ticked meal-item ids (lib/meal-items). A partly crossed plate counts its crossed rows
   *  individually, and never alongside the whole-plate path. */
  tickedItemIds?: readonly string[];
}): MealNumbers {
  const totals = zeros();
  const add = (n: Readonly<MealNumbers>) => {
    totals.kcal += n.kcal;
    totals.protein += n.protein;
    totals.carbs += n.carbs;
    totals.fat += n.fat;
  };

  // The ticks that pair with nothing count at their own numbers, the diary counts as logged.
  for (const meal of unshadowedPlanMeals(input)) add(planMealNumbers(meal));
  // Then partly eaten plates: each crossed row at its own numbers.
  if (input.tickedItemIds?.length) {
    const partial: DayTicks = { meals: [...input.tickedIds], exercises: [], mealItems: [...input.tickedItemIds] };
    for (const meal of input.planMeals) {
      if (input.tickedIds.includes(meal.id)) continue;
      for (const row of mealItemStates(meal, partial)) {
        if (!row.done) continue;
        const est = estimateMeal(row.text);
        if (est) add({ kcal: est.kcal, protein: est.protein, carbs: est.carbs, fat: est.fat });
      }
    }
  }
  for (const entry of input.diary) add(entry);
  return totals;
}
