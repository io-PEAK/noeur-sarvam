import React, { useCallback, useContext, useEffect, useLayoutEffect, useState } from "react";
import { type StyleProp, type TextStyle } from "react-native";
import { Text } from "@/components/ui/app-text";
import { cancelAnimation, Easing, runOnJS, useAnimatedReaction, useSharedValue, withDelay, withTiming, type EasingFunction, type SharedValue } from "react-native-reanimated";

import { PagerPageCtx, useCountProgress, usePageVisible } from "@/components/ui/page-visible";
import { formatCount } from "@/lib/count-format";

/** One easing instance so a re-render does not restart the count. */
const COUNT_EASING = Easing.out(Easing.cubic);

/** A new total eases onward from the digits already showing, without restarting at the start. */
function followCount(
  goal: SharedValue<number>,
  shown: SharedValue<number>,
  didRun: SharedValue<number>,
  next: number,
  duration: number,
  easing: EasingFunction,
  start: number,
  instant: boolean,
) {
  "worklet";
  goal.value = next;
  if (instant) {
    cancelAnimation(shown);
    shown.value = next;
    didRun.value = 1;
    return;
  }
  if (didRun.value !== 1) {
    shown.value = next * start;
    return;
  }
  shown.value = withTiming(next, { duration, easing });
}

function syncSpan(durationSv: SharedValue<number>, delaySv: SharedValue<number>, duration: number, delay: number) {
  "worklet";
  durationSv.value = duration;
  delaySv.value = delay;
}

function jumpCount(target: SharedValue<number>, next: number) {
  "worklet";
  target.value = next;
}

function syncVisibility(
  on: number,
  previous: number | null,
  oneShot: boolean,
  goal: SharedValue<number>,
  shown: SharedValue<number>,
  didRun: SharedValue<number>,
  start: number,
  delay: number,
  duration: number,
  easing: EasingFunction,
) {
  "worklet";
  if (on !== 1) {
    if (!oneShot) {
      cancelAnimation(shown);
      shown.value = goal.value * start;
      didRun.value = 0;
    }
    return;
  }
  if (previous != null && previous === 1) return;
  if (didRun.value === 1) {
    shown.value = goal.value;
    return;
  }
  didRun.value = 1;
  const next = goal.value;
  shown.value = next * start;
  const spec = { duration, easing };
  shown.value = delay > 0 ? withDelay(delay, withTiming(next, spec)) : withTiming(next, spec);
}

/** A JS number for callers that draw the count into a string. The clock itself stays on the UI thread. */
export function useCountUp(target: number, duration = 900, delay = 0, instant = false): number {
  const progress = useCountProgress(usePageVisible(), { duration, delay, instant });
  const [v, setV] = React.useState(instant ? target : 0);
  const write = React.useCallback((n: number) => setV(n), []);
  useAnimatedReaction(
    () => progress.value * target,
    (n) => {
      runOnJS(write)(n);
    },
  );
  return v;
}

interface CountUpProps {
  value: number;
  decimals?: number;
  duration?: number;
  delay?: number;
  prefix?: string;
  suffix?: string;
  style?: StyleProp<TextStyle>;
  /** Shared 0→1 clock. When omitted, the number keeps its own clock tied to page visibility. */
  progress?: SharedValue<number>;
  /** Skip the 0→final count entirely — for numbers that must be correct on the first frame. */
  instant?: boolean;
  /** Pace of the build-up. Defaults to ease-out; Home passes the same curve. */
  easing?: EasingFunction;
  /** Where the first painted frame begins, 0–1. Non-zero hides the held zero on page open. */
  start?: number;
  /** Count on first appearance only; later visits hold the final value. Defaults to on inside
   *  a pager page, off elsewhere. */
  once?: boolean;
  /** Extra pull-in on each side of a thousands comma, in em. */
  commaGap?: number;
}

/** Counts a number up on the UI clock and draws it as plain text. */
export function CountUp({ value, decimals = 0, duration = 900, delay = 0, prefix = "", suffix = "", style, progress, instant = false, easing = COUNT_EASING, start = 0, once, commaGap = 0 }: CountUpProps) {
  const visible = usePageVisible();
  const onPagerPage = useContext(PagerPageCtx);
  const oneShot = once ?? onPagerPage;
  const external = progress != null;
  const target = useSharedValue(value);
  const goal = useSharedValue(value);
  const shown = useSharedValue(instant ? value : value * start);
  const didRun = useSharedValue(instant ? 1 : 0);
  const durationSv = useSharedValue(duration);
  const delaySv = useSharedValue(delay);
  const seen = React.useRef(value);
  useEffect(() => {
    syncSpan(durationSv, delaySv, duration, delay);
  }, [duration, delay, durationSv, delaySv]);
  useLayoutEffect(() => {
    if (seen.current === value) return;
    seen.current = value;
    if (external) {
      jumpCount(target, value);
      return;
    }
    followCount(goal, shown, didRun, value, duration, easing, start, instant);
  }, [value, external, target, goal, shown, didRun, duration, easing, start, instant]);
  useAnimatedReaction(
    () => (visible.value === 1 ? 1 : 0),
    (on, prev) => {
      if (external || instant) return;
      syncVisibility(
        on,
        prev,
        oneShot,
        goal,
        shown,
        didRun,
        start,
        delaySv.value,
        durationSv.value,
        easing,
      );
    },
  );
  const [countText, setCountText] = useState(() =>
    formatCount(instant ? value : value * start, decimals),
  );
  const writeText = useCallback((next: string) => setCountText(next), []);
  useAnimatedReaction(
    () => {
      const n = external && progress ? target.value * progress.value : shown.value;
      return formatCount(n, decimals);
    },
    (now, prev) => {
      if (now !== prev) runOnJS(writeText)(now);
    },
  );
  return (
    <Text accessible={false} digits numberOfLines={1} commaGap={commaGap} style={style}>
      {prefix}
      {countText}
      {suffix}
    </Text>
  );
}
