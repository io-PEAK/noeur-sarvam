import { hasContent, splitOutsideBrackets, stripLead } from "@/lib/workout-items";

/** Logged titles look like "Chapati/Roti, ≈72 g"; the list needs only the dish, with the amount
 *  left on the opened meal. */
export function foodName(title: string): string {
  const cut = title.indexOf(",");
  if (cut <= 0) return title.trim();
  const rest = title.slice(cut + 1);
  if (/\d/.test(rest)) return title.slice(0, cut).trim();
  return title.trim();
}

/** The portion that followed the dish name, without the leading comma. */
export function foodAmount(title: string): string | null {
  const name = foodName(title);
  if (name.length >= title.trim().length) return null;
  const amount = title.slice(name.length).replace(/^,\s*/, "").trim();
  return amount || null;
}

/** "Chapati/Roti" reads as two words in a row, not a database key. */
export function displayFoodName(title: string): string {
  return foodName(title).replace(/\s*\/\s*/g, " / ");
}

/** Fold a logged title's portion into the name without the gram estimate:
 *  "Poha, 1 medium bowl (≈150 g)" → "1 medium bowl poha". */
export function foodWithAmount(title: string): string {
  const name = displayFoodName(title);
  const amount = foodAmount(title);
  if (!amount) return name;
  // "Poha, 1 medium bowl (≈150 g) + 1 tsp oil": the oil stays a trailing note.
  const oil = amount.match(/\s*\+\s*\d+(?:\.\d+)?\s*tsp oil\s*$/i)?.[0] ?? "";
  const portion = amount
    .slice(0, amount.length - oil.length)
    .replace(/\s*\(≈[^)]*\)\s*$/, "")
    .trim();
  if (!portion) return name;
  // Staple portions already name the food ("1 medium chapati"), so those don't repeat it.
  const words = name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2);
  const lower = portion.toLowerCase();
  if (words.some((word) => lower.includes(word))) return `${portion}${oil}`;
  return `${portion} ${name.charAt(0).toLowerCase()}${name.slice(1)}${oil}`;
}

/** A food written with a quantity in front: "4 rotis", "50 g soya chunks", "≈72 g". */
const QUANTITY_LEAD = /^[≈~<>]?\s*\d/;
/** A trailing phrase that finishes the food before it ("…, with peanuts") rather than a food. */
const CONTINUATION_LEAD = /^(?:with|and|plus|topped|garnished|along)\b/i;

/** Foods in a plate-style log entry ("4 rotis, 1 bowl dal, 1 serving sabzi"); a portion line
 *  belongs to the food before it, never a food of its own. Returns null for a single dish. */
export function plateParts(title: string): string[] | null {
  const segments = splitOutsideBrackets(title)
    .map(stripLead)
    .filter((segment) => hasContent(segment));
  if (segments.length < 2) return null;

  // A quantity opens a food. A name waiting in front of one is that food's name; a name left
  // at the end ("raita") is a food written without a quantity.
  const parts: string[] = [];
  let pending: string[] = [];
  for (const segment of segments) {
    if (QUANTITY_LEAD.test(segment)) {
      parts.push(pending.length ? `${pending.join(", ")}, ${segment}` : segment);
      pending = [];
    } else {
      pending.push(segment);
    }
  }
  if (pending.length) {
    const tail = pending.join(", ");
    if (parts.length && CONTINUATION_LEAD.test(tail)) parts[parts.length - 1] += `, ${tail}`;
    else parts.push(tail);
  }
  return parts.length > 1 ? parts : null;
}

/** A row's name: a plate keeps every food, a single dish drops its portion. */
export function entryName(title: string): string {
  return plateParts(title) ? title.trim() : displayFoodName(title);
}

/** The words an icon is matched against: a plate's first food, or the dish name. */
export function entryIconName(title: string): string {
  return plateParts(title)?.[0] ?? displayFoodName(title);
}

/** Up to three dish names. Extra foods stay in the meal and are counted, not dropped silently. */
export function mealTitle(titles: string[]): string {
  const names = titles.map(entryName).filter(Boolean);
  const head = names.slice(0, 3);
  const more = names.length - head.length;
  if (more > 0) return `${head.join(", ")} +${more} more`;
  return head.join(", ");
}
