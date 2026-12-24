import type { EasingFunction } from "react-native-reanimated";

/** Named options for the entrance count clock; unset fields take the defaults below. */
export interface CountProgressOptions {
  duration?: number;
  delay?: number;
  /** Change it to recount while staying visible. */
  replay?: number;
  replayDuration?: number;
  instant?: boolean;
  easing?: EasingFunction;
  /** Where the first painted frame begins, 0–1. */
  start?: number;
  /** Count on first appearance only; unset defaults to one-shot inside a pager page. */
  once?: boolean;
}

/** Options with every default the old positional signature carried filled in. */
export interface ResolvedCountOptions {
  duration: number;
  delay: number;
  replay: number;
  replayDuration: number;
  instant: boolean;
  easing?: EasingFunction;
  start: number;
  once?: boolean;
}

/** Fills the defaults; easing and once stay unset for the hook to resolve in context. */
export function resolveCountOptions(options: CountProgressOptions = {}): ResolvedCountOptions {
  return {
    duration: options.duration ?? 900,
    delay: options.delay ?? 0,
    replay: options.replay ?? 0,
    replayDuration: options.replayDuration ?? 700,
    instant: options.instant ?? false,
    easing: options.easing,
    start: options.start ?? 0,
    once: options.once,
  };
}

export type ClockAction = "none" | "hold" | "run" | "runReplay" | "reset" | "stop";

/** Decides one entrance-clock reaction step without touching shared values. */
export function decideClockAction(input: {
  /** 1 while the page is painted, else 0. */
  on: number;
  /** Previous visibility, or null on the first reaction. */
  prevOn: number | null;
  /** The replay token changed since the previous reaction. */
  replayChanged: boolean;
  didRun: boolean;
  instant: boolean;
  oneShot: boolean;
}): ClockAction {
  "worklet";
  if (input.instant) return "none";
  const again = input.prevOn === 1 && input.on === 1 && input.replayChanged;
  const arrived = input.on === 1 && (input.prevOn == null || input.prevOn !== 1);
  if (arrived || again) {
    if (input.oneShot && input.didRun && !again) return "hold";
    return again ? "runReplay" : "run";
  }
  if (input.on === 0) return input.oneShot ? "stop" : "reset";
  return "none";
}
