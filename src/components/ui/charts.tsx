import React, { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Svg, { Circle, Defs, G, LinearGradient, Line, Rect, Stop, Text as SvgText } from "react-native-svg";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { ChartTip, DIMMED, useDismissOnScroll } from "@/components/ui/chart-tip";
import { pressPoint } from "@/components/ui/press-point";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useCountProgress, usePageVisible } from "@/components/ui/page-visible";
import { glassStops, mixHex } from "@/components/ui/liquid-glass";
import { glassMetrics } from "@/constants/theme";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";

const SVG_FONT = Platform.OS === "web" ? "system-ui, -apple-system, Segoe UI, Roboto, sans-serif" : undefined;
const ARect = Animated.createAnimatedComponent(Rect);
const ALine = Animated.createAnimatedComponent(Line);
const ACircle = Animated.createAnimatedComponent(Circle);

interface BarProps {
  x: number;
  w: number;
  baseY: number;
  h: number;
  delay: number;
  fill: string;
  opacity: number;
}

function Bar({ x, w, baseY, h, delay, fill, opacity }: BarProps) {
  const p = useCountProgress(usePageVisible(), { duration: 750, delay });
  const animated = useAnimatedProps(() => ({ height: Math.max(h * p.value, 0), y: baseY - h * p.value }));
  return <ARect animatedProps={animated} x={x} width={w} rx={w / 2} ry={w / 2} fill={fill} opacity={opacity} />;
}

/** Bar chart props. Bars grow in; reference lines fade after them so they never lead a page. */
export interface BarChartProps {
  values: number[];
  labels: string[];
  /** Index of the bar to emphasise (today). */
  activeIndex?: number;
  /** Calorie goal. Bar colour is status: inside 85-110% of it, below or past. */
  limit?: number;
  /** Dashed average line, drawn when > 0. */
  avg?: number;
  /** "water" keeps the same axis and goal line but colours a day blue, and green past the goal. */
  mode?: "calorie" | "water";
  height?: number;
  /** Tap details, one per bar. Enables the tap-to-inspect overlay. */
  tips?: React.ReactNode[];
}

/** Gradient bars that grow in, a dashed average line, and a right-hand axis. */
export function BarChart({ values, labels, activeIndex, limit, avg = 0, mode = "calorie", height = 190, tips }: BarChartProps) {
  const { colors: c, isLight } = useAppTheme();
  const water = mode === "water";
  const reduce = useReduceMotion();
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const axisW = 40;
  const top = 12;
  const bottom = 26;
  const plotW = Math.max(w - axisW, 0);
  const plotH = height - top - bottom;
  // The axis gives the goal 25% headroom and never stretches for an empty day; real peaks still
  // land on a round number.
  const dataPeak = Math.max(...values, avg, 0);
  const peak = Math.max(limit !== undefined ? limit * 1.25 : 0, dataPeak, 1);
  const step = peak > 3000 ? 1000 : peak > 1200 ? 500 : 100;
  const niceMax = Math.max(Math.ceil(peak / step) * step, step);
  const n = values.length;
  const slot = n ? plotW / n : 0;
  const selBar = sel !== null && sel < n ? sel : null;
  useDismissOnScroll(selBar !== null, () => setSel(null));
  // Rail and fill share one thin width, so the track never shows pale gutters beside a bar.
  const barW = Math.min(slot * 0.5, 20);
  const y = (v: number) => top + plotH - (v / niceMax) * plotH;
  // The goal keeps its bold number and target glyph in the axis column.
  const goalY = limit !== undefined && limit > 0 && limit <= niceMax ? y(limit) : null;
  const avgY = !water && avg > 0 ? y(avg) : null;
  // When the average crowds the goal line, its label moves under the line instead of over it.
  const collide = goalY !== null && avgY !== null && Math.abs(avgY - goalY) < 24;
  const ticks = limit !== undefined && limit > 0 && limit < niceMax ? [0, limit, niceMax] : [0, niceMax];
  const stride = n > 10 ? Math.ceil(n / 6) : 1;
  const avgColor = c.water;

  // The reference lines arrive once the bars are up: average first, then the goal.
  const avgFade = useSharedValue(0);
  const goalFade = useSharedValue(0);
  useEffect(() => {
    const at = n > 10 ? 620 : 760;
    if (reduce) {
      avgFade.value = 1;
      goalFade.value = 1;
      return;
    }
    avgFade.value = withDelay(at, withTiming(1, { duration: 340, easing: Easing.out(Easing.cubic) }));
    goalFade.value = withDelay(at + 110, withTiming(1, { duration: 340, easing: Easing.out(Easing.cubic) }));
  }, [n, reduce, avgFade, goalFade]);
  const avgLineProps = useAnimatedProps(() => ({ strokeOpacity: avgFade.value }));
  const avgDotProps = useAnimatedProps(() => ({ opacity: avgFade.value }));
  const goalLineProps = useAnimatedProps(() => ({ strokeOpacity: goalFade.value }));
  const avgLabelStyle = useAnimatedStyle(() => ({ opacity: avgFade.value }));

  const g2 = isLight ? "#E4573F" : "#D9503A";
  // Use Water's pale/full treatment for calories, retaining the red over-goal signal.
  const calorie = glassMetrics.calories;
  const railColor = water ? c.waterSoft : c.glass ? calorie + (isLight ? "24" : "2E") : c.track;
  // Gradient stops are hex; flat colours are tokens.
  const brand = isLight ? ["#9A9AA0", "#111111"] : ["#8E8E93", "#F2F2F3"];
  const soft = isLight ? ["#D8D8DC", "#A9A9B0"] : ["#6E6E73", "#3A3A3E"];
  const fillOf = (v: number) => {
    // Glass water bars stay blue, lighter below 85% of goal.
    if (water) {
      if (c.glass) {
        if (limit !== undefined && limit > 0 && v / limit < 0.85) return "url(#barWaterSoft)";
        return "url(#barWaterGlass)";
      }
      if (limit !== undefined && limit > 0) {
        const r = v / limit;
        if (r > 1) return c.green;
        if (r < 0.85) return "url(#barSoft)";
      }
      return c.water;
    }
    if (limit === undefined || limit <= 0) return "url(#barOk)";
    const r = v / limit;
    if (r > 1.1) return "url(#barOver)";
    if (r < 0.85) return "url(#barSoft)";
    return "url(#barOk)";
  };
  const tintOf = (v: number) => {
    if (water) {
      if (c.glass) {
        if (limit !== undefined && limit > 0 && v / limit < 0.85) return mixHex(c.water, "#FFFFFF", 0.34);
        return c.water;
      }
      if (limit !== undefined && limit > 0) {
        const r = v / limit;
        if (r > 1) return c.green;
        if (r < 0.85) return soft[1];
      }
      return c.water;
    }
    const fill = fillOf(v);
    if (fill === "url(#barOver)") return c.glass ? "#EF422E" : g2;
    if (fill === "url(#barSoft)") return c.glass ? mixHex(calorie, "#FFFFFF", 0.34) : soft[1];
    return c.glass ? calorie : brand[1];
  };

  return (
    <View onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))} style={{ height }}>
      {w > 0 && (
        <Svg width={w} height={height}>
          <Defs>
            {c.glass ? (
              <>
                {[
                  { id: "barOk", color: calorie },
                  { id: "barOver", color: "#EF422E" },
                  { id: "barSoft", color: calorie },
                ].map(({ id, color }) => (
                  <LinearGradient key={id} id={id} x1="0" y1="0" x2="0" y2="1">
                    {glassStops(color, id === "barSoft").map(s => (
                      <Stop key={s.offset} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
                    ))}
                  </LinearGradient>
                ))}
              </>
            ) : (
              <>
            <LinearGradient id="barOk" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={brand[0]} />
              <Stop offset="1" stopColor={brand[1]} />
            </LinearGradient>
            <LinearGradient id="barOver" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#D9503A" />
              <Stop offset="1" stopColor="#A8301F" />
            </LinearGradient>
            <LinearGradient id="barSoft" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={soft[0]} />
              <Stop offset="1" stopColor={soft[1]} />
            </LinearGradient>
              </>
            )}
            <LinearGradient id="barWaterGlass" x1="0" y1="0" x2="0" y2="1">
              {glassStops(c.water).map((s) => (
                <Stop key={s.offset} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
              ))}
            </LinearGradient>
            <LinearGradient id="barWaterSoft" x1="0" y1="0" x2="0" y2="1">
              {glassStops(c.water, true).map((s) => (
                <Stop key={s.offset} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
              ))}
            </LinearGradient>
          </Defs>

          {/* A pale rail behind every day, so an empty day still reads as a day; bars rise
              inside it. */}
          {values.map((_, i) => {
            const cx = i * slot + slot / 2;
            return <Rect key={`rail${i}`} x={cx - barW / 2} y={top} width={barW} height={plotH} rx={barW / 2} fill={railColor} />;
          })}

          {/* Goal: a fine dotted line across the plot; its number and target glyph sit in the
              axis column. */}
          {goalY !== null && (
            <ALine
              animatedProps={goalLineProps}
              x1={0}
              x2={plotW}
              y1={goalY}
              y2={goalY}
              stroke={c.textTertiary}
              strokeWidth={1.25}
              strokeDasharray="2 5"
            />
          )}

          {/* Average: solid line across the plot, dot capping its right end. */}
          {avgY !== null && (
            <G>
              <ALine
                animatedProps={avgLineProps}
                x1={0}
                x2={plotW}
                y1={avgY}
                y2={avgY}
                stroke={avgColor}
                strokeWidth={1.5}
                strokeLinecap="round"
              />
              <ACircle animatedProps={avgDotProps} cx={Math.max(plotW - 1, 0)} cy={avgY} r={3.4} fill={avgColor} />
            </G>
          )}

          {ticks.map((t) => {
            const isGoal = t === limit;
            return (
              <G key={t}>
                {isGoal && (
                  <G>
                    <Circle cx={w - 5} cy={y(t)} r={3.4} stroke={c.textSecondary} strokeWidth={1} fill="none" />
                    <Circle cx={w - 5} cy={y(t)} r={1.1} fill={c.textSecondary} />
                  </G>
                )}
                <SvgText
                  fontFamily={SVG_FONT}
                  x={isGoal ? w - 13 : w}
                  y={y(t) + 3.5}
                  fontSize={isGoal ? 11 : 10}
                  fontWeight={isGoal ? "600" : "500"}
                  fill={isGoal ? c.text : c.textTertiary}
                  textAnchor="end"
                >
                  {t.toLocaleString()}
                </SvgText>
              </G>
            );
          })}

          {values.map((v, i) => {
            const cx = i * slot + slot / 2;
            // A day without a log is the rail alone, as in the water chart.
            if (v <= 0) return null;
            return (
              <Bar
                key={`${n}-${i}`}
                x={cx - barW / 2}
                w={barW}
                baseY={y(0)}
                h={(v / niceMax) * plotH}
                delay={i * (n > 10 ? 18 : 60)}
                fill={fillOf(v)}
                opacity={selBar !== null && i !== selBar ? DIMMED : 1}
              />
            );
          })}



          {labels.map((l, i) =>
            i % stride === 0 || i === activeIndex ? (
              <SvgText fontFamily={SVG_FONT}
                key={`l${i}`}
                x={i * slot + slot / 2}
                y={height - 6}
                fontSize={10.5}
                fontWeight={i === activeIndex ? "600" : "500"}
                fill={i === activeIndex ? c.text : c.textTertiary}
                textAnchor="middle"
              >
                {l}
              </SvgText>
            ) : null
          )}
        </Svg>
      )}
      {w > 0 && n > 0 && !!tips && tips.length === n && (
        <Pressable
          style={{ position: "absolute", left: 0, top: 0, width: plotW, height }}
          accessibilityRole="button"
          accessibilityLabel="Show day details"
          onPress={(e) => {
            const p = pressPoint(e);
            if (!p) return;
            const i = Math.min(Math.floor(p.x / (slot || 1)), n - 1);
            haptics.select();
            setSel((s) => (s === i ? null : i));
          }}
        />
      )}
      {avgY !== null && w > 0 && (
        <Animated.View pointerEvents="none" style={[styles.avgLabel, { top: collide ? avgY + 6 : avgY - 18 }, avgLabelStyle]}>
          <Text style={[styles.avgLabelText, { color: avgColor }]}>Avg {Math.round(avg).toLocaleString()}</Text>
        </Animated.View>
      )}
      {selBar !== null && tips?.[selBar] != null && (
        <ChartTip
          x={selBar * slot + slot / 2}
          y={y(values[selBar]) - 3}
          containerWidth={w}
          headroom={64}
          tint={tintOf(values[selBar])}
        >
          {tips[selBar]}
        </ChartTip>
      )}
    </View>
  );
}

interface MacroBarProps {
  label: string;
  value: number;
  target: number;
  color: string;
  delay?: number;
}

/** "Carbs  109 / 198 g" with a filled track and the percentage under the label. */
export function MacroBar({ label, value, target, color, delay = 0 }: MacroBarProps) {
  const { colors: c } = useAppTheme();
  const ratio = target > 0 ? value / target : 0;
  const fill = useAnimatedStyle(() => ({
    width: withDelay(delay, withTiming(`${Math.min(Math.max(ratio, 0), 1) * 100}%`, { duration: 900, easing: Easing.out(Easing.cubic) })),
  }));
  return (
    <View style={styles.macro}>
      <View style={styles.macroHead}>
        <View>
          <Text style={[styles.macroLabel, { color: c.textSecondary }]}>{label}</Text>
          <Text style={[styles.macroPct, { color: c.text }]}>{Math.round(ratio * 100)}%</Text>
        </View>
        <Text style={[styles.macroVal, { color: c.text }]}>
          {Math.round(value)} <Text style={{ color: c.textTertiary }}>/ {Math.round(target)} g</Text>
        </Text>
      </View>
      <View style={[styles.macroTrack, { backgroundColor: c.track }]}>
        <Animated.View style={[styles.macroFill, { backgroundColor: ratio > 1.1 ? c.red : color }, fill]} />
      </View>
    </View>
  );
}

interface MiniBarProps {
  label: string;
  left: string;
  ratio: number;
  color: string;
  delay?: number;
}

/** Compact "Carbs · 150g left" with a slim animated bar. */
export function MiniBar({ label, left, ratio, color, delay = 0 }: MiniBarProps) {
  const { colors: c } = useAppTheme();
  const fill = useAnimatedStyle(() => ({
    width: withDelay(delay, withTiming(`${Math.min(Math.max(ratio, 0), 1) * 100}%`, { duration: 900, easing: Easing.out(Easing.cubic) })),
  }));
  return (
    <View style={styles.mini}>
      <View style={[styles.miniTrack, { backgroundColor: c.trackStrong }]}>
        <Animated.View style={[styles.miniFill, { backgroundColor: ratio > 1.1 ? c.red : color }, fill]} />
      </View>
      <Text style={[styles.miniLabel, { color: c.textSecondary }]}>{label}</Text>
      <Text style={[styles.miniLeft, { color: c.text }]}>{left}</Text>
    </View>
  );
}

interface HeatGridProps {
  /** 0 (nothing) to 4 (strong), oldest first, filled column by column (weeks across, weekdays down). */
  levels: number[];
  cols: number;
  rows?: number;
  size?: number;
  gap?: number;
  activeIndex?: number;
  /** Optional text at the end of each row (weekday letters). */
  rowLabels?: string[];
  /** Tap details, one per cell. Enables the tap-to-inspect overlay. */
  tips?: React.ReactNode[];
  /** Optional per-cell label (e.g. day numbers) drawn centred in each square. */
  cellLabels?: (string | null)[];
  /** Headroom above the grid before the tooltip flips below the anchor. Lower = flips sooner. */
  headroom?: number;
}

/** Contribution-style grid: one square per day, popping in from the top left. */
export function HeatGrid({ levels, cols, rows = 7, size = 26, gap = 6, activeIndex, rowLabels, tips, cellLabels, headroom = 64 }: HeatGridProps) {
  const { colors: c, isLight } = useAppTheme();
  const [sel, setSel] = useState<number | null>(null);
  useDismissOnScroll(sel !== null, () => setSel(null));
  const gridW = cols * size + (cols - 1) * gap;
  const gridH = rows * size + (rows - 1) * gap;
  // An empty day is still a day: the same track token, so the grid never reads as missing content.
  const base = c.track;
  /** Neutral grey ramp; the full level takes ink. */
  const ramp = isLight
    ? ["#D8D8DC", "#A9A9B0", "#6E6E73", "#15161A"]
    : ["rgba(242,242,245,0.14)", "rgba(242,242,245,0.32)", "rgba(242,242,245,0.55)", c.lime];
  const cellColor = (lvl: number) => (lvl <= 0 ? base : ramp[Math.min(lvl, 4) - 1]);
  // Each ramp step carries the ink that reads on its fill; a single white ink disappears on
  // the near-white dark steps and the pale blue light steps.
  const rampInk = isLight
    ? [c.text, c.text, "#FFFFFF", "#FFFFFF"]
    : ["rgba(255,255,255,0.9)", "rgba(255,255,255,0.9)", c.onLime, c.onLime];
  const cellInk = (lvl: number) => (lvl <= 0 ? c.textTertiary : rampInk[Math.min(lvl, 4) - 1]);
  return (
    <View style={{ flexDirection: "row", gap }}>
      {Array.from({ length: cols }, (_, ci) => (
        <View key={ci} style={{ gap }}>
          {Array.from({ length: rows }, (_, ri) => {
            const i = ci * rows + ri;
            const lvl = levels[i] ?? -1;
            if (lvl < 0) return <View key={ri} style={{ width: size, height: size }} />;
            return (
              <View
                key={ri}
                style={{
                  width: size,
                  height: size,
                  borderRadius: size * 0.3,
                  backgroundColor: cellColor(lvl),
                  borderWidth: i === activeIndex || i === sel ? 1.5 : 0,
                  borderColor: lvl <= 0 ? c.text : cellInk(lvl),
                  opacity: sel !== null && sel !== i ? DIMMED : 1,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {cellLabels?.[i] != null && (
                  <Text style={{ fontSize: Math.max(9, size * 0.34), fontWeight: "600", color: cellInk(lvl), lineHeight: size * 0.38 }}>
                    {cellLabels[i]}
                  </Text>
                )}
              </View>
            );
          })}
        </View>
      ))}
      {rowLabels && (
        <View style={{ gap, marginLeft: 4 }}>
          {rowLabels.map((l, i) => (
            <View key={i} style={{ height: size, justifyContent: "center" }}>
              <Text style={{ fontSize: 10.5, fontWeight: "600", color: c.textTertiary }}>{l}</Text>
            </View>
          ))}
        </View>
      )}
      {!!tips && (
        <Pressable
          style={{ position: "absolute", left: 0, top: 0, width: gridW, height: gridH }}
          accessibilityRole="button"
          accessibilityLabel="Show day details"
          onPress={(e) => {
            const p = pressPoint(e);
            if (!p) return;
            const ci = Math.min(Math.floor(p.x / (size + gap)), cols - 1);
            const ri = Math.min(Math.floor(p.y / (size + gap)), rows - 1);
            const i = ci * rows + ri;
            if ((levels[i] ?? -1) < 0) return;
            haptics.select();
            setSel((s) => (s === i ? null : i));
          }}
        />
      )}
      {sel !== null && tips?.[sel] != null && (
        <ChartTip
          x={Math.floor(sel / rows) * (size + gap) + size / 2}
          y={(sel % rows) * (size + gap) + size / 2}
          containerWidth={gridW}
          headroom={headroom}
          tint={cellColor(levels[sel] ?? 0)}
        >
          {tips[sel]}
        </ChartTip>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Small blue label riding the average line, at its left end inside the plot.
  avgLabel: { position: "absolute", left: 2, height: 14, justifyContent: "center" },
  avgLabelText: { fontSize: 10.5, fontWeight: "600", fontVariant: ["tabular-nums"] },
  mini: { flex: 1, alignItems: "center", gap: 4 },
  miniTrack: { height: 5, borderRadius: 3, overflow: "hidden", width: "78%", marginBottom: 6 },
  miniFill: { height: 5, borderRadius: 3 },
  miniLabel: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase" },
  miniLeft: { fontSize: 14.5, fontWeight: "600" },
  macro: { gap: 8 },
  macroHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  macroLabel: { fontSize: 12, fontWeight: "600" },
  macroPct: { fontSize: 20, fontWeight: "600", letterSpacing: -0.4, marginTop: 1 },
  macroVal: { fontSize: 14, fontWeight: "700" },
  macroTrack: { height: 10, borderRadius: 5, overflow: "hidden" },
  macroFill: { height: 10, borderRadius: 5 },
});
