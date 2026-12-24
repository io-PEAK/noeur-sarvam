import { useContext, useEffect, useId } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, Line, LinearGradient, RadialGradient, Stop } from "react-native-svg";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { DIMMED } from "@/components/ui/chart-tip";
import { glassStops, macroStops } from "@/components/ui/liquid-glass";
import { PagerPageCtx, RangeClockCtx, usePageVisible } from "@/components/ui/page-visible";

const ALine = Animated.createAnimatedComponent(Line);
const ACircle = Animated.createAnimatedComponent(Circle);

/** A 0→target value that starts when the page lands. `once` defaults to true inside a pager
 *  page: replaying a sweep on every tab switch competes with the slide. Elsewhere it keeps the
 *  old replay-on-return behaviour unless the caller asks for one-shot. */
export function useProgress(target: number, delay = 150, duration = 1100, once?: boolean): SharedValue<number> {
  const onPagerPage = useContext(PagerPageCtx);
  const oneShot = once ?? onPagerPage;
  const rangeClock = useContext(RangeClockCtx);
  const visible = usePageVisible();
  const p = useSharedValue(0);
  const didRun = useSharedValue(false);
  const goal = useSharedValue(target);
  // Synced after commit: reading `.value` in render fires Reanimated's strict warning.
  useEffect(() => {
    goal.value = target;
  }, [goal, target]);
  useAnimatedReaction(
    () => ({ on: visible.value, goal: goal.value }),
    (now, prev) => {
      if (now.on === 0) {
        // A covered tab keeps its drawing: resetting replays the sweep and blinks on return.
        if (!oneShot) p.value = 0;
        return;
      }
      if (prev == null || prev.on !== 1) {
        if (oneShot && didRun.value) {
          // Data may have changed while covered: land on the current value without a replay.
          p.value = now.goal;
          return;
        }
        didRun.value = true;
        p.value = withDelay(delay, withTiming(now.goal, { duration, easing: Easing.out(Easing.cubic) }));
      } else if (prev.goal !== now.goal) {
        p.value = withTiming(now.goal, { duration: 400, easing: Easing.out(Easing.cubic) });
      }
    },
  );
  // Active Analyze pages multiply in the range clock; other pages keep the settled sweep.
  return useDerivedValue(() => (rangeClock ? p.value * rangeClock.value : p.value));
}

function Seg(props: { i: number; n: number; p: SharedValue<number>; x1: number; y1: number; x2: number; y2: number; color: string; width: number }) {
  const { i, n, p, x1, y1, x2, y2, color, width } = props;
  const animated = useAnimatedProps(() => ({ strokeOpacity: Math.min(Math.max(p.value * n - i, 0), 1) }));
  return <ALine animatedProps={animated} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width} strokeLinecap="round" />;
}

interface PillRingProps {
  size: number;
  /** 0 to 1. Anything above 1 is clamped and `over` should be set. */
  progress: number;
  color: string;
  track: string;
  segments?: number;
  thickness?: number;
  children?: React.ReactNode;
}

/** A ring of rounded segments that light up one after another. */
export function PillRing({ size, progress, color, track, segments = 44, thickness = 14, children }: PillRingProps) {
  const p = useProgress(Math.min(Math.max(progress, 0), 1), 250, 1300);
  const cx = size / 2;
  const rOut = size / 2 - 4;
  const rIn = rOut - thickness;
  const w = ((2 * Math.PI * ((rOut + rIn) / 2)) / segments) * 0.5;
  const segs = Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2 - Math.PI / 2;
    return { i, x1: cx + Math.cos(a) * rIn, y1: cx + Math.sin(a) * rIn, x2: cx + Math.cos(a) * rOut, y2: cx + Math.sin(a) * rOut };
  });
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        {segs.map((s) => (
          <Line key={`t${s.i}`} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={track} strokeWidth={w} strokeLinecap="round" />
        ))}
        {segs.map((s) => (
          <Seg key={s.i} {...s} n={segments} p={p} color={color} width={w} />
        ))}
      </Svg>
      <View style={styles.center} pointerEvents="none">
        {children}
      </View>
    </View>
  );
}

interface ProgressRingProps {
  size: number;
  stroke?: number;
  progress: number;
  color: string;
  track: string;
  delay?: number;
  /** Hold the finished ring through tab switches instead of sweeping again on return. Defaults
   *  to on inside a pager page, off elsewhere. */
  once?: boolean;
  /** Paints the arc with the diagonal light-to-deep glass gradient and specular band. */
  glass?: boolean;
  children?: React.ReactNode;
}

export function RingGradient({ id, size, color }: { id: string; size: number; color: string }) {
  return (
    <Defs>
      <LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={size} y2={size}>
        {glassStops(color).map((stop) => (
          <Stop key={stop.offset} offset={stop.offset} stopColor={stop.color} stopOpacity={stop.opacity} />
        ))}
      </LinearGradient>
    </Defs>
  );
}

/** A thin, smooth progress ring that sweeps to its value. */
export function ProgressRing({ size, stroke = 6, progress, color, track, delay = 200, once, glass = false, children }: ProgressRingProps) {
  const gradUid = `ringGlass-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const p = useProgress(Math.min(Math.max(progress, 0), 1), delay, 1000, once);
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const animated = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - p.value) }));
  return (
    <View style={{ width: size, height: size }}>
      {/* The -90° offset rides on a wrapper: react-native-svg's web build turns `origin` into
          `transform-origin`, which React DOM rejects. `pointerEvents="none"` keeps touches out. */}
      <View style={styles.rot} pointerEvents="none">
        <Svg width={size} height={size}>
          {glass && <RingGradient id={gradUid} size={size} color={color} />}
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
          <ACircle
            animatedProps={animated}
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={glass ? `url(#${gradUid})` : color}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${C} ${C}`}
            strokeLinecap="round"
          />
        </Svg>
      </View>
      <View style={styles.center} pointerEvents="none">
        {children}
      </View>
    </View>
  );
}

export interface DonutSlice {
  value: number;
  color: string;
}

function Arc({ dimmed, p, start, len, C, cx, r, stroke, color }: { dimmed?: boolean; p: SharedValue<number>; start: number; len: number; C: number; cx: number; r: number; stroke: number; color: string }) {
  const animated = useAnimatedProps(() => {
    const vis = Math.min(Math.max(p.value * C - start, 0), len);
    return { strokeDasharray: `${vis} ${C}` };
  });
  return (
    <ACircle
      animatedProps={animated}
      cx={cx}
      cy={cx}
      r={r}
      stroke={color}
      strokeOpacity={dimmed ? DIMMED : 1}
      strokeWidth={stroke}
      fill="none"
      strokeDashoffset={-start}
    />
  );
}

interface DonutProps {
  size: number;
  thickness?: number;
  slices: DonutSlice[];
  track: string;
  delay?: number;
  /** Index of the inspected slice; the others fade so the tooltip has a clear subject. */
  selectedIndex?: number;
  /** When set, the ring draws from this 0→1 value instead of running its own clock. */
  progress?: SharedValue<number>;
  /** Paints each slice with the diagonal light-to-deep glass gradient. */
  glass?: boolean;
  children?: React.ReactNode;
}

/** Share-of-total ring; with no data it draws only the track. */
export function Donut({ size, thickness = 16, slices, track, delay = 250, selectedIndex, progress, glass = false, children }: DonutProps) {
  const gradUid = `donutGlass-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const own = useProgress(progress ? 0 : 1, progress ? 0 : delay, 1100);
  const p = progress ?? own;
  const r = (size - thickness) / 2;
  // Map each reflection across the band, independent of the chart diameter.
  const band = (t: number) => 1 - (1 - t) * thickness * 2 / size;
  const C = 2 * Math.PI * r;
  const total = slices.reduce((s, x) => s + Math.max(x.value, 0), 0);
  let acc = 0;
  const arcs = slices.map((s) => {
    const frac = total > 0 ? Math.max(s.value, 0) / total : 0;
    const gap = frac > 0 && slices.length > 1 ? 3 : 0;
    const start = acc * C + gap / 2;
    acc += frac;
    return { ...s, start, len: Math.max(frac * C - gap, 0) };
  });
  return (
    <View style={{ width: size, height: size }}>
      <View style={styles.rot} pointerEvents="none">
        <Svg width={size} height={size}>
          {glass && (
            <Defs>
              {slices.map((s, i) => (
                <RadialGradient key={i} id={`${gradUid}-${i}`} gradientUnits="userSpaceOnUse"
                  cx={size / 2} cy={size / 2} rx={size / 2} ry={size / 2}>
                  {macroStops(s.color).map(stop => (
                    <Stop key={stop.offset} offset={band(stop.offset)} stopColor={stop.color} />
                  ))}
                </RadialGradient>
              ))}
            </Defs>
          )}
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={thickness} fill="none" />
          {total > 0 &&
            arcs.map((a, i) => (
              <Arc
                key={i}
                p={p}
                start={a.start}
                len={a.len}
                C={C}
                cx={size / 2}
                r={r}
                stroke={thickness}
                color={glass ? `url(#${gradUid}-${i})` : a.color}
                dimmed={selectedIndex !== undefined && selectedIndex !== i}
              />
            ))}
        </Svg>
      </View>
      <View style={styles.center} pointerEvents="none">
        {children}
      </View>
    </View>
  );
}

/** Slice geometry shared by the hit-test helpers so they stay in sync with the ring. */
function arcsOf(size: number, thickness: number, slices: DonutSlice[]) {
  const r = (size - thickness) / 2;
  const C = 2 * Math.PI * r;
  const total = slices.reduce((s, v) => s + Math.max(v.value, 0), 0);
  let acc = 0;
  const arcs = slices.map((s) => {
    const frac = total > 0 ? Math.max(s.value, 0) / total : 0;
    const gap = frac > 0 && slices.length > 1 ? 3 : 0;
    const start = acc * C + gap / 2;
    acc += frac;
    return { start, len: Math.max(frac * C - gap, 0) };
  });
  return { C, r, arcs };
}

/**
 * Tap target for the Donut: a point in the donut's box → slice index, or null on the counter,
 * in a gap, or past the ring. The SVG is rotated -90°, so θ from three o'clock maps to arc
 * length ((θ + 90) / 360) · C clockwise from the top.
 */
export function donutSliceAt(x: number, y: number, size: number, thickness: number, slices: DonutSlice[]): number | null {
  const dx = x - size / 2;
  const dy = y - size / 2;
  const dist = Math.hypot(dx, dy);
  const r = (size - thickness) / 2;
  if (dist < r - thickness / 2 - 1 || dist > r + thickness / 2 + 1) return null;
  const { C, arcs } = arcsOf(size, thickness, slices);
  const at = ((((Math.atan2(dy, dx) * 180) / Math.PI + 450) % 360) / 360) * C;
  for (let i = 0; i < arcs.length; i++) {
    if (at >= arcs[i].start && at <= arcs[i].start + arcs[i].len) return i;
  }
  return null;
}

/** Centre of a slice's arc, in the donut's own box: where a tooltip tail should point. */
export function donutSlicePoint(index: number, size: number, thickness: number, slices: DonutSlice[]): { x: number; y: number } {
  const { r, arcs } = arcsOf(size, thickness, slices);
  const arc = arcs[index];
  if (!arc) return { x: size / 2, y: size / 2 };
  const mid = (arc.start + arc.len / 2) / (2 * Math.PI * r); // share of the circle, clockwise from the top
  const a = (mid - 0.25) * 2 * Math.PI;
  return { x: size / 2 + Math.cos(a) * r, y: size / 2 + Math.sin(a) * r };
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  /** The -90° start offset for circular strokes; `origin` warns as an invalid DOM prop on web. */
  rot: { transform: [{ rotate: "-90deg" }] },
});
