import { searchIndianFoods, type IndianFood } from "@/data/indian-foods";
import { parseQuery, PORTION_FACTOR, type PortionSize } from "@/lib/portion";

export type { PortionSize };
export type Preparation = "dry" | "oil" | "ghee";
export type FoodContext = "homemade" | "restaurant" | "unknown";

export interface NutritionAssumptions {
  portion: PortionSize;
  preparation: Preparation;
  context: FoodContext;
  grams?: number;
  addedFatTsp?: number;
}

export interface NutritionEstimate {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  kcalMin: number;
  kcalMax: number;
  confidence: "high" | "medium" | "low";
  source: "curated" | "database";
  assumptions: NutritionAssumptions;
}

interface CuratedProfile {
  match: RegExp;
  grams: Record<PortionSize, number>;
  kcal100: number;
  protein100: number;
  carbs100: number;
  fat100: number;
}

const CURATED: CuratedProfile[] = [
  { match: /\b(?:roti|rotis|chapati|chapatis|phulka|phulkas)\b/i, grams: { small: 30, medium: 40, large: 50 }, kcal100: 280, protein100: 7.4, carbs100: 44.75, fat100: 8 },
  { match: /\b(?:paratha|parathas)\b/i, grams: { small: 60, medium: 90, large: 130 }, kcal100: 270, protein100: 7, carbs100: 40, fat100: 9 },
  { match: /\b(?:dosa|dosas)\b/i, grams: { small: 80, medium: 120, large: 180 }, kcal100: 170, protein100: 4, carbs100: 30, fat100: 4 },
  { match: /\b(?:idli|idlis)\b/i, grams: { small: 35, medium: 50, large: 70 }, kcal100: 150, protein100: 4, carbs100: 30, fat100: 1 },
  { match: /\b(?:banana|bananas)\b/i, grams: { small: 80, medium: 118, large: 140 }, kcal100: 89, protein100: 1.1, carbs100: 22.8, fat100: 0.3 },
  // Plain staples, priced per 100 g of the food as eaten. A dish built out of them ("egg curry",
  // "paneer paratha") is the database's job — see DISH_WORD below.
  { match: /\b(?:whole\s+|boiled\s+|hard[- ]?boiled\s+)?eggs?\b/i, grams: { small: 40, medium: 50, large: 60 }, kcal100: 156, protein100: 12.6, carbs100: 1.1, fat100: 10.6 },
  { match: /\b(?:milk|doodh)\b(?!\s*(?:cake|cookies?|bar|chocolate|shake|sweet|peda|burfi|powder|tea|coffee|curd|paneer|rice))/i, grams: { small: 150, medium: 250, large: 350 }, kcal100: 62, protein100: 3.2, carbs100: 4.8, fat100: 3.3 },
  { match: /\b(?:curd|dahi|yogurt|yoghurt)\b/i, grams: { small: 100, medium: 150, large: 250 }, kcal100: 60, protein100: 3.1, carbs100: 3.4, fat100: 3.5 },
  { match: /\boats?\b(?!\s*(?:burfi|bar|cake|cookie|biscuit))/i, grams: { small: 30, medium: 40, large: 60 }, kcal100: 389, protein100: 13.5, carbs100: 66.3, fat100: 6.9 },
  { match: /\bpeanut butter\b/i, grams: { small: 15, medium: 20, large: 30 }, kcal100: 588, protein100: 25, carbs100: 20, fat100: 50 },
  { match: /\bpaneer\b(?!\s*(?:butter|tikka|pasanda))/i, grams: { small: 30, medium: 50, large: 80 }, kcal100: 296, protein100: 18.3, carbs100: 1.2, fat100: 22.8 },
  { match: /\b(?:dal|daal|dhal)\b/i, grams: { small: 120, medium: 180, large: 250 }, kcal100: 92, protein100: 5.5, carbs100: 11, fat100: 2.8 },
  { match: /\b(?:sabzi|sabji|subzi|bhaji|bhajee)\b|\bmixed veg(?:etables?)?\b|\bveg(?:etables?)?\b/i, grams: { small: 100, medium: 150, large: 220 }, kcal100: 78, protein100: 2.2, carbs100: 8, fat100: 4.2 },
  { match: /\b(?:soya|soy)\b(?!\s*(?:sauce|roti|chikki|milk|flour))/i, grams: { small: 25, medium: 50, large: 75 }, kcal100: 345, protein100: 52, carbs100: 33, fat100: 0.5 },
  // Only plain rice: "rajma chawal" and "lemon rice" name a dish, and the table knows those
  // better than a bowl of steamed rice would.
  { match: /^(?:(?:plain|steamed|boiled|cooked|white|brown|hot)\s+)*(?:rice|chawal|bhaat)$/i, grams: { small: 100, medium: 150, large: 250 }, kcal100: 130, protein100: 2.7, carbs100: 28, fat100: 0.3 },
  { match: /\b(?:bread|toast|pav)\b/i, grams: { small: 22, medium: 28, large: 40 }, kcal100: 265, protein100: 9, carbs100: 49, fat100: 3.2 },
];

/** Prepared dishes ("egg curry", "paneer bhurji") are recipes the food table prices better
 *  than a single staple profile. */
const DISH_WORD =
  /\b(?:curry|masala|makhani|bhurji|paratha|parantha|sandwich|roll|kathi|korma|chaat|biryani|pulao|khichdi|khichri|pakora|soup|nog|shake|salad|tikka|patties|kabab|kebab|dhokli|noodles|fried|kheer|payasam|upma|puttu|porridge|pudding)\b/i;


const round = (n: number) => Math.round(n * 10) / 10;
const clampQty = (n: number) => Math.min(Math.max(Number.isFinite(n) ? n : 1, 0.25), 20);

function quantityIn(text: string): number {
  const m = text.match(/^\s*(\d+(?:[.,]\d+)?|½|¼|¾)\b/i);
  if (!m) return 1;
  return parseQuery(m[0]).qty ?? 1;
}

/** The plain-staple table, whether or not the words name a dish on top of the staple. */
function stapleFor(text: string): CuratedProfile | null {
  // Matched against the food words alone, so "250 ml milk" is milk and not "ml milk".
  const food = parseQuery(text).text;
  return CURATED.find((profile) => profile.match.test(food)) ?? null;
}

function profileFor(text: string): CuratedProfile | null {
  if (DISH_WORD.test(text)) return null;
  return stapleFor(text);
}

function values(profile: Pick<CuratedProfile, "kcal100" | "protein100" | "carbs100" | "fat100">, grams: number, qty: number, assumptions: NutritionAssumptions, source: NutritionEstimate["source"], range?: { minGrams: number; maxGrams: number }): NutritionEstimate {
  const factor = (grams * qty) / 100;
  const oil = assumptions.addedFatTsp ?? 0;
  const oilKcal = oil * 45;
  const oilFat = oil * 5;
  const kcal = profile.kcal100 * factor + oilKcal;
  const protein = profile.protein100 * factor;
  const carbs = profile.carbs100 * factor;
  const fat = profile.fat100 * factor + oilFat;
  const contextFactor = assumptions.context === "restaurant" ? 1.12 : 1;
  const minGrams = range?.minGrams ?? grams * 0.9;
  const maxGrams = range?.maxGrams ?? grams * 1.1;
  return {
    kcal: Math.round(kcal * contextFactor),
    protein: round(protein),
    carbs: round(carbs),
    fat: round(fat),
    kcalMin: Math.round((profile.kcal100 * minGrams * qty / 100 + oilKcal) * contextFactor),
    kcalMax: Math.round((profile.kcal100 * maxGrams * qty / 100 + oilKcal) * contextFactor),
    confidence: source === "curated" ? "medium" : "low",
    source,
    assumptions,
  };
}

export function estimateFood(text: string, options: Partial<NutritionAssumptions> = {}): NutritionEstimate | null {
  const portion = options.portion ?? "medium";
  const preparation = options.preparation ?? "dry";
  const context = options.context ?? "unknown";
  const query = parseQuery(text);
  // A written amount in grams or millilitres overrides the portion guess.
  const measured = (query.unit === "g" || query.unit === "ml") && query.qty !== null ? query.qty : null;

  const fromStaple = (profile: CuratedProfile) => {
    const grams = measured ?? profile.grams[portion];
    const quantity = measured === null ? clampQty(query.qty ?? quantityIn(text)) : 1;
    const addedFatTsp = options.addedFatTsp ?? (preparation === "dry" ? 0 : quantity);
    return values(profile, grams, quantity, { portion, preparation, context, grams, addedFatTsp }, "curated", {
      // The band is the same day at a slightly bigger or smaller portion — not "small roti" vs
      // "large roti", which is what the portion option is for.
      minGrams: grams * 0.85,
      maxGrams: grams * 1.15,
    });
  };

  const curated = profileFor(text);
  if (curated) return fromStaple(curated);

  const food: IndianFood | undefined = searchIndianFoods(query.text, 1)[0];
  if (!food) return null;
  if (measured !== null) return values(food, measured, 1, { portion, preparation, context, grams: measured }, "database");
  const qty = clampQty(query.qty ?? 1);
  // Database foods carry one serving size; scale it by portion like the curated staples.
  const base = food.unitGrams * PORTION_FACTOR[portion];
  const grams = qty * base;
  return values(food, base, qty, { portion, preparation, context, grams }, "database");
}

export function estimateMeal(text: string, options: Partial<NutritionAssumptions> = {}): NutritionEstimate | null {
  const parts = text.split(/\s*(?:,| with | and )\s*/i).map((part) => part.trim()).filter(Boolean);
  const estimates = parts.map((part) => estimateFood(part, options)).filter((item): item is NutritionEstimate => item !== null);
  if (!estimates.length) return null;
  return {
    kcal: Math.round(estimates.reduce((sum, item) => sum + item.kcal, 0)),
    protein: round(estimates.reduce((sum, item) => sum + item.protein, 0)),
    carbs: round(estimates.reduce((sum, item) => sum + item.carbs, 0)),
    fat: round(estimates.reduce((sum, item) => sum + item.fat, 0)),
    kcalMin: Math.round(estimates.reduce((sum, item) => sum + item.kcalMin, 0)),
    kcalMax: Math.round(estimates.reduce((sum, item) => sum + item.kcalMax, 0)),
    confidence: estimates.some((item) => item.confidence === "low") ? "low" : "medium",
    source: estimates.some((item) => item.source === "database") ? "database" : "curated",
    assumptions: { ...estimates[0].assumptions, grams: estimates.reduce((sum, item) => sum + (item.assumptions.grams ?? 0), 0) },
  };
}

/** Meal items that could not be priced, named so callers can report them instead of
 *  silently under-counting. */
export function unpricedItems(text: string, options: Partial<NutritionAssumptions> = {}): string[] {
  return text
    .split(/\s*(?:,| with | and )\s*/i)
    .map((part) => part.trim())
    // A fragment of punctuation is not an item, and naming it would only pad the count.
    .filter((part) => /[\p{L}\p{N}]/u.test(part) && !estimateFood(part, options));
}
