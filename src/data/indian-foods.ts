import { INDIAN_ROWS } from "@/data/indian-foods.data";

export interface IndianFood {
  id: string;
  name: string;
  /** Per 100 g of the prepared dish. */
  kcal100: number;
  carbs100: number;
  protein100: number;
  fat100: number;
  fibre100: number;
  /** The unit INDB's own recipe serving was measured in ("plate", "piece"…). */
  unit: string;
  /** Grams in one of that unit, derived from INDB serving values. */
  unitGrams: number;
  searchText: string;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

export const INDIAN_FOODS: readonly IndianFood[] = INDIAN_ROWS.map(([id, name, k, c, p, f, fi, unit, ug]) => ({
  id,
  name,
  kcal100: k,
  carbs100: c,
  protein100: p,
  fat100: f,
  fibre100: fi,
  unit,
  unitGrams: ug,
  searchText: norm(name),
}));

/** Everyday words whose best match isn't the shortest name ("roti" should be plain chapati, not soya roti). */
const ALIAS_IDS: Record<string, string> = {
  roti: "ASC096",
  rotis: "ASC096",
  chapati: "ASC096",
  chapatis: "ASC096",
  phulka: "ASC096",
  idli: "ASC144",
  idlis: "ASC144",
  poha: "BFP044",
  sambar: "ASC167",
};

/** Every query token must appear as a word prefix; shorter names rank first, then exact-start matches. */
export function searchIndianFoods(query: string, limit = 25): IndianFood[] {
  const tokens = norm(query).split(" ").filter(Boolean);
  if (!tokens.length) return [];
  const aliasId = tokens.length === 1 ? ALIAS_IDS[tokens[0]] : undefined;
  const alias = aliasId ? INDIAN_FOODS.find((f) => f.id === aliasId) : undefined;
  const scored: { food: IndianFood; score: number }[] = [];
  for (const food of INDIAN_FOODS) {
    const words = food.searchText.split(" ");
    let score = 0;
    let ok = true;
    for (const t of tokens) {
      const idx = words.findIndex((w) => w.startsWith(t));
      if (idx === -1) {
        ok = false;
        break;
      }
      score += idx === 0 ? 0 : 2 + idx;
    }
    if (ok) scored.push({ food, score: score + food.searchText.length / 40 });
  }
  const ranked = scored.sort((a, b) => a.score - b.score).map((s) => s.food);
  const merged = alias ? [alias, ...ranked.filter((f) => f.id !== alias.id)] : ranked;
  return merged.slice(0, limit);
}
