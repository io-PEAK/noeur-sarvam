import { AnalyzeIcon } from "@/components/ui/analyze-icon";
import { activityFocusState } from "@/components/activity-focus";
import StandardScreen from "@/components/standard/analyze";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassFace, MetricSheen } from "@/components/ui/liquid-glass";
import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { AnimatedText, Text } from "@/components/ui/app-text";
import Animated, {
  Easing,
  FadeIn,
  interpolate,
  Extrapolation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Coffee, Cookie, Moon, ChartPie, UtensilsCrossed, ChartColumn, Zap, Activity, Box, CalendarCheck, ChevronDown, CircleArrowDown, CircleArrowUp, CircleCheck, Clock, Flame, Info, LayoutGrid, MoreHorizontal, Plus, Ruler, Target, TrendingUp } from "lucide-react-native";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { FoodImage } from "@/components/ui/food-image";
import { SlotTabs } from "@/components/ui/slot-tabs";
import { Screen, TopGlow, useTooltipHost } from "@/components/ui/screen";
import { Sparkline } from "@/components/ui/sparkline";
import { CountUp } from "@/components/ui/count-up";
import { RangeClockCtx, restartClock, useCountProgress, useOwnCountProgress, usePageVisible } from "@/components/ui/page-visible";
import { Donut, ProgressRing, donutSliceAt, donutSlicePoint } from "@/components/ui/rings";
import { BarChart, HeatGrid } from "@/components/ui/charts";
import { MacroRing, MacroSplitBar, RangeBar, StackedBars } from "@/components/ui/viz";
import { LogRing, LogRhythmIcon, type LogRingDay } from "@/components/ui/log-ring";
import { PetalChart } from "@/components/ui/petal-chart";
import { SleepCard, type SleepNight } from "@/components/ui/sleep-card";
import { WalkCard, type WalkCell } from "@/components/ui/walk-card";
import { PageHeightCtx, SegmentedPager, type PagerHandle, type PagerTab } from "@/components/ui/pager-tabs";
import { ChartTip, DIMMED, TipMeta, TipSub, TipTitle, useDismissOnScroll } from "@/components/ui/chart-tip";
import { SegmentBar, type SegmentPart } from "@/components/ui/segment-bar";
import { pressPoint } from "@/components/ui/press-point";
import { AnimatedCalendarHeartIcon } from "@/components/ui/animated-calendar-heart-icon";
import { AnimatedHeartPulseIcon } from "@/components/ui/animated-heart-pulse-icon";
import { AnimatedUtensilsIcon } from "@/components/ui/animated-utensils-icon";
import { AnimatedZapIcon } from "@/components/ui/animated-zap-icon";
import { WaterIcon, WeightIcon } from "@/components/ui/stat-icons";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { analyzeTracks, TAB_BAR_CLEARANCE } from "@/constants/theme";
import { useAuth } from "@/auth/AuthContext";
import { WeeklyReportCard } from "@/components/weekly-report-card";
import { buildWeeklySummary } from "@/lib/weekly-report";
import { exerciseProgress, workoutItems } from "@/lib/workout-items";
import { useNutrition, todayKey, type DayTotals } from "@/data/nutrition-context";
import { usePlan } from "@/data/plan-context";
import { planDayOn } from "@/data/plan";
import { useSleep } from "@/data/sleep-context";
import { useSteps } from "@/data/steps-context";
import { slotForNow, type Slot } from "@/data/slots";
import { haptics } from "@/lib/haptics";
import { normalizeSleepGoal } from "@/lib/sleep-time";
import { normalizeStepsGoal } from "@/lib/walk-energy";
import { dayEaten, planMealNumbers, unshadowedPlanMeals } from "@/lib/day-metrics";
import { mealItemStates } from "@/lib/meal-items";
import { statNumber, TYPE } from "@/constants/typography";
import { estimateMeal } from "@/lib/nutrition-estimator";
import {
  periodBreakdown,
  slotA11yLabel,
  toBreakdownItems,
  foodSources,
  type BreakdownItem,
  type FoodSource,
  type Macros,
  type SlotBreakdown,
} from "@/lib/meal-breakdown";

/** Segment order left to right inside MacroSplitBar: protein, carbs, fat. */
type SegKey = "protein" | "carbs" | "fat";

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const RANGES = [1, 7, 30] as const;
const RANGE_LABELS: Record<(typeof RANGES)[number], string> = { 1: "Daily", 7: "Week", 30: "Month" };
/** Session-only memory: the last range and the hero's Day/Week pick ride here so a remount of
 *  the Analyze screen does not drop them. A fresh app launch starts on Week again. */
let lastRange: (typeof RANGES)[number] = 7;
let lastMonthView: "day" | "week" = "week";
/** Range pill spring, matching the meals nav. */
const SEG_SPRING = { stiffness: 420, damping: 35, mass: 0.85 };
/** Values rebuild over this long after a range tap, from the instant of the press. */
const RANGE_COUNT_MS = 900;
/** Daily view: three-hour blocks — petal ticks, and the spoken range that summaries and readers use. */
const TIME_BLOCKS = ["12a", "3a", "6a", "9a", "12p", "3p", "6p", "9p"];
const TIME_RANGES = ["12 AM to 3 AM", "3 AM to 6 AM", "6 AM to 9 AM", "9 AM to 12 PM", "12 PM to 3 PM", "3 PM to 6 PM", "6 PM to 9 PM", "9 PM to 12 AM"];
/** MacroSplit's Target/Yours cells are a fixed width, so the sliding pill never needs measuring. */
const TOGGLE_CELL = 76;
/** The hero's Day/Week switch rides two equal cells, so its pill can glide without measuring. */
const MONTH_CELL = 46;
/** MacroSplit's ring, and the width of its stroke. */
const DONUT = 132;
const DONUT_STROKE = 30;

/** How far down a page a card can sit and still be there on arrival; below it, the card
 *  reveals as the page scrolls. Tuned to the smallest phone the app runs on. */
const REVEAL_RUN = 200;

const PAGES: PagerTab[] = [
  { key: "energy", label: "Energy" },
  { key: "food", label: "Food" },
  { key: "body", label: "Body" },
  { key: "habits", label: "Habits" },
];

/** Months the activity grid can swipe through: six back plus the current one. */
const ACTIVITY_MONTH_OFFSETS = [-5, -4, -3, -2, -1, 0];

/** Where the Activity card lives — the page Home's streak chip opens onto. */
const ACTIVITY_PAGE = PAGES.findIndex((p) => p.key === "habits");

/** Module-level hand-off from Home's streak chip to the Activity card. A flag rather than URL
 *  params avoids expo-router's state-update-before-mount warning on not-yet-mounted tab screens. */
export { activityFocusState };

/** Moves the pill by mutating shared values in a plain function: the lint rule forbids mutating
 *  hook-owned values directly in an effect. */
function applySegPill(x: SharedValue<number>, w: SharedValue<number>, toX: number, toW: number, reduce: boolean, instant: boolean) {
  if (reduce || instant) {
    x.value = toX;
    w.value = toW;
  } else {
    x.value = withSpring(toX, SEG_SPRING);
    w.value = withSpring(toW, SEG_SPRING);
  }
}

/** Starts the range pill lift by mutating a shared value in a plain function. */
function liftSegPill(lift: SharedValue<number>) {
  lift.value = withSequence(withTiming(1, { duration: 90 }), withTiming(0, { duration: 225 }));
}

/** Snaps a two-value pill in a plain function, so the compiler's immutability rule
 *  does not read the write as a render-scope mutation. */
function snapSegPill(x: SharedValue<number>, w: SharedValue<number>, toX: number, toW: number) {
  x.value = toX;
  w.value = toW;
}

/** The 220 ms pill move used by the Week/Day control. */
function glideSegPill(x: SharedValue<number>, w: SharedValue<number>, toX: number, toW: number, reduce: boolean) {
  if (reduce) {
    snapSegPill(x, w, toX, toW);
  } else {
    x.value = withTiming(toX, { duration: 220, easing: Easing.out(Easing.cubic) });
    w.value = withTiming(toW, { duration: 220, easing: Easing.out(Easing.cubic) });
  }
}

/** One label in the Daily/Week/Month strip. Its colour follows the pill's position, so a label
 *  only changes once the pill covers its cell. */
function RangeLabel({
  label,
  item,
  segX,
  segW,
}: {
  label: string;
  item?: { x: number; w: number };
  segX: SharedValue<number>;
  segW: SharedValue<number>;
}) {
  const { colors: c } = useAppTheme();
  const ink = useAnimatedStyle(() => {
    if (!item) return { color: c.textSecondary };
    const centre = segX.value + segW.value / 2;
    const covered = centre >= item.x && centre <= item.x + item.w;
    return { color: covered ? analyzeTracks[c.mode].rangeInk : c.textSecondary };
  });
  return <AnimatedText style={[styles.segText, ink]}>{label}</AnimatedText>;
}

/** A period number that rebuilds on the active page's range clock. */
function RangeCount({ value, ...rest }: { value: number } & Omit<React.ComponentProps<typeof CountUp>, "progress">) {
  const progress = useCountProgress(usePageVisible(), { duration: 900 });
  return <CountUp value={value} progress={progress} {...rest} />;
}

/** "2026-10-14" → "Wed, Oct 14". */
function fmtDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1, 12);
  return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

/** How a day's calories sit against the goal, in the same bands as the grid. */
function relToGoal(kcal: number, goal: number): { kind: "none" | "under" | "over" | "on"; diff: number } {
  if (kcal <= 0) return { kind: "none", diff: 0 };
  const ratio = kcal / goal;
  if (ratio >= 0.85 && ratio <= 1.1) return { kind: "on", diff: 0 };
  return { kind: ratio > 1.1 ? "over" : "under", diff: Math.abs(Math.round(kcal - goal)) };
}

/** Macros as a share of their own calorie total: protein, carbs, fat, rounded. */
function kcalShare(protein: number, carbs: number, fat: number): [number, number, number] {
  const t = protein * 4 + carbs * 4 + fat * 9;
  return t > 0 ? [Math.round((protein * 4 * 100) / t), Math.round((carbs * 4 * 100) / t), Math.round((fat * 9 * 100) / t)] : [0, 0, 0];
}

interface Day {
  key: string;
  letter: string;
  name: string;
  day: number;
  weekdayMon0: number;
}

function lastDays(n: number, endKey = todayKey()): Day[] {
  // Anchor at local noon so a daylight-saving step can never move the date.
  const [y, m, d] = endKey.split("-").map(Number);
  const end = new Date(y, (m ?? 1) - 1, d ?? 1, 12);
  return Array.from({ length: n }, (_, i) => {
    const day = new Date(end);
    day.setDate(end.getDate() - (n - 1 - i));
    return { key: todayKey(day), letter: DAY_LETTERS[day.getDay()], name: WEEKDAYS[day.getDay()], day: day.getDate(), weekdayMon0: (day.getDay() + 6) % 7 };
  });
}

/** Mean of a field over the days that have a log. */
function avgOf(rows: (DayTotals | undefined)[], pick: (r: DayTotals) => number): number {
  const logged = rows.flatMap((r) => (r && r.kcal > 0 ? [r] : []));
  return logged.length ? logged.reduce((s, r) => s + pick(r), 0) / logged.length : 0;
}

/**
 * Card that rises, fades and scales in as it scrolls into view. Cards already on screen at rest
 * stay put.
 */
function Reveal({ scrollY, children, style, onY }: { scrollY: SharedValue<number>; children: React.ReactNode; style?: StyleProp<ViewStyle>; onY?: (y: number) => void }) {
  const reduce = useReduceMotion();
  // The pager supplies its measured viewport height. Reading it from context keeps the page
  // elements themselves free of the measured height, so they can stay memoized across renders.
  const vh = React.useContext(PageHeightCtx);
  const [y, setY] = useState<number | null>(null);
  const yy = y ?? 0;
  const belowFold = y !== null && vh > 0 && yy > vh;
  const rise = useAnimatedStyle(() => {
    if (!belowFold || reduce) return { opacity: 1 };
    const p = Math.min(Math.max((scrollY.value + vh - yy) / REVEAL_RUN, 0), 1);
    return { opacity: p, transform: [{ translateY: (1 - p) * 24 }, { scale: 0.96 + 0.04 * p }] };
  });
  return (
    <Animated.View
      style={[style, rise]}
      onLayout={(e) => {
        const next = Math.round(e.nativeEvent.layout.y);
        setY((prev) => (prev === next ? prev : next));
        onY?.(next);
      }}
    >
      {children}
    </Animated.View>
  );
}

/* ── Meal breakdown card ──────────────────────────────────────────────────────────────────────── */

/** One clock for the Food page, started on the UI thread when the page peeks in. */
function FoodMotion({ children }: { children: (progress: SharedValue<number>) => React.ReactNode }) {
  const progress = useCountProgress(usePageVisible(), { duration: 900 });
  return <>{children(progress)}</>;
}

/** One order everywhere: protein, carbs, fat; colours come from the theme's macro tokens. */
const MEAL_LEGEND: { key: keyof Macros; name: string; color: "macroProtein" | "macroCarbs" | "macroFat" }[] = [
  { key: "protein", name: "Protein", color: "macroProtein" },
  { key: "carbs", name: "Carbs", color: "macroCarbs" },
  { key: "fat", name: "Fat", color: "macroFat" },
];

/** Theme colour per segment key, so the tip tail matches what was tapped. */
function tipColor(key: SegKey) {
  return key === "fat" ? "macroFat" : key === "carbs" ? "macroCarbs" : "macroProtein";
}

/**
 * One card with four meal tabs. Only the selected meal's breakdown is shown.
 */
function MealCard({ rows, onLog, replay, progress: pageProgress }: { rows: SlotBreakdown[]; onLog: (row: SlotBreakdown) => void; replay: number; progress: SharedValue<number> }) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  // Tab taps restart this clock alone, so the card rebuilds without remounting or fading.
  const tabClock = useSharedValue(1);
  const progress = useDerivedValue(() => pageProgress.value * tabClock.value);
  // Slot state stays local, so a tap repaints this card without re-rendering the whole page.
  const [picked, setPicked] = useState<Slot | null>(null);
  const pickedRow = picked ? rows.find((r) => r.slot === picked) : undefined;
  /** Opens on the meal the clock points at; a tapped slot wins. */
  const slot: Slot = pickedRow ? pickedRow.slot : slotForNow();
  const [MealIcon, mealInk] = ({
    Breakfast: [Coffee, c.macroFatInk],
    Lunch: [UtensilsCrossed, c.mode === "dark" ? "#74D6A5" : "#1F7A4D"],
    Snack: [Cookie, c.macroProteinInk],
    Dinner: [Moon, c.mode === "dark" ? "#B0A3FF" : "#5B4BC4"],
  } as const)[slot];
  const row = rows.find((r) => r.slot === slot) ?? rows[0];
  const logged = row.items.length > 0;

  // Tap-to-inspect on the bar: the tip is anchored to the tapped segment's measured centre.
  const [barW, setBarW] = useState(0);
  const [frames, setFrames] = useState<Record<string, { x: number; width: number }>>({});
  const [tip, setTip] = useState<SegKey | null>(null);
  useDismissOnScroll(tip !== null, () => setTip(null));
  const onFrames = useCallback((next: Record<string, { x: number; width: number }>) => setFrames(next), []);
  const pickSegment = (key: string) => setTip((prev) => (prev === key ? null : (key as SegKey)));
  const frame = tip ? frames[tip] : undefined;
  const tipX = frame ? frame.x + frame.width / 2 : 0;
  const tipName = tip ? MEAL_LEGEND.find((m) => m.key === tip)?.name ?? "" : "";

  // A page visit replays the slide-in; tab taps replay the numbers and bar in place.
  const lift = useSharedValue(reduce ? 0 : 6);
  useEffect(() => {
    lift.value = reduce ? 0 : withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
  }, [replay, lift, reduce]);
  /** A new meal means any open tip pointed at the wrong bar. */
  const pickSlot = (next: Slot) => {
    if (next === slot) return;
    setPicked(next);
    setTip(null);
  };
  /** Restart after the picked slot's numbers have committed. */
  const slotMounted = useRef(false);
  useLayoutEffect(() => {
    if (!slotMounted.current) {
      slotMounted.current = true;
      return;
    }
    restartClock(tabClock, reduce, { duration: 900 });
  }, [slot, tabClock, reduce]);
  const liftStyle = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value }] }));

  return (
    <Card variant="plain" radius={28} style={styles.block}>
      <SlotTabs
        value={slot}
        onChange={pickSlot}
        trackColor={analyzeTracks[c.mode].meals}
        pillColor={analyzeTracks[c.mode].mealPill[slot]}
        lightPill
      />
      <Animated.View
        key={replay}
        entering={reduce ? undefined : FadeIn.duration(180)}
        style={[styles.mealStats, liftStyle]}
        accessible
        accessibilityLabel={slotA11yLabel(row)}
      >
        <View style={styles.mealHead}>
          <View style={styles.titleWithIcon}>
            <AnalyzeIcon><MealIcon size={18} color={mealInk} /></AnalyzeIcon>
            <Text style={[styles.mealSlotName, { color: c.text }]}>{row.slot}</Text>
          </View>
          {logged ? (
            <View style={styles.mealKcalCol}>
              <View style={styles.mealKcalRow}>
                <CountUp value={row.macros.kcal} progress={progress} style={[styles.mealKcalNum, { color: c.text }]} />
                <Text style={[styles.mealKcalUnit, { color: c.textSecondary }]}> kcal</Text>
              </View>
              <View style={styles.mealKcalRow}>
                <CountUp value={row.pctOfGoal} progress={progress} style={[styles.mealGoal, { color: c.textSecondary }]} />
                <Text style={[styles.mealGoal, { color: c.textSecondary }]}>% of goal</Text>
              </View>
            </View>
          ) : null}
        </View>

        {logged ? (
          <>
            {/* The tip sits above the bar so it can never cover the legend it describes. */}
            <View style={styles.mealBar}>
              <View style={styles.mealBarTrack} onLayout={(e) => setBarW(e.nativeEvent.layout.width)}>
                <MacroSplitBar
                  shares={row.shares}
                  onFrames={onFrames}
                  selectedKey={tip ?? undefined}
                  onSelect={pickSegment}
                  progress={progress}
                />
                {tip && frame && (
                  <ChartTip
                    x={tipX}
                    y={-8}
                    containerWidth={barW}
                    place="auto"
                    headroom={160}
                    margin={12}
                    tint={c[tipColor(tip)]}
                    onDismiss={() => setTip(null)}
                  >
                    <TipTitle>{`${tipName} ${Math.round(row.macros[tip])} g`}</TipTitle>
                    <TipSub>
                      {`${Math.round(row.shares[tip] * 100)}% of this meal, ${Math.round(row.macros[tip] * (tip === "fat" ? 9 : 4))} kcal`}
                    </TipSub>
                  </ChartTip>
                )}
              </View>
            </View>
            <View style={styles.mealLegend}>
              {MEAL_LEGEND.map((m) => (
                <View key={m.key} style={styles.mealLegendRow}>
                  <View style={[styles.mealDot, { backgroundColor: c[m.color] }]}><MetricSheen /></View>
                  <Text style={[styles.mealLegendName, { color: c.textSecondary }]}>{m.name}</Text>
                  <CountUp value={row.macros[m.key]} progress={progress} suffix=" g" style={[styles.mealLegendValue, { color: c.text }]} />
                </View>
              ))}
            </View>
          </>
        ) : (
          <View style={styles.mealEmpty}>
            <Text style={[styles.mealEmptyText, { color: c.textTertiary }]}>Nothing logged</Text>
            <GlassButton tone="clear"
              onPress={() => onLog(row)}
              accessibilityRole="button"
              accessibilityLabel={`Log ${row.slot}`}
              hitSlop={8}
              style={({ pressed }) => [styles.mealAdd, { backgroundColor: c.backgroundElement, opacity: pressed ? 0.6 : 1 }]}
            >
              <Plus size={18} color={c.text} strokeWidth={2.6} />
            </GlassButton>
          </View>
        )}
      </Animated.View>
    </Card>
  );
}

/* ── Macro split: one donut, one toggle, both readings in the table ───────────────────────────── */

function MacroSplit({
  view,
  onView,
  rec,
  act,
  recShare,
  actShare,
  empty,
}: {
  view: "target" | "yours";
  onView: (v: "target" | "yours") => void;
  rec: number[];
  act: number[];
  recShare: number[];
  actShare: number[];
  empty: boolean;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  // Own clock, so Yours/Target recounts this card without replaying the meals above it.
  const own = useOwnCountProgress(usePageVisible(), { duration: 900, replay: view === "yours" ? 0 : 1 });
  const rangeClock = useContext(RangeClockCtx);
  // Actuals rebuild on a range change; the static targets only move when the toggle does.
  const actProgress = useDerivedValue(() => own.value * (rangeClock ? rangeClock.value : 1));
  const shownProgress = view === "yours" ? actProgress : own;
  const track = c.tintTrack;
  const colors = [c.macroProtein, c.macroCarbs, c.macroFat];
  const names = ["Protein", "Carbs", "Fat"];
  const vals = view === "target" ? rec : act;
  const shares = view === "target" ? recShare : actShare;
  const energy = vals.map((v, i) => Math.max(v, 0) * (i === 2 ? 9 : 4));
  const totalKcal = energy.reduce((s, v) => s + v, 0);
  const donutNumSize = totalKcal >= 10000 ? 14 : totalKcal >= 1000 ? 17 : 20;
  // The pill rides two equal cells: its width is known up front, so the control can never
  // come up empty waiting on a measurement.
  const on = view === "yours" ? 0 : 1;
  const pillX = useSharedValue(on * TOGGLE_CELL);
  useEffect(() => {
    pillX.value = reduce ? on * TOGGLE_CELL : withTiming(on * TOGGLE_CELL, { duration: 220, easing: Easing.out(Easing.cubic) });
  }, [on, reduce, pillX]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: pillX.value }] }));
  // Tapping the ring inspects a macro; the toggle is the only thing that switches the view.
  const slices = energy.map((v, i) => ({ value: v, color: colors[i] }));
  const [slice, setSlice] = useState<number | null>(null);
  useDismissOnScroll(slice !== null, () => setSlice(null));
  const slicePoint = slice !== null ? donutSlicePoint(slice, DONUT, DONUT_STROKE, slices) : null;

  return (
    <Card variant="tint" tint={c.tintPeach} radius={36} style={styles.block}>
      <View style={styles.cardHead}>
        <View style={styles.titleWithIcon}>
          <AnalyzeIcon><ChartPie size={18} color={c.macroProteinInk} /></AnalyzeIcon>
          <Text style={[styles.cardTitle, { color: c.text }]}>Macro split</Text>
        </View>
        <View style={[styles.toggle, { backgroundColor: analyzeTracks[c.mode].card }]}>
          <Animated.View pointerEvents="none" style={[styles.togglePill, { backgroundColor: analyzeTracks[c.mode].cardPill, boxShadow: c.pillShadow }, slide]}>
            {c.glass ? <GlassFace radius={15} /> : null}
          </Animated.View>
          {(["yours", "target"] as const).map((v) => (
            <Pressable
              key={v}
              onPress={() => {
                if (v === view) return;
                haptics.select();
                setSlice(null);
                onView(v);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: v === view }}
              style={styles.toggleCell}
            >
              <Text style={[styles.toggleText, { color: v === view ? c.text : c.textSecondary }]}>
                {v === "yours" ? "Yours" : "Target"}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.splitBody}>
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Macro split, ${Math.round(totalKcal).toLocaleString()} kilocalories`}
            accessibilityHint="Shows the tapped macro"
            onPress={(e) => {
              const p = pressPoint(e);
              if (!p || totalKcal <= 0) return;
              const i = donutSliceAt(p.x, p.y, DONUT, DONUT_STROKE, slices);
              if (i === null) return;
              haptics.select();
              setSlice((s) => (s === i ? null : i));
            }}
          >
            <Donut
              size={DONUT}
              thickness={DONUT_STROKE}
              track={track}
              slices={slices}
              selectedIndex={slice ?? undefined}
              progress={shownProgress}
              glass
            >
              {empty && view === "yours" ? (
                <Text style={[styles.donutNum, { color: c.textTertiary, fontSize: donutNumSize }]}>–</Text>
              ) : (
                <CountUp value={totalKcal} progress={shownProgress} style={[styles.donutNum, { color: c.text, fontSize: donutNumSize }]} />
              )}
              <Text style={[styles.donutCap, { color: c.textSecondary }]}>kcal</Text>
            </Donut>
          </Pressable>
          {slice !== null && slicePoint !== null && (
            <ChartTip x={slicePoint.x} y={slicePoint.y} containerWidth={DONUT} headroom={84} slack={18} tint={colors[slice]} onDismiss={() => setSlice(null)}>
              <TipTitle>{`${names[slice]} · ${Math.round(vals[slice])} g`}</TipTitle>
              <TipSub>{`${shares[slice]}% of ${view === "target" ? "target" : "energy"}`}</TipSub>
            </ChartTip>
          )}
        </View>
        <View style={styles.splitRows}>
          {names.map((n, i) => (
            <View key={n} style={styles.splitRow}>
              <View style={[styles.swatch, { backgroundColor: colors[i] }]}><MetricSheen /></View>
              <View style={styles.splitName}>
                <Text style={[styles.splitLabel, { color: c.text }]}>{n}</Text>
                <Text style={[styles.splitShare, { color: c.textTertiary }]}>{shares[i]}%</Text>
              </View>
              {empty ? (
                <Text style={[styles.splitVal, { color: c.textSecondary }]}>–</Text>
              ) : (
                <CountUp value={act[i]} progress={actProgress} suffix="g" style={[styles.splitVal, { color: view === "yours" ? c.text : c.textSecondary, fontWeight: view === "yours" ? "600" : "500" }]} />
              )}
              <CountUp value={rec[i]} progress={own} suffix="g" style={[styles.splitVal, { color: view === "target" ? c.text : c.textSecondary, fontWeight: view === "target" ? "600" : "500" }]} />
            </View>
          ))}
        </View>
      </View>
    </Card>
  );
}

/* ── Top food sources: the foods behind the period's calories ─────────────────────────────────── */

/** How many foods the card lists before folding the rest into one tappable row. */
const TOP_SOURCES = 4;

/** Smallest a stack segment may get, so a rounding-error share still reads as a pill. */
const SOURCE_SEG_MIN = 6;

/** A row's share of the period's calories, drawn from 0 by the same clock. */
function SourceFill({
  share,
  color,
  opacity = 1,
  progress,
}: {
  share: number;
  color: string;
  opacity?: number;
  progress: SharedValue<number>;
}) {
  const grow = useAnimatedStyle(() => ({ width: `${progress.value * share}%` }));
  return <Animated.View style={[styles.srcFill, { backgroundColor: color, opacity }, grow]}><MetricSheen /></Animated.View>;
}

/** Calorie ranking by food, matched to the bar above; the tail folds into an "other foods" row.
 *  Tapping a colour opens a tip; the card reports its offset so the page can scroll to it. */
function SourceCard({
  sources,
  totalKcal,
  totalProtein,
  period,
  progress,
  onReveal,
}: {
  sources: FoodSource[];
  totalKcal: number;
  totalProtein: number;
  period: string;
  /** The Food page's 0→1 clock, so this card calculates in with the rest of the page. */
  progress: SharedValue<number>;
  onReveal?: (toggleY: number) => void;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const [expanded, setExpanded] = useState(false);
  const [tailH, setTailH] = useState(0);
  const [segFrames, setSegFrames] = useState<Record<string, { x: number; width: number }>>({});
  /** The stack segment the tip is describing, if any. */
  const [seg, setSeg] = useState<string | null>(null);
  const [headW, setHeadW] = useState(0);
  const [info, setInfo] = useState(false);
  const tailHeight = useSharedValue(0);
  const chevron = useSharedValue(0);
  const toggleY = useRef(0);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useDismissOnScroll(seg !== null, () => setSeg(null));
  useDismissOnScroll(info, () => setInfo(false));
  const logged = sources.length > 0 && totalKcal > 0;
  const head = sources.slice(0, TOP_SOURCES);
  const tail = sources.slice(TOP_SOURCES);
  const tailKcal = tail.reduce((sum, s) => sum + s.kcal, 0);
  const shareOf = (part: number, whole: number) =>
    whole > 0 ? Math.round((part / whole) * 100) : 0;
  const barShare = (kcal: number) => Math.max(1, shareOf(kcal, totalKcal));
  const tailShare = barShare(tailKcal);
  // One colour per listed food, so its bar, stack segment and row read as the same thing.
  const palette = [c.macroFatInk, c.mode === "dark" ? "#74D6A5" : "#2E7D4F", c.macroProteinInk, c.macroCarbsInk];
  const colorOf = (name: string) => {
    const i = head.findIndex((s) => s.name === name);
    return i >= 0 ? palette[i] ?? c.textTertiary : c.textTertiary;
  };
  const stack = [
    ...head.map((s) => ({ key: s.name, label: s.name, kcal: s.kcal, color: colorOf(s.name) })),
    ...(tail.length ? [{ key: "other", label: "Other foods", kcal: tailKcal, color: c.textTertiary }] : []),
  ];
  const picked = seg ? stack.find((s) => s.key === seg) : undefined;
  const pickedFrame = seg ? segFrames[seg] : undefined;
  // Measured frames, not shares: the gaps put segments off any arithmetic, and a tip
  // anchored to the wrong pixel is worse than no tip.
  const reportSeg = (key: string, { x, width }: { x: number; width: number }) => {
    setSegFrames((prev) => {
      const cur = prev[key];
      if (cur && Math.abs(cur.x - x) < 0.5 && Math.abs(cur.width - width) < 0.5) return prev;
      return { ...prev, [key]: { x, width } };
    });
  };
  const pickSeg = (x: number) => {
    let best: string | null = null;
    let bestDist = Infinity;
    for (const s of stack) {
      const f = segFrames[s.key];
      if (!f) continue;
      const dist = Math.abs(x - (f.x + f.width / 2));
      if (dist < bestDist) {
        bestDist = dist;
        best = s.key;
      }
    }
    if (best) {
      haptics.select();
      setSeg((prev) => (prev === best ? null : best));
    }
  };

  // Pair a high-calorie, low-protein food with a protein source; otherwise note the habit.
  // Shown in the info tip so the numbers stay the card's focus.
  const top = sources[0];
  const topKcalShare = top ? shareOf(top.kcal, totalKcal) : 0;
  const topProteinShare = top && totalProtein > 0 ? shareOf(top.protein, totalProtein) : 0;
  let insight: string | null = null;
  let action: string | null = null;
  if (top && totalProtein > 0 && topKcalShare >= 15 && topKcalShare - topProteinShare >= 6) {
    insight = `${top.name} is ${topKcalShare}% of your calories but ${topProteinShare}% of your protein.`;
    action = "Pair it with eggs, paneer or soya.";
  } else if (top && totalProtein > 0 && topProteinShare >= 15 && topProteinShare - topKcalShare >= 6) {
    insight = `${top.name} brings ${topProteinShare}% of your protein on ${topKcalShare}% of your calories.`;
    action = "Keep it in the rotation.";
  } else if (top && top.logs >= 3) {
    insight = `${top.name} is your most repeated food.`;
    action = `${top.logs} logs over ${top.days} ${top.days === 1 ? "day" : "days"}.`;
  }

  // The hidden rows are laid out even while clipped, so their true height is known before the
  // first tap. Opening and closing are the same motion in reverse; reduce-motion skips it.
  useEffect(() => {
    const target = expanded ? tailH : 0;
    if (reduce) {
      tailHeight.value = target;
      chevron.value = expanded ? 1 : 0;
      return;
    }
    tailHeight.value = withTiming(target, { duration: 280, easing: Easing.out(Easing.cubic) });
    chevron.value = withTiming(expanded ? 1 : 0, { duration: 240, easing: Easing.out(Easing.cubic) });
  }, [expanded, tailH, reduce, tailHeight, chevron]);

  const tailStyle = useAnimatedStyle(() => ({
    height: tailHeight.value,
    opacity: Math.min(1, tailHeight.value / 24),
  }));
  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${chevron.value * 180}deg` }],
  }));

  // The scroll waits for the list to take up most of its height: asking a ScrollView to move
  // past content that has not grown yet would clamp the offset, leaving the new rows half in.
  const reveal = (y: number) => {
    if (revealTimer.current) clearTimeout(revealTimer.current);
    revealTimer.current = setTimeout(() => {
      revealTimer.current = null;
      onReveal?.(y);
    }, reduce ? 0 : 240);
  };
  useEffect(() => () => { if (revealTimer.current) clearTimeout(revealTimer.current); }, []);

  const renderRow = (s: FoodSource) => {
    const share = barShare(s.kcal);
    const listed = head.some((h) => h.name === s.name);
    return (
      <View
        key={s.name}
        style={styles.srcRow}
        accessible
        accessibilityLabel={`${s.name}, ${Math.round(s.kcal)} kilocalories, ${share} percent of calories, ${s.logs} ${s.logs === 1 ? "log" : "logs"} over ${s.days} ${s.days === 1 ? "day" : "days"}`}
      >
        <FoodImage name={s.name} size={34} />
        <View style={styles.srcBody}>
          <View style={styles.srcTop}>
            <Text numberOfLines={1} style={[styles.srcName, { color: c.text }]}>{s.name}</Text>
            <View style={styles.srcKcalGroup}>
              <CountUp value={Math.round(s.kcal)} progress={progress} style={[styles.srcKcal, { color: c.text }]} />
              <Text style={[styles.srcKcalUnit, { color: c.textSecondary }]}> kcal</Text>
            </View>
          </View>
          <View style={styles.srcBarRow}>
            <View style={[styles.srcTrack, { backgroundColor: c.tintTrack }]}>
              <SourceFill share={share} color={colorOf(s.name)} opacity={listed ? 1 : 0.5} progress={progress} />
            </View>
            <CountUp value={share} suffix="%" progress={progress} style={[styles.srcShare, { color: c.textSecondary }]} />
          </View>
        </View>
      </View>
    );
  };

  return (
    <Card variant="tint" tint={c.tintNeutral} radius={28} style={styles.block}>
      <View style={[styles.cardHead, styles.srcHead]} onLayout={(e) => setHeadW(Math.round(e.nativeEvent.layout.width))}>
        <View style={styles.titleWithIcon}>
          <AnalyzeIcon><UtensilsCrossed size={18} color={c.steps} /></AnalyzeIcon>
          <Text style={[styles.cardTitle, { color: c.text }]}>Top food sources</Text>
        </View>
        {logged && (
          <Pressable
            onPress={() => setInfo((v) => !v)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityState={{ expanded: info }}
            accessibilityLabel="About food sources"
            style={({ pressed }) => [styles.srcInfo, pressed && { opacity: 0.5 }]}
          >
            <Info size={16} color={c.textSecondary} strokeWidth={2.2} />
          </Pressable>
        )}
        {info && (
          <ChartTip
            // Anchored under the icon, at the header's right edge: place="below" keeps the chip
            // off the title while its tail still points at the tap.
            x={Math.max(headW - 10, 0)}
            y={20}
            containerWidth={headW}
            place="below"
            margin={2}
            slack={10}
            onDismiss={() => setInfo(false)}
          >
            <TipTitle>Food sources</TipTitle>
            <TipSub>{insight ?? `Each colour is one food’s share of the calories you logged ${period}.`}</TipSub>
            <TipMeta>{action ?? "Tap a colour in the bar to read one."}</TipMeta>
          </ChartTip>
        )}
      </View>
      {!logged && (
        <Text style={[styles.cardSub, { color: c.textTertiary }]}>
          {`Nothing logged ${period} yet. Log a few meals and this will show where your calories came from.`}
        </Text>
      )}

      {logged && (
        <>
          <View style={styles.srcTotalRow}>
            <View style={styles.srcTotalNum}>
              <CountUp value={Math.round(totalKcal)} progress={progress} style={[styles.srcTotal, { color: c.text }]} />
              <Text style={[styles.srcTotalUnit, { color: c.textSecondary }]}>{`kcal ${period}`}</Text>
            </View>
            <CountUp
              value={sources.length}
              suffix={sources.length === 1 ? " food" : " foods"}
              progress={progress}
              style={[styles.srcFoodCount, { color: c.textSecondary }]}
            />
          </View>
          <View style={{ marginTop: 12 }}>
            <SegmentBar
              parts={stack.map((s): SegmentPart => ({
                key: s.key,
                weight: s.kcal,
                color: s.color,
                opacity: seg ? (seg === s.key ? 1 : DIMMED) : s.key === "other" ? 0.5 : 1,
              }))}
              height={12}
              gap={4}
              minWidth={SOURCE_SEG_MIN}
              progress={progress}
              onPartLayout={reportSeg}
            />
            <Pressable
              // Grown past the 12px bar so each colour stays easy to hit.
              style={[StyleSheet.absoluteFill, { top: -8, bottom: -8 }]}
              accessibilityRole="button"
              accessibilityLabel={`Food source shares: ${stack.map((s) => `${s.label} ${shareOf(s.kcal, totalKcal)} percent`).join(", ")}. Tap a colour for its calories.`}
              onPress={(e) => {
                const p = pressPoint(e);
                if (p) pickSeg(p.x);
              }}
            />
            {picked && pickedFrame && (
              <ChartTip
                x={pickedFrame.x + pickedFrame.width / 2}
                y={-8}
                containerWidth={headW}
                headroom={170}
                margin={12}
                tint={picked.color}
                onDismiss={() => setSeg(null)}
              >
                <TipTitle>{`${picked.label} · ${Math.round(picked.kcal).toLocaleString()} kcal`}</TipTitle>
                <TipSub color={picked.color}>
                  {`${shareOf(picked.kcal, totalKcal)}% of your calories ${period}`}
                </TipSub>
              </ChartTip>
            )}
          </View>
          <View style={styles.srcRows}>{head.map(renderRow)}</View>
          {tail.length > 0 && (
            <Pressable
              onLayout={(e: LayoutChangeEvent) => {
                toggleY.current = e.nativeEvent.layout.y;
              }}
              onPress={() => {
                haptics.select();
                if (!expanded) reveal(toggleY.current);
                else if (revealTimer.current) {
                  clearTimeout(revealTimer.current);
                  revealTimer.current = null;
                }
                setExpanded((v) => !v);
              }}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={`Other foods, ${tail.length} in all, ${Math.round(tailKcal)} kilocalories, ${tailShare} percent of calories. ${expanded ? "Hide them" : "Show them"}`}
              style={({ pressed }) => [styles.srcRow, styles.srcToggle, pressed && { opacity: 0.6 }]}
            >
              <View style={[styles.srcOtherIcon, { backgroundColor: c.backgroundElement }]}>
                <MoreHorizontal size={18} color={c.textSecondary} strokeWidth={2.4} />
              </View>
              <View style={styles.srcBody}>
                <View style={styles.srcTop}>
                  <Text style={[styles.srcName, { color: c.text }]}>Other foods</Text>
                  <View style={styles.srcKcalGroup}>
                    <CountUp value={Math.round(tailKcal)} progress={progress} style={[styles.srcKcal, { color: c.text }]} />
                    <Text style={[styles.srcKcalUnit, { color: c.textSecondary }]}> kcal</Text>
                  </View>
                </View>
                <View style={styles.srcBarRow}>
                  <View style={[styles.srcTrack, { backgroundColor: c.tintTrack }]}>
                    <SourceFill share={tailShare} color={c.textTertiary} opacity={0.5} progress={progress} />
                  </View>
                  <CountUp value={tailShare} suffix="%" progress={progress} style={[styles.srcShare, { color: c.textSecondary }]} />
                  <Animated.View style={chevronStyle}>
                    <ChevronDown size={15} color={c.textTertiary} strokeWidth={2.2} />
                  </Animated.View>
                </View>
              </View>
            </Pressable>
          )}
          <Animated.View
            style={[styles.srcTailClip, tailStyle]}
            pointerEvents={expanded ? "auto" : "none"}
            accessibilityElementsHidden={!expanded}
            importantForAccessibility={expanded ? "auto" : "no-hide-descendants"}
          >
            <View
              style={styles.srcTail}
              onLayout={(e: LayoutChangeEvent) => {
                const next = Math.round(e.nativeEvent.layout.height);
                setTailH((prev) => (prev === next ? prev : next));
              }}
            >
              {tail.map(renderRow)}
            </View>
          </Animated.View>
        </>
      )}
    </Card>
  );
}

/* ── Screen ──────────────────────────────────────────────────────────────────────────────────── */

function AnalyzeScreen() {
  const { colors: c } = useAppTheme();
  const { history, weights, profile, today, mealsFor, waterEventsFor, waterFor } = useNutrition();
  // Logs cannot see the plan where they live (PlanProvider sits inside NutritionProvider), so the
  // two stores meet here, on the screen — the same meeting point Home runs its top numbers from.
  const { plan, ticks } = usePlan();
  const { sleepFor } = useSleep();
  const { getIdToken } = useAuth();
  const { walkFor, status: walkStatus, connect: connectWalk } = useSteps();
  const tooltips = useTooltipHost();
  const [range, setRange] = useState<(typeof RANGES)[number]>(lastRange);
  /** Rebuilds the active page's charts when the range changes, without remounting them. */
  const rangeClock = useSharedValue(1);
  const [page, setPage] = useState(0);
  const [sleepWeekOffset, setSleepWeekOffset] = useState(0);
  const [walkWeekOffset, setWalkWeekOffset] = useState(0);
  const [activityMonthIdx, setActivityMonthIdx] = useState(ACTIVITY_MONTH_OFFSETS.length - 1);
  const [pageW, setPageW] = useState(0);
  const activityPagerRef = useRef<Animated.ScrollView>(null);
  const energyDayScrollRef = useRef<ScrollView>(null);
  const [ringMode, setRingMode] = useState<"3d" | "2d">("3d");
  const [splitView, setSplitView] = useState<"target" | "yours">("yours");
  const [stackView, setStackView] = useState<"week" | "day">("week");
  // Sliding pill for the Week/Day toggle (measured per cell, like the Daily/Week/Month strip).
  const [stackSegItems, setStackSegItems] = useState<{ x: number; w: number }[]>([]);
  const stackSegX = useSharedValue(0);
  const stackSegW = useSharedValue(0);
  const stackSegPillStyle = useAnimatedStyle(() => ({
    width: stackSegW.value || undefined,
    transform: [{ translateX: stackSegX.value }],
  }));
  const setStackSegItem = (i: number, x: number, w: number) =>
    setStackSegItems((prev) => (prev[i]?.x === x && prev[i]?.w === w ? prev : [...prev.slice(0, i), { x, w }, ...prev.slice(i + 1)]));
  const [monthView, setMonthView] = useState<"day" | "week">(lastMonthView);
  // Keep the session's picks for the next visit; the defaults above only apply after a relaunch.
  useEffect(() => {
    lastRange = range;
  }, [range]);
  useEffect(() => {
    lastMonthView = monthView;
  }, [monthView]);
  /** The tapped petal in Energy's Daily view; null reads the day's total. */
  const [petalSel, setPetalSel] = useState<number | null>(null);
  const scrollY = useSharedValue(0);
  /** The sources card's offset in the Food page, so opening "Other foods" can scroll to it. */
  const sourceY = useRef(0);
  const pageRef = useRef(page);
  useEffect(() => { pageRef.current = page; }, [page]);
  // A tip belongs to the page it was opened on: landing on another page closes it.
  const activatePage = useCallback((i: number) => {
    tooltips?.announce();
    setPage(i);
  }, [tooltips]);
  // Leaving Analyze (another bottom tab) keeps the screen mounted, so close any open tip here.
  useFocusEffect(
    useCallback(() => () => {
      tooltips?.announce();
    }, [tooltips]),
  );
  // Home's streak chip glides to the Activity page, then scrolls to the card once measured.
  // A module-level flag (not URL params) avoids expo-router's state-update-before-mount warning.
  const pagerRef = useRef<PagerHandle>(null);
  const activityY = useRef(0);
  const pendingReveal = useRef(false);
  const revealActivity = useCallback(() => {
    pagerRef.current?.scrollPageTo(ACTIVITY_PAGE, Math.max(activityY.current - 12, 0));
  }, []);
  const triggerActivityReveal = useCallback(() => {
    pendingReveal.current = true;
    if (pageRef.current === ACTIVITY_PAGE) {
      setTimeout(() => {
        if (pendingReveal.current) { pendingReveal.current = false; revealActivity(); }
      }, 60);
    } else {
      pagerRef.current?.goTo(ACTIVITY_PAGE);
    }
  }, [revealActivity]);
  const handleGlideEnd = useCallback(() => {
    if (!pendingReveal.current) return;
    if (activityY.current <= 0) return;
    pendingReveal.current = false;
    setTimeout(revealActivity, 90);
  }, [revealActivity]);
  useEffect(() => {
    activityFocusState.reveal = triggerActivityReveal;
    if (activityFocusState.pending) {
      activityFocusState.pending = false;
      triggerActivityReveal();
    }
    return () => { activityFocusState.reveal = null; };
  }, [triggerActivityReveal]);
  // Week/Month keeps its hugging pill; only the motion matches the meals nav. The active label
  // stays readable (c.text) until the pill has measured, so it can never vanish into an empty rail.
  const [segItems, setSegItems] = useState<{ x: number; w: number }[]>([]);
  const segX = useSharedValue(0);
  const segW = useSharedValue(0);
  const segLift = useSharedValue(0);
  const segPillStyle = useAnimatedStyle(() => ({
    width: segW.value || undefined,
    transform: [{ translateX: segX.value }, { scaleX: 1 + segLift.value * 0.15 }, { scaleY: 1 + segLift.value * 0.29 }],
    shadowOpacity: segLift.value * 0.24,
  }));
  const reduce = useReduceMotion();
  // The hero's Day/Week switch: a pill riding two equal cells, filled with the card's own tint so
  // it lifts off the rail the way the Macro split toggle does.
  const monthPillX = useSharedValue(monthView === "week" ? MONTH_CELL : 0);
  useEffect(() => {
    const to = monthView === "week" ? MONTH_CELL : 0;
    monthPillX.value = reduce ? to : withTiming(to, { duration: 220, easing: Easing.out(Easing.cubic) });
  }, [monthView, reduce, monthPillX]);
  const monthPillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: monthPillX.value }] }));
  const modeAt = useSharedValue(ringMode === "3d" ? 1 : 0);
  const modePillStyle = useAnimatedStyle(() => ({
    left: `${modeAt.value * 50}%`,
    width: "50%",
  }));
  useEffect(() => {
    modeAt.value = reduce ? (ringMode === "3d" ? 1 : 0) : withTiming(ringMode === "3d" ? 1 : 0, { duration: 220, easing: Easing.out(Easing.cubic) });
  }, [ringMode, reduce, modeAt]);
  /** Where the Week/Day pill is heading, so the layout effect does not restart a glide a tap already started. */
  const stackPillAt = useRef<{ x: number; w: number } | null>(null);
  useEffect(() => {
    const item = stackSegItems[stackView === "week" ? 0 : 1];
    if (!item) return;
    const placed = stackPillAt.current;
    if (placed && placed.x === item.x && placed.w === item.w) return;
    stackPillAt.current = item;
    applySegPill(stackSegX, stackSegW, item.x, item.w, reduce, true);
  }, [stackView, stackSegItems, stackSegX, stackSegW, reduce]);
  const selectStackView = (view: "week" | "day") => {
    if (view === stackView) return;
    haptics.select();
    const item = stackSegItems[view === "week" ? 0 : 1];
    if (item) {
      stackPillAt.current = item;
      glideSegPill(stackSegX, stackSegW, item.x, item.w, reduce);
    }
    setStackView(view);
  };
  const setSegItem = (i: number, x: number, w: number) =>
    setSegItems((prev) => (prev[i]?.x === x && prev[i]?.w === w ? prev : [...prev.slice(0, i), { x, w }, ...prev.slice(i + 1)]));
  /** Current target of the pill, so the layout effect does not restart a glide started by a tap. */
  const segPillAt = useRef<{ x: number; w: number } | null>(null);
  /** Range currently shown by the pill. Later taps compare against it, not against the
   *  render that may still be committed. */
  const pillRange = useRef<(typeof RANGES)[number]>(range);
  useEffect(() => {
    const item = segItems[RANGES.indexOf(range)];
    if (!item) return;
    const placed = segPillAt.current;
    if (placed && placed.x === item.x && placed.w === item.w) return;
    // First measurement or a relayout (rotation, font scale) with the pill settled: place it.
    // A tap has already started its glide, so this path does not animate.
    segPillAt.current = item;
    applySegPill(segX, segW, item.x, item.w, reduce, true);
  }, [range, segItems, segX, segW, reduce]);
  /** Move the pill and commit the range in one press; the count restarts after the commit. */
  const selectRange = (r: (typeof RANGES)[number]) => {
    tooltips?.announce();
    if (r !== pillRange.current) {
      const target = segItems[RANGES.indexOf(r)];
      if (target) {
        segPillAt.current = target;
        applySegPill(segX, segW, target.x, target.w, reduce, false);
      }
      if (!reduce) liftSegPill(segLift);
      pillRange.current = r;
    }
    setRange(r);
  };
  /** Restart the count only once the new range's values have committed. */
  const rangeMounted = useRef(false);
  useLayoutEffect(() => {
    if (!rangeMounted.current) {
      rangeMounted.current = true;
      return;
    }
    restartClock(rangeClock, reduce, { duration: RANGE_COUNT_MS, easing: Easing.out(Easing.quad) });
  }, [range, rangeClock, reduce]);
  // A new page starts at its own top: the header must not stay collapsed from the last one.
  useEffect(() => {
    scrollY.value = 0;
  }, [page, scrollY]);

  /* The collapsing header: big title hands over to the small one as the page moves. */
  const headStyle = useAnimatedStyle(() => ({
    height: interpolate(scrollY.value, [0, 56], [58, 36], Extrapolation.CLAMP),
  }));
  const bigTitle = useAnimatedStyle(() => {
    const p = interpolate(scrollY.value, [0, 46], [1, 0], Extrapolation.CLAMP);
    return { opacity: p, transform: [{ scale: 0.9 + 0.1 * p }, { translateY: (1 - p) * -6 }] };
  });
  const smallTitle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [18, 52], [0, 1], Extrapolation.CLAMP),
  }));
  const heroParallax = useAnimatedStyle(() => ({ transform: [{ translateY: 0 }] }));

  /* ── Data ────────────────────────────────────────────────────────────────────────────────── */

  const days = useMemo(() => lastDays(range, today), [range, today]);
  // Start from the log window, then re-price any day with ticked plan meals via lib/day-metrics: a
  // tick writes no diary entry. Each block is memoized so tab and range changes stay cheap.
  const byDate = useMemo(() => {
    const map = new Map(history.map((h) => [h.date, h]));
    for (const [date, dayTicks] of Object.entries(ticks)) {
      if (dayTicks.meals.length === 0 && !dayTicks.mealItems?.length) continue;
      const priced = dayEaten({
        diary: mealsFor(date),
        planMeals: planDayOn(plan, date)?.meals ?? [],
        tickedIds: dayTicks.meals,
        tickedItemIds: dayTicks.mealItems,
      });
      if (priced.kcal > 0 || priced.protein > 0 || priced.carbs > 0 || priced.fat > 0) {
        map.set(date, { date, ...priced });
      }
    }
    return map;
  }, [history, ticks, mealsFor, plan]);
  const rows = useMemo(() => days.map((d) => byDate.get(d.key)), [days, byDate]);
  const loggedCount = useMemo(() => rows.filter((r) => r && r.kcal > 0).length, [rows]);
  const empty = loggedCount === 0;

  const avgKcal = useMemo(() => Math.round(avgOf(rows, (r) => r.kcal)), [rows]);
  const periodKcal = useMemo(() => rows.reduce((s, r) => s + (r?.kcal ?? 0), 0), [rows]);
  const avgCarbs = useMemo(() => avgOf(rows, (r) => r.carbs), [rows]);
  const avgProtein = useMemo(() => avgOf(rows, (r) => r.protein), [rows]);
  const avgFat = useMemo(() => avgOf(rows, (r) => r.fat), [rows]);
  const todayKcal = byDate.get(today)?.kcal ?? 0;

  // Last-seven-days aggregates for the Cowork report; numbers only, built on-device.
  const weeklySummary = useMemo(() => {
    const week = lastDays(7, today);
    const inputs = week.map((d, i) => {
      const row = byDate.get(d.key);
      const items = workoutItems(planDayOn(plan, d.key)?.workout, i);
      const progress = exerciseProgress(items, ticks[d.key]?.exercises ?? []);
      return {
        kcal: row?.kcal ?? 0,
        proteinG: row?.protein ?? 0,
        waterMl: waterFor(d.key),
        waterGoalMl: profile.waterGoalMl ?? null,
        sleepHours: sleepFor(d.key),
        workoutDone: progress.complete,
        workoutPlanned: progress.total > 0,
        logged: (row?.kcal ?? 0) > 0 || waterFor(d.key) > 0,
      };
    });
    const weekWeights = weights
      .filter((w) => week.some((d) => d.key === w.date))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((w) => w.kg);
    return buildWeeklySummary(inputs, weekWeights);
  }, [today, byDate, plan, ticks, waterFor, profile.waterGoalMl, sleepFor, weights]);
  const goal = Math.max(profile.targetCalories, 1);

  // Relates a day's kcal to the goal — icon, tone and wording for its tip.
  const heatGoalRel = useCallback((kcal: number): { icon: React.ReactNode; text: string; tone: string } => {
    const r = relToGoal(kcal, goal);
    return r.kind === "none"
      ? { icon: null, text: "No log", tone: c.textTertiary }
      : r.kind === "on"
        ? { icon: <CircleCheck size={12} color={c.green} />, text: "On target", tone: c.green }
        : r.kind === "over"
          ? { icon: <CircleArrowUp size={12} color={c.red} />, text: `${r.diff.toLocaleString()} over`, tone: c.red }
          : { icon: <CircleArrowDown size={12} color={c.amber} />, text: `${r.diff.toLocaleString()} under`, tone: c.amber };
  }, [goal, c]);

  // Meal cards: one row per slot, averaged over logged days in the period. Both ranges aggregate.
  // A tick already inside `mealsFor` is not counted twice.
  const tickItems = useCallback((date: string): BreakdownItem[] => {
    const items: BreakdownItem[] = [];
    const planMeals = planDayOn(plan, date)?.meals ?? [];
    for (const meal of unshadowedPlanMeals({
      diary: mealsFor(date),
      planMeals,
      tickedIds: ticks[date]?.meals ?? [],
    })) {
      const n = planMealNumbers(meal);
      if (n.kcal <= 0 && n.protein <= 0 && n.carbs <= 0 && n.fat <= 0) continue;
      items.push({
        id: meal.id,
        slot: meal.slot,
        title: meal.text,
        ...n,
        // The plan's own numbers read as stated; the estimator's carry the est. mark.
        estimated: ((meal.userKcal ?? meal.kcal) ?? 0) <= 0,
      });
    }
    // A plate crossed row by row carries only its crossed rows, each at its own estimate — the
    // same rule Home's day total follows, so this card and the energy charts agree.
    const dayTicks = ticks[date];
    if (dayTicks?.mealItems?.length) {
      for (const meal of planMeals) {
        if (dayTicks.meals.includes(meal.id)) continue;
        for (const row of mealItemStates(meal, dayTicks)) {
          if (!row.done) continue;
          const est = estimateMeal(row.text);
          if (!est) continue;
          items.push({
            id: row.id,
            slot: meal.slot,
            title: row.text,
            kcal: est.kcal,
            protein: est.protein,
            carbs: est.carbs,
            fat: est.fat,
            estimated: true,
          });
        }
      }
    }
    return items;
  }, [plan, mealsFor, ticks]);
  const periodItems = useMemo(
    () => days.map((d) => ({ date: d.key, items: [...toBreakdownItems(mealsFor(d.key)), ...tickItems(d.key)] })),
    [days, mealsFor, tickItems],
  );
  const { mealRows, sources } = useMemo(
    () => ({ mealRows: periodBreakdown(periodItems, goal), sources: foodSources(periodItems) }),
    [periodItems, goal],
  );
  const logSlot = (row: SlotBreakdown) => {
    haptics.select();
    // The empty card's + means "find food": open the search under the same meal tab.
    router.push({ pathname: "/food", params: { date: today, slot: row.slot, search: String(Date.now()) } });
  };

  // Recommended split comes from the user's own targets; actual from what they logged.
  const recCarbs = profile.targetCarbs;
  const recProtein = profile.targetProtein;
  const recFat = profile.targetFat;
  const recShare = useMemo(() => kcalShare(recProtein, recCarbs, recFat), [recCarbs, recProtein, recFat]);
  const actShare = useMemo(() => kcalShare(avgProtein, avgCarbs, avgFat), [avgCarbs, avgProtein, avgFat]);

  // A period of one day has nothing to compare against, so the delta only appears on Week/Month.
  const displayKcal = range === 30 ? (monthView === "week" ? avgKcal * 7 : avgKcal) : avgKcal;
  const displayUnit = range === 1 ? "kcal" : range === 7 ? "avg / day" : monthView === "week" ? "avg / week" : "avg / day";
  const ringNumSize = displayKcal >= 10000 ? 24 : displayKcal >= 1000 ? 30 : 38;
  const dayDelta = range > 1 && todayKcal > 0 && avgKcal > 0 ? Math.round(todayKcal - avgKcal) : 0;


  // Stacked macros: per day for a week, per week (daily average) for a month.
  const { buckets, stacked, stackedLabels } = useMemo(() => {
    const stackBucketSize = range === 30 ? (stackView === "day" ? 1 : 7) : 1;
    const nextBuckets = Array.from({ length: Math.ceil(days.length / stackBucketSize) }, (_, b) => days.slice(b * stackBucketSize, b * stackBucketSize + stackBucketSize));
    return {
      buckets: nextBuckets,
      stacked: nextBuckets.map((bucket) => {
        const r = bucket.map((d) => byDate.get(d.key));
        return [avgOf(r, (x) => x.protein * 4), avgOf(r, (x) => x.carbs * 4), avgOf(r, (x) => x.fat * 9)];
      }),
      stackedLabels: nextBuckets.map((bucket, i) => {
        if (range === 1) return "Today";
        if (range === 7) return bucket[0].letter;
        if (stackView === "day") return String(bucket[0].day);
        return `W${i + 1}`;
      }),
    };
  }, [days, byDate, range, stackView]);

  // Activity grid: one swipeable month at a time, cells coloured by how close the day's calories
  // came to goal. All six months build together because the strip renders every page.
  const activityMonths = useMemo(() => {
    return ACTIVITY_MONTH_OFFSETS.map((offset) => {
      const now = new Date();
      const target = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const year = target.getFullYear();
      const month = target.getMonth();
      const firstDay = new Date(year, month, 1);
      const lastDay = new Date(year, month + 1, 0);
      const numDays = lastDay.getDate();
      const startWeekday = (firstDay.getDay() + 6) % 7; // Monday = 0
      const label = target.toLocaleString("en-US", { month: "long", year: "numeric" });
      const cells: number[] = [];
      const cellLabels: (string | null)[] = [];
      const tips: React.ReactNode[] = [];
      for (let i = 0; i < startWeekday; i++) {
        cells.push(-1);
        cellLabels.push(null);
        tips.push(null as any);
      }
      for (let d = 1; d <= numDays; d++) {
        const date = new Date(year, month, d);
        const key = todayKey(date);
        const k = byDate.get(key)?.kcal ?? 0;
        const ratio = k / goal;
        const level = k <= 0 ? 0 : ratio >= 0.85 && ratio <= 1.1 ? 4 : ratio > 1.1 ? 2 : ratio >= 0.5 ? 3 : 1;
        cells.push(level);
        cellLabels.push(String(d));
        const rel = heatGoalRel(k);
        tips.push(
          <React.Fragment key={key}>
            <TipTitle>{k > 0 ? `${Math.round(k).toLocaleString()} kcal` : key > today ? "Not logged yet" : "No log"}</TipTitle>
            <TipSub icon={rel.icon}>
              {k > 0 ? (
                <>
                  <Text style={{ color: rel.tone }}>{rel.text}</Text>
                  <Text>{` · ${fmtDay(key)}`}</Text>
                </>
              ) : (
                fmtDay(key)
              )}
            </TipSub>
          </React.Fragment>
        );
      }
      while (cells.length % 7 !== 0) {
        cells.push(-1);
        cellLabels.push(null);
        tips.push(null as any);
      }
      const rows = cells.length / 7;
      const logged = cells.filter((l) => l > 0).length;
      let todayIdx: number | undefined;
      if (offset === 0) {
        const idx = startWeekday + now.getDate() - 1;
        if (idx >= 0 && idx < cells.length && cells[idx] >= 0) todayIdx = idx;
      }
      return { year, month, label, cols: 7, rows, levels: cells, cellLabels, tips, logged, todayIdx };
    });
  }, [byDate, goal, today, heatGoalRel]);
  const visibleActivityMonth = activityMonths[activityMonthIdx];

  // Log rhythm ring: always the last seven days, Monday innermost — meals at the hour they were
  // logged, water as floor tiles. Independent of the Week/Month toggle, like the sleep bars.
  const { ringDays, peakLabel } = useMemo(() => {
    const nextDays: LogRingDay[] = Array.from({ length: 7 }, () => ({ meals: [], water: [] }));
    for (const d of lastDays(7, today)) {
      nextDays[d.weekdayMon0] = {
        meals: toBreakdownItems(mealsFor(d.key)).map((m) => ({ slot: m.slot, title: m.title, kcal: m.kcal, at: m.loggedAt ?? 0 })),
        water: waterEventsFor(d.key).map((w) => ({ ml: w.ml, at: w.at })),
      };
    }
    // The header chip: which clock hour holds the most meal logs.
    const hours = Array.from({ length: 24 }, () => 0);
    for (const d of nextDays) for (const m of d.meals) if (m.at > 0) hours[new Date(m.at).getHours()]++;
    const total = hours.reduce((s, n) => s + n, 0);
    let peak = 0;
    hours.forEach((n, h) => {
      if (n > hours[peak]) peak = h;
    });
    return {
      ringDays: nextDays,
      peakLabel: total === 0 ? "–" : `${peak % 12 === 0 ? 12 : peak % 12} ${peak < 12 ? "AM" : "PM"}`,
    };
  }, [mealsFor, waterEventsFor, today]);

  // Sleep: seven nights ending `sleepWeekOffset` weeks ago, oldest first, with day numbers.
  const { nights, sleepTodayIndex, sleepMonthAvgHours, sleepMonthTotalHours } = useMemo(() => {
    const weekDays: Day[] = [];
    const endOffset = sleepWeekOffset * 7;
    const [ty, tm, td] = today.split("-").map(Number);
    const monday = new Date(ty, (tm ?? 1) - 1, td ?? 1, 12);
    // Monday-first week order: M T W T F S S, matching Plans.
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) - endOffset);
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      weekDays.push({ key: todayKey(d), letter: DAY_LETTERS[d.getDay()], name: WEEKDAYS[d.getDay()], day: d.getDate(), weekdayMon0: (d.getDay() + 6) % 7 });
    }
    const week: SleepNight[] = weekDays.map((n) => ({
      key: n.key,
      letter: n.letter,
      day: n.day,
      dayName: n.name,
      hours: sleepFor(n.key),
    }));
    const monthHours = lastDays(30, today).map((d) => sleepFor(d.key));
    const logged = monthHours.filter((h) => h != null && h > 0) as number[];
    return {
      nights: week,
      sleepTodayIndex: weekDays.findIndex((d) => d.key === today),
      sleepMonthAvgHours: logged.length ? logged.reduce((s, h) => s + h, 0) / logged.length : 0,
      sleepMonthTotalHours: logged.reduce((s, h) => s + h, 0),
    };
  }, [sleepFor, sleepWeekOffset, today]);

  const { walks, walkTodayIndex } = useMemo(() => {
    const weekDays: Day[] = [];
    const endOffset = walkWeekOffset * 7;
    const [ty, tm, td] = today.split("-").map(Number);
    const monday = new Date(ty, (tm ?? 1) - 1, td ?? 1, 12);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) - endOffset);
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      weekDays.push({ key: todayKey(d), letter: DAY_LETTERS[d.getDay()], name: WEEKDAYS[d.getDay()], day: d.getDate(), weekdayMon0: (d.getDay() + 6) % 7 });
    }
    const week: WalkCell[] = weekDays.map((n) => ({
      key: n.key,
      letter: n.letter,
      day: n.day,
      dayName: n.name,
      walk: walkFor(n.key),
    }));
    return { walks: week, walkTodayIndex: weekDays.findIndex((d) => d.key === today) };
  }, [walkFor, walkWeekOffset, today]);

  // Weight
  const heightCm = profile.heightCm;
  // Green when the change moves toward the target weight, red when away. With no
  // target set, keep the loss-is-good default.
  const targetKg = profile.targetWeightKg;
  const { trail, deltaText, deltaGood, weightTips } = useMemo(() => {
    const nextTrail = weights.slice(0, 14).reverse();
    const delta = nextTrail.length > 1 ? nextTrail[nextTrail.length - 1].kg - nextTrail[0].kg : 0;
    return {
      trail: nextTrail,
      deltaText: nextTrail.length > 1 && delta !== 0 ? `${delta < 0 ? "↓" : "↑"} ${Math.abs(Math.round(delta * 10) / 10)}` : "",
      deltaGood: targetKg !== undefined && weights[0] ? (targetKg - weights[0].kg) * delta > 0 : delta < 0,
      weightTips: nextTrail.map((w, i) => {
        const ch = i > 0 ? w.kg - nextTrail[i - 1].kg : 0;
        return (
          <React.Fragment key={`${w.date}-${i}`}>
            <TipTitle>{`${w.kg.toFixed(1)} kg`}</TipTitle>
            <TipSub>{`${fmtDay(w.date)}${i > 0 && Math.abs(ch) >= 0.05 ? ` · ${ch > 0 ? "↑" : "↓"} ${Math.abs(ch).toFixed(1)}` : ""}`}</TipSub>
          </React.Fragment>
        );
      }),
    };
  }, [weights, targetKg]);

  // Water: today against the goal, plus the week's bars.
  const waterGoal = profile.waterGoalMl ?? 2000;
  const { waterBarValues, waterBarLabels, waterBarTips, waterTracked, waterPeriodMl, waterPeriodGoal } = useMemo(() => {
    const barDays = range === 30 ? lastDays(30, today) : lastDays(7, today);
    const barValues = barDays.map((d) => waterFor(d.key));
    // The headline number follows the selected range: today, this week or this month.
    const periodDays = range === 1 ? 1 : range === 7 ? 7 : 30;
    return {
      waterBarValues: barValues,
      waterBarLabels: range === 30 ? barDays.map((d) => String(d.day)) : barDays.map((d) => d.letter),
      waterBarTips: barDays.map((d) => {
        const ml = waterFor(d.key);
        // Each bar is one day, so compare against the daily goal, not the week's total. Green
        // starts just past the goal; 85% of the goal already reads as on target.
        const ratio = waterGoal > 0 ? ml / waterGoal : 0;
        const kind = ml <= 0 ? "none" : ratio > 1 ? "over" : ratio >= 0.85 ? "on" : "under";
        const diff = Math.abs(Math.round(ml - waterGoal)).toLocaleString();
        const tone = kind === "on" || kind === "over" ? c.green : c.textSecondary;
        const icon =
          kind === "on" ? <CircleCheck size={12} color={c.green} /> : kind === "over" ? <CircleArrowUp size={12} color={c.green} /> : kind === "under" ? <CircleArrowDown size={12} color={c.textSecondary} /> : undefined;
        return (
          <React.Fragment key={d.key}>
            <TipTitle>{ml > 0 ? `${ml.toLocaleString()} ml` : d.key > today ? "Not logged yet" : "No water"}</TipTitle>
            <TipSub icon={ml > 0 ? icon : undefined}>
              {ml > 0 ? (
                <>
                  <Text style={{ color: tone }}>{kind === "on" ? "on target" : kind === "over" ? `${diff} ml over` : `${diff} ml left`}</Text>
                  <Text>{`, ${d.name}`}</Text>
                </>
              ) : (
                d.name
              )}
            </TipSub>
          </React.Fragment>
        );
      }),
      waterTracked: barValues.some((v) => v > 0),
      waterPeriodMl: lastDays(periodDays, today).reduce((s, d) => s + waterFor(d.key), 0),
      waterPeriodGoal: waterGoal * periodDays,
    };
  }, [range, waterFor, waterGoal, c, today]);
  // Direction the user works toward: decides whether under or over the goal reads green.
  const nowKg = weights[0]?.kg ?? profile.weightKg;
  const dir: "gain" | "lose" | "hold" =
    targetKg !== undefined && nowKg !== undefined && Math.abs(targetKg - nowKg) >= 0.5
      ? targetKg > nowKg
        ? "gain"
        : "lose"
      : profile.goal === "muscle"
        ? "gain"
        : profile.goal === "fatloss"
          ? "lose"
          : "hold";
  const goalRel = useCallback((kcal: number): { icon: React.ReactNode; text: string; tone: string } => {
    const r = relToGoal(kcal, goal);
    if (r.kind === "on") return { icon: <CircleCheck size={12} color={c.green} />, text: "on target", tone: c.green };
    if (r.kind === "none") return { icon: null, text: "", tone: c.textSecondary };
    const good = (r.kind === "under") === (dir === "lose");
    const tone = dir === "hold" ? c.textSecondary : good ? c.green : c.red;
    return {
      icon: r.kind === "over" ? <CircleArrowUp size={12} color={tone} /> : <CircleArrowDown size={12} color={tone} />,
      text: `${r.diff.toLocaleString()} ${r.kind}`,
      tone,
    };
  }, [goal, c, dir]);

  const calTips = useMemo(() => days.map((d) => {
    const k = byDate.get(d.key)?.kcal ?? 0;
    const rel = goalRel(k);
    return (
      <React.Fragment key={d.key}>
        <TipTitle>{k > 0 ? `${Math.round(k).toLocaleString()} kcal` : "No log"}</TipTitle>
        <TipSub icon={rel.icon}>
          {k > 0 ? (
            <>
              <Text style={{ color: rel.tone }}>{rel.text}</Text>
              <Text>{`, ${fmtDay(d.key)}`}</Text>
            </>
          ) : (
            fmtDay(d.key)
          )}
        </TipSub>
      </React.Fragment>
    );
  }), [days, byDate, goalRel]);

  // Daily view: today's calories as eight 3-hour blocks, placed by each meal's log time.
  const { blockKcal, blockTitles, blockTotal } = useMemo(() => {
    const kcal = Array.from({ length: 8 }, () => 0);
    const titles: string[][] = Array.from({ length: 8 }, () => []);
    if (range === 1) {
      for (const m of toBreakdownItems(mealsFor(today))) {
        if (m.kcal <= 0 || !m.loggedAt) continue;
        const b = Math.min(Math.floor(new Date(m.loggedAt).getHours() / 3), 7);
        kcal[b] += m.kcal;
        titles[b].push(m.title);
      }
    }
    return { blockKcal: kcal, blockTitles: titles, blockTotal: kcal.reduce((s, v) => s + v, 0) };
  }, [range, mealsFor, today]);

  // One tip per column segment (bottom → top), so a tap explains only that macro.
  const energyTips = useMemo(() => buckets.map((bucket, i) => {
    const vals = stacked[i];
    const tot = vals[0] + vals[1] + vals[2];
    const dayLabel = range === 1 ? "Today" : range === 7 ? fmtDay(bucket[0].key) : `Week ${i + 1}`;
    if (tot <= 0) {
      return [
        <React.Fragment key={`${bucket[0].key}-none`}>
          <TipTitle>No log</TipTitle>
          <TipSub>{dayLabel}</TipSub>
        </React.Fragment>,
      ];
    }
    return vals.map((v, k) => (
      <React.Fragment key={`${bucket[0].key}-${k}`}>
        <TipTitle>{`${Math.round(v).toLocaleString()} kcal`}</TipTitle>
        <TipSub color={[c.macroProtein, c.macroCarbs, c.macroFat][k]}>{`${["Protein", "Carbs", "Fat"][k]} · ${dayLabel}`}</TipSub>
      </React.Fragment>
    ));
  }), [buckets, stacked, range, c]);
  // Flattened for StackedBars, which wants per-column arrays.
  const energyTipCols = energyTips;

  const periodDays = range === 1 ? 1 : range === 7 ? 7 : 30;
  const periodGoal = goal * periodDays;
  const periodLo = Math.round(periodGoal * 0.85);
  const periodStatus = periodKcal > periodGoal ? "over" : periodKcal >= periodLo ? "on" : "left";

  /* ── Pages ───────────────────────────────────────────────────────────────────────────────── */

  const energyPage = (replay: number, active: boolean) => (
    <>
      {/* Hero: the macro ring, lagging the scroll a touch. */}
      <Card variant="tint" tint={c.tintNeutral} radius={36} style={styles.block}>
        <View style={styles.cardHead}>
          <View style={styles.titleWithIcon}>
            <AnalyzeIcon><Zap size={18} color={c.macroFatInk} /></AnalyzeIcon>
            <Text style={[styles.cardTitle, { color: c.text }]}>{range === 1 ? "Today" : range === 7 ? "This week" : "This month"}</Text>
          </View>
          {range === 30 && (
            <View style={[styles.monthSwitch, { backgroundColor: analyzeTracks[c.mode].card }]}>
              <Animated.View
                pointerEvents="none"
                style={[styles.monthPill, { backgroundColor: analyzeTracks[c.mode].cardPill, boxShadow: c.pillShadow }, monthPillStyle]}
              >
                {c.glass ? <GlassFace radius={12} /> : null}
              </Animated.View>
              <Pressable
                onPress={() => { haptics.select(); setMonthView("day"); }}
                accessibilityRole="button"
                accessibilityState={{ selected: monthView === "day" }}
                style={styles.monthCell}
              >
                <Text style={[styles.modeText, { color: monthView === "day" ? c.text : c.textSecondary }]}>Day</Text>
              </Pressable>
              <Pressable
                onPress={() => { haptics.select(); setMonthView("week"); }}
                accessibilityRole="button"
                accessibilityState={{ selected: monthView === "week" }}
                style={styles.monthCell}
              >
                <Text style={[styles.modeText, { color: monthView === "week" ? c.text : c.textSecondary }]}>Week</Text>
              </Pressable>
            </View>
          )}
        </View>
        <View style={styles.center}>
          <Animated.View style={heroParallax}>
            <MacroRing
              key={`ring-${replay}-${monthView}`}
              size={218}
              carbs={avgCarbs}
              protein={avgProtein}
              fat={avgFat}
              goalProgress={avgKcal / goal}
              goalColor={avgKcal > goal ? c.red : c.green}
              track={c.tintTrack}
            >
              <RangeCount key={`num-${replay}-${monthView}`} value={displayKcal} style={[styles.ringNum, { color: c.text, fontSize: ringNumSize }]} />
              <Text style={[styles.ringUnit, { color: c.textSecondary }]}>{displayUnit}</Text>
            </MacroRing>
          </Animated.View>
        </View>
        <View style={styles.legend}>
          {[
            { n: "Protein", col: c.macroProtein, g: avgProtein },
            { n: "Carbs", col: c.macroCarbs, g: avgCarbs },
            { n: "Fat", col: c.macroFat, g: avgFat },
          ].map((l) => (
            <View key={l.n} style={styles.legendItem}>
              <View style={[styles.swatch, { backgroundColor: l.col }]}><MetricSheen /></View>
              <Text style={[styles.legendText, { color: c.textSecondary }]}>{l.n}</Text>
              {empty ? (
                <Text style={{ color: c.text, fontWeight: "700" }}>–</Text>
              ) : (
                <RangeCount value={l.g} suffix="g" style={{ color: c.text, fontWeight: "700" }} />
              )}
            </View>
          ))}
        </View>
      </Card>

      {/* Today against the goal */}
      <Reveal scrollY={scrollY}>
        <Card variant="plain" radius={20} style={styles.block}>
          <View style={styles.cardHead}>
            <View style={styles.titleWithIcon}>
              <AnalyzeIcon><Flame size={18} color={c.amber} /></AnalyzeIcon>
              <Text style={[styles.cardTitle, { color: c.text }]}>{range === 1 ? "Today" : range === 7 ? "This week" : "This month"}</Text>
            </View>
            {/* The only place status text lives: over, still to eat, or on target. */}
            <Chip
              icon={
                periodStatus === "over" ? (
                  <TrendingUp size={13} color={c.red} />
                ) : periodStatus === "left" ? (
                  <Clock size={13} color={c.textSecondary} />
                ) : (
                  <CircleCheck size={13} color={c.green} />
                )
              }
              label={periodStatus === "over" ? "over" : periodStatus === "left" ? "left" : "status"}
              value={
                periodStatus === "over"
                  ? Math.round(periodKcal - periodGoal).toLocaleString()
                  : periodStatus === "left"
                    ? Math.round(periodGoal - periodKcal).toLocaleString()
                    : "On target"
              }
            />
          </View>
          <View style={styles.numRow}>
            <RangeCount key={`today-${replay}`} value={periodKcal} style={[styles.periodNum, { color: c.text }]} />
            <Text style={[styles.numUnit, { color: c.textSecondary }]}> kcal</Text>
            {range === 1 && dayDelta !== 0 && !empty ? (
              <Text style={[styles.numDelta, { color: dayDelta > 0 ? c.red : c.green }]}>
                {`${dayDelta > 0 ? "+" : "−"}${Math.abs(dayDelta).toLocaleString()} vs avg`}
              </Text>
            ) : null}
          </View>
          <RangeBar
            key={`range-${replay}`}
            value={periodKcal}
            max={Math.max(Math.round(periodGoal * 1.35), Math.round(periodKcal * 1.1), 1)}
            goal={periodGoal}
            rangeFrom={periodLo}
            originLabel="0"
            goalLabel={periodGoal.toLocaleString()}
          />
        </Card>
      </Reveal>

      {/* The shape of the day, or of the period */}
      <Reveal scrollY={scrollY}>
        <Card variant="plain" radius={28} style={styles.block}>
          <View style={styles.cardHead}>
            <View style={styles.titleWithIcon}>
              <AnalyzeIcon><ChartColumn size={18} color={c.red} /></AnalyzeIcon>
              <Text style={[styles.cardTitle, { color: c.text }]}>{range === 1 ? "Calories by time of day" : "Calories by day"}</Text>
            </View>
            <Chip icon={<Target size={13} color={c.ring} />} label="goal" value={profile.targetCalories.toLocaleString()} />
          </View>
          {range === 1 ? (
            <View style={styles.center}>
              <PetalChart
                values={blockKcal}
                ticks={TIME_BLOCKS}
                goal={goal}
                size={276}
                active={active}
                selected={petalSel}
                onSelect={setPetalSel}
              />
            </View>
          ) : (
            <BarChart
              key={`bars-${replay}`}
              values={rows.map((r) => r?.kcal ?? 0)}
              labels={days.map((d) => (range === 7 ? d.letter : String(d.day)))}
              activeIndex={days.length - 1}
              limit={goal}
              tips={calTips}
            />
          )}
          {range === 1 ? (
            <>
              <Text style={[styles.foot, { color: c.textSecondary }]} numberOfLines={1}>
                {blockTotal > 0
                  ? petalSel !== null
                    ? `${Math.round(blockKcal[petalSel]).toLocaleString()} kcal, ${TIME_RANGES[petalSel]}`
                    : `${Math.round(blockTotal).toLocaleString()} kcal today`
                  : "Log a meal and this fills in."}
              </Text>
              {petalSel !== null && blockTotal > 0 && (
                <Text style={[styles.footNames, { color: c.textTertiary }]} numberOfLines={2}>
                  {blockTitles[petalSel].length > 0
                    ? `${blockTitles[petalSel].slice(0, 2).join(", ")}${blockTitles[petalSel].length > 2 ? ` +${blockTitles[petalSel].length - 2}` : ""}`
                    : "Nothing landed in this block."}
                </Text>
              )}
            </>
          ) : empty ? (
            <Text style={[styles.foot, { color: c.textTertiary }]} numberOfLines={1}>
              Log a meal and this fills in.
            </Text>
          ) : null}
        </Card>
      </Reveal>

      {range === 7 ? (
        <Reveal scrollY={scrollY}>
          <WeeklyReportCard summary={weeklySummary} getToken={getIdToken} />
        </Reveal>
      ) : null}
    </>
  );

  const foodPage = (replay: number) => (
    <FoodMotion>
    {(progress) => (
    <>
      <MealCard rows={mealRows} onLog={logSlot} replay={replay} progress={progress} />
      <Reveal scrollY={scrollY}>
        <MacroSplit
          view={splitView}
          onView={setSplitView}
          rec={[recProtein, recCarbs, recFat]}
          act={[avgProtein, avgCarbs, avgFat]}
          recShare={recShare}
          actShare={actShare}
          empty={empty}
        />
      </Reveal>
      <Reveal scrollY={scrollY} onY={(y) => { sourceY.current = y; }}>
        <SourceCard
          sources={sources.all}
          totalKcal={sources.totalKcal}
          totalProtein={sources.totalProtein}
          period={range === 1 ? "today" : range === 7 ? "this week" : "this month"}
          progress={progress}
          onReveal={(toggleY) => pagerRef.current?.scrollPageTo(1, Math.max(sourceY.current + toggleY - 24, 0), true)}
        />
      </Reveal>
      <Reveal scrollY={scrollY}>
        <Card variant="tint" tint={c.tintSun} radius={24} style={styles.block}>
          <View style={styles.cardHead}>
            <View style={styles.titleWithIcon}>
              <AnalyzeIcon><Zap size={18} color={c.macroFatInk} /></AnalyzeIcon>
              <Text style={[styles.cardTitle, { color: c.text }]}>Where the energy comes from</Text>
            </View>
            {range === 30 && (
              <View style={[styles.modeRow, { backgroundColor: analyzeTracks[c.mode].card, marginBottom: 8, position: "relative", overflow: "hidden" }]}>
                <Animated.View pointerEvents="none" style={[styles.modeSegPill, { backgroundColor: analyzeTracks[c.mode].cardPill, boxShadow: c.pillShadow }, stackSegPillStyle]}>
                  {c.glass ? <GlassFace radius={10} /> : null}
                </Animated.View>
                <Pressable
                  onLayout={(e) => {
                    const { x, width } = e.nativeEvent.layout;
                    setStackSegItem(0, x, width);
                  }}
                  onPress={() => selectStackView("week")}
                  accessibilityRole="button"
                  accessibilityState={{ selected: stackView === "week" }}
                  style={styles.modeSeg}
                >
                  <Text style={[styles.modeText, { color: stackView === "week" ? c.text : c.textSecondary }]}>Week</Text>
                </Pressable>
                <Pressable
                  onLayout={(e) => {
                    const { x, width } = e.nativeEvent.layout;
                    setStackSegItem(1, x, width);
                  }}
                  onPress={() => selectStackView("day")}
                  accessibilityRole="button"
                  accessibilityState={{ selected: stackView === "day" }}
                  style={styles.modeSeg}
                >
                  <Text style={[styles.modeText, { color: stackView === "day" ? c.text : c.textSecondary }]}>Day</Text>
                </Pressable>
              </View>
            )}
          </View>
          <Text style={[styles.cardSub, { color: c.textSecondary, marginBottom: 12 }]}>
            kcal from protein, carbs and fat,{" "}
            {range === 1
              ? "today"
              : range === 7
                ? "per day"
                : stackView === "day"
                  ? "per day"
                  : "average day each week"}
          </Text>
          {/* Daily mode: one centred column, scaled to its own total: using the goal as the
              ceiling would leave a low day as a sliver under a floating total. */}
          {range === 30 && stackView === "day" ? (
            <ScrollView ref={energyDayScrollRef} horizontal showsHorizontalScrollIndicator nestedScrollEnabled decelerationRate="fast" contentContainerStyle={{ paddingHorizontal: 4 }} onLayout={() => energyDayScrollRef.current?.scrollToEnd({ animated: false })}>
              <View style={{ width: stacked.length * 32 + (stacked.length - 1) * 8 }}>
                <StackedBars
                  key={`stack-${stackView}-${replay}`}
                  columns={stacked}
                  labels={stackedLabels}
                  colors={[c.macroProtein, c.macroCarbs, c.macroFat]}
                  height={180}
                  max={undefined}
                  maxColumnWidth={32}
                  gap={8}
                  formatTotal={(n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`)}
                  tips={energyTipCols}
                />
              </View>
            </ScrollView>
          ) : (
            <StackedBars
              key={`stack-${stackView}-${replay}`}
              columns={stacked}
              labels={stackedLabels}
              colors={[c.macroProtein, c.macroCarbs, c.macroFat]}
              height={180}
              maxColumnWidth={range === 1 ? 44 : undefined}
              formatTotal={(n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`)}
              tips={energyTipCols}
            />
          )}
        </Card>
      </Reveal>
    </>
    )}
    </FoodMotion>
  );

  const bodyPage = (replay: number) => (
    <>
      <View style={styles.block}>
        <SleepCard key={`sleep-${replay}-${sleepWeekOffset}`} nights={nights} range={range} initialIndex={sleepTodayIndex} goalHours={normalizeSleepGoal(profile.sleepGoalHours)} monthAvgHours={sleepMonthAvgHours} monthTotalHours={sleepMonthTotalHours} weekOffset={sleepWeekOffset} maxWeekOffset={8} onPrevWeek={() => setSleepWeekOffset((o) => Math.min(o + 1, 8))} onNextWeek={() => setSleepWeekOffset((o) => Math.max(o - 1, 0))} />
      </View>
      <View style={styles.block}>
        <WalkCard
          key={`walk-${replay}-${walkWeekOffset}`}
          status={walkStatus}
          onConnect={() => { void connectWalk(); }}
          days={walks}
          range={range}
          initialIndex={walkTodayIndex}
          goal={normalizeStepsGoal(profile.stepsGoal)}
          weekOffset={walkWeekOffset}
          maxWeekOffset={8}
          onPrevWeek={() => setWalkWeekOffset((o) => Math.min(o + 1, 8))}
          onNextWeek={() => setWalkWeekOffset((o) => Math.max(o - 1, 0))}
        />
      </View>
      <Reveal scrollY={scrollY}>
        <Card variant="tint" tint={c.tintPeach} radius={28} style={styles.block}>
          <View style={styles.cardHead}>
            <View style={styles.titleWithIcon}>
              <AnalyzeIcon><WeightIcon size={18} color={c.red} /></AnalyzeIcon>
              <Text style={[styles.cardTitle, { color: c.text }]}>Weight</Text>
            </View>
            {heightCm ? <Chip icon={<Ruler size={13} color={c.textSecondary} />} label="height" value={`${heightCm} cm`} /> : null}
          </View>
          <View style={styles.numRow}>
            {weights[0] ? (
              <CountUp key={`kg-${replay}`} value={weights[0].kg} decimals={1} style={[styles.bigNum, { color: c.text }]} />
            ) : (
              <Text style={[styles.bigNum, { color: c.textTertiary }]}>–</Text>
            )}
            <Text style={[styles.numUnit, { color: c.textSecondary }]}> kg</Text>
            {deltaText ? <Text style={[styles.numDelta, { color: deltaGood ? c.green : c.red }]}>{deltaText}</Text> : null}
          </View>
          <Sparkline
            key={`weight-${replay}`}
            values={trail.map((w) => w.kg)}
            color={c.red}
            track={c.tintTrack}
            height={100}
            emptyHint="Weigh in a few times to see a trend"
            hintColor={c.textTertiary}
            tips={weightTips}
          />
        </Card>
      </Reveal>
    </>
  );

  // Order is deliberate: water, then logging times, then the month's shape.
  const habitsPage = (replay: number) => (
    <>
      {waterTracked && (
        <Reveal scrollY={scrollY}>
          <Card variant="tint" tint={c.tintNeutral} radius={30} style={styles.block}>
            <View style={styles.cardHead}>
              <View style={styles.titleWithIcon}>
                <AnalyzeIcon><WaterIcon size={18} color={c.water} /></AnalyzeIcon>
                <Text style={[styles.cardTitle, { color: c.text }]}>Water</Text>
              </View>
              <Chip icon={<Target size={13} color={c.textSecondary} />} label="goal" value={`${(waterPeriodGoal / 1000).toFixed(1)} L`} />
            </View>
            <View style={styles.waterRow}>
              <View style={{ flexDirection: "row", alignItems: "baseline" }}>
                <RangeCount key={`water-${replay}`} value={waterPeriodMl} style={[styles.bigNum, { color: c.text }]} />
                <Text style={[styles.numUnit, { color: c.textSecondary }]}> ml</Text>
              </View>
              <ProgressRing
                key={`waterring-${replay}`}
                size={54}
                stroke={7}
                progress={waterPeriodGoal > 0 ? Math.min(waterPeriodMl / waterPeriodGoal, 1) : 0}
                color={c.water}
                track={c.tintTrack}
                glass
              />
            </View>
            <View style={{ marginTop: 16 }}>
              <BarChart
                key={`waterbars-${replay}`}
                values={waterBarValues}
                labels={waterBarLabels}
                activeIndex={waterBarValues.length - 1}
                limit={waterGoal}
                mode="water"
                tips={waterBarTips}
              />
            </View>
          </Card>
        </Reveal>
      )}

      {/* Log rhythm: when meals and water were logged, on a 24-hour clock */}
      <Reveal scrollY={scrollY}>
        <Card variant="plain" radius={30} style={styles.block}>
          <View style={styles.cardHead}>
            <View style={styles.titleWithIcon}>
              <AnalyzeIcon><LogRhythmIcon /></AnalyzeIcon>
              <Text style={[styles.cardTitle, { color: c.text }]}>Log rhythm</Text>
            </View>
            <Chip icon={<Clock size={13} color={c.textSecondary} />} label="busiest" value={peakLabel} />
          </View>
          <View style={[styles.modeTrack, { backgroundColor: analyzeTracks[c.mode].card, marginBottom: 0 }]}>
            <View pointerEvents="none" style={styles.modeRail}>
              <Animated.View style={[styles.modePill, { backgroundColor: analyzeTracks[c.mode].cardPill, boxShadow: c.pillShadow }, modePillStyle]}>
              {c.glass ? <GlassFace radius={9} /> : null}
            </Animated.View>
            </View>
            <Pressable
              onPress={() => { if (ringMode !== "2d") { haptics.select(); setRingMode("2d"); } }}
              accessibilityRole="button"
              accessibilityState={{ selected: ringMode === "2d" }}
              accessibilityLabel="Flat map view"
              style={styles.modeBtn}
            >
              <LayoutGrid size={13} color={ringMode === "2d" ? c.text : c.textSecondary} />
            </Pressable>
            <Pressable
              onPress={() => { if (ringMode !== "3d") { haptics.select(); setRingMode("3d"); } }}
              accessibilityRole="button"
              accessibilityState={{ selected: ringMode === "3d" }}
              accessibilityLabel="3D ring view"
              style={styles.modeBtn}
            >
              <Box size={13} color={ringMode === "3d" ? c.text : c.textSecondary} />
            </Pressable>
          </View>
          <LogRing key={`rhythm-${replay}`} days={ringDays} mode={ringMode} />
          <Text style={[styles.foot, { color: c.textTertiary, textAlign: "center" }]}>
            Each ring is a day, Monday innermost to Sunday.
          </Text>
        </Card>
      </Reveal>

      {/* The month's shape: swipe through months; each day is marked with its number. */}
      <View
        onLayout={(e) => {
          activityY.current = Math.round(e.nativeEvent.layout.y);
          if (pendingReveal.current) {
            pendingReveal.current = false;
            setTimeout(revealActivity, 90);
          }
        }}
      >
        <Reveal scrollY={scrollY}>
          <Card variant="plain" radius={28} style={styles.block}>
            <View style={styles.cardHead}>
              <View style={styles.titleWithIcon}>
                <AnalyzeIcon><Activity size={18} color={c.lime} /></AnalyzeIcon>
                <Text style={[styles.cardTitle, { color: c.text }]}>Activity</Text>
              </View>
              <Chip icon={<CalendarCheck size={13} color={c.textSecondary} />} label="logged" value={`${visibleActivityMonth.logged} days`} />
            </View>
            <Text style={[styles.monthLabel, { color: c.textSecondary }]}>{visibleActivityMonth.label}</Text>
            <View style={styles.weekdayRow}>
              {["M", "T", "W", "T", "F", "S", "S"].map((l, i) => (
                <Text key={i} style={[styles.weekdayLetter, { color: c.textTertiary, width: 30, textAlign: "center" }]}>{l}</Text>
              ))}
            </View>
            <Animated.ScrollView
              ref={activityPagerRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => {
                const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(pageW, 1));
                setActivityMonthIdx(Math.max(0, Math.min(ACTIVITY_MONTH_OFFSETS.length - 1, idx)));
              }}
              onLayout={(e) => {
                const w = Math.floor(e.nativeEvent.layout.width);
                setPageW(w);
                if (w > 0) {
                  activityPagerRef.current?.scrollTo({ x: (ACTIVITY_MONTH_OFFSETS.length - 1) * w, animated: false });
                }
              }}
            >
              {ACTIVITY_MONTH_OFFSETS.map((off, mi) => {
                const m = activityMonths[mi];
                return (
                  <View key={off} style={{ width: pageW || 1, alignItems: "center" }}>
                    <HeatGrid
                      levels={m.levels}
                      cols={m.cols}
                      rows={m.rows}
                      size={30}
                      gap={4}
                      activeIndex={m.todayIdx}
                      headroom={8}
                      cellLabels={m.cellLabels}
                      tips={m.tips}
                    />
                  </View>
                );
              })}
            </Animated.ScrollView>
            <Text style={[styles.foot, { color: c.textTertiary }]}>Darker squares are closer to your calorie goal. Tap one for detail. Swipe for other months.</Text>
          </Card>
        </Reveal>
      </View>
    </>
  );

  return (
    <Screen scroll={false} group={tooltips} wash={[c.heroFrom, c.heroTo] as const} washOverlay={c.glass ? <TopGlow /> : undefined}>
      {/* Collapsing header: the big title hands over to the small one as a page scrolls. */}
      <Animated.View style={[styles.headWrap, headStyle]}>
        <AnimatedText style={[styles.titleBig, { color: c.text }, bigTitle]}>Analyze</AnimatedText>
        <AnimatedText style={[styles.titleSmall, { color: c.text }, smallTitle]}>Analyze</AnimatedText>
        <View style={[styles.seg, { backgroundColor: analyzeTracks[c.mode].range }]}>
          <Animated.View pointerEvents="none" style={[styles.segPill, { backgroundColor: analyzeTracks[c.mode].rangePill }, segPillStyle]}>
            {c.glass ? <GlassFace kind="ink" radius={15} /> : null}
          </Animated.View>
          {RANGES.map((r, i) => (
            <Pressable
              key={r}
              onLayout={(e: LayoutChangeEvent) => {
                const { x, width } = e.nativeEvent.layout;
                setSegItem(i, x, width);
              }}
              onPress={() => {
                haptics.select();
                selectRange(r);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: range === r }}
              style={styles.segItem}
            >
              <RangeLabel label={RANGE_LABELS[r]} item={segItems[i]} segX={segX} segW={segW} />
            </Pressable>
          ))}
        </View>
      </Animated.View>

      <SegmentedPager
        ref={pagerRef}
        tabs={PAGES}
        active={page}
        onActive={activatePage}
        scrollY={scrollY}
        bottomPad={TAB_BAR_CLEARANCE}
        onDragStart={() => tooltips?.announce()}
        onGlideEnd={handleGlideEnd}
        icons={[AnimatedZapIcon, AnimatedUtensilsIcon, AnimatedHeartPulseIcon, AnimatedCalendarHeartIcon]}
        renderPage={(i, active, replay) => {
          // The active page reads the range clock; the rest keep their finished charts behind the pager.
          const pageBody = i === 0 ? energyPage(replay, active) : i === 1 ? foodPage(replay) : i === 2 ? bodyPage(replay) : habitsPage(replay);
          return <RangeClockCtx.Provider value={active ? rangeClock : null}>{pageBody}</RangeClockCtx.Provider>;
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  headWrap: { justifyContent: "center", overflow: "hidden" },
  titleBig: { ...TYPE.pageTitle, position: "absolute", left: 0, right: 0 },
  titleSmall: { position: "absolute", left: 0, right: 0, fontSize: 20, fontWeight: "600", letterSpacing: -0.2 },
  seg: { flexDirection: "row", borderRadius: 18, padding: 3, alignSelf: "flex-end" },
  segPill: { position: "absolute", top: 3, bottom: 3, left: 0, borderRadius: 15, shadowColor: "#000", shadowRadius: 5, shadowOffset: { width: 0, height: 3 } },
  segItem: { paddingHorizontal: 12, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", zIndex: 1 },
  segText: { ...TYPE.tabLabel, fontSize: 13 },
  // MacroSplit's Target/Yours: a dark pill on a soft rail, riding fixed-width cells.
  toggle: { flexDirection: "row", borderRadius: 18, padding: 3, alignSelf: "flex-end" },
  togglePill: { position: "absolute", top: 3, bottom: 3, left: 3, width: TOGGLE_CELL, borderRadius: 15 },
  toggleCell: { width: TOGGLE_CELL, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", zIndex: 1 },
  toggleText: { ...TYPE.meta },
  block: { marginBottom: 16 },
  cardTitle: { ...TYPE.sectionTitle, flexShrink: 1 },
  cardSub: { ...TYPE.meta },
  srcRows: { gap: 14, marginTop: 18 },
  srcRow: { flexDirection: "row", gap: 12, alignItems: "center" },
  srcBody: { flex: 1, gap: 6 },
  srcTop: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  srcName: { flex: 1, fontSize: 14, fontWeight: "700", letterSpacing: -0.1 },
  srcKcal: { fontSize: 14.5, fontWeight: "700", fontVariant: ["tabular-nums"] },
  srcKcalGroup: { flexDirection: "row", alignItems: "baseline" },
  srcKcalUnit: { fontSize: 14.5, fontWeight: "600", fontVariant: ["tabular-nums"] },
  srcBarRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  srcTrack: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden" },
  srcFill: { overflow: "hidden", height: "100%", borderRadius: 3 },
  srcShare: { width: 34, textAlign: "right", fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] },
  srcTotalRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12 },
  srcTotalNum: { flexDirection: "row", alignItems: "baseline", gap: 7 },
  srcTotal: { ...statNumber(34) },
  srcTotalUnit: { fontSize: 13.5, fontWeight: "500" },
  srcFoodCount: { fontSize: 11, fontWeight: "700", marginBottom: 5 },
  srcInfo: { padding: 2 },
  srcOtherIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  srcToggle: { marginTop: 14 },
  srcTailClip: { overflow: "hidden" },
  srcTail: { gap: 14, paddingTop: 14 },
  headCap: { fontSize: 11.5, fontWeight: "700" },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  // The info tip hangs out of the header; lift the header's layer so the card's rows below
  // (the total, the share bar) cannot paint over it on Android.
  srcHead: { zIndex: 2 },
  titleWithIcon: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  center: { alignItems: "center", marginTop: 16 },
  monthLabel: { fontSize: 13, fontWeight: "700", textAlign: "center", marginBottom: 8, marginTop: 4 },
  weekdayRow: { flexDirection: "row", gap: 4, marginBottom: 6, alignSelf: "center" },
  weekdayLetter: { fontSize: 10.5, fontWeight: "600" },
  ringNum: { ...statNumber(38) },
  ringUnit: { fontSize: 12, fontWeight: "500", marginTop: 2 },
  legend: { flexDirection: "row", justifyContent: "center", gap: 18, marginTop: 18 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendText: { ...TYPE.label },
  swatch: { overflow: "hidden", width: 10, height: 10, borderRadius: 5 },
  foot: { fontSize: 12.5, fontWeight: "500", marginTop: 12 },
  footNames: { fontSize: 12.5, fontWeight: "500", marginTop: 3 },
  modeRow: { flexDirection: "row", alignSelf: "flex-end", gap: 4, padding: 3, borderRadius: 14 },
  /** The hero's month switch: a track with a card-tinted pill riding two equal cells. */
  monthSwitch: { flexDirection: "row", alignSelf: "flex-end", padding: 3, borderRadius: 15 },
  monthPill: { position: "absolute", top: 3, bottom: 3, left: 3, width: MONTH_CELL, borderRadius: 12 },
  monthCell: { width: MONTH_CELL, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", zIndex: 1 },
  modeTrack: { flexDirection: "row", alignSelf: "flex-end", borderRadius: 12, borderWidth: 1, borderColor: "transparent", padding: 2, marginBottom: 8, overflow: "hidden", position: "relative" },
  modeRail: { position: "absolute", left: 2, right: 2, top: 2, bottom: 2 },
  modePill: { position: "absolute", top: 0, bottom: 0, left: 0, borderRadius: 9, width: "50%" },
  modeSeg: { paddingHorizontal: 7, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  modeSegPill: { position: "absolute", top: 3, bottom: 3, left: 0, borderRadius: 10 },
  modeBtn: { width: 28, height: 24, borderRadius: 9, alignItems: "center", justifyContent: "center", zIndex: 1 },
  modeText: { fontSize: 10.5, fontWeight: "700" },
  bigNum: { ...statNumber(34) },
  periodNum: { ...statNumber(30) },
  numUnit: { ...TYPE.action },
  numDelta: { fontSize: 13, fontWeight: "700", marginLeft: 7 },
  waterRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginVertical: 12, gap: 12, flexWrap: "wrap" },
  splitBody: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 10 },
  donutNum: { ...statNumber(20) },
  donutCap: { fontSize: 10.5, fontWeight: "600", marginTop: 1 },
  splitRows: { flex: 1, gap: 9 },
  splitRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  splitName: { flex: 1 },
  splitLabel: { fontSize: 13.5, fontWeight: "600" },
  splitShare: { fontSize: 10.5, fontWeight: "600", marginTop: 1 },
  splitVal: { ...TYPE.label, width: 42, textAlign: "right", fontVariant: ["tabular-nums"] },
  mealStats: { paddingTop: 18 },
  mealHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  mealSlotName: { flexShrink: 1, fontSize: 20, fontWeight: "600", letterSpacing: -0.4 },
  mealKcalCol: { alignItems: "flex-end" },
  mealKcalRow: { flexDirection: "row", alignItems: "baseline" },
  mealKcalNum: { ...statNumber(26) },
  mealKcalUnit: { ...TYPE.meta },
  mealGoal: { fontSize: 12.5, fontWeight: "600", marginTop: 1 },
  mealBar: { marginTop: 16 },
  // The tip is positioned against this box, so y = -8 lands its bottom edge 8px
  // above the bar; the Pressable around it catches any tap that misses a segment.
  mealBarTrack: { position: "relative" },
  mealLegend: { marginTop: 14, gap: 8 },
  mealLegendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  mealDot: { overflow: "hidden", width: 9, height: 9, borderRadius: 5 },
  mealLegendName: { ...TYPE.label, flex: 1 },
  mealLegendValue: { ...TYPE.label, fontVariant: ["tabular-nums"] },
  mealEmpty: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 18 },
  mealEmptyText: { fontSize: 13.5, fontWeight: "600" },
  mealAdd: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  numRow: { flexDirection: "row", alignItems: "baseline", marginVertical: 8 },
});

export default function ThemedScreen() {
  const { colors } = useAppTheme();
  return colors.glass ? <AnalyzeScreen /> : <StandardScreen />;
}
