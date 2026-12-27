/** Builds the short reference text Dictate biases names against; the user's own plan and log words only. */
export function buildDictateContext(input: {
  plannedFoods?: readonly string[];
  recentFoods?: readonly string[];
  exercises?: readonly string[];
}): string {
  const clean = (items: readonly string[] | undefined, cap: number): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of items ?? []) {
      const item = raw.replace(/\s+/g, " ").trim().slice(0, 60);
      const key = item.toLowerCase();
      if (!item || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= cap) break;
    }
    return out;
  };
  const planned = clean(input.plannedFoods, 24);
  const recent = clean(input.recentFoods, 24);
  const exercises = clean(input.exercises, 16);
  const lines = [
    planned.length ? `Planned foods: ${planned.join(", ")}` : "",
    recent.length ? `Recently logged foods: ${recent.join(", ")}` : "",
    exercises.length ? `Workout exercises: ${exercises.join(", ")}` : "",
  ].filter(Boolean);
  return lines.join("\n").slice(0, 4000);
}
