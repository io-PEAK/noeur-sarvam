/**
 * Clean a line of plan text down to the words a person wrote. Plans arrive from pastes, chats and
 * other apps, so text carries markdown, bullets, emoji and empty annotations. These helpers are
 * pure and idempotent, so they run when a plan is parsed and again when a stored plan is read.
 */

/**
 * Punctuation left where an annotation was stripped — "oats · , ," is a meal called oats — and
 * brackets holding only punctuation. An importer that writes per-item macros as "(kcal;p,c,f)"
 * or value-less labels as "(p:, c:, f:)" leaves "(;,,)" behind; that is noise in a meal name, not
 * food. Brackets with anything else stay: "Dal, rice (1 katori)" keeps its portion.
 */
export function tidy(t: string): string {
  return t
    .replace(/\(\s*[;,:.\s~≈·•\-–—]*\)/g, " ")
    .replace(/\s*[·•]\s*(?=,)/g, "")
    .replace(/[,;](\s*[,;])+/g, ",")
    .replace(/\s+([,;])/g, "$1")
    .replace(/[,;]+\s*$/, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s,;:–—-]+$/, "")
    .trim();
}
