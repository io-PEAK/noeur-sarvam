import { FOOD_ICON_LOADERS, type FoodIconComponent } from "./food-icon-assets";

/**
 * Dish names come from INDB, Open Food Facts and free-text logs, so matching runs strict to
 * loose: parenthetical translation, exact name, alias, short ending, head noun, leading multi-word
 * icon, then category. Single-word prefixes are skipped so "apple pie" never matches "apple".
 */
const ALIASES: Record<string, string> = {
  chapati: "chapati roti",
  chapathi: "chapati roti",
  roti: "chapati roti",
  phulka: "chapati roti",
  parotta: "malabar parotta",
  "kerala parotta": "malabar parotta",
  parantha: "paratha",
  ladoo: "laddu",
  biriyani: "biryani",
  khichri: "khichdi",
  chaas: "buttermilk",
  omlet: "omelette",
  chowmein: "chow mein",
  rajmah: "rajma",
  bhindi: "okra",
  bhartha: "baingan bharta",
  brinjal: "eggplant",
  "carrot halwa": "gajar halwa",
  "boiled egg": "hard boiled egg",
  "deviled egg": "hard boiled egg",
  // A plain "egg" in a meal log is a whole egg; dishes (fried, scrambled, curry) match first.
  egg: "hard boiled egg",
  "whole egg": "hard boiled egg",
  "kadhai paneer": "kadai paneer",
  beans: "beans poriyal",
  "kidney bean": "kidney beans",
  // Table sauces without their own icon share the ketchup bottle.
  "tomato sauce": "ketchup",
  "tomato ketchup": "ketchup",
  "chilli sauce": "ketchup",
  "chili sauce": "ketchup",
  "hot sauce": "ketchup",
  // Packaged labels often put a qualifier after the food word.
  "corn flakes": "breakfast cereal",
  cornflakes: "breakfast cereal",
  muesli: "breakfast cereal",
  granola: "breakfast cereal",
  oats: "oatmeal",
  "protein bar": "granola bar",
  "energy bar": "granola bar",
  "cereal bar": "granola bar",
  "meal bar": "granola bar",
  "instant noodles": "noodle bowl",
  maggi: "noodle bowl",
  maggie: "noodle bowl",
  "soft drink": "soda",
  "cold drink": "soda",
};

const CATEGORY: Record<string, string> = {
  sandwich: "deli sandwich",
  burger: "cheeseburger",
  pizza: "pizza",
  pasta: "pasta",
  noodles: "noodle bowl",
  soup: "vegetable soup",
  salad: "mixed salad",
  porridge: "oatmeal",
  omelette: "omelette",
  rice: "steamed rice",
  dal: "dal tadka",
  daal: "dal tadka",
  yogurt: "plain yogurt",
  yoghurt: "plain yogurt",
  coffee: "black coffee",
  tea: "masala chai",
  chai: "masala chai",
  soda: "soda",
  water: "water",
  pickle: "achaar",
  biryani: "biryani",
  pulao: "vegetable pulao",
  pulav: "vegetable pulao",
  upma: "rava upma",
  vada: "medu vada",
  halwa: "sooji halwa",
  shake: "milkshake",
  smoothie: "berry smoothie",
  cocoa: "hot chocolate",
  biscuit: "chocolate chip cookie",
  biscuits: "chocolate chip cookie",
  cookie: "chocolate chip cookie",
  cookies: "chocolate chip cookie",
  chips: "potato chips",
  crisps: "potato chips",
  namkeen: "snacks icon",
  snack: "snacks icon",
  snacks: "snacks icon",
  cake: "cupcake",
  cheese: "cottage cheese",
  curd: "plain yogurt",
  dahi: "plain yogurt",
  cola: "soda",
  juice: "orange juice",
  drink: "beverage icon",
  drinks: "beverage icon",
};

/** Lowercase, fold accents, drop punctuation, and collapse spacing. */
export function normalizeFoodIconName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Drop the trailing prepositional phrase; the dish is named before it. */
function trimModifiers(key: string): string {
  return key
    .replace(
      /\s+(?:with|without|in|on|topped with|served with|garnished with|along with|accompanied by)\s+.*$/,
      "",
    )
    .trim();
}

function pluralCandidates(key: string): string[] {
  const out: string[] = [];
  if (key.endsWith("ies")) out.push(`${key.slice(0, -3)}y`);
  if (key.endsWith("es")) out.push(key.slice(0, -2));
  if (key.endsWith("s")) out.push(key.slice(0, -1));
  out.push(`${key}s`);
  return out;
}

/** An icon key for exactly this phrase, allowing singular/plural forms. */
function exact(key: string): string | null {
  if (!key) return null;
  if (FOOD_ICON_LOADERS[key]) return key;
  for (const candidate of pluralCandidates(key)) {
    if (candidate !== key && FOOD_ICON_LOADERS[candidate]) return candidate;
  }
  return null;
}

function aliased(key: string): string | null {
  const direct = ALIASES[key];
  if (direct && FOOD_ICON_LOADERS[direct]) return direct;
  // A plural of an alias: "rotis" -> "roti" -> "chapati roti".
  for (const candidate of pluralCandidates(key)) {
    const target = ALIASES[candidate];
    if (target && FOOD_ICON_LOADERS[target]) return target;
  }
  return null;
}

/** "4 whole eggs", "50 g soya chunks", "1 bowl dal" -> the dish words alone. */
function stripQuantity(key: string): string {
  return key
    .replace(
      /^[≈~<>]?\s*\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|oz|lb|cups?|tbsp|tsp|bowls?|plates?|servings?|scoops?|pieces?|slices?|pcs?|no\.?)?\s+/i,
      "",
    )
    .trim();
}

/** Drop Hindi/Urdu particles: "makki ki roti" -> "makki roti". */
function dropParticles(key: string): string {
  return key.replace(/\s+(?:ka|ki|ke)\s+/g, " ").trim();
}

/** Translation segments inside parentheses: "Spinach paneer (Palak paneer)". */
function parentheticalNames(name: string): string[] {
  return [...name.matchAll(/\(([^)]*)\)/g)]
    .flatMap((match) => match[1].split(/[/;,]/))
    .map((part) => normalizeFoodIconName(part))
    .filter(Boolean);
}

/** The icon key for a dish name, or null when no icon is an honest match. */
export function foodIconKey(name: string): string | null {
  const full = normalizeFoodIconName(name);
  if (!full) return null;

  const bare = normalizeFoodIconName(name.replace(/\([^)]*\)/g, " ")) || full;
  const trimmed = trimModifiers(bare) || bare;
  const stripped = stripQuantity(trimmed) || trimmed;

  // A translation in parentheses is usually the most precise version of the name.
  for (const variant of parentheticalNames(name)) {
    const direct = exact(variant) ?? aliased(variant) ?? exact(dropParticles(variant));
    if (direct) return direct;
  }

  const variants = [
    full,
    bare,
    trimmed,
    stripped,
    dropParticles(bare),
    dropParticles(trimmed),
    dropParticles(stripped),
  ].filter((value, index, list) => value && list.indexOf(value) === index);
  for (const variant of variants) {
    const direct = exact(variant) ?? aliased(variant);
    if (direct) return direct;
  }

  const tokens = trimmed.split(" ");

  // A short ending is more specific than its head noun:
  // "vanilla ice cream" -> "ice cream", not "cream".
  for (let length = Math.min(3, tokens.length); length >= 2; length--) {
    const phrase = tokens.slice(-length).join(" ");
    const match = exact(phrase) ?? aliased(phrase);
    if (match) return match;
  }

  const head = tokens[tokens.length - 1];
  const headAlias = aliased(head);
  if (headAlias) return headAlias;
  const headMatch = exact(head);
  if (headMatch) return headMatch;

  // A multi-word icon at the very start is specific enough to trust.
  for (let i = tokens.length - 1; i >= 2; i--) {
    const prefix = tokens.slice(0, i).join(" ");
    const match = exact(prefix) ?? aliased(prefix);
    if (match) return match;
  }

  // A trailing qualifier ("masala", "slices") can hide the food noun; scan from the end.
  for (let i = tokens.length - 1; i >= 0; i--) {
    const category = CATEGORY[tokens[i]];
    if (category && FOOD_ICON_LOADERS[category]) return category;
    const match = exact(tokens[i]) ?? aliased(tokens[i]);
    if (match) return match;
  }

  return null;
}

/** Resolve a dish name to a rendered icon component, or null when the library has no match. */
export function foodIcon(name: string): FoodIconComponent | null {
  const key = foodIconKey(name);
  if (!key) return null;
  const loader = FOOD_ICON_LOADERS[key];
  if (!loader) return null;
  const loaded = loader() as FoodIconComponent | { default?: FoodIconComponent };
  return typeof loaded === "function" ? loaded : (loaded.default ?? null);
}
