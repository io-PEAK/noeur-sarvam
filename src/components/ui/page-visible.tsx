import { createContext, useContext, useEffect } from "react";
import {
  Easing,
  cancelAnimation,
  makeMutable,
  runOnJS,
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withTiming,
  type EasingFunction,
  type SharedValue,
} from "react-native-reanimated";
import {
  decideClockAction,
  resolveCountOptions,
  type CountProgressOptions,
} from "@/lib/entrance-clock";

/** 1 while any part of this pager page is on screen, else 0. Null outside a pager. */
export const PageVisibleCtx = createContext<SharedValue<number> | null>(null);

const shared = globalThis as typeof globalThis & { __noeurAppRevealed?: SharedValue<number> };
/** 0 until the launch splash is gone; one instance across a dev reload. */
export const appRevealed = (shared.__noeurAppRevealed ??= makeMutable(0));

/** Native splash fade duration, matching expo-splash-screen's default. */
export const SPLASH_FADE_MS = 400;

/** Start the reveal clock after the splash fade; `onRevealed` runs on the JS thread when it lands. */
export function revealApp(onRevealed?: () => void) {
  appRevealed.value = withDelay(
    SPLASH_FADE_MS,
    withTiming(1, { duration: 1 }, (finished) => {
      if (finished && onRevealed) runOnJS(onRevealed)();
    }),
  );
}

/** The tab crossfade, 0 while the screen is covered. Null outside a tab screen. */
export const ScreenOpacityCtx = createContext<SharedValue<number> | null>(null);

/** True inside a pager page. Entrance clocks there hold their finished value when the page is
 *  revisited: replaying a whole page of counters is what made tab switches stutter. */
export const PagerPageCtx = createContext(false);

/** Range clock for the active Analyze page; null on every other page. */
export const RangeClockCtx = createContext<SharedValue<number> | null>(null);

/** 1 while this page is painted — including the crossfade hold after it loses focus — and the
 *  launch splash is gone. */
export function usePageVisible(): SharedValue<number> {
  const page = useContext(PageVisibleCtx);
  const screen = useContext(ScreenOpacityCtx);
  return useDerivedValue(() => {
    const onPage = page ? page.value : 1;
    const onScreen = screen ? screen.value : 1;
    return onPage === 1 && onScreen > 0.02 && appRevealed.value === 1 ? 1 : 0;
  }) as SharedValue<number>;
}

/** The curve every entrance count shares unless a caller brings its own. */
const DEFAULT_EASING = Easing.out(Easing.cubic);

/** Restarts a shared clock value from zero; reduced motion lands on the finished value. */
export function restartClock(
  clock: SharedValue<number>,
  reduce: boolean,
  options: { duration: number; easing?: EasingFunction },
) {
  if (reduce) {
    clock.value = 1;
    return;
  }
  clock.value = 0;
  clock.value = withTiming(1, { duration: options.duration, easing: options.easing ?? DEFAULT_EASING });
}

/** The shared 0→1 clock, with an optional Analyze range multiplier. */
function useProgressClock(
  visible: SharedValue<number> | null,
  options: CountProgressOptions,
  rangeClock: SharedValue<number> | null,
) {
  const { duration, delay, replay, replayDuration, instant, start, once } = resolveCountOptions(options);
  const easing = options.easing ?? DEFAULT_EASING;
  const onPagerPage = useContext(PagerPageCtx);
  const oneShot = once ?? onPagerPage;
  // `instant` numbers start and stay finished. Otherwise the first painted frame sits a little
  // into the count, so a page opens on motion instead of a held zero.
  const progress = useSharedValue(instant ? 1 : start);
  const didRun = useSharedValue(false);
  const replaySV = useSharedValue(replay);
  const durationSV = useSharedValue(duration);
  const delaySV = useSharedValue(delay);
  const replayDurationSV = useSharedValue(replayDuration);
  // Props reach the UI thread after commit. Reading or writing `.value` in the hook body is a
  // render-time shared-value access: Reanimated warns on every render, and that console work
  // stalled fast tab switches. The animated reaction restarts the count on `replay`, so no
  // reset is needed here.
  useEffect(() => {
    durationSV.value = duration;
    delaySV.value = delay;
    replayDurationSV.value = replayDuration;
  }, [duration, delay, replayDuration, durationSV, delaySV, replayDurationSV]);
  useEffect(() => {
    replaySV.value = replay;
  }, [replay, replaySV]);
  useAnimatedReaction(
    () => ({ on: visible ? visible.value : 1, replay: replaySV.value }),
    (now, prev) => {
      const action = decideClockAction({
        on: now.on,
        prevOn: prev == null ? null : prev.on,
        replayChanged: prev != null && now.replay !== prev.replay,
        didRun: didRun.value,
        instant,
        oneShot,
      });
      if (action === "hold") {
        progress.value = 1;
        return;
      }
      if (action === "run" || action === "runReplay") {
        didRun.value = true;
        const ms = action === "runReplay" ? replayDurationSV.value : durationSV.value;
        const wait = action === "runReplay" ? 0 : delaySV.value;
        progress.value = start;
        progress.value =
          wait > 0
            ? withDelay(wait, withTiming(1, { duration: ms, easing }))
            : withTiming(1, { duration: ms, easing });
      } else if (action === "reset") {
        cancelAnimation(progress);
        progress.value = start;
      } else if (action === "stop") {
        cancelAnimation(progress);
      }
    },
  );
  // Active Analyze pages multiply in the range clock; other pages keep their settled clock.
  return useDerivedValue(() => (rangeClock && !instant ? progress.value * rangeClock.value : progress.value));
}

/** 0→1 clock on visibility; replay recounts, once holds the finished value on return visits. */
export function useCountProgress(visible: SharedValue<number> | null, options?: CountProgressOptions) {
  return useProgressClock(visible, options ?? {}, useContext(RangeClockCtx));
}

/** Same entrance clock without the range multiplier. */
export function useOwnCountProgress(visible: SharedValue<number> | null, options?: CountProgressOptions) {
  return useProgressClock(visible, options ?? {}, null);
}
