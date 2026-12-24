/** Suggested daily steps when the person sets a goal in Settings. */
export const STEPS_GOAL = 10_000;
export const STEPS_GOAL_MIN = 1_000;
export const STEPS_GOAL_MAX = 50_000;

/** Null when unset or outside 1,000–50,000. */
export function normalizeStepsGoal(n: number | null | undefined): number | null {
  if (n == null || !Number.isFinite(n)) return null;
  const v = Math.round(n);
  if (v < STEPS_GOAL_MIN || v > STEPS_GOAL_MAX) return null;
  return v;
}

/** Unisex walking stride as a fraction of standing height. */
export const STRIDE_HEIGHT_RATIO = 0.415;

/** Easy-pace walking: about 3.5 METs, in kcal per kilogram per kilometre. */
export const WALK_KCAL_PER_KG_KM = 0.57;

export function strideMeters(heightCm: number): number {
  return (heightCm / 100) * STRIDE_HEIGHT_RATIO;
}

/** Distance from a step count. Null when height is missing or steps are empty. */
export function stepsToKm(steps: number, heightCm: number | null | undefined): number | null {
  if (heightCm == null || heightCm <= 0 || steps <= 0) return null;
  return (steps * strideMeters(heightCm)) / 1000;
}

/** Extra walking energy. Null when weight or distance is missing. */
export function walkBurnKcal(km: number, weightKg: number | null | undefined): number | null {
  if (weightKg == null || weightKg <= 0 || km <= 0) return null;
  return km * weightKg * WALK_KCAL_PER_KG_KM;
}

export function estimateWalk(steps: number, heightCm?: number | null, weightKg?: number | null) {
  const km = stepsToKm(steps, heightCm);
  const burnedKcal = km != null ? walkBurnKcal(km, weightKg) : null;
  return { km, burnedKcal };
}

export function formatSteps(n: number): string {
  return Math.round(Math.max(n, 0)).toLocaleString("en-US");
}

export function formatKm(km: number): string {
  if (km >= 10) return km.toFixed(0);
  return km.toFixed(1);
}

export function formatBurned(kcal: number): string {
  return `${Math.round(kcal)}`;
}
