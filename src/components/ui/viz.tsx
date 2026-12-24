import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { Text } from "@/components/ui/app-text";
import Svg, { Circle, Defs, G, Line, LinearGradient as SvgGradient, Stop } from "react-native-svg";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { ChartTip, DIMMED, useDismissOnScroll } from "@/components/ui/chart-tip";
import { SegmentBar, type SegmentPart } from "@/components/ui/segment-bar";
import { pressPoint } from "@/components/ui/press-point";
import { useAppTheme } from "@/theme/theme-context";
import { macroStops, MetricSheen } from "./liquid-glass";
import { useProgress } from "@/components/ui/rings";
import { useCountProgress, usePageVisible } from "@/components/ui/page-visible";
import { haptics } from "@/lib/haptics";

import { TYPE } from "@/constants/typography";
const ALine = Animated.createAnimatedComponent(Line);
const ACircle = Animated.createAnimatedComponent(Circle);

const clamp01 = (v: number) => {
  'worklet';
  return Math.min(Math.max(v, 0), 1);
};

/* ── MiniBars: a handful of rounded bars (sleep, steps). The active one is solid. ───────────── */

function MiniBar({ ratio, color, soft, active, dimmed, index, height, width, visible, rail, over, overColor, once }: { ratio: number; color: string; soft: string; active: boolean; dimmed?: boolean; index: number; height: number; width: number; visible: SharedValue<number>; rail?: boolean; over?: boolean; overColor?: string; once?: boolean }) {
  const h = Math.max(clamp01(ratio) * height, ratio > 0 ? 6 : rail ? 0 : 4);
  // The bar row is mounted with its pager neighbour, so animating on mount meant the bars had
  // already grown off screen. Grow when the page peeks in and rewind while it is hidden —
  // unless `once`, which holds the grown bars through a covered tab.
  const grow = useSharedValue(0);
  const didGrow = useSharedValue(false);
  useAnimatedReaction(
    () => visible.value,
    (on, prev) => {
      if (on === 0) {
        if (once) return;
        cancelAnimation(grow);
        grow.value = 0;
      } else if (prev == null || prev !== 1) {
        if (once && didGrow.value) return;
        didGrow.value = true;
        grow.value = withDelay(120 + index * 55, withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic) }));
      }
    },
  );
  const style = useAnimatedStyle(() => ({ height: h * grow.value }));
  const backgroundColor = ratio > 0 ? (over && overColor ? overColor : active ? color : soft) : rail ? "transparent" : soft;
  const { colors } = useAppTheme();
  return <Animated.View style={[{ overflow: "hidden", width, borderRadius: width / 2, backgroundColor, opacity: dimmed ? DIMMED : ratio > 0 ? 1 : rail ? 1 : 0.5 }, style]}>{colors.glass && ratio > 0 && active && <MetricSheen vertical />}</Animated.View>;
}

interface MiniBarsProps {
  values: number[];
  /** Value that fills the full height. */
  max: number;
  color: string;
  soft: string;
  activeIndex?: number;
  /** Fill every logged bar with `color`, not only the active one. */
  fillAll?: boolean;
  height?: number;
  barWidth?: number;
  /** Gap between bars. */
  barGap?: number;
  /** Stretch the bars to share the measured row width, instead of using `barWidth`. */
  fit?: boolean;
  labels?: string[];
  /** Draw a full-height pale rail behind each bar, so a fill reads inside a track. */
  rail?: boolean;
  /** Fill for a bar whose value passes `overFrom` — a day over the water goal. */
  overColor?: string;
  /** Value above which `overColor` is used. */
  overFrom?: number;
  /** Tap details, one per value. Enables the tap-to-inspect overlay. */
  tips?: React.ReactNode[];
  /** Hold the grown bars through tab switches instead of regrowing on return. */
  once?: boolean;
}

export function MiniBars({ values, max, color, soft, activeIndex, fillAll = false, height = 52, barWidth = 8, barGap = 6, fit = false, labels, tips, centered = false, topPad = 0, rail = false, overColor, overFrom, once = false }: MiniBarsProps & { centered?: boolean; topPad?: number }) {
  const { colors: c } = useAppTheme();
  const visible = usePageVisible();
  const [sel, setSel] = useState<number | null>(null);
  const [w, setW] = useState(0);
  const [centers, setCenters] = useState<number[]>([]);
  const selIdx = sel !== null && sel < values.length ? sel : null;
  // A week should fill its card, not huddle 18 px bars in the middle. `fit` shares the
  // measured row width between the days, `barWidth` caps a single bar, and any width left
  // over becomes gap, so the row stays balanced instead of clinging to the centre.
  const barW = fit && w > 0 ? Math.min(Math.max((w - barGap * Math.max(values.length - 1, 0)) / Math.max(values.length, 1), 10), barWidth) : barWidth;
  const gapW = fit && w > 0 && values.length > 1 ? Math.max(barGap, (w - barW * values.length) / (values.length - 1)) : barGap;
  useDismissOnScroll(selIdx !== null, () => setSel(null));
  const barH = (v: number) => Math.max(clamp01(v / (max > 0 ? max : 1)) * height, v > 0 ? 6 : rail ? 0 : 4);
  const barTop = (v: number) => height - barH(v);
  const measure = (i: number) => (e: LayoutChangeEvent) => {
    const x = e.nativeEvent.layout.x + e.nativeEvent.layout.width / 2;
    setCenters((arr) => {
      if (arr[i] === x) return arr;
      const next = [...arr];
      next[i] = x;
      return next;
    });
  };
  return (
    <View
      style={[styles.miniRow, { gap: gapW }, centered && { justifyContent: "center" }, topPad > 0 && { paddingTop: topPad }]}
      onLayout={tips || fit ? (e) => setW(Math.floor(e.nativeEvent.layout.width)) : undefined}
    >
      {values.map((v, i) => {
        const body = (
          <>
            <View
              style={[
                { height, justifyContent: "flex-end" },
                rail && [styles.miniRail, { width: barW, borderRadius: barW / 2, backgroundColor: soft }],
              ]}
            >
              <MiniBar ratio={max > 0 ? v / max : 0} color={color} soft={soft} active={fillAll ? v > 0 : i === activeIndex} dimmed={sel !== null && sel !== i} index={i} height={height} width={barW} visible={visible} rail={rail} over={overFrom !== undefined && v > overFrom} overColor={overColor} once={once} />
            </View>
            {labels && <Text style={[styles.miniLabel, { color: i === activeIndex ? c.text : c.textTertiary, fontWeight: i === activeIndex ? "600" : "500" }]}>{labels[i]}</Text>}
          </>
        );
        if (!tips) return <View key={i} style={styles.miniCol}>{body}</View>;
        return (
          <Pressable
            key={i}
            style={styles.miniCol}
            onLayout={measure(i)}
            accessibilityRole="button"
            accessibilityLabel="Show day details"
            onPress={() => {
              haptics.select();
              setSel((s) => (s === i ? null : i));
            }}
          >
            {body}
          </Pressable>
        );
      })}
      {selIdx !== null && tips?.[selIdx] != null && (
        <ChartTip x={centers[selIdx] ?? w / 2} y={topPad + barTop(values[selIdx]) + barH(values[selIdx]) / 2} containerWidth={w} tint={overFrom !== undefined && values[selIdx] > overFrom && overColor ? overColor : color}>
          {tips[selIdx]}
        </ChartTip>
      )}
    </View>
  );
}

/* ── MacroRing: pill segments coloured by macro share, dotted inner ring for the calorie goal. ── */

function Pill({ i, n, p, x1, y1, x2, y2, color, width }: { i: number; n: number; p: SharedValue<number>; x1: number; y1: number; x2: number; y2: number; color: string; width: number }) {
  const animated = useAnimatedProps(() => ({ strokeOpacity: clamp01(p.value * n - i) }));
  return <ALine animatedProps={animated} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width} strokeLinecap="round" />;
}

function Dot({ i, n, p, cx, cy, r, color }: { i: number; n: number; p: SharedValue<number>; cx: number; cy: number; r: number; color: string }) {
  const animated = useAnimatedProps(() => ({ fillOpacity: clamp01(p.value * n - i) }));
  return <ACircle animatedProps={animated} cx={cx} cy={cy} r={r} fill={color} />;
}

interface MacroRingProps {
  size: number;
  /** Grams or kcal per macro; only the shares matter. */
  carbs: number;
  protein: number;
  fat: number;
  /** 0 to 1: how much of the calorie goal is done (fills the dotted ring). */
  goalProgress: number;
  /** Goal-ring dot colour; pass a state colour so the dots mean "on target" or "over". */
  goalColor?: string;
  /** Empty-segment and dot colour; the default reads on a plain surface, pass `tintTrack` on a tinted card. */
  track?: string;
  children?: React.ReactNode;
}

export function MacroRing({ size, carbs, protein, fat, goalProgress, goalColor, track, children }: MacroRingProps) {
  const { colors: c } = useAppTheme();
  const p = useProgress(1, 200, 1400);
  const g = useProgress(clamp01(goalProgress), 500, 1300);
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const N = 40;
  const D = 30;
  const cx = size / 2;
  const rOut = size / 2 - 3;
  const thick = size * 0.115;
  const rIn = rOut - thick;
  const w = ((2 * Math.PI * ((rOut + rIn) / 2)) / N) * 0.52;
  const total = carbs + protein + fat;
  const empty = track ?? c.track;
  // Contiguous arcs in protein → carbs → fat order.
  const counts = total > 0 ? [Math.round((protein / total) * N), Math.round((carbs / total) * N)] : [0, 0];
  counts.push(total > 0 ? Math.max(N - counts[0] - counts[1], 0) : 0);
  const colors: string[] = [c.macroProtein, c.macroCarbs, c.macroFat];
  const segColor = (i: number) => {
    let acc = 0;
    for (let k = 0; k < 3; k++) {
      acc += counts[k];
      if (i < acc) return colors[k];
    }
    return empty;
  };
  const dotR = rIn - thick * 0.9;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        {c.glass && <Defs>
          {colors.map((color, index) => (
            <SvgGradient key={color} id={`macro${uid}-${index}`} gradientUnits="userSpaceOnUse" x1={cx - w / 2} y1={0} x2={cx + w / 2} y2={0}>
              {macroStops(color).map(s => <Stop key={s.offset} offset={s.offset} stopColor={s.color} />)}
            </SvgGradient>
          ))}
        </Defs>}
        {Array.from({ length: N }, (_, i) => {
          const a = (i / N) * Math.PI * 2 - Math.PI / 2;
          const x1 = cx + Math.cos(a) * rIn;
          const y1 = cx + Math.sin(a) * rIn;
          const x2 = cx + Math.cos(a) * rOut;
          const y2 = cx + Math.sin(a) * rOut;
          const col = segColor(i);
          return col === empty ? (
            <Line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={empty} strokeWidth={w} strokeLinecap="round" />
          ) : (
            <G key={i} transform={`rotate(${360 * i / N} ${cx} ${cx})`}>
              <Pill i={i} n={N} p={p} x1={cx} y1={cx - rIn} x2={cx} y2={cx - rOut}
                color={c.glass ? `url(#macro${uid}-${colors.indexOf(col)})` : col} width={w} />
            </G>
          );
        })}
        {Array.from({ length: D }, (_, i) => {
          const a = (i / D) * Math.PI * 2 - Math.PI / 2;
          const x = cx + Math.cos(a) * dotR;
          const y = cx + Math.sin(a) * dotR;
          return (
            <React.Fragment key={`d${i}`}>
              <Circle cx={x} cy={y} r={2.2} fill={empty} />
              <Dot i={i} n={D} p={g} cx={x} cy={y} r={2.6} color={goalColor ?? c.text} />
            </React.Fragment>
          );
        })}
      </Svg>
      <View style={styles.center} pointerEvents="none">
        {children}
      </View>
    </View>
  );
}

/* ── RangeBar: today's calories against the goal, one status boundary. ───────────────────────── */

interface RangeBarProps {
  value: number;
  /** Scale of the track; always leaves empty track to the right of the fill. */
  max: number;
  /** Where the goal capsule sits; blue fills up to it, coral takes over past it. */
  goal: number;
  /** Start of the target range; feeds the status wording (a11y), not the fill. */
  rangeFrom: number;
  height?: number;
  /** Label under the track's origin, e.g. "0". */
  originLabel?: string;
  /** Label printed under the goal capsule; the bar only turns colour at that line. */
  goalLabel?: string;
}

const HANDLE_W = 20;
const HANDLE_H = 30;

const clampPx = (v: number, lo: number, hi: number) => {
  'worklet';
  return Math.min(Math.max(v, lo), Math.max(hi, lo));
};

/** Brushed-metal face: bright top, mid plateau, shaded base. Stops come from the theme so the
 *  capsule wears the room it is in — cool white on light, the mode's light tone on dark. */
function HandleFace() {
  const { colors: c, isLight } = useAppTheme();
  return (
    <LinearGradient
      colors={isLight ? ["#FFFFFF", c.backgroundElement, c.trackStrong] : ["#FBF9FE", c.accent, "#C7C0D6"]}
      locations={[0, 0.42, 1]}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    />
  );
}

/**
 * One bar with one reference: the goal. Blue fills up to it, coral takes over past it, and a
 * capsule marks the line, so the colour change happens under the "Goal" label. A second unlabelled
 * boundary read as a glitch, and a second handle made an inert bar look like a slider.
 */
export function RangeBar({ value, max, goal, rangeFrom, height = 14, originLabel = "0", goalLabel }: RangeBarProps) {
  const { colors: c, isLight } = useAppTheme();
  const [w, setW] = useState(0);
  const [goalLabelW, setGoalLabelW] = useState(0);
  const scale = max > 0 ? max : 1;
  const fE = clamp01(value / scale);
  const fG = clamp01(goal / scale);
  const clock = useCountProgress(usePageVisible(), { duration: 950, delay: 250 });

  // The segment that finishes the fill keeps the rounded cap; inner edges stay straight.
  const blueStyle = useAnimatedStyle(() => ({ width: `${Math.min(clock.value * fE, fG) * 100}%` }));
  const coralStyle = useAnimatedStyle(() => ({
    left: `${fG * 100}%`,
    width: `${Math.max(clock.value * fE - fG, 0) * 100}%`,
  }));

  const goalHandleStyle = useAnimatedStyle(() => {
    const x = clampPx(fG * w, HANDLE_W / 2, w - HANDLE_W / 2) - HANDLE_W / 2;
    return { transform: [{ translateX: x }, { scale: 0.6 + 0.4 * clock.value }], opacity: clock.value };
  });

  const status = value > goal ? `${Math.round(value - goal)} over` : value >= rangeFrom ? "on target" : `${Math.round(goal - value)} left`;
  const radius = height / 2;
  // The goal label rides the goal's own tick, clamped so it never leaves the card.
  const goalLabelLeft = w > 0 && goalLabelW > 0 ? clampPx(fG * w - goalLabelW / 2, 0, Math.max(w - goalLabelW, 0)) : 0;

  return (
    <View
      onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${Math.round(value)} of ${Math.round(goal)} kilocalories, ${status}`}
      importantForAccessibility="no-hide-descendants"
    >
      <View style={styles.rangeArea}>
        <View style={[styles.rangeTrack, { height, borderRadius: radius, backgroundColor: c.track }]}>
          <Animated.View
            style={[
              styles.rangeSeg,
              {
                backgroundColor: c.blue,
                borderTopLeftRadius: radius,
                borderBottomLeftRadius: radius,
                borderTopRightRadius: fE <= fG ? radius : 0,
                borderBottomRightRadius: fE <= fG ? radius : 0,
              },
              blueStyle,
            ]}
          >{c.glass && <MetricSheen />}</Animated.View>
          <Animated.View
            style={[
              styles.rangeSeg,
              { backgroundColor: c.red, borderTopRightRadius: radius, borderBottomRightRadius: radius },
              coralStyle,
            ]}
          >{c.glass && <MetricSheen />}</Animated.View>
        </View>
        {/* The capsule sits on the exact line where blue turns coral — and the only one. */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.rangeHandle,
            { backgroundColor: isLight ? "#FFFFFF" : c.accent, borderWidth: 1, borderColor: isLight ? "rgba(0,0,0,0.10)" : "rgba(0,0,0,0.16)" },
            goalHandleStyle,
          ]}
        >
          <HandleFace />
        </Animated.View>
      </View>
      {goalLabel != null && (
        <View style={styles.rangeFoot}>
          <Text style={[styles.rangeFootLabel, styles.rangeFootAbs, { color: c.textTertiary }]}>{originLabel}</Text>
          <Text
            numberOfLines={1}
            style={[
              styles.rangeFootGoal,
              styles.rangeFootAbs,
              { left: goalLabelLeft, color: c.textSecondary, opacity: goalLabelW > 0 ? 1 : 0 },
            ]}
          >
            {goalLabel}
          </Text>
          {/* Hidden twin: measures the label so the visible one centres on its tick. */}
          <Text
            numberOfLines={1}
            onLayout={(e) => {
              const width = Math.ceil(e.nativeEvent.layout.width);
              setGoalLabelW((prev) => (prev === width ? prev : width));
            }}
            style={[styles.rangeFootGoal, styles.rangeFootAbs, styles.rangeFootMeasure]}
          >
            {goalLabel}
          </Text>
        </View>
      )}
    </View>
  );
}

/* ── MacroSplitBar: one bar split by each macro's share of a meal's calories. ─────────────────── */

interface MacroSplitBarProps {
  /** Each macro's fraction of the total calories; they should sum to 1. */
  shares: { protein: number; carbs: number; fat: number };
  height?: number;
  gap?: number;
  /** Reported once every segment has laid out: where each one actually sits. */
  onFrames?: (frames: Record<string, { x: number; width: number }>) => void;
  /** Selected segment; the others dim so it is obvious which one is described. */
  selectedKey?: string;
  onSelect?: (key: string) => void;
}

/**
 * A meal's macros as one bar split by each macro's calorie share. The shared `SegmentBar` carries
 * the shape: capsule outer ends, soft joints, real gaps with no track behind them.
 */
const SEGMENT_KEYS = ["protein", "carbs", "fat"] as const;

export function MacroSplitBar({ shares, height = 10, gap = 3, onFrames, selectedKey, onSelect, progress }: MacroSplitBarProps & { progress?: SharedValue<number> }) {
  const { colors: c } = useAppTheme();
  // Measured frames, not shares: flexGrow plus the gaps puts segments slightly off any
  // arithmetic, and a tooltip anchored to the wrong pixel is worse than no tooltip.
  const [frames, setFrames] = useState<Record<string, { x: number; width: number }>>({});
  const report = (key: string, { x, width }: { x: number; width: number }) => {
    setFrames((prev) => {
      const cur = prev[key];
      if (cur && Math.abs(cur.x - x) < 0.5 && Math.abs(cur.width - width) < 0.5) return prev;
      return { ...prev, [key]: { x, width } };
    });
  };
  const complete = SEGMENT_KEYS.every((k) => frames[k]);
  useEffect(() => {
    // Only once all three exist: a half-measured bar would anchor the tip to the wrong place.
    if (complete) onFrames?.(frames);
  }, [complete, frames, onFrames]);
  const parts: SegmentPart[] = [
    { key: "protein", weight: shares.protein, color: c.macroProtein, opacity: selectedKey && selectedKey !== "protein" ? DIMMED : 1 },
    { key: "carbs", weight: shares.carbs, color: c.macroCarbs, opacity: selectedKey && selectedKey !== "carbs" ? DIMMED : 1 },
    { key: "fat", weight: shares.fat, color: c.macroFat, opacity: selectedKey && selectedKey !== "fat" ? DIMMED : 1 },
  ];

  // The hit layer has to be childless: a responder mounted on the row receives
  // locationX relative to the *segment* under the finger, not to the bar.
  const pick = (x: number) => {
    let best: (typeof SEGMENT_KEYS)[number] | null = null;
    let bestDist = Infinity;
    for (const k of SEGMENT_KEYS) {
      const f = frames[k];
      if (!f) continue;
      const dist = Math.abs(x - (f.x + f.width / 2));
      if (dist < bestDist) {
        bestDist = dist;
        best = k;
      }
    }
    if (best) onSelect?.(best);
  };

  return (
    <View>
      <SegmentBar parts={parts} height={height} gap={gap} progress={progress} onPartLayout={report} />
      {onSelect && (
        <Pressable
          // Grown past the 10px bar so the segments stay easy to hit.
          style={[StyleSheet.absoluteFill, { top: -9, bottom: -9 }]}
          accessibilityRole="button"
          accessibilityLabel="Macro split"
          onPress={(e) => {
            const p = pressPoint(e);
            if (p) pick(p.x);
          }}
        />
      )}
    </View>
  );
}

/* ── StackedBars: rounded stacked columns with the total on top. ─────────────────────────────── */

interface StackedBarsProps {
  /** One entry per column: segment values bottom → top. */
  columns: number[][];
  labels: string[];
  colors: string[];
  height?: number;
  /** Height reference; defaults to the tallest column. A single daily column passes the goal. */
  max?: number;
  /** Caps each column and centres the row; used by the single-column daily view. */
  maxColumnWidth?: number;
  /** Gap between columns. Defaults to 10. */
  gap?: number;
  formatTotal?: (n: number) => string;
  /** Tap details, per column and per segment (bottom → top). Enables the tap-to-inspect overlay. */
  tips?: React.ReactNode[][];
}

function Seg({ h, color, clock, first, dimmed }: { h: number; color: string; clock: SharedValue<number>; first: boolean; dimmed?: boolean }) {
  const style = useAnimatedStyle(() => ({
    height: h * clock.value,
  }));
  const { colors } = useAppTheme();
  return <Animated.View style={[{ overflow: "hidden", backgroundColor: color, borderRadius: 8, marginTop: first ? 0 : 3, opacity: dimmed ? DIMMED : 1 }, style]}>{colors.glass && <MetricSheen vertical={h > 10} />}</Animated.View>;
}

export function StackedBars({ columns, labels, colors, height = 170, max, maxColumnWidth, gap = 10, formatTotal = (n) => `${Math.round(n)}`, tips }: StackedBarsProps) {
  const { colors: c } = useAppTheme();
  // One clock for the row. A per-column delay left the last days of a month waiting seconds.
  const clock = useCountProgress(usePageVisible(), { duration: 700 });
  const [sel, setSel] = useState<{ col: number; seg: number } | null>(null);
  const [w, setW] = useState(0);
  const [centers, setCenters] = useState<number[]>([]);
  const totals = columns.map((col) => col.reduce((s, v) => s + v, 0));
  const peak = Math.max(...totals, max ?? 0, 1);
  const plot = height - 38;
  // Rendered geometry per column, so hit tests and the tip anchor match what is drawn.
  const geom = columns.map((col, ci) => {
    const n = col.length;
    const colH = totals[ci] > 0 ? (totals[ci] / peak) * plot : 0;
    const hs = col.map((v) => (totals[ci] > 0 ? Math.max((v / totals[ci]) * colH - (n - 1) * 1.5, v > 0 ? 3 : 0) : 0));
    const offsets = new Array<number>(n).fill(0);
    let acc = 0;
    for (let j = 0; j < n; j++) {
      const k = n - 1 - j;
      offsets[k] = acc;
      acc += hs[k] + (j < n - 1 ? 3 : 0);
    }
    return { hs, offsets, stackTop: plot - acc };
  });
  const hitSeg = (ci: number, rel: number): number => {
    const { hs, offsets, stackTop } = geom[ci];
    const n = columns[ci].length;
    if (totals[ci] <= 0) return 0;
    // Walk top → bottom; anything above the stack lands on its first non-empty segment.
    for (let j = 0; j < n; j++) {
      const k = n - 1 - j;
      if (hs[k] > 0 && rel < stackTop + offsets[k] + hs[k]) return k;
    }
    // Below the stack: the bottom-most non-empty segment.
    for (let k = 0; k < n; k++) if (hs[k] > 0) return k;
    return 0;
  };
  useDismissOnScroll(sel !== null, () => setSel(null));
  const measure = (i: number) => (e: LayoutChangeEvent) => {
    const x = e.nativeEvent.layout.x + e.nativeEvent.layout.width / 2;
    setCenters((arr) => {
      if (arr[i] === x) return arr;
      const next = [...arr];
      next[i] = x;
      return next;
    });
  };
  const selTip = sel && sel.col < columns.length ? tips?.[sel.col]?.[sel.seg] : undefined;
  return (
    <View
      style={[styles.stackRow, maxColumnWidth !== undefined && styles.stackRowCenter, { gap }]}
      onLayout={tips ? (e) => setW(Math.floor(e.nativeEvent.layout.width)) : undefined}
    >
      {columns.map((col, ci) => {
        const tot = totals[ci];
        const n = col.length;
        const g = geom[ci];
        // Segments from top to bottom so the first value sits at the base.
        const body = (
          <>
            <Text style={[styles.stackTotal, { color: tot > 0 ? c.text : c.textTertiary, opacity: sel !== null && sel.col !== ci ? DIMMED : 1 }]}>{tot > 0 ? formatTotal(tot) : "–"}</Text>
            <View style={{ height: plot, justifyContent: "flex-end", width: "100%" }}>
              {Array.from({ length: n }, (_, j) => {
                const k = n - 1 - j;
                return <Seg key={k} h={g.hs[k]} color={colors[k % colors.length]} clock={clock} first={j === 0} dimmed={sel !== null && (sel.col !== ci || sel.seg !== k)} />;
              })}
            </View>
            <Text style={[styles.stackLabel, { color: c.textTertiary, opacity: sel !== null && sel.col !== ci ? DIMMED : 1 }]}>{labels[ci]}</Text>
          </>
        );
        if (!tips) return <View key={ci} style={[styles.stackCol, maxColumnWidth !== undefined && { flex: 0, width: maxColumnWidth }]}>{body}</View>;
        return (
          <View key={ci} style={[styles.stackCol, maxColumnWidth !== undefined && { flex: 0, width: maxColumnWidth }]} onLayout={measure(ci)}>
            {body}
            {/* Empty overlay: touch coordinates are relative to the touched
                leaf, so the handler must sit on a childless view to get
                column-relative Y values. */}
            <Pressable
              style={StyleSheet.absoluteFill}
              accessibilityRole="button"
              accessibilityLabel="Show details"
              onPress={(e) => {
                const p = pressPoint(e);
                if (!p) return;
                const seg = hitSeg(ci, Math.max(p.y - 22, 0));
                haptics.select();
                setSel((s) => (s && s.col === ci && s.seg === seg ? null : { col: ci, seg }));
              }}
            />
          </View>
        );
      })}
      {sel && selTip != null && (
        <ChartTip
          x={centers[sel.col] ?? w / 2}
          y={22 + geom[sel.col].stackTop + geom[sel.col].offsets[sel.seg] + geom[sel.col].hs[sel.seg] / 2}
          containerWidth={w}
          tint={colors[sel.seg]}
        >
          {selTip}
        </ChartTip>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  rangeArea: { height: HANDLE_H, justifyContent: "center" },
  rangeTrack: {},
  rangeSeg: { overflow: "hidden", position: "absolute", top: 0, bottom: 0 },
  rangeFoot: { height: 18, marginTop: 12 },
  rangeFootAbs: { position: "absolute", top: 0 },
  rangeFootLabel: { ...TYPE.meta },
  rangeFootGoal: { fontSize: 12.5, fontWeight: "700", fontVariant: ["tabular-nums"] },
  rangeFootMeasure: { left: 0, opacity: 0 },
  rangeHandle: {
    position: "absolute",
    top: 0,
    left: 0,
    width: HANDLE_W,
    height: HANDLE_H,
    borderRadius: 10,
    overflow: "hidden",
    boxShadow: "0px 1px 2px rgba(0,0,0,0.18), 0px 3px 6px rgba(0,0,0,0.18)",
  },
  miniRow: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  miniCol: { alignItems: "center", gap: 6 },
  miniRail: { overflow: "hidden" },
  miniLabel: { fontSize: 10.5 },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  stackRow: { flexDirection: "row", gap: 10, alignItems: "flex-end" },
  stackRowCenter: { justifyContent: "center" },
  stackCol: { flex: 1, alignItems: "center", gap: 6 },
  stackTotal: { fontSize: 11.5, fontWeight: "600", height: 16 },
  stackLabel: { fontSize: 11, fontWeight: "600" },
});
