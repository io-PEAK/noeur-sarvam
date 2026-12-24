import EXERCISE_ROWS from "./exercise-library.data.json";

export interface ExerciseSuggestion {
  category: string;
  name: string;
  searchText: string;
  categoryText: string;
}

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const EXERCISE_LIBRARY: readonly ExerciseSuggestion[] = EXERCISE_ROWS.map((row) => ({
  category: row.category,
  name: row.name,
  searchText: normalize(row.name),
  categoryText: normalize(row.category),
}));

function matchScore(exercise: ExerciseSuggestion, tokens: string[]): number | null {
  const nameWords = exercise.searchText.split(" ");
  const categoryWords = exercise.categoryText.split(" ");
  let score = exercise.searchText.length / 100;

  for (const token of tokens) {
    const nameWord = nameWords.findIndex((word) => word.startsWith(token));
    if (nameWord >= 0) {
      score += nameWord;
      continue;
    }

    const categoryWord = categoryWords.findIndex((word) => word.startsWith(token));
    if (categoryWord >= 0) {
      score += 12 + categoryWord;
      continue;
    }

    return null;
  }

  return score;
}

export function searchExercises(query: string, limit = 8): ExerciseSuggestion[] {
  const tokens = normalize(query).split(" ").filter(Boolean);
  if (!tokens.length || limit <= 0) return [];

  return EXERCISE_LIBRARY
    .map((exercise) => ({ exercise, score: matchScore(exercise, tokens) }))
    .filter((match): match is { exercise: ExerciseSuggestion; score: number } => match.score !== null)
    .sort((a, b) => a.score - b.score || a.exercise.name.localeCompare(b.exercise.name))
    .slice(0, limit)
    .map(({ exercise }) => exercise);
}
