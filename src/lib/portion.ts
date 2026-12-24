/**
 * Portion maths. Calories = per-100 g value × grams ÷ 100. Nothing else is invented here.
 * Household words (katori, cup…) are converted to grams with the assumption shown to the user.
 */
export interface Per100 {
  kcal100: number;
  carbs100: number;
  protein100: number;
  fat100: number;
}

export interface Macros {
  kcal: number;
  carbs: number;
  protein: number;
  fat: number;
}

/** Oil/ghee: 5 g per teaspoon × 9 kcal/g. */
export const KCAL_PER_EXTRA_TSP_OIL = 45;
export const FAT_G_PER_TSP_OIL = 5;

/**
 * How a small or large portion scales a food's single canonical serving (the databank's "plate"
 * is medium). Factors are medians of curated staples' gram tables: small ≈ 0.7, large ≈ 1.35.
 * They land vegetable biryani at 369 kcal small and 712 kcal large, inside quoted ranges.
 */
export const PORTION_FACTOR = { small: 0.7, medium: 1, large: 1.35 } as const;

export function macrosFor(food: Per100, grams: number, extraOilTsp = 0): Macros {
  const f = Math.max(grams, 0) / 100;
  const oil = Math.max(extraOilTsp, 0);
  return {
    kcal: food.kcal100 * f + oil * KCAL_PER_EXTRA_TSP_OIL,
    carbs: food.carbs100 * f,
    protein: food.protein100 * f,
    fat: food.fat100 * f + oil * FAT_G_PER_TSP_OIL,
  };
}

/** Household measures people type. Grams are typical assumptions, never exact — the UI labels them "≈". */
export const HOUSEHOLD_UNITS = {
  katori: { grams: 150, label: "katori", note: "≈150 g, a typical katori of a cooked dish" },
  cup: { grams: 240, label: "cup", note: "240 ml cup" },
  glass: { grams: 250, label: "glass", note: "≈250 ml glass" },
  ml: { grams: 1, label: "ml", note: "1 ml ≈ 1 g for milk, water and oil" },
  tbsp: { grams: 15, label: "tbsp", note: "≈15 g" },
  tsp: { grams: 5, label: "tsp", note: "≈5 g" },
} as const;
export type HouseholdKey = keyof typeof HOUSEHOLD_UNITS;

const UNIT_ALIASES: Record<string, HouseholdKey | "g" | "serving"> = {
  katori: "katori", katoris: "katori", bowl: "katori", bowls: "katori",
  cup: "cup", cups: "cup", glass: "glass", glasses: "glass",
  ml: "ml", mls: "ml", millilitre: "ml", millilitres: "ml", milliliter: "ml", milliliters: "ml",
  tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp",
  g: "g", gm: "g", gms: "g", gram: "g", grams: "g",
  piece: "serving", pieces: "serving", pc: "serving", pcs: "serving", plate: "serving", plates: "serving",
  slice: "serving", slices: "serving",
  serving: "serving", servings: "serving", roti: "serving", rotis: "serving", chapati: "serving", chapatis: "serving",
};

const FRACTIONS: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75, half: 0.5 };

/** The size words the app already prices with (see PORTION_FACTOR). */
export const PORTION_SIZES = ["small", "medium", "large"] as const;
export type PortionSize = (typeof PORTION_SIZES)[number];

export interface ParsedQuery {
  /** The food words left after removing a quantity and unit. */
  text: string;
  qty: number | null;
  unit: HouseholdKey | "g" | "serving" | null;
  /** "a large plate of dal" — the size of the serving, not of the food. */
  size: PortionSize | null;
  /** "dal with 2 tsp oil" — teaspoons of oil or ghee added on top. */
  oilTsp: number | null;
}

const SIZE_WORDS: Record<string, PortionSize> = { small: "small", medium: "medium", large: "large" };

/**
 * "2 katori dal" → {qty 2, unit katori, text "dal"}; "roti" stays a food word unless a count
 * leads it. A size and added oil are parts of a portion, not the food: "a large plate of dal"
 * is dal, served large. Both are lifted out and removed from the food text so search still finds
 * the dish.
 */
export function parseQuery(input: string): ParsedQuery {
  let parts = input.trim().split(/\s+/).filter(Boolean);
  let size: PortionSize | null = null;
  let oilTsp: number | null = null;

  // The oil comes last: "dal with 2 tsp oil", "2 rotis with a tbsp of ghee".
  const oilTail = parts
    .join(" ")
    .match(/\s*\b(?:with|and)?\s*(\d+(?:[.,]\d+)?)?\s*(tsp|teaspoon|tbsp|tablespoon)s?\s*(?:of\s+)?(oil|ghee|clarified|butter)\b\s*$/i);
  if (oilTail) {
    const amount = oilTail[1] ? parseFloat(oilTail[1].replace(",", ".")) : 1;
    oilTsp = amount * (oilTail[2].toLowerCase().startsWith("tbsp") ? 3 : 1);
    parts = parts.join(" ").slice(0, oilTail.index).trim().split(/\s+/).filter(Boolean);
  } else if (/\b(oil|ghee)\b/i.test(parts.join(" "))) {
    // "dal with oil", "2 tsp oil" — a spoon by default, which the portion sheet can change.
    const n = parts.join(" ").match(/(\d+(?:[.,]\d+)?)\s*(tsp|teaspoon|tbsp|tablespoon)/i);
    oilTsp = n
      ? parseFloat(n[1].replace(",", ".")) * (n[2].toLowerCase().startsWith("tbsp") ? 3 : 1)
      : 1;
    parts = parts
      .join(" ")
      .replace(/[\d.,\s]*(tsp|teaspoon|tbsp|tablespoon)s?/gi, "")
      .replace(/\b(with|and|of)?\b\s*(oil|ghee)\b/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  // A size word anywhere in the query sizes the serving: "a large plate of dal", "2 small rotis".
  const sizeWord = parts.join(" ").match(/\b(small|medium|large)\b/i);
  if (sizeWord) {
    const left = parts.join(" ").replace(sizeWord[0], " ").replace(/\s{2,}/g, " ").trim();
    // A word that is only a size is still a word to search for, and sizes nothing.
    if (left) {
      size = SIZE_WORDS[sizeWord[1].toLowerCase()];
      parts = left.split(/\s+/);
    }
  }

  let qty: number | null = null;
  let unit: ParsedQuery["unit"] = null;
  let i = 0;
  // A leading article is not part of the food: "a bowl of dal".
  if (/^(a|an|the)$/i.test(parts[0] ?? "")) i += 1;
  const first = parts[i];
  if (first) {
    // Plans write approximations ("~35 g paneer"). The tilde is decoration, not part of the food.
    const m = first.match(/^~?(\d+(?:[.,]\d+)?)(g|gm|gms|gram|grams)?$/i);
    if (m) {
      qty = parseFloat(m[1].replace(",", "."));
      i = 1;
      if (m[2]) unit = "g";
    } else if (FRACTIONS[first.toLowerCase()] !== undefined) {
      qty = FRACTIONS[first.toLowerCase()];
      i = 1;
    }
  }
  // The measure, with or without a count: "2 katori dal", "a bowl of dal".
  if (!unit && parts[i]) {
    const u = UNIT_ALIASES[parts[i].toLowerCase()];
    if (u) {
      unit = u;
      // "2 roti" keeps "roti" as the food; "2 katori dal" drops "katori".
      if (!["roti", "rotis", "chapati", "chapatis"].includes(parts[i].toLowerCase())) i += 1;
    }
  }
  if (parts[i]?.toLowerCase() === "of") i += 1;
  const text = parts.slice(i).join(" ");

  // "rice (1 katori)": the portion sits in brackets because the item already carried a comma.
  // Only a bracket that names a measure counts — "(≈350 kcal)" is an annotation, not a portion.
  const bracket = text.match(/^(.*?)\s*\(\s*(?:(\d+(?:[.,]\d+)?)\s+)?([a-z]+)\s*\)$/i);
  if (bracket) {
    const inner = parseQuery(`${bracket[2] ?? "1"} ${bracket[3]}`);
    if (inner.unit) {
      return { text: bracket[1].trim() || text, qty: inner.qty, unit: inner.unit, size, oilTsp };
    }
  }
  if (qty === null) return { text: text || input.trim(), qty: null, unit, size, oilTsp };
  return { text: text || input.trim(), qty, unit, size, oilTsp };
}
