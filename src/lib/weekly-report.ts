/** Weekly aggregates sent to the Cowork report agent; numbers only, never names or ids. */
export interface WeeklySummary {
  daysLogged: number;
  avgKcal: number | null;
  avgProteinG: number | null;
  waterDaysHit: number;
  waterGoalMl: number | null;
  workoutsCompleted: number;
  workoutsPlanned: number;
  sleepAvgHours: number | null;
  weightChangeKg: number | null;
}

export interface WeeklyDayInput {
  kcal: number;
  proteinG: number;
  waterMl: number;
  waterGoalMl: number | null;
  sleepHours: number | null;
  workoutDone: boolean;
  workoutPlanned: boolean;
  logged: boolean;
}

/** Averages over logged days only; unlogged days never count as zero intake. */
export function buildWeeklySummary(days: readonly WeeklyDayInput[], weights: readonly number[]): WeeklySummary {
  const round = (n: number) => Math.round(n * 10) / 10;
  const logged = days.filter((d) => d.logged);
  const avg = (pick: (d: WeeklyDayInput) => number | null): number | null => {
    const values = logged.map(pick).filter((v): v is number => v !== null && Number.isFinite(v));
    return values.length ? round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  };
  const waterGoal = days.find((d) => d.waterGoalMl)?.waterGoalMl ?? null;
  const firstWeight = weights.length ? weights[0] : null;
  const lastWeight = weights.length ? weights[weights.length - 1] : null;
  return {
    daysLogged: logged.length,
    avgKcal: avg((d) => d.kcal),
    avgProteinG: avg((d) => d.proteinG),
    waterDaysHit: days.filter((d) => d.waterGoalMl !== null && d.waterMl >= d.waterGoalMl).length,
    waterGoalMl: waterGoal,
    workoutsCompleted: days.filter((d) => d.workoutDone).length,
    workoutsPlanned: days.filter((d) => d.workoutPlanned).length,
    sleepAvgHours: avg((d) => d.sleepHours),
    weightChangeKg:
      firstWeight !== null && lastWeight !== null && weights.length > 1
        ? round(lastWeight - firstWeight)
        : null,
  };
}
