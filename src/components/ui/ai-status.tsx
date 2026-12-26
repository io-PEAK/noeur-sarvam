import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View, type TextStyle } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Brain, MessageCircleQuestionMark, PenLine } from "lucide-react-native";
import { useAppTheme } from "@/theme/theme-context";

/**
 * Status line shown while a reply is in flight. Stages follow stream events: "reviewing" while a
 * plan is read, "thinking" until the first token, "responding" until the stream ends. Labels only
 * advance and hold a minimum beat, and the row stays mounted so a swap cannot remount the mark.
 */

export type AiStage = "reviewing" | "thinking" | "clarifying" | "responding";

/** Labels only ever move forward, in this order. */
const STAGE_AT: AiStage[] = ["reviewing", "thinking", "clarifying", "responding"];
const STAGE_RANK: Record<AiStage, number> = { reviewing: 0, thinking: 1, clarifying: 2, responding: 3 };
/** Minimum time a label stays up; faster swaps read as a flicker. */
const MIN_LABEL_MS = 900;

/** The further-along of two stages. A late timer must never walk the row back to "Thinking". */
export const laterStage = (a: AiStage, b: AiStage): AiStage => (STAGE_RANK[b] > STAGE_RANK[a] ? b : a);

/** Sweep duration, minimum slit width, and the wait after which the elapsed clock appears. */
const SWEEP_MS = 1400;
const MIN_SLIT = 36;
const ELAPSED_AFTER = 6;

export const fmtElapsed = (s: number) =>
  s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;

// Probed once per app: a component mounting after the first answer needs the setting on its first
// render, or it replays its entry animation a frame later. Assume reduce is on until the system answers.
let reduceMotion = true;
let reduceMotionKnown = false;
const reduceMotionProbe = AccessibilityInfo.isReduceMotionEnabled().then((v) => {
  reduceMotion = v;
  reduceMotionKnown = true;
});
const reduceMotionWatchers = new Set<(v: boolean) => void>();
AccessibilityInfo.addEventListener("reduceMotionChanged", (v) => {
  reduceMotion = v;
  reduceMotionKnown = true;
  reduceMotionWatchers.forEach((w) => w(v));
});

/** Honours the system "reduce motion" setting: everything below renders its resting pose instead. */
export function useReduceMotion() {
  const [reduce, setReduce] = useState(reduceMotion);
  useEffect(() => {
    reduceMotionWatchers.add(setReduce);
    if (!reduceMotionKnown) reduceMotionProbe.then(() => setReduce(reduceMotion));
    return () => {
      reduceMotionWatchers.delete(setReduce);
    };
  }, []);
  return reduce;
}

function Metaballs({ color, animate }: { color: string; animate: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (!animate) {
      t.value = 0;
      return;
    }
    // t: 0 = merged blob (resting), 1 = two droplets apart. withRepeat(reverse) oscillates between
    // the initial value and the target, so rest must be 0 or the blobs never fully merge again.
    t.value = withRepeat(withTiming(1, { duration: 620, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [animate, t]);
  // The neck is a scaled bar hidden inside the merged blob at rest: react-native-svg has no
  // filters, so this stands in for a blur/contrast goo effect.
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: -3.5 * t.value }] }));
  const b = useAnimatedStyle(() => ({ transform: [{ translateX: 3.5 * t.value }] }));
  const neck = useAnimatedStyle(() => ({
    width: 2 + 4 * t.value,
    transform: [{ scaleY: 1 - 0.5 * t.value }],
  }));
  return (
    <View style={styles.balls}>
      <Animated.View style={[styles.neck, { backgroundColor: color }, neck]} />
      <Animated.View style={[styles.ball, styles.ballA, { backgroundColor: color }, a]} />
      <Animated.View style={[styles.ball, styles.ballB, { backgroundColor: color }, b]} />
    </View>
  );
}

function Pen({ color, animate }: { color: string; animate: boolean }) {
  const w = useSharedValue(0);
  useEffect(() => {
    if (!animate) return;
    w.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 430, easing: Easing.inOut(Easing.quad) }),
        withTiming(-1, { duration: 430, easing: Easing.inOut(Easing.quad) }),
        withTiming(0, { duration: 320, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
      false,
    );
  }, [animate, w]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${w.value * 9}deg` }] }));
  return (
    <Animated.View style={style}>
      <PenLine size={15} color={color} />
    </Animated.View>
  );
}

/** A 3 × 3 Bayer order: the dots light up in a weave rather than row by row. */
const BAYER_3 = [0, 7, 3, 6, 4, 2, 8, 5, 1];

function DitherDot({
  color,
  animate,
  order,
  progress,
}: {
  color: string;
  animate: boolean;
  order: number;
  progress: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => {
    const phase = (progress.value + order / BAYER_3.length) % 1;
    return { opacity: animate ? 0.25 + 0.75 * phase : 0.7 };
  });
  return <Animated.View style={[styles.ditherDot, { backgroundColor: color }, style]} />;
}

/** Nine dots shown while a plan is read, sized to sit beside the metaballs. */
function Dither({ color, animate }: { color: string; animate: boolean }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    if (!animate) {
      progress.value = 0;
      return;
    }
    progress.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1, false);
  }, [animate, progress]);
  return (
    <View style={styles.dither}>
      {BAYER_3.map((order, index) => (
        <DitherDot key={index} color={color} animate={animate} order={order} progress={progress} />
      ))}
    </View>
  );
}

/** One word: a light base plus the dark copy visible only inside the sliding slit. */
function Word({
  text,
  base,
  ink,
  animate,
  sweep,
  width,
  labelStyle,
}: {
  text: string;
  base: string;
  ink: string;
  animate: boolean;
  sweep: SharedValue<number>;
  width: number;
  labelStyle?: TextStyle;
}) {
  const w = width;
  const slit = Math.max(MIN_SLIT, w * 0.4);
  // The window enters from the left and exits right; the dark copy counter-translates by the
  // same amount so its glyphs never drift against the base.
  const win = useAnimatedStyle(
    () => ({ transform: [{ translateX: -slit + sweep.value * (w + slit) }] }),
    [w, slit],
  );
  const inner = useAnimatedStyle(
    () => ({ transform: [{ translateX: slit - sweep.value * (w + slit) }] }),
    [w, slit],
  );
  const type: TextStyle[] = labelStyle ? [styles.label, labelStyle] : [styles.label];
  if (w <= 0) {
    return (
      <Text style={[type, { color: base }]} numberOfLines={1}>
        {text}
      </Text>
    );
  }
  return (
    <>
      <Text style={[type, { color: base }]} numberOfLines={1}>
        {text}
      </Text>
      {animate ? (
        <Animated.View pointerEvents="none" style={[styles.slit, { width: slit }, win]}>
          <Animated.View style={[styles.slitInner, inner, { width: w }]}>
            <Text style={[type, { color: ink, width: w }]} numberOfLines={1}>
              {text}
            </Text>
          </Animated.View>
        </Animated.View>
      ) : null}
    </>
  );
}

/** Label layer: one sweep runs the whole time; a swap only cross-fades the words. */
function lineBox(style: TextStyle | TextStyle[]) {
  const flat = StyleSheet.flatten(style) ?? {};
  const lh = flat.lineHeight;
  return typeof lh === "number" ? lh : 20;
}

function Shimmer({
  text,
  base,
  ink,
  animate,
  sweepMs = SWEEP_MS,
  labelStyle,
  stable,
}: {
  text: string;
  base: string;
  ink: string;
  animate: boolean;
  sweepMs?: number;
  labelStyle?: TextStyle;
  /** Skip cross-fade when the label is fixed (voice status). */
  stable?: boolean;
}) {
  const type: TextStyle[] = labelStyle ? [styles.label, labelStyle] : [styles.label];
  const boxH = lineBox(type);
  const [width, setWidth] = useState(0);
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (!animate) {
      sweep.value = 0;
      return;
    }
    sweep.value = withRepeat(
      withTiming(1, { duration: sweepMs, easing: Easing.inOut(Easing.sin) }),
      -1,
      false,
    );
  }, [animate, sweep, sweepMs]);
  return (
    <View style={[styles.words, { height: boxH }]}>
      <Text
        style={[type, styles.sizer]}
        numberOfLines={1}
        onTextLayout={(e) => {
          const next = Math.round(e.nativeEvent.lines[0]?.width ?? 0);
          setWidth((prev) => (prev === next ? prev : next));
        }}
      >
        {text}
      </Text>
      <Animated.View
        key={stable ? "stable" : text}
        entering={animate && !stable ? FadeIn.duration(160) : undefined}
        exiting={animate && !stable ? FadeOut.duration(160) : undefined}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      >
        <Word
          text={text}
          base={base}
          ink={ink}
          animate={animate}
          sweep={sweep}
          width={width}
          labelStyle={labelStyle}
        />
      </Animated.View>
    </View>
  );
}

const VOICE_LABEL_SWEEP_MS = 2600;

/** Slit shimmer for short in-flight labels (voice mode matches this row). */
export function AgentLabelShimmer({
  text,
  animate,
  sweepMs,
  labelStyle,
  stable,
}: {
  text: string;
  animate: boolean;
  sweepMs?: number;
  labelStyle?: TextStyle;
  stable?: boolean;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  return (
    <Shimmer
      text={text}
      base={reduce ? c.textSecondary : c.textTertiary}
      ink={c.text}
      animate={animate && !reduce}
      sweepMs={sweepMs}
      labelStyle={labelStyle}
      stable={stable}
    />
  );
}

export { VOICE_LABEL_SWEEP_MS };

export function AiStatus({ state }: { state: AiStage }) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const [elapsed, setElapsed] = useState(0);
  /** The stage on screen; trails `state` so each label gets its minimum time. */
  const [shown, setShown] = useState<AiStage>(state);
  /** When the current label started showing (0 until the first effect run). */
  const shownSince = useRef(0);

  useEffect(() => {
    if (!shownSince.current) shownSince.current = Date.now();
    if (STAGE_RANK[state] <= STAGE_RANK[shown]) return;
    const next = STAGE_AT[STAGE_RANK[shown] + 1];
    const wait = Math.max(0, MIN_LABEL_MS - (Date.now() - shownSince.current));
    const id = setTimeout(() => {
      shownSince.current = Date.now();
      setShown(next);
    }, wait);
    return () => clearTimeout(id);
  }, [state, shown]);

  // A plan can take a while; a silent line past a few seconds reads as a hang.
  useEffect(() => {
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const label =
    shown === "reviewing"
      ? "Reviewing your plan"
      : shown === "thinking"
        ? "Thinking"
        : shown === "clarifying"
          ? "Clarifying"
          : "Responding";

  const hint =
    shown === "thinking"
      ? "Processing the request"
      : shown === "clarifying"
        ? "Checking whether more information is needed"
        : null;

  return (
    // One accessible row: the live region announces the stage, not every clock tick.
    <View
      style={styles.row}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
    >
      <View style={styles.icon}>
        {shown === "responding" ? (
          <Pen color={c.text} animate={!reduce} />
        ) : shown === "reviewing" ? (
          <Dither color={c.text} animate={!reduce} />
        ) : shown === "clarifying" ? (
          <Animated.View
            key="clarifying"
            entering={reduce ? undefined : FadeIn.duration(180)}
            exiting={reduce ? undefined : FadeOut.duration(140)}
          >
            <MessageCircleQuestionMark size={15} color={c.text} />
          </Animated.View>
        ) : (
          <Animated.View
            key="thinking"
            entering={reduce ? undefined : FadeIn.duration(180)}
            exiting={reduce ? undefined : FadeOut.duration(140)}
          >
            <Brain size={15} color={c.text} />
          </Animated.View>
        )}
      </View>
      <View style={styles.textCol}>
        <View style={styles.topLine}>
          <Shimmer
            text={label}
            base={reduce ? c.textSecondary : c.textTertiary}
            ink={c.text}
            animate={!reduce}
          />
          {elapsed >= ELAPSED_AFTER && (
            <Text style={[styles.clock, { color: c.textTertiary }]}>{fmtElapsed(elapsed)}</Text>
          )}
        </View>
        {hint && (
          <Animated.View
            key={shown}
            entering={reduce ? undefined : FadeIn.duration(180)}
            exiting={reduce ? undefined : FadeOut.duration(120)}
          >
            <Text style={[styles.hint, { color: c.textTertiary }]}>{hint}</Text>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  icon: { width: 20, height: 16, alignItems: "center", justifyContent: "center" },
  balls: { width: 20, height: 12 },
  ball: { position: "absolute", top: 2, width: 8, height: 8, borderRadius: 4 },
  ballA: { left: 4 },
  ballB: { left: 8 },
  neck: { position: "absolute", left: 7, top: 2, height: 8, borderRadius: 4 },
  dither: { width: 12, height: 12, flexDirection: "row", flexWrap: "wrap", gap: 1.5, alignContent: "center", justifyContent: "center" },
  ditherDot: { width: 3, height: 3 },
  words: { flexShrink: 1, justifyContent: "center" },
  textCol: { flexShrink: 1, gap: 1 },
  topLine: { flexDirection: "row", alignItems: "center", gap: 10 },
  label: { fontSize: 14, fontWeight: "600", letterSpacing: -0.1, lineHeight: 20 },
  hint: { fontSize: 12, fontWeight: "400", lineHeight: 16 },
  sizer: { opacity: 0 },
  clock: { fontSize: 14, fontWeight: "500", fontVariant: ["tabular-nums"] },
  slit: { position: "absolute", left: 0, top: 0, height: "100%", overflow: "hidden" },
  slitInner: { flexShrink: 0 },
});
