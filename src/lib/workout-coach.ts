import { exerciseLabel, splitSetsReps } from "@/lib/workout-items";

/** The minimum a workout row needs for the coach: its id, its text and whether it is ticked. */
export interface CoachItem {
  id: string;
  text: string;
  done: boolean;
}

export interface CoachExercise {
  id: string;
  name: string;
  /** The exercise as written, e.g. "Push ups: 3 × 6–15". */
  text: string;
  sets: number;
  reps: string;
  done: boolean;
}

export type CoachStep =
  | { kind: "set"; exerciseIndex: number; set: number }
  | { kind: "rest"; exerciseIndex: number; set: number; restSeconds: number }
  | { kind: "done" };

/** Where the coach is in the session; stable while the pending list changes underneath it. */
export type CoachCursor =
  | { kind: "set" | "rest"; exerciseId: string; set: number }
  | { kind: "done" };

export const COACH_REST_SECONDS = 60;

/** Whether the reps text names a duration ("30–60 sec", "1 min", "45s") rather than reps. */
export const isTimedReps = (reps: string) =>
  /\b(?:sec|secs|seconds?|min|mins|minutes?)\b|\b\d+(?:\.\d+)?\s*s\b/i.test(reps);

/** Seconds a timed hold runs for (the top of a range), or null for a reps-based set. */
export function timedSetSeconds(reps: string): number | null {
  if (!isTimedReps(reps)) return null;
  const m = /(\d+(?:\.\d+)?)(?:\s*[–—-]\s*(\d+(?:\.\d+)?))?\s*(sec(?:ond)?s?|s|min(?:ute)?s?|m)\b/i.exec(reps);
  if (!m) return null;
  const unit = m[3].toLowerCase();
  const seconds = Number(m[2] ?? m[1]) * (unit.startsWith("m") ? 60 : 1);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.round(seconds);
}

/** Reads each row's sets and reps; a row without a set scheme is one set. */
export function parseCoachExercises(items: readonly CoachItem[]): CoachExercise[] {
  return items.map((item) => {
    const { name, details } = exerciseLabel(item.text);
    const { sets, reps } = splitSetsReps(details);
    const n = Number.parseInt(sets, 10);
    return {
      id: item.id,
      name: name || item.text,
      text: item.text,
      sets: Number.isFinite(n) && n > 0 ? Math.min(n, 12) : 1,
      reps: reps || details,
      done: item.done,
    };
  });
}

/**
 * The remaining session: each undone exercise's sets, with a rest before every exercise after
 * the first and between its sets. A rest belongs to the exercise it leads into, so ticking the
 * previous exercise never drops the rest that comes before the next one.
 */
export function buildCoachSteps(exercises: readonly CoachExercise[]): CoachStep[] {
  const steps: CoachStep[] = [];
  const pending = exercises.map((e, i) => ({ e, i })).filter(({ e }) => !e.done);
  pending.forEach(({ e, i }, k) => {
    if (k > 0) steps.push({ kind: "rest", exerciseIndex: i, set: 0, restSeconds: COACH_REST_SECONDS });
    for (let set = 1; set <= e.sets; set++) {
      steps.push({ kind: "set", exerciseIndex: i, set });
      if (set < e.sets) steps.push({ kind: "rest", exerciseIndex: i, set, restSeconds: COACH_REST_SECONDS });
    }
  });
  steps.push({ kind: "done" });
  return steps;
}

export function stepKey(step: CoachStep, exercises: readonly CoachExercise[]): CoachCursor {
  if (step.kind === "done") return { kind: "done" };
  return { kind: step.kind, exerciseId: exercises[step.exerciseIndex]?.id ?? "", set: step.set };
}

export function sameCursor(a: CoachCursor, b: CoachCursor): boolean {
  if (a.kind === "done" || b.kind === "done") return a.kind === b.kind;
  return a.kind === b.kind && a.exerciseId === b.exerciseId && a.set === b.set;
}

/** The next set step after `index`, skipping rests. */
export function nextSetStep(steps: readonly CoachStep[], index: number): Extract<CoachStep, { kind: "set" }> | null {
  for (let i = index + 1; i < steps.length; i++) {
    const s = steps[i];
    if (s.kind === "set") return s;
  }
  return null;
}

/** Reads a reps range out loud: "6–15" → "6 to 15", "30–60 sec" → "30 to 60 seconds". */
export function spokenReps(reps: string): string {
  return reps
    .replace(/(\d)\s*[–—-]\s*(\d)/g, "$1 to $2")
    .replace(/\bsecs?\b|\bseconds?\b/gi, "seconds")
    .replace(/\bmins?\b|\bminutes?\b/gi, "minutes")
    .replace(/\breps?\b/gi, "reps")
    .replace(/\b1 minutes\b/g, "1 minute")
    .replace(/\b1 seconds\b/g, "1 second")
    .replace(/\s+/g, " ")
    .trim();
}

/** What the coach says for a step: the exercise and set, the rest, or the finish line. */
export function coachCue(
  step: CoachStep,
  exercises: readonly CoachExercise[],
  steps: readonly CoachStep[],
  index: number,
): string {
  if (step.kind === "done") return "Workout complete. Nice work — you showed up today.";
  const ex = exercises[step.exerciseIndex];
  if (!ex) return "";
  if (step.kind === "rest") {
    if (step.set === 0) return `Rest ${step.restSeconds} seconds. Next up: ${ex.name}.`;
    const next = nextSetStep(steps, index);
    if (next) return `Rest ${step.restSeconds} seconds. Next: set ${next.set} of ${ex.sets}.`;
    return `Rest ${step.restSeconds} seconds.`;
  }
  const earlierSet = steps.slice(0, index).some((s) => s.kind === "set");
  const intro = step.set === 1 ? (earlierSet ? `Next up: ${ex.name}.` : `First up: ${ex.name}.`) : `${ex.name}.`;
  const spoken = ex.reps ? spokenReps(ex.reps) : "";
  const reps = spoken ? (isTimedReps(ex.reps) || /\breps?$/i.test(spoken) ? ` ${spoken}.` : ` ${spoken} reps.`) : "";
  return `${intro} Set ${step.set} of ${ex.sets}.${reps}`;
}

/** "1:05" for a countdown or elapsed clock. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "1:05" for a rest countdown. */
export const formatRest = formatClock;
