/**
 * Split a meal's text into individual foods. A meal is one comma-joined line ("1 banana, 60 g
 * oats, 250 ml milk") and the Edit screen needs a row per food. The cut is bracket-aware, so a
 * comma inside parentheses is the food's own note, not a separator.
 */

const OPENERS = "([{";
const CLOSERS = ")]}";

/** Cut `text` at every top-level comma, ignoring any that sit inside brackets. */
export function splitFoods(text: string | undefined): string[] {
  const source = String(text ?? "");
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of source) {
    if (OPENERS.includes(ch)) depth++;
    else if (CLOSERS.includes(ch)) depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === ",") {
      out.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  out.push(current);
  return out.map((part) => part.trim()).filter((part) => /[\p{L}\p{N}]/u.test(part));
}
