import type { ImageSourcePropType } from "react-native";
import { SLOTS, type Slot } from "@/data/slots";
import { estimateFood } from "@/lib/nutrition-estimator";
import { parseQuery } from "@/lib/portion";
import { entryName, plateParts } from "@/lib/recent-meals";

/**
 * Per-meal nutrition for Analyze. The cards render these rows; all the grouping and maths
 * lives here so a card never divides anything itself.
 */

/** One logged food, trimmed to what a breakdown card shows. */
export interface BreakdownItem {
  id: string;
  /** The day slot this log landed in. */
  slot: Slot;
  title: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Epoch ms of the log — a slot's header time comes from its earliest item. */
  loggedAt?: number;
  /** Set once the estimator lands; the card shows "est." beside estimated numbers. */
  estimated?: boolean;
  image?: ImageSourcePropType | null;
}

/** The shape a log needs, so this module stays independent of the nutrition context. */
export interface BreakdownSource {
  id: string;
  label: string;
  title: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  loggedAt?: number;
  estimated?: boolean;
  image?: ImageSourcePropType | null;
}

const isSlot = (label: string): label is Slot => (SLOTS as readonly string[]).includes(label);

/** Logs in, breakdown rows out. Anything logged outside the four slots is ignored. */
export function toBreakdownItems(meals: BreakdownSource[]): BreakdownItem[] {
  return meals.flatMap((m) =>
    isSlot(m.label)
      ? [{ ...m, slot: m.label, image: m.image ?? null }]
      : [],
  );
}

export interface Macros {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface SlotBreakdown {
  slot: Slot;
  macros: Macros;
  /** Each macro's share of the slot's calories, summing to 1 (all zero when empty). */
  shares: { protein: number; carbs: number; fat: number };
  /** Whole percent of the day's calorie goal this slot accounts for. */
  pctOfGoal: number;
  /** "9:00 AM" for a single day, "Avg over 7 days" when averaged. */
  caption: string;
  estimated: boolean;
  items: BreakdownItem[];
}

const EMPTY: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

/** Clamped by the caller; here we only guard against a divide by zero. */
export function kcalShares(protein: number, carbs: number, fat: number) {
  const energy = {
    protein: Math.max(protein, 0) * 4,
    carbs: Math.max(carbs, 0) * 4,
    fat: Math.max(fat, 0) * 9,
  };
  const total = energy.protein + energy.carbs + energy.fat;
  if (total <= 0) return { protein: 0, carbs: 0, fat: 0 };
  return {
    protein: energy.protein / total,
    carbs: energy.carbs / total,
    fat: energy.fat / total,
  };
}

function clockTime(at?: number): string | null {
  if (!at) return null;
  return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const sumMacros = (items: BreakdownItem[]): Macros =>
  items.reduce(
    (acc, m) => ({
      kcal: acc.kcal + m.kcal,
      protein: acc.protein + m.protein,
      carbs: acc.carbs + m.carbs,
      fat: acc.fat + m.fat,
    }),
    EMPTY,
  );

const mean = (values: number[]) =>
  values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;

function build(slot: Slot, items: BreakdownItem[], macros: Macros, goalKcal: number, caption: string): SlotBreakdown {
  return {
    slot,
    macros,
    shares: kcalShares(macros.protein, macros.carbs, macros.fat),
    pctOfGoal: goalKcal > 0 ? Math.round((macros.kcal / goalKcal) * 100) : 0,
    caption,
    estimated: items.some((m) => m.estimated),
    items,
  };
}

/**
 * One day's logs, grouped into the four slots — always four rows, so an empty slot can still
 * render its "Nothing logged" state.
 */
export function dayBreakdown(items: BreakdownItem[], goalKcal: number): SlotBreakdown[] {
  return SLOTS.map((slot) => {
    const inSlot = items
      .filter((m) => m.slot === slot)
      .sort((a, b) => (a.loggedAt ?? 0) - (b.loggedAt ?? 0));
    return build(
      slot,
      inSlot,
      sumMacros(inSlot),
      goalKcal,
      clockTime(inSlot[0]?.loggedAt) ?? "Nothing logged",
    );
  });
}

/**
 * Average per logged day across a period. A slot divides by the days that slot was logged on, so
 * a missing dinner does not drag the dinner average down. The foods list merges titles logged on
 * several days into one row carrying that day's average.
 */
export function periodBreakdown(
  days: { date: string; items: BreakdownItem[] }[],
  goalKcal: number,
): SlotBreakdown[] {
  return SLOTS.map((slot) => {
    const perDay = days
      .map((d) => d.items.filter((m) => m.slot === slot))
      .filter((items) => items.length > 0);
    if (perDay.length === 0) {
      return build(slot, [], EMPTY, goalKcal, "Nothing logged");
    }
    const macros: Macros = {
      kcal: mean(perDay.map((items) => sumMacros(items).kcal)),
      protein: mean(perDay.map((items) => sumMacros(items).protein)),
      carbs: mean(perDay.map((items) => sumMacros(items).carbs)),
      fat: mean(perDay.map((items) => sumMacros(items).fat)),
    };
    const caption = perDay.length === 1 ? "Avg over 1 day" : `Avg over ${perDay.length} days`;
    return build(slot, mergeByTitle(perDay.flat()), macros, goalKcal, caption);
  });
}

/** Same title on several days → one row holding the per-day average, heaviest first. */
function mergeByTitle(items: BreakdownItem[]): BreakdownItem[] {
  const byTitle = new Map<string, { item: BreakdownItem; days: number }>();
  for (const item of items) {
    const key = item.title.trim().toLowerCase();
    const seen = byTitle.get(key);
    if (seen) {
      // Accumulate so the row ends up holding the mean across those days, not a share of one.
      seen.item = {
        ...seen.item,
        kcal: seen.item.kcal + item.kcal,
        protein: seen.item.protein + item.protein,
        carbs: seen.item.carbs + item.carbs,
        fat: seen.item.fat + item.fat,
      };
      seen.days += 1;
    } else {
      byTitle.set(key, { item: { ...item }, days: 1 });
    }
  }
  return [...byTitle.values()]
    .map(({ item, days }) =>
      days === 1
        ? item
        : {
            ...item,
            kcal: item.kcal / days,
            protein: item.protein / days,
            carbs: item.carbs / days,
            fat: item.fat / days,
          },
    )
    .sort((a, b) => b.kcal - a.kcal);
}

/** One food's contribution to a period, as the sources card shows it. */
export interface FoodSource {
  /** The dish as it was written, without its portion. */
  name: string;
  kcal: number;
  protein: number;
  logs: number;
  /** Distinct days the food was logged on. */
  days: number;
}

export interface FoodSources {
  /** Every food that carried calories, heaviest first. */
  all: FoodSource[];
  /** Every logged calorie in the period. */
  totalKcal: number;
  /** Every logged gram of protein in the period. */
  totalProtein: number;
}

/** A word that names the same food in its plural: "rotis" and "roti" are one source. */
const PLURALS = new Set(["rotis", "chapatis", "phulkas", "parathas", "dosas", "idlis", "eggs", "bananas", "apples", "oranges"]);
const singular = (word: string) => (PLURALS.has(word) ? word.slice(0, -1) : word);

/** The key two rows sharing a food must match on: "Chapati / Roti" and "Rotis" are the same. */
const sourceKey = (name: string) => {
  const words = name
    .toLowerCase()
    .split(/\s*\/\s*/)
    .pop()!
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map(singular);
  return words.join(" ");
};

/** "Chapati / Roti" and "Rotis" are one food; the row shows the plainer spelling. */
const plainer = (a: string, b: string) => {
  const slash = Number(a.includes("/")) - Number(b.includes("/"));
  if (slash !== 0) return slash > 0 ? b : a;
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  return words(b) < words(a) ? b : a;
};

/** "4 rotis" → "Rotis": the food words without the portion that would crowd a row. */
function foodLabel(part: string): string {
  const words = parseQuery(part)
    .text.replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!words) return "";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The whole item when it is one dish, or its foods with the item's numbers shared by weight. */
function itemSources(item: BreakdownItem): { name: string; kcal: number; protein: number }[] {
  const parts = plateParts(item.title);
  const whole = () => {
    const base = entryName(item.title).trim();
    // A plate that could not be split keeps its words; a single dish drops its portion.
    return [{ name: parts ? base : foodLabel(base) || base, kcal: item.kcal, protein: item.protein }];
  };
  if (!parts) return whole();

  const priced = parts.map((part) => {
    const name = foodLabel(part);
    const grams = part.match(/\(\s*≈?\s*(\d+(?:[.,]\d+)?)\s*g\s*\)/i);
    const est =
      estimateFood(part) ??
      (grams ? estimateFood(`${grams[1].replace(",", ".")} g ${name.toLowerCase()}`) : null);
    return name && est && est.kcal > 0 ? { name, kcal: est.kcal, protein: est.protein } : null;
  });
  // One food the estimator cannot price keeps the plate whole: sharing calories only between
  // the priced parts would hand the others' energy to the wrong foods.
  if (priced.length < 2 || priced.some((p) => p === null)) return whole();

  const kcalSum = priced.reduce((total, p) => total + p!.kcal, 0);
  const proteinSum = priced.reduce((total, p) => total + p!.protein, 0);
  return priced.map((p) => ({
    name: p!.name,
    kcal: (item.kcal * p!.kcal) / kcalSum,
    // Grams follow the parts' own protein estimates, falling back to their energy share.
    protein: proteinSum > 0 ? (item.protein * p!.protein) / proteinSum : item.protein * p!.kcal / kcalSum,
  }));
}

/**
 * The foods that carried the period's calories, heaviest first. A plate written as several foods
 * ("4 rotis, 1 bowl dal") is split and its calories shared by estimated weight, so every row names
 * one food and the rows still add up. Grouping is by food, not by line.
 */
export function foodSources(days: { date: string; items: BreakdownItem[] }[]): FoodSources {
  const byName = new Map<string, { name: string; kcal: number; protein: number; logs: number; days: Set<string> }>();
  let totalKcal = 0;
  let totalProtein = 0;

  for (const day of days) {
    for (const item of day.items) {
      if (item.kcal <= 0) continue;
      totalKcal += item.kcal;
      totalProtein += item.protein;
      for (const source of itemSources(item)) {
        if (source.kcal <= 0) continue;
        const key = sourceKey(source.name);
        if (!key) continue;
        const seen = byName.get(key);
        if (seen) {
          seen.name = plainer(seen.name, source.name);
          seen.kcal += source.kcal;
          seen.protein += source.protein;
          seen.logs += 1;
          seen.days.add(day.date);
        } else {
          byName.set(key, { name: source.name, kcal: source.kcal, protein: source.protein, logs: 1, days: new Set([day.date]) });
        }
      }
    }
  }

  const all = [...byName.values()]
    .map((s) => ({ name: s.name, kcal: s.kcal, protein: s.protein, logs: s.logs, days: s.days.size }))
    .sort((a, b) => b.kcal - a.kcal || b.logs - a.logs || a.name.localeCompare(b.name));
  return { all, totalKcal, totalProtein };
}

/** "Breakfast, 320 kilocalories, 20 percent of goal, protein 25 grams, carbs 68 grams, fats 15 grams" */
export function slotA11yLabel(b: SlotBreakdown): string {
  if (b.items.length === 0) return `${b.slot}, nothing logged`;
  return [
    b.slot,
    `${Math.round(b.macros.kcal)} kilocalories`,
    `${b.pctOfGoal} percent of goal`,
    `protein ${Math.round(b.macros.protein)} grams`,
    `carbs ${Math.round(b.macros.carbs)} grams`,
    `fats ${Math.round(b.macros.fat)} grams`,
  ].join(", ");
}