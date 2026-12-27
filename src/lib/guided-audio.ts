/** Resolves a voice-language code to a bundled guided-audio asset, English when unlisted. */
export function guidedAudioSourceFor(
  code: string | null | undefined,
  map: Record<string, number>,
): number | null {
  const raw = code?.trim() ?? "";
  const candidates = [
    raw,
    raw && !raw.includes("-") ? `${raw}-IN` : "",
    raw.replace(/^od/i, "or"),
    "en-IN",
  ].filter(Boolean);
  for (const candidate of candidates) {
    const hit = map[candidate];
    if (hit !== undefined) return hit;
  }
  return null;
}
