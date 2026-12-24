/**
 * The four slots every log lands in. Plans, ad-hoc logs and the clock use this vocabulary.
 *
 * Separate from `data/meals` so the vocabulary (nutrition maths, node tests) can be imported
 * without dragging in dish photo assets.
 */
export const SLOTS = ["Breakfast", "Lunch", "Snack", "Dinner"] as const;
export type Slot = (typeof SLOTS)[number];

/** Sensible day slot for an ad-hoc log, based on the local wall-clock time. */
export function slotForNow(d = new Date()): Slot {
  const h = d.getHours();
  if (h < 11) return "Breakfast";
  if (h < 15) return "Lunch";
  if (h < 18) return "Snack";
  return "Dinner";
}