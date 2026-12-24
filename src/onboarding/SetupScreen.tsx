import React, { useEffect, useState } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { AnimatedText, Text } from "@/components/ui/app-text";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/theme/theme-context";
import { Spinner } from "@/components/ui/spinner";
import { useDisplayName } from "@/hooks/use-display-name";
import { BODY_MED, SERIF } from "@/auth/auth-tokens";
import { setupLines, type SetupSummary } from "@/lib/setup-lines";
import { haptics } from "@/lib/haptics";

const CROSS_MS = 250;
const SWEEP_MS = 1100;
const ENTER_MS = 400;
const EXIT_MS = 400;
const HOLD_MS = 500;
/** Longest a line stays up; the time budget divides the rest so a short run still lingers. */
const LINE_MS = 1050;
const LINE_BUDGET_MS = 5500;
/** The shortened run for reduce motion. */
const REDUCED_BUDGET_MS = 2600;
const MAX_WIDTH = 560;
/** Characters of soft falloff either side of the sweep's brightest point. */
const FALL_CELLS = 4;

/**
 * The one screen between onboarding and Home: reports what the app is doing with what the
 * person chose, covers the status bar and home indicator, and dissolves into the app when the
 * last line lands. It never schedules reminders or asks a permission; saving the profile does.
 */
export function SetupScreen({ summary, onDone }: { summary: SetupSummary; onDone: () => void }) {
  const { colors: c } = useAppTheme();
  const { first } = useDisplayName();
  /** Reanimated's reduce motion flag, which is what the app's looping animations read. */
  const reduce = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  /** One promise per line, from what this run saved. Reduce motion keeps the first and last
   *  line with plain fades, since the churn of short-lived lines is motion of its own. */
  const lines = setupLines(
    { goal: summary.goal, targetCalories: summary.targetCalories, waterGoalMl: summary.waterGoalMl },
    { plan: summary.plan },
    summary.reminders,
  );
  const visible = reduce ? [lines[0], lines[lines.length - 1]] : lines;
  const perLine = Math.min(
    LINE_MS,
    Math.floor((reduce ? REDUCED_BUDGET_MS : LINE_BUDGET_MS) / visible.length),
  );

  const [idx, setIdx] = useState(0);
  const [exiting, setExiting] = useState(false);
  const fade = useSharedValue(1);

  // One chain of timeouts; each step parks exactly one timer and cleans it up on its
  // way out, so nothing survives unmount.
  useEffect(() => {
    if (exiting) return;
    if (idx < visible.length - 1) {
      const t = setTimeout(() => setIdx((i) => i + 1), perLine);
      return () => clearTimeout(t);
    }
    haptics.success();
    const t = setTimeout(() => setExiting(true), HOLD_MS);
    return () => clearTimeout(t);
  }, [exiting, idx, perLine, visible.length]);

  // The dissolve: the screen fades out, and onDone fires only when the animation finishes, so
  // the app never pops through a half-faded screen.
  useEffect(() => {
    if (!exiting) return;
    fade.value = withTiming(0, { duration: EXIT_MS }, (done) => {
      if (done) runOnJS(onDone)();
    });
  }, [exiting, fade, onDone]);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  // "there" and the demo "Guest" would greet nobody.
  const greetingName = first === "there" || first === "Guest" ? "" : first;
  const top = Math.max(insets.top + 8, Math.round(height * 0.15));

  return (
    <Animated.View style={[styles.root, { backgroundColor: c.background }, fadeStyle]}>
      <LinearGradient
        colors={c.setup.stops}
        locations={[0, 0.55, 0.8, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={[styles.column, { maxWidth: MAX_WIDTH, paddingTop: top, paddingLeft: 28 + insets.left, paddingRight: 28 + insets.right }]}>
        <AnimatedText entering={FadeInDown.duration(ENTER_MS)} style={[styles.greeting, { color: c.text }]}>
          {greetingName ? "Welcome," : "Welcome"}
        </AnimatedText>
        {greetingName ? (
          <AnimatedText
            entering={FadeInDown.duration(ENTER_MS).delay(100)}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[styles.greeting, { color: c.text }]}
          >
            {greetingName}
          </AnimatedText>
        ) : null}
        <Animated.View entering={FadeIn.duration(CROSS_MS).delay(250)} style={styles.slot} accessibilityLiveRegion="polite">
          {visible[idx] !== undefined && (
            <Animated.View
              key={`${idx}:${visible[idx]}`}
              entering={FadeIn.duration(CROSS_MS)}
              exiting={FadeOut.duration(CROSS_MS)}
              style={StyleSheet.absoluteFill}
            >
              {reduce ? (
                <Text style={[styles.status, { color: c.textTertiary }]}>{visible[idx]}</Text>
              ) : Platform.OS === "web" ? (
                <PulseLine text={visible[idx]} base={c.textTertiary} />
              ) : (
                <ShimmerLine text={visible[idx]} base={c.textTertiary} highlight={c.text} />
              )}
            </Animated.View>
          )}
        </Animated.View>
      </View>
      <Animated.View
        entering={FadeIn.duration(300).delay(400)}
        accessible
        accessibilityLabel="Setting up"
        style={[styles.spinner, { bottom: insets.bottom + 56 }]}
      >
        <Spinner size="xl" color={c.text} />
      </Animated.View>
    </Animated.View>
  );
}

/** One status line, drawn character by character so a band of ink can sweep across it. One
 *  shared value drives the line; each character's colour follows its distance from the band,
 *  with four characters of falloff. Metrics match a plain Text so wrapping lands the same. */
function ShimmerLine({ text, base, highlight }: { text: string; base: string; highlight: string }) {
  const sweep = useSharedValue(-FALL_CELLS);
  useEffect(() => {
    sweep.value = withRepeat(
      withTiming(text.length + FALL_CELLS, { duration: SWEEP_MS, easing: Easing.linear }),
      -1,
      false,
    );
  }, [sweep, text]);
  return (
    <Text style={styles.status}>
      {Array.from(text).map((ch, i) => (
        <ShimmerChar key={i} ch={ch} i={i} sweep={sweep} base={base} highlight={highlight} />
      ))}
    </Text>
  );
}

function ShimmerChar({
  ch,
  i,
  sweep,
  base,
  highlight,
}: {
  ch: string;
  i: number;
  sweep: SharedValue<number>;
  base: string;
  highlight: string;
}) {
  const style = useAnimatedStyle(() => ({
    color: interpolateColor(sweep.value, [i - FALL_CELLS, i, i + FALL_CELLS], [base, highlight, base]),
  }));
  return <AnimatedText style={style}>{ch}</AnimatedText>;
}

/** The reduce-motion line, pulsing between 0.55 and 1: one animated style per line instead of
 *  per character, so web stays smooth. */
function PulseLine({ text, base }: { text: string; base: string }) {
  const breathe = useSharedValue(0);
  useEffect(() => {
    breathe.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [breathe]);
  const style = useAnimatedStyle(() => ({ opacity: 0.55 + 0.45 * breathe.value }));
  return <AnimatedText style={[styles.status, { color: base }, style]}>{text}</AnimatedText>;
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  column: { flex: 1 },
  /** The greeting: the signed-out front door's serif, oversized and left. */
  greeting: {
    fontFamily: SERIF,
    fontSize: 46,
    lineHeight: 52,
    letterSpacing: -0.5,
  },
  /** Two lines of status text, reserved so a swap never pushes the layout around. */
  slot: {
    height: 56,
    marginTop: 24,
    alignSelf: "stretch",
  },
  status: {
    fontFamily: BODY_MED,
    fontSize: 19,
    lineHeight: 27,
  },
  spinner: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
});
