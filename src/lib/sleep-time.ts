/**
 * The sleep wheels' arithmetic, in its own module: the sheet and tests both import it, and it
 * must stay free of React Native and storage imports so the Node test runner can load it.
 *
 * Sleep is stored as a float of hours (7.5 = 7h 30m). The wheels work in minutes on a 5-minute
 * grid; a minute-per-row wheel is too long to flick through and sleep is never tracked that finely.
 */

export const SLEEP_STEP_MINUTES = 5;
/** The shortest night the wheels allow, so 0h 00m can never be logged. */
export const MIN_SLEEP_MINUTES = 30;
/** The longest night: a full day. */
export const MAX_SLEEP_MINUTES = 24 * 60;
/** Nothing logged yet — the same default the old stepper used. */
export const DEFAULT_SLEEP_HOURS = 7.5;
/** What a night is measured against until the person picks their own. */
export const SLEEP_GOAL_HOURS = 8;
/** Hours on the sleep-goal wheel: 00 through 24, the longest night that can be logged. */
export const SLEEP_GOAL_HOUR_OPTIONS = Array.from({ length: MAX_SLEEP_MINUTES / 60 + 1 }, (_, i) =>
  String(i).padStart(2, "0"),
);
/** Minutes on the same 5-minute grid as the meal-time wheel and the sleep log. */
export const SLEEP_GOAL_MINUTE_OPTIONS = Array.from({ length: 60 / SLEEP_STEP_MINUTES }, (_, i) =>
  String(i * SLEEP_STEP_MINUTES).padStart(2, "0"),
);

/** A stored goal, or the 8h default when the account has never chosen one. */
export function normalizeSleepGoal(value: number | undefined | null): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return SLEEP_GOAL_HOURS;
  const minutes = clampSleepMinutes(Math.round((value * 60) / SLEEP_STEP_MINUTES) * SLEEP_STEP_MINUTES);
  return minutes / 60;
}

/** 8 → "8h", 7.5 → "7h 30m", 56 → "56h". `padMinutes` keeps "8h 00m" for the goal badge. */
export function formatSleepGoal(hours: number, padMinutes = false): string {
  const total = Math.max(Math.round(hours * 60), 0);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h <= 0) return `${m}m`;
  if (m === 0) return padMinutes ? `${h}h 00m` : `${h}h`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/** Stored hours → the "HH:MM" the time wheel opens on. */
export function sleepGoalToClock(hours: number): string {
  const total = Math.round(normalizeSleepGoal(hours) * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** The wheel's "HH:MM" → hours to store. */
export function clockToSleepGoal(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return normalizeSleepGoal((Number.isFinite(h) ? h : 0) + (Number.isFinite(m) ? m : 0) / 60);
}

/** Clamp a minute count into the loggable band. */
export function clampSleepMinutes(total: number): number {
  return Math.min(MAX_SLEEP_MINUTES, Math.max(MIN_SLEEP_MINUTES, total));
}

export interface SleepParts {
  /** Whole hours, 0–24. */
  h: number;
  /** Minutes on the 5-minute grid, 0–55. */
  m: number;
}

export function selectSleepHour(parts: SleepParts, hour: number): SleepParts {
  if (hour === MAX_SLEEP_MINUTES / 60) return { h: hour, m: 0 };
  if (hour === 0 && parts.m < MIN_SLEEP_MINUTES) return { h: 0, m: MIN_SLEEP_MINUTES };
  return { h: hour, m: parts.m };
}

export function selectSleepMinute(parts: SleepParts, minute: number): SleepParts {
  if (parts.h === MAX_SLEEP_MINUTES / 60) return { h: parts.h, m: 0 };
  if (parts.h === 0 && minute < MIN_SLEEP_MINUTES) return { h: 0, m: MIN_SLEEP_MINUTES };
  return { h: parts.h, m: minute };
}

/** Stored hours → wheel parts: minutes snap to the nearest 5, carrying into the hour. */
export function splitSleep(hours: number): SleepParts {
  const total = clampSleepMinutes(Math.round((hours * 60) / SLEEP_STEP_MINUTES) * SLEEP_STEP_MINUTES);
  return { h: Math.floor(total / 60), m: total % 60 };
}

/** Wheel parts → the float of hours to store. */
export function joinSleep(h: number, m: number): number {
  return clampSleepMinutes(h * 60 + m) / 60;
}
