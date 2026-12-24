import type { IndianFood } from "@/data/indian-foods";

/**
 * What a food search can be narrowed by, and what the data can answer.
 *
 * Every filter is a fact about the databank's rows: serving unit, serving weight, macros. Nothing
 * is estimated or filtered on a missing field; there is no added-oil column, so fat per serving is
 * the closest honest answer and the portion sheet prices added oil.
 */

/**
 * The diets a filter can offer. "Veg" is the Indian sense: no meat and no egg. There is no "vegan"
 * because the databank has no ingredient list, so "Dal makhani" (ghee) and "Chana dal" look alike.
 */
export type Diet = "all" | "veg" | "noMeat";

/** How heavy one serving is. */
export type WeightBand = "all" | "light" | "regular" | "heavy";

/** How the list is ordered. */
export type SortKey = "relevance" | "protein" | "kcal" | "fibre";

export interface FoodFilters {
  diet: Diet;
  /** How much food one serving holds. */
  weight: WeightBand;
  /** Per serving, in kcal. */
  maxKcal: number | null;
  /** Per serving, in grams. */
  minProtein: number | null;
  maxCarbs: number | null;
  maxFat: number | null;
  minFibre: number | null;
  sort: SortKey;
}

export const DEFAULT_FILTERS: FoodFilters = {
  diet: "all",
  weight: "all",
  maxKcal: null,
  minProtein: null,
  maxCarbs: null,
  maxFat: null,
  minFibre: null,
  sort: "relevance",
};

/** One serving of a dish — the way a person thinks about food, not per abstract 100 g. */
export interface Serving {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre: number;
  grams: number;
}

export function servingOf(food: IndianFood): Serving {
  const f = food.unitGrams / 100;
  return {
    kcal: food.kcal100 * f,
    protein: food.protein100 * f,
    carbs: food.carbs100 * f,
    fat: food.fat100 * f,
    fibre: food.fibre100 * f,
    grams: food.unitGrams,
  };
}

/**
 * What a dish is, read from its own name — the databank has no diet column, and the names are
 * the honest place to look: "Butter chicken" is not a vegetable, "Chana dal" is.
 */
export type DietClass = "meat" | "egg" | "veg" | "vegan";

const MEAT_WORDS =
  /\b(chicken|mutton|fish|prawn|shrimp|beef|pork|bacon|ham|keema|meat|salami|sausage|lobster|duck|squid|tuna|catfish|rohu|pomfret|surmai|carp|sole|prawns)\b/i;
const EGG_WORDS = /\b(egg|eggs|anda|omelette|omelet|egg white|egg yolk)\b/i;
const DAIRY_WORDS =
  /\b(paneer|butter|ghee|cheese|curd|dahi|yogurt|yoghurt|milk|cream|khoya|lassi|raita|ice cream|malai)\b/i;

export function dietOf(name: string): DietClass {
  if (MEAT_WORDS.test(name)) return "meat";
  if (EGG_WORDS.test(name)) return "egg";
  if (DAIRY_WORDS.test(name)) return "veg";
  return "vegan";
}

const WEIGHT_LIMITS: Record<Exclude<WeightBand, "all">, { max: number; min: number }> = {
  light: { min: 0, max: 100 },
  regular: { min: 100, max: 250 },
  heavy: { min: 250, max: Infinity },
};

export function weightBandOf(grams: number): Exclude<WeightBand, "all"> {
  if (grams < 100) return "light";
  if (grams <= 250) return "regular";
  return "heavy";
}

/** The filters that are on, for the badge on the filter button. */
export function activeFilterCount(f: FoodFilters): number {
  let n = 0;
  if (f.diet !== "all") n += 1;
  if (f.weight !== "all") n += 1;
  if (f.maxKcal !== null) n += 1;
  if (f.minProtein !== null) n += 1;
  if (f.maxCarbs !== null) n += 1;
  if (f.maxFat !== null) n += 1;
  if (f.minFibre !== null) n += 1;
  return n;
}

/** The rows that pass every filter, in the chosen order. */
export function applyFilters(foods: IndianFood[], f: FoodFilters): IndianFood[] {
  const out = foods.filter((food) => {
    if (f.weight !== "all") {
      const limit = WEIGHT_LIMITS[f.weight];
      if (food.unitGrams < limit.min || food.unitGrams >= limit.max) return false;
    }
    const s = servingOf(food);
    if (f.maxKcal !== null && s.kcal > f.maxKcal) return false;
    if (f.minProtein !== null && s.protein < f.minProtein) return false;
    if (f.maxCarbs !== null && s.carbs > f.maxCarbs) return false;
    if (f.maxFat !== null && s.fat > f.maxFat) return false;
    if (f.minFibre !== null && s.fibre < f.minFibre) return false;
    if (f.diet !== "all") {
      const d = dietOf(food.name);
      if (f.diet === "veg" && d !== "veg" && d !== "vegan") return false;
      if (f.diet === "noMeat" && d === "meat") return false;
    }
    return true;
  });
  if (f.sort === "protein") out.sort((a, b) => servingOf(b).protein - servingOf(a).protein);
  else if (f.sort === "kcal") out.sort((a, b) => servingOf(a).kcal - servingOf(b).kcal);
  else if (f.sort === "fibre") out.sort((a, b) => servingOf(b).fibre - servingOf(a).fibre);
  return out;
}

/** The serving units in play, busiest first — the plate sizes worth offering. */
export function unitsIn(foods: IndianFood[], limit = 8): string[] {
  const counts = new Map<string, number>();
  for (const f of foods) counts.set(f.unit, (counts.get(f.unit) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([u]) => u);
}

/** The bands the sheet offers, with the numbers the databank's own rows make sensible. */
export const KCAL_BANDS = [150, 250, 400, 600] as const;
export const PROTEIN_BANDS = [10, 20] as const;
export const CARB_BANDS = [30, 60] as const;
export const FAT_BANDS = [5, 15] as const;
export const FIBRE_BANDS = [3, 6] as const;
