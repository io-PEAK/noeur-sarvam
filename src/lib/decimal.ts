/** Keypad entry stays honest: digits, one decimal point, and a single digit after it (104.4 is
 *  legal, 104.46 is not). The integer part stops at `intsMax` digits; three covers body fields,
 *  five covers ranges like the water goal. With `allowFeetSep`, one apostrophe or prime and a
 *  space survive so "5'10" can exist long enough for `feetInchesToInches` to read it. */
export const sanitizeDecimal = (raw: string, intsMax = 3, allowFeetSep = false) => {
  let out = "";
  let dot = false;
  let decimals = 0;
  let ints = 0;
  let seps = 0;
  for (const ch of raw.replace(",", ".")) {
    if (
      allowFeetSep &&
      seps < 2 &&
      (ch === "'" || ch === "′" || ch === "’" || ch === " ")
    ) {
      if (ch === " " && out.endsWith(" ")) continue; // collapse doubled spaces
      seps += 1;
      out += ch;
      continue;
    }
    if (ch === ".") {
      if (dot || ints === 0) continue;
      dot = true;
      out += ch;
      continue;
    }
    if (ch < "0" || ch > "9") continue;
    if (dot) {
      if (decimals >= 1) continue;
      decimals += 1;
    } else {
      if (ints >= intsMax) continue;
      ints += 1;
    }
    out += ch;
  }
  return out;
};

/** Height typed the Indian way: 5'10, 5’10, 5′ 10, "5 ft 10", "5feet10", "5 10" and "5.10" (the
 *  dot means feet-inches). Returns total inches, or null for a plain decimal that needs no
 *  conversion. The feet count runs one to seven. */
export function feetInchesToInches(raw: string): number | null {
  const t = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return null;
  const feetish = t.match(
    /^(\d{1,2})\s*(?:'|′|’|feet|ft)\s*(\d{1,2}(?:\.\d+)?)?\s*(?:in\b|inches\b|")?$/,
  );
  if (feetish && Number(feetish[1]) >= 1 && Number(feetish[1]) <= 7) {
    const inches = feetish[2] ? Number(feetish[2]) : 0;
    return 12 * Number(feetish[1]) + inches;
  }
  const pair = t.match(/^(\d{1})[. ](\d{1,2})$/);
  if (pair && Number(pair[1]) >= 1 && Number(pair[1]) <= 7 && Number(pair[2]) <= 11) {
    return 12 * Number(pair[1]) + Number(pair[2]);
  }
  return null;
}
