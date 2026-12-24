import type { Dispatch, SetStateAction } from "react";
import type { PlanDay, PlanWorkout } from "@/data/plan";

/** Deep copy of one day, so drafts and snapshots never alias saved data. */
export function cloneDay(day: PlanDay | undefined): PlanDay {
  return day ? (JSON.parse(JSON.stringify(day)) as PlanDay) : { meals: [] };
}

/** Deep copy of the whole week, used for the initial draft and undo snapshots. */
export function cloneDays(days: readonly PlanDay[]): PlanDay[] {
  return days.map((d) => cloneDay(d));
}

/** The template edits day zero only; a week edits the day the person picked. */
export function resolveDayIndex(isTemplate: boolean, index: number): number {
  return isTemplate ? 0 : index;
}

/** Applies an update to one day, leaving every other day's object untouched. */
export function applyDayUpdate(
  drafts: PlanDay[] | null,
  index: number,
  updater: SetStateAction<PlanDay>,
): PlanDay[] | null {
  if (!drafts) return null;
  const current = drafts[index] ?? { meals: [] };
  const next = typeof updater === "function" ? (updater as (d: PlanDay) => PlanDay)(current) : updater;
  const copy = drafts.slice();
  copy[index] = next;
  return copy;
}

/** True when any draft day differs from the saved week; a missing day compares as empty. */
export function isWeekDirty(drafts: PlanDay[] | null, currentDays: readonly PlanDay[] | null): boolean {
  if (!drafts || !currentDays) return false;
  return drafts.some((d, i) => JSON.stringify(d) !== JSON.stringify(currentDays[i] ?? { meals: [] }));
}

/** Workouts parked while their day is a rest day, keyed by day index. */
export function createParkedWorkouts() {
  const parked: Record<number, PlanWorkout> = {};
  return {
    park: (index: number, workout: PlanWorkout) => {
      parked[index] = workout;
    },
    take: (index: number): PlanWorkout | undefined => {
      const taken = parked[index];
      delete parked[index];
      return taken;
    },
  };
}

export type ParkedWorkouts = ReturnType<typeof createParkedWorkouts>;

/** One day's editing surface: update it, park its workout, take the parked one back. */
export interface DayHandle {
  index: number;
  update: Dispatch<SetStateAction<PlanDay>>;
  parkWorkout: (workout: PlanWorkout) => void;
  takeParkedWorkout: () => PlanWorkout | undefined;
}

/** Binds an update callback and the parked-workout store to a single day. */
export function createDayHandle(deps: {
  index: number;
  update: Dispatch<SetStateAction<PlanDay>>;
  parked: ParkedWorkouts;
}): DayHandle {
  const { index, update, parked } = deps;
  return {
    index,
    update,
    parkWorkout: (workout) => parked.park(index, workout),
    takeParkedWorkout: () => parked.take(index),
  };
}
