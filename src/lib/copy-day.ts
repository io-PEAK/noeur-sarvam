import { newId, type Plan, type PlanDay } from "@/data/plan";

export interface CopyOptions {
  meals: boolean;
  workout: boolean;
}

export interface CopyResult {
  plan: Plan;
  snapshot: Plan;
  targets: number[];
}

/**
 * Copy the source day's meals and/or workout onto the target days, giving every copied meal and
 * exercise a fresh id so ticks and done state never leak between days. Returns the new plan and a
 * pre-copy snapshot for undo.
 *
 * Only toggled parts are copied: meals-only leaves target workouts untouched, workout-only leaves
 * meals untouched. The source day is assumed to be the edited version; the caller saves it first.
 */
export function copyDay(
  plan: Plan,
  sourceIndex: number,
  targetIndices: number[],
  options: CopyOptions,
): CopyResult {
  const snapshot: Plan = JSON.parse(JSON.stringify(plan));
  const sourceDay: PlanDay = plan.days[sourceIndex] ?? { meals: [] };

  const days = plan.days.map((d, i) => {
    if (!targetIndices.includes(i) || i === sourceIndex) return d;
    const copied: PlanDay = { ...d };
    if (options.meals) {
      copied.meals = sourceDay.meals.map((m) => ({ ...m, id: newId() }));
    }
    if (options.workout) {
      copied.workout = sourceDay.workout
        ? {
            ...sourceDay.workout,
            exercises: sourceDay.workout.exercises?.map((e) => ({ ...e, id: newId() })),
          }
        : undefined;
    }
    // Parts not toggled keep the target's existing content.
    if (!options.meals) copied.meals = d.meals;
    if (!options.workout) copied.workout = d.workout;
    return copied;
  });

  return { plan: { ...plan, days }, snapshot, targets: targetIndices };
}

/** Whether a day has anything planned (meals or a workout). */
export function dayHasContent(day: PlanDay | undefined): boolean {
  if (!day) return false;
  return day.meals.length > 0 || !!day.workout;
}

/** Format a list of weekday indices as "Tue, Thu" (or "Tue" for one). */
export function formatDayNames(indices: number[]): string {
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return indices.map((i) => names[i] ?? "").filter(Boolean).join(", ");
}
