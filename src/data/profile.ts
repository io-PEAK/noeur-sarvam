import type { Activity, Pace, Sex } from "@/lib/targets";
import { MEAL_TIMES_DEFAULT, readTimes, type MealTimes } from "@/lib/meal-windows";
import { SLEEP_GOAL_HOURS, normalizeSleepGoal } from "@/lib/sleep-time";
import { normalizeStepsGoal } from "@/lib/walk-energy";

/** Plan tier: every profile is Free until payments ship; the field exists for future
 *  server-side quotas and paywalls. */
export type PlanTier = "free" | "pro" | "max";

export interface UserProfile {
  /** Set once the first-run questions are answered. Undefined/false sends the user to onboarding. */
  onboarded?: boolean;
  sex?: Sex;
  age?: number;
  heightCm?: number;
  weightKg?: number;
  targetWeightKg?: number;
  activity?: Activity;
  pace?: Pace;
  /** Display name when there is no signed-in account (demo mode). Signed-in names live on the auth user. */
  name?: string;
  /** Small data-URL avatar on the profile doc. `undefined` falls back to the auth photo;
   *  `null` means deliberately removed. */
  photoURL?: string | null;
  /** Daily water goal in ml. Defaults to 2 L. */
  waterGoalMl?: number;
  /** Hours a night the sleep rings fill toward. Defaults to 8. */
  sleepGoalHours?: number;
  /** Daily step goal. Unset means Walk has no leftover and no 10k default. */
  stepsGoal?: number | null;
  /** Usual glass size in ml: when set, tapping the water tile logs that amount;
   *  null/undefined opens the log sheet instead. */
  glassMl?: number | null;
  /** Chosen on the last onboarding step; informational until payments enable the Worker's
   *  quota knob. */
  planTier?: PlanTier;
  reminders?: ReminderSettings;
  /** When this person's four meals usually happen. Missing or half-written means the defaults. */
  mealTimes?: MealTimes;
  diet: "veg" | "eggetarian" | "nonveg" | "vegan";
  cuisine: "indian" | "global" | "fusion";
  goal: "muscle" | "fatloss" | "recomp";
  targetCalories: number;
  targetProtein: number;
  targetCarbs: number;
  targetFat: number;
}

export interface ReminderSettings {
  enabled: boolean;
  morning: boolean;
  afternoon: boolean;
  snack: boolean;
  evening: boolean;
  morningTime: string;
  afternoonTime: string;
  snackTime: string;
  eveningTime: string;
}

export const DEFAULT_REMINDERS: ReminderSettings = {
  enabled: true,
  morning: true,
  afternoon: true,
  snack: true,
  evening: true,
  morningTime: "09:00",
  afternoonTime: "13:00",
  snackTime: "16:00",
  eveningTime: "19:00",
};

type Targets = Pick<UserProfile, "targetCalories" | "targetProtein" | "targetCarbs" | "targetFat">;

/** Fallback targets per goal, used only if body stats are missing. Onboarding computes real ones. */
export const GOAL_TARGETS: Record<UserProfile["goal"], Targets> = {
  muscle: { targetCalories: 2950, targetProtein: 135, targetCarbs: 340, targetFat: 75 },
  fatloss: { targetCalories: 2100, targetProtein: 130, targetCarbs: 180, targetFat: 55 },
  recomp: { targetCalories: 2600, targetProtein: 120, targetCarbs: 280, targetFat: 65 },
};

export const WATER_GOAL_DEFAULT_ML = 2000;

/** The times the meal card runs on, as stored (or as they fall back to). */
export function mealTimesOf(profile: Pick<UserProfile, "mealTimes"> | null | undefined): MealTimes {
  return readTimes(profile?.mealTimes);
}

export { MEAL_TIMES_DEFAULT };
export type { MealTimes };

export const DEFAULT_PROFILE: UserProfile = {
  onboarded: false,
  waterGoalMl: WATER_GOAL_DEFAULT_ML,
  sleepGoalHours: SLEEP_GOAL_HOURS,
  planTier: "free",
  reminders: DEFAULT_REMINDERS,
  mealTimes: MEAL_TIMES_DEFAULT,
  diet: "veg",
  cuisine: "indian",
  goal: "muscle",
  targetCalories: 2850,
  targetProtein: 140,
  targetCarbs: 320,
  targetFat: 70,
};

/** Firestore shape of users/{uid} — only the fields the client reads. */
export interface ProfileDoc {
  displayName?: string | null;
  photoURL?: string | null;
  diet?: UserProfile["diet"];
  cuisine?: UserProfile["cuisine"];
  goal?: UserProfile["goal"];
  onboarded?: boolean;
  waterGoalMl?: number;
  sleepGoalHours?: number;
  stepsGoal?: number | null;
  glassMl?: number | null;
  reminders?: ReminderSettings;
  mealTimes?: MealTimes;
  body?: Pick<UserProfile, "sex" | "age" | "heightCm" | "weightKg" | "targetWeightKg" | "activity" | "pace">;
  targets?: { calories?: number; protein?: number; carbs?: number; fat?: number };
}

export function profileFromDoc(prev: UserProfile, d: ProfileDoc): UserProfile {
  return {
    onboarded: d.onboarded ?? prev.onboarded,
    waterGoalMl: d.waterGoalMl ?? prev.waterGoalMl,
    sleepGoalHours: normalizeSleepGoal(d.sleepGoalHours ?? prev.sleepGoalHours),
    stepsGoal: d.stepsGoal !== undefined ? normalizeStepsGoal(d.stepsGoal) : prev.stepsGoal,
    glassMl: d.glassMl !== undefined ? d.glassMl : prev.glassMl,
    reminders: {
      ...DEFAULT_REMINDERS,
      ...(prev.reminders ?? {}),
      ...(d.reminders ?? {}),
    },
    mealTimes: readTimes({ ...prev.mealTimes, ...(d.mealTimes ?? {}) }),
    name: prev.name,
    planTier: prev.planTier, // local-only; entitlements will come from the server once payments run
    photoURL: d.photoURL !== undefined ? d.photoURL : prev.photoURL,
    sex: d.body?.sex ?? prev.sex,
    age: d.body?.age ?? prev.age,
    heightCm: d.body?.heightCm ?? prev.heightCm,
    weightKg: d.body?.weightKg ?? prev.weightKg,
    targetWeightKg: d.body?.targetWeightKg ?? prev.targetWeightKg,
    activity: d.body?.activity ?? prev.activity,
    pace: d.body?.pace ?? prev.pace,
    diet: d.diet ?? prev.diet,
    cuisine: d.cuisine ?? prev.cuisine,
    goal: d.goal ?? prev.goal,
    targetCalories: d.targets?.calories ?? prev.targetCalories,
    targetProtein: d.targets?.protein ?? prev.targetProtein,
    targetCarbs: d.targets?.carbs ?? prev.targetCarbs,
    targetFat: d.targets?.fat ?? prev.targetFat,
  };
}

/** Body fields for Firestore. Firestore rejects `undefined`, so only defined values are included. */
export function bodyToDoc(p: UserProfile): NonNullable<ProfileDoc["body"]> {
  const out: Record<string, unknown> = {};
  for (const k of ["sex", "age", "heightCm", "weightKg", "targetWeightKg", "activity", "pace"] as const) {
    if (p[k] !== undefined) out[k] = p[k];
  }
  return out as NonNullable<ProfileDoc["body"]>;
}
