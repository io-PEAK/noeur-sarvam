import { MealCardContent as StandardMealCardContent, WorkoutCardContent as StandardWorkoutCardContent } from "./plan-cards.standard";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { AnimatedText, Text } from "@/components/ui/app-text";
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { BellRing, Cookie, Dumbbell } from "lucide-react-native";
import { CheckIcon } from "@/components/ui/check-icon";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { MetricSheen, PlanLens } from "./liquid-glass";
import type { PlanMeal } from "@/data/plan";
import { groupLabel, type WorkoutItem } from "@/lib/workout-items";

import { TYPE } from "@/constants/typography";
/**
 * The two card bodies in the Home stack: current meal and planned session. Bodies only; the stack
 * draws the card and its height. They report the height their parts lay out at, never the height
 * they were given, so measurement cannot feed back into layout.
 */

const STRIKE_MS = 380;
const UNSTRIKE_MS = 200;
const GAP = 18;
/** Room the workout card leaves under its header, before the list. */
export const WORKOUT_GAP = 14;

/**
 * The once-per-log glint: a soft band just under half the card wide, crossing in 720 ms as the
 * card turns over. It bleeds past the body box to cover the padding and is clipped by the card.
 */
const GLINT_MS = 720;
const GLINT_BLEED = 40;
const GLINT_BAND = 0.43;

/**
 * A meal line's leading quantity: a number, optionally with a unit — "35 g paneer" splits into
 * "35 g" + "paneer", "4 rotis" into "4" + "rotis". A line with no leading number is its own name.
 */
const QUANTITY_RE = /^(\d+(?:[.,]\d+)?)\s*(kg|g|mg|ml|l|cups?|bowls?|servings?|tbsp|tsp|pieces?|slices?|scoops?|glasses?|katoris?|plates?|spoons?)?\s+/i;

function splitQuantity(item: string): { qty?: string; name: string } {
  const m = item.match(QUANTITY_RE);
  if (!m) return { name: item };
  const name = item.slice(m[0].length).trim();
  if (!name) return { name: item };
  return { qty: m[2] ? `${m[1]} ${m[2]}` : m[1], name };
}

function Head({ icon, title, count }: { icon: React.ReactNode; title: string; count: string }) {
  const { colors: c } = useAppTheme();
  return (
    <View style={styles.head}>
      <View style={styles.headLeft}>
        <View style={styles.iconCircle}>
          <PlanLens />
          {icon}
        </View>
        <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
          {title}
        </Text>
      </View>
      <View style={[styles.count, { backgroundColor: c.surfaceElevated }]}>
        <Text style={[styles.countText, { color: c.textSecondary }]}>{count}</Text>
      </View>
    </View>
  );
}

export interface MealCardItem {
  /** The item's tick id (lib/meal-items). */
  id: string;
  /** The item as the plan wrote it; its quantity is split off for display. */
  text: string;
  done: boolean;
}

export interface MealCardContentProps {
  /** The meal the day is on, already priced for display. */
  meal: PlanMeal | null;
  /** Its window has closed unticked: the red state. */
  missed: boolean;
  /** The slot's name, or "Plan done" when nothing is left. */
  title: string;
  doneCount: number;
  totalCount: number;
  /** The plate's items, each with its own tick — crossed one by one, the meal when they all are. */
  items: MealCardItem[];
  onToggleItem: (itemId: string) => void;
  /** The meal the person tapped, passed back so a clock tick mid-glint cannot log the next one. */
  onLog: (meal: PlanMeal) => void;
  report: (contentHeight: number) => void;
}

function GlassMealCardContent({
  meal,
  missed,
  title,
  doneCount,
  totalCount,
  items,
  onToggleItem,
  onLog,
  report,
}: MealCardContentProps) {
  const { colors: c, isLight } = useAppTheme();
  const reduce = useReduceMotion();
  const content = useRef(0);
  const recheck = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [expanded, setExpanded] = useState(false);
  const reportRef = useRef(report);
  /** The body's own width, so the glint's band and travel are measured, never guessed. */
  const [boxWidth, setBoxWidth] = useState(0);
  /** The glint is in flight; the log commits as the band leaves, never before it. */
  const [logging, setLogging] = useState(false);
  const loggingRef = useRef(false);
  const logTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The meal under the finger when the glint began; the commit uses this, never a later prop. */
  const pendingLog = useRef<PlanMeal | null>(null);
  /** The band's position, 0 (off the left edge) to 1 (off the right edge). */
  const shine = useSharedValue(0);
  /**
   * Glint layer visibility. It stays mounted while the card is dark so a pass never waits for a
   * view: reset the band to the left edge, then show the layer. A fresh mount would flash right.
   */
  const glintOn = useSharedValue(0);
  const onLogRef = useRef(onLog);

  useEffect(() => {
    reportRef.current = report;
    onLogRef.current = onLog;
  });

  useEffect(() => () => {
    if (recheck.current) clearTimeout(recheck.current);
    if (logTimer.current) {
      clearTimeout(logTimer.current);
      logTimer.current = null;
      // The card left mid-glint: the tap still counts. Without this, leaving the tab
      // during the pass would quietly swallow the log.
      const target = pendingLog.current;
      pendingLog.current = null;
      if (target) onLogRef.current(target);
    }
  }, []);

  /**
   * A layout event can land while fonts or the entering screen are still settling, so one late
   * re-report repeats the box as it stands. A same-number report dedupes upstream.
   */
  const deferRecheck = () => {
    if (recheck.current) clearTimeout(recheck.current);
    recheck.current = setTimeout(() => {
      recheck.current = null;
      reportRef.current(content.current);
    }, 600);
  };

  const showNutrition = !!meal && !!(meal.kcal || meal.protein || meal.carbs || meal.fat);
  const bandWidth = Math.max(110, (boxWidth + GLINT_BLEED * 2) * GLINT_BAND);

  /**
   * Logs after the glint passes, so the band always crosses the meal that was tapped. Light theme
   * and reduced motion log immediately; there is no glint to wait for.
   */
  const startLog = () => {
    if (!meal || loggingRef.current) return;
    if (reduce || isLight) {
      onLogRef.current(meal);
      return;
    }
    pendingLog.current = meal;
    loggingRef.current = true;
    setLogging(true);
    // One sweep per press: reset the band to the left edge, show the layer, then run the pass.
    // Nothing of an earlier pass is visible, and no effect can start a second sweep.
    shine.value = 0;
    glintOn.value = 1;
    shine.value = withTiming(1, { duration: GLINT_MS, easing: Easing.inOut(Easing.cubic) });
    logTimer.current = setTimeout(() => {
      logTimer.current = null;
      // The band has left the card; now the log lands and the card turns over.
      const target = pendingLog.current;
      pendingLog.current = null;
      if (target) onLogRef.current(target);
      glintOn.value = 0;
      shine.value = 0;
      loggingRef.current = false;
      setLogging(false);
    }, GLINT_MS + 80);
  };

  const shineStyle = useAnimatedStyle(() => ({
    // Land a whole band past the right edge; stopping at it would kill the bright centre when
    // the overlay is pulled at the end of the pass.
    transform: [
      { translateX: -bandWidth + shine.value * (boxWidth + GLINT_BLEED * 2 + bandWidth * 2) },
    ],
  }));
  const glintStyle = useAnimatedStyle(() => ({ opacity: glintOn.value }));

  /**
   * The card's whole content is one measured box. Nothing is summed from separate parts, so a part
   * that has not laid out cannot leave the deck short, and the measurement cannot feed itself.
   */
  const onContentLayout = (e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    if (width > 0) setBoxWidth((current) => (Math.abs(current - width) < 0.5 ? current : width));
    const value = e.nativeEvent.layout.height;
    if (content.current === value) return;
    content.current = value;
    deferRecheck();
    reportRef.current(value);
  };

  const MealIcon = title === "Snack" ? Cookie : BellRing;
  return (
    <View style={styles.mealBody} onLayout={onContentLayout}>
      <View>
        <Head
          icon={<MealIcon size={20} color={missed ? c.red : c.accent} strokeWidth={2.2} />}
          title={title}
          count={`${doneCount}/${totalCount}`}
        />
        <View style={[styles.progress, { backgroundColor: c.track }]}>
          <View
            style={[
              styles.progressFill,
              { backgroundColor: c.blue, width: `${totalCount ? (doneCount / totalCount) * 100 : 0}%` },
            ]}
          ><MetricSheen /></View>
        </View>
      </View>
      {meal ? (
        <View style={styles.body}>
          <View style={styles.mealCopy}>
            {(expanded ? items : items.slice(0, 5)).map((item) => {
              const { qty, name } = splitQuantity(item.text);
              return (
                <Pressable
                  key={item.id}
                  onPress={() => onToggleItem(item.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: item.done }}
                  accessibilityLabel={`${name}${item.done ? ", done" : ""}`}
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                >
                  <Text
                    style={[
                      styles.mealText,
                      {
                        color: c.text,
                        textDecorationLine: item.done ? "line-through" : "none",
                        opacity: item.done ? 0.55 : 1,
                      },
                    ]}
                  >
                    {qty ? <Text style={[styles.mealQty, { color: c.textSecondary }]}>{qty} </Text> : null}
                    <Text>{name}</Text>
                  </Text>
                </Pressable>
              );
            })}
            {items.length > 5 ? (
              <Pressable
                onPress={() => setExpanded((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={expanded ? "Show fewer items" : `Show ${items.length - 5} more items`}
                hitSlop={6}
              >
                <Text style={[styles.more, { color: c.textSecondary }]}>
                  {expanded ? "Show less" : `+${items.length - 5} more`}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.sideCol}>
            <Text style={[styles.prompt, { color: missed ? c.red : c.textSecondary }]}>
              {missed ? "You missed this meal" : "Have you eaten this?"}
            </Text>
            <GlassButton
              onPress={startLog}
              disabled={logging}
              accessibilityRole="button"
              accessibilityLabel={`Mark ${meal.text} as done`}
              accessibilityState={{ disabled: logging }}
              style={({ pressed }) => [
                styles.logBtn,
                {
                  backgroundColor: c.accent,
                  opacity: pressed ? 0.85 : 1,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              <Text style={[styles.logText, { color: c.onAccentBlue }]}>Log meal</Text>
            </GlassButton>
          </View>
        </View>
      ) : null}
      {showNutrition ? (
        <View style={styles.nutrition}>
          <View style={[styles.macroBar, { backgroundColor: c.track }]}>
            {meal?.protein ? <View style={[styles.macroSeg, { flex: meal.protein, backgroundColor: c.macroProtein }]} /> : null}
            {meal?.carbs ? <View style={[styles.macroSeg, { flex: meal.carbs, backgroundColor: c.macroCarbs }]} /> : null}
            {meal?.fat ? <View style={[styles.macroSeg, { flex: meal.fat, backgroundColor: c.macroFat }]} /> : null}
            <MetricSheen />
          </View>
          <View style={styles.legend}>
            {meal?.protein ? (
              <View style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: c.macroProtein }]}><MetricSheen /></View>
                <Text style={[styles.legendText, { color: c.textSecondary }]}>Protein {meal.protein}g</Text>
              </View>
            ) : null}
            {meal?.carbs ? (
              <View style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: c.macroCarbs }]}><MetricSheen /></View>
                <Text style={[styles.legendText, { color: c.textSecondary }]}>Carbs {meal.carbs}g</Text>
              </View>
            ) : null}
            {meal?.fat ? (
              <View style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: c.macroFat }]}><MetricSheen /></View>
                <Text style={[styles.legendText, { color: c.textSecondary }]}>Fat {meal.fat}g</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}
      {/* The glint rides above the whole card: the bleed covers its padding and the stack's rounded
          clip trims it. It stays mounted in the dark so a pass starts on the press; `glintOn` keeps
          it invisible between passes. */}
      {!isLight ? (
        <Animated.View
          style={[styles.glint, glintStyle]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Animated.View style={[styles.glintBand, { width: bandWidth }, shineStyle]}>
            <LinearGradient
              colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.45)", "rgba(255,255,255,0)"]}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </Animated.View>
      ) : null}
    </View>
  );
}

interface TextLine {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One line of an exercise's text, drawn across as the tick lands — each line a beat after the last. */
function Strike({
  line,
  index,
  count,
  strike,
  color,
}: {
  line: TextLine;
  index: number;
  count: number;
  strike: SharedValue<number>;
  color: string;
}) {
  const style = useAnimatedStyle(() => {
    const step = count > 1 ? 0.5 / (count - 1) : 0.5;
    const span = 1 - step * (count - 1);
    const p = Math.min(1, Math.max(0, (strike.get() - index * step) / span));
    return { transform: [{ scaleX: p }] };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.strike,
        {
          left: line.x,
          top: line.y + line.height * 0.54,
          width: line.width,
          backgroundColor: color,
          transformOrigin: "left center",
        },
        style,
      ]}
    />
  );
}

function ExerciseRow({ item, done, onToggle }: { item: WorkoutItem; done: boolean; onToggle: () => void }) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const strike = useSharedValue(done ? 1 : 0);
  const seen = useRef(false);
  const [lines, setLines] = useState<TextLine[]>([]);

  useEffect(() => {
    if (!seen.current) {
      // Already done when the card first drew: the line is there, nothing plays.
      seen.current = true;
      return;
    }
    if (reduce) {
      strike.set(done ? 1 : 0);
      return;
    }
    strike.set(
      withTiming(done ? 1 : 0, {
        duration: done ? STRIKE_MS : UNSTRIKE_MS,
        easing: done ? Easing.out(Easing.cubic) : Easing.out(Easing.quad),
      })
    );
  }, [done, reduce, strike]);

  const textStyle = useAnimatedStyle(() => ({ opacity: 1 - 0.55 * strike.get() }));

  const onTextLayout = useCallback((e: { nativeEvent: { lines: TextLine[] } }) => {
    const next = e.nativeEvent.lines.map((l) => ({ x: l.x, y: l.y, width: l.width, height: l.height }));
    setLines((prev) =>
      prev.length === next.length && prev.every((p, i) => p.y === next[i].y && p.width === next[i].width) ? prev : next
    );
  }, []);

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel={`${item.text}, ${done ? "done" : "not done"}`}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.rowText}>
        <AnimatedText style={[styles.exercise, { color: c.text }, textStyle]} onTextLayout={onTextLayout}>
          {item.text}
        </AnimatedText>
        {lines.map((line, i) => (
          <Strike key={`${i}-${line.y}`} line={line} index={i} count={lines.length} strike={strike} color={c.text} />
        ))}
      </View>
      <View
        style={[
          styles.check,
          { borderColor: done ? c.accentBlue : c.textTertiary, backgroundColor: done ? c.accentBlue : "transparent" },
        ]}
      >
        {done ? <CheckIcon size={13} color={c.onAccentBlue} /> : null}
      </View>
    </Pressable>
  );
}

export interface WorkoutCardContentProps {
  items: WorkoutItem[];
  doneIds: string[];
  onToggle: (id: string) => void;
  /** The last tick has landed: the card shows its finished state. */
  celebrating: boolean;
  /** The stack's live card height: the list is clamped to it as the stack grows and shrinks. */
  heightSv: SharedValue<number>;
  report: (contentHeight: number) => void;
}

function GlassWorkoutCardContent({
  items,
  doneIds,
  onToggle,
  celebrating,
  heightSv,
  report,
}: WorkoutCardContentProps) {
  const { colors: c } = useAppTheme();
  const [head, setHead] = useState(0);
  const headRef = useRef(0);
  const listRef = useRef(0);
  const recheck = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doneCount = items.filter((i) => doneIds.includes(i.id)).length;

  useEffect(() => () => {
    if (recheck.current) clearTimeout(recheck.current);
  }, []);

  /** The meal card's self-correcting report, for the same reason: an event that measured a
      passing shape gets one late re-report, and identical numbers move nothing. */
  const deferRecheck = () => {
    if (recheck.current) clearTimeout(recheck.current);
    recheck.current = setTimeout(() => {
      recheck.current = null;
      report(headRef.current + WORKOUT_GAP + listRef.current);
    }, 600);
  };

  const onHead = (e: LayoutChangeEvent) => {
    const value = e.nativeEvent.layout.height;
    if (headRef.current === value) return;
    headRef.current = value;
    setHead(value);
    deferRecheck();
    report(value + WORKOUT_GAP + listRef.current);
  };

  // ScrollView content size stays natural when the viewport clamps the list.
  const onList = (_width: number, height: number) => {
    if (listRef.current === height) return;
    listRef.current = height;
    deferRecheck();
    report(headRef.current + WORKOUT_GAP + height);
  };

  /**
   * The list scrolls once the card runs out of room, with the header above it. The clamp follows
   * the stack's live height, so the list opens as the card grows instead of jumping at the flip.
   */
  const listStyle = useAnimatedStyle(() => ({
    maxHeight: Math.max(heightSv.get() - 38 - head - WORKOUT_GAP, 72),
  }));

  return (
    <View style={styles.workoutBody}>
      <View onLayout={onHead}>
        <Head
          icon={<Dumbbell size={19} color={c.accent} strokeWidth={2.2} />}
          title="Workout"
          count={`${doneCount}/${items.length}`}
        />
        <View style={[styles.progress, { backgroundColor: c.track }]}>
          <View
            style={[
              styles.progressFill,
              { backgroundColor: c.blue, width: `${items.length ? (doneCount / items.length) * 100 : 0}%` },
            ]}
          ><MetricSheen /></View>
        </View>
      </View>
      <View style={[styles.listWrap, { marginTop: WORKOUT_GAP }]}>
        <Animated.ScrollView
          style={listStyle}
          contentContainerStyle={styles.list}
          onContentSizeChange={onList}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          <View>
            {items.map((item, i) => (
              <View key={item.id}>
                {item.group && item.group !== items[i - 1]?.group ? (
                  <Text style={[styles.group, { color: c.textTertiary }]}>{groupLabel(item.group)}</Text>
                ) : null}
                <ExerciseRow item={item} done={doneIds.includes(item.id)} onToggle={() => onToggle(item.id)} />
              </View>
            ))}
          </View>
        </Animated.ScrollView>
        {celebrating ? (
          <Animated.View entering={FadeIn.duration(200)} style={[styles.finished, { backgroundColor: c.surface }]}>
            <CheckIcon size={26} color={c.blue} />
            <Text style={[styles.finishedText, { color: c.text }]}>Workout complete</Text>
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  mealBody: { gap: GAP, flexShrink: 0 },
  /** Out of flow and past the body's padding, so the band covers the card's full face. */
  glint: {
    position: "absolute",
    top: -GLINT_BLEED,
    left: -GLINT_BLEED,
    right: -GLINT_BLEED,
    bottom: -GLINT_BLEED,
  },
  glintBand: { position: "absolute", top: 0, bottom: 0 },
  workoutBody: { flexGrow: 1 },

  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  headLeft: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 },
  iconCircle: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 19, fontWeight: "600", letterSpacing: -0.5, flexShrink: 1 },
  count: { paddingHorizontal: 8, paddingVertical: 6, borderRadius: 999, flexShrink: 0 },
  countText: { fontSize: 11.5, fontWeight: "700", lineHeight: 16 },

  body: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: 48 },
  mealCopy: { flex: 1, gap: 6 },
  mealText: { fontSize: 16, fontWeight: "600", lineHeight: 22 },
  mealQty: { fontWeight: "500" },
  more: { ...TYPE.label },
  sideCol: { width: 116, alignItems: "center", gap: 8 },
  prompt: { fontSize: 13, fontWeight: "500", textAlign: "center" },
  logBtn: {
    minWidth: 88,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  logText: { ...TYPE.label },

  nutrition: { gap: 9, width: "100%", marginTop: 12 },
  macroBar: { height: 8, width: "100%", borderRadius: 4, overflow: "hidden", flexDirection: "row" },
  macroSeg: { height: "100%" },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 14, justifyContent: "center" },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { overflow: "hidden", width: 7, height: 7, borderRadius: 4 },
  legendText: { fontSize: 12, fontWeight: "700" },

  progress: { height: 3, borderRadius: 2, overflow: "hidden", marginTop: 12 },
  progressFill: { overflow: "hidden", height: 3, borderRadius: 2 },
  listWrap: { flexGrow: 1, minHeight: 72, justifyContent: "center" },
  list: { paddingBottom: 2 },
  group: {
    fontSize: 11.5,
    fontWeight: "600",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 12,
    marginBottom: 2,
  },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 9 },
  rowText: { flex: 1 },
  exercise: { fontSize: 14.5, fontWeight: "600", lineHeight: 20 },
  strike: { position: "absolute", height: 1.5, opacity: 0.7, borderRadius: 1 },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  finished: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    flexDirection: "row",
  },
  finishedText: { fontSize: 16, fontWeight: "600" },
});

export function MealCardContent(props: React.ComponentProps<typeof GlassMealCardContent>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassMealCardContent {...props} /> : <StandardMealCardContent {...props} />;
}

export function WorkoutCardContent(props: React.ComponentProps<typeof GlassWorkoutCardContent>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassWorkoutCardContent {...props} /> : <StandardWorkoutCardContent {...props} />;
}
