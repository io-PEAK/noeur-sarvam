import { SleepLogHint } from "@/components/ui/sleep-log-hint";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AnimatedText, Text, TextInput } from "@/components/ui/app-text";
import { router, useFocusEffect } from "expo-router";
import Animated, {
  Easing,
  Extrapolation,
  FadeInDown,
  FadeInRight,
  FadeOut,
  FadeOutLeft,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { ArrowRight, CalendarDays, ClipboardPaste, Flame, Pencil, Plus, Settings, Trash2 } from "lucide-react-native";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import type { SharedValue } from "react-native-reanimated";
import { CaloriesIcon, SleepIcon, WaterIcon, WeightIcon } from "@/components/ui/stat-icons";
import { Card } from "@/components/ui/card";
import { CardStack, type StackCardSpec } from "@/components/ui/card-stack";
import { MealCardContent, WorkoutCardContent } from "@/components/ui/plan-cards";
import { SlotTabs } from "@/components/ui/slot-tabs";
import { CountUp } from "@/components/ui/count-up";
import { RollingNumber } from "@/components/ui/rolling-number";
import { ProgressRing } from "@/components/ui/rings";
import { ProgressBorder } from "@/components/ui/progress-border";
import { Sparkline } from "@/components/ui/sparkline";
import { FoodImage } from "@/components/ui/food-image";
import { Screen } from "@/components/ui/screen";
import { getOverlayCount, subscribeOverlays } from "@/components/ui/overlay-visibility";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast-provider";
import { activityFocusState } from "@/app/analyze";
import { WeightSheet } from "@/components/weight-sheet";
import { SleepSheet } from "@/components/sleep-sheet";
import { WaterSheet } from "@/components/water-sheet";
import { useDisplayName } from "@/hooks/use-display-name";
import { HISTORY_DAYS, computeStreak, useNutrition, todayKey, type LogEdit, type PlannedMeal } from "@/data/nutrition-context";
import { useSleep, formatSleep } from "@/data/sleep-context";
import { usePlan } from "@/data/plan-context";
import { dayWorkoutItems, planDayOn, weekdayIndex } from "@/data/plan";
import { SLOTS } from "@/data/meals";
import { mealTimesOf } from "@/data/profile";
import { dayFlow, frontCard, mealsInTimeOrder, type DayFlow, type MealTimes, type StackSide } from "@/lib/meal-windows";
import { exerciseProgress } from "@/lib/workout-items";
import { mealItemStates } from "@/lib/meal-items";
import { dayEaten, planMealNumbers } from "@/lib/day-metrics";
import { useAppTheme } from "@/theme/theme-context";
import { HEADER_BUTTON_SIZE, HEADER_ICON_SIZE, MASCOT_CLEARANCE } from "@/constants/theme";
import { LIST_ITEM_NAME, statNumber, TYPE } from "@/constants/standard-typography";
import { haptics } from "@/lib/haptics";
import type { PlanMeal } from "@/data/plan";
import { estimateMeal } from "@/lib/nutrition-estimator";
import { entryIconName, foodAmount, foodName } from "@/lib/recent-meals";
import { normalizeSleepGoal } from "@/lib/sleep-time";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CELL = 56;
/** A line box for the slot total, shared by the rolling reels and the "kcal" beneath it. */
const SLOT_KCAL_LINE = 32;

const formatSlotKcal = (n: number) => Math.round(n).toLocaleString("en-US");

/** Home count timing: every figure counts together, starting slightly into the run. */
const HOME_COUNT_MS = 1300;
/** Ease-out keeps the digits moving; in-out holds them still at both ends of the count. */
const HOME_COUNT_EASING = Easing.out(Easing.cubic);
const HOME_COUNT_START = 0.1;
/** A plan log this soon after the last one joins the same receipt. */
const MEAL_LOG_BURST_MS = 3700;
/** The opening count is a once-per-app-session beat, even if Home is rebuilt. */
let homeOpeningCountDone = false;
/** Last water pop Home rendered; prevents replays after remounts. */
let lastWaterPopAt = 0;

/** Enter animation for the slot total when the block first appears; later changes only roll. */
function slotKcalEnter() {
  "worklet";
  return {
    initialValues: {
      opacity: 0,
      transform: [{ translateY: 8 }, { scale: 0.96 }],
    },
    animations: {
      opacity: withTiming(1, { duration: 220, easing: Easing.out(Easing.quad) }),
      transform: [
        { translateY: withTiming(0, { duration: 280, easing: Easing.out(Easing.cubic) }) },
        { scale: withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic) }) },
      ],
    },
  };
}

/** "Chapati/Roti, ≈72 g" → "Chapati / Roti". The amount is its own line. */
function mealFoodName(title: string): string {
  return foodName(title).replace(/\s*\/\s*/g, " / ");
}

/** The portion after the dish name, without the estimate mark. */
function mealPortion(title: string): string | null {
  const amount = foodAmount(title);
  if (!amount) return null;
  const cleaned = amount.replace(/^≈\s*/, "").trim();
  return cleaned || null;
}

const SWIPE_OPEN = 88;
/** A drag past this commits the removal instead of just revealing the button. */
const SWIPE_COMMIT = 150;

/** The red action a row reveals. A short swipe leaves it open; a long one removes. */
function SwipeRemove({
  translation,
  onPress,
  onFar,
}: {
  translation: SharedValue<number>;
  onPress: () => void;
  onFar: (far: boolean) => void;
}) {
  const { colors: c } = useAppTheme();
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: translation.value + SWIPE_OPEN }],
  }));
  useAnimatedReaction(
    () => Math.abs(translation.value) > SWIPE_COMMIT,
    (far, prev) => {
      if (far !== prev) runOnJS(onFar)(far);
    },
  );
  return (
    <Animated.View style={[{ width: SWIPE_OPEN, height: "100%" }, style]}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="Remove"
        style={[styles.swipeDelete, { backgroundColor: c.danger }]}
      >
        <Trash2 size={16} color={c.onDanger} />
        <Text style={[styles.swipeDeleteText, { color: c.onDanger }]}>Remove</Text>
      </Pressable>
    </Animated.View>
  );
}

/** Correct the name, amount and the numbers the row shows. */
function EditFoodSheet({ meal, onClose, onSave }: { meal: PlannedMeal; onClose: () => void; onSave: (patch: LogEdit) => void }) {
  const { colors: c } = useAppTheme();
  const [name, setName] = useState(() => mealFoodName(meal.title));
  const [portion, setPortion] = useState(() => mealPortion(meal.title) ?? "");
  const [kcal, setKcal] = useState(String(meal.kcal));
  const [protein, setProtein] = useState(String(Math.round(meal.protein)));
  const save = () => {
    const title = name.trim();
    if (!title) return;
    const nextKcal = Math.max(0, parseInt(kcal.replace(/\D/g, ""), 10) || 0);
    const nextProtein = Math.max(0, parseInt(protein.replace(/\D/g, ""), 10) || 0);
    const ratio = meal.kcal > 0 ? nextKcal / meal.kcal : 1;
    const amount = portion.trim();
    onSave({
      title: amount ? `${title}, ${amount}` : title,
      kcal: nextKcal,
      protein: nextProtein,
      carbs: Math.round(meal.carbs * ratio),
      fat: Math.round(meal.fat * ratio),
    });
  };
  const field = (value: string, set: (v: string) => void, label: string, numeric = false) => (
    <View style={styles.editField}>
      <Text style={[styles.editLabel, { color: c.textSecondary }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={set}
        keyboardType={numeric ? "number-pad" : "default"}
        accessibilityLabel={label}
        style={[styles.editInput, { color: c.text, borderColor: c.fieldBorder, backgroundColor: c.background }]}
      />
    </View>
  );
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Edit food"
      footer={
        <Pressable
          onPress={save}
          accessibilityRole="button"
          accessibilityLabel="Save food"
          style={[styles.editSave, { backgroundColor: c.accent }]}
        >
          <Text style={[styles.editSaveText, { color: c.onAccent }]}>Save</Text>
        </Pressable>
      }
    >
      {field(name, setName, "Name")}
      {field(portion, setPortion, "Amount")}
      {field(kcal, setKcal, "Calories", true)}
      {field(protein, setProtein, "Protein (g)", true)}
    </Sheet>
  );
}

/** One logged food. Swipe left to remove it, or hold it to edit or remove it in place. */
function MealFoodRow({
  meal,
  onRemove,
  onEdit,
  divided,
  held = false,
  last = false,
  onHold,
  onRelease,
}: {
  meal: PlannedMeal;
  onRemove?: () => void;
  onEdit?: () => void;
  divided?: boolean;
  held?: boolean;
  /** The row closes the card: it carries the card's bottom inset, so the held wash reaches the edge. */
  last?: boolean;
  onHold?: () => void;
  onRelease?: () => void;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReducedMotion();
  const swipeRef = useRef<SwipeableMethods>(null);
  const wentFar = useRef(false);
  const name = mealFoodName(meal.title);
  const portion = mealPortion(meal.title);
  const canHold = !!onRemove;
  // Dark uses the swipe panel's solid destructive fill with white ink; light keeps its soft chip.
  const removeFill = c.mode === "dark" ? c.danger : c.redWash;
  const removeInk = c.mode === "dark" ? c.onDanger : c.red;

  // Tint, dimming and actions share one progress; the exit waits for the actions to settle.
  const reveal = useSharedValue(0);
  useEffect(() => {
    reveal.value = reduce
      ? held
        ? 1
        : 0
      : held
        ? withSpring(1, { damping: 18, stiffness: 220, mass: 0.7 })
        : withTiming(0, { duration: 150, easing: Easing.out(Easing.quad) });
  }, [held, reduce, reveal]);

  const tint = useAnimatedStyle(() => ({
    opacity: interpolate(reveal.value, [0, 1], [0, 1], Extrapolation.CLAMP),
  }));
  const dim = useAnimatedStyle(() => ({
    opacity: 1 - 0.65 * interpolate(reveal.value, [0, 1], [0, 1], Extrapolation.CLAMP),
  }));
  const actions = useAnimatedStyle(() => {
    // Start at the tint. A 16% head start made the buttons lag; they still rise and scale on the
    // spring.
    const shown = interpolate(reveal.value, [0, 1], [0, 1], Extrapolation.CLAMP);
    return {
      opacity: shown,
      transform: [{ translateY: (1 - shown) * 8 }, { scale: 0.94 + shown * 0.06 }],
    };
  });

  const body = (
    <Pressable
      onLongPress={() => {
        if (!canHold) return;
        haptics.medium();
        swipeRef.current?.close();
        onHold?.();
      }}
      delayLongPress={300}
      disabled={!canHold}
      accessibilityHint={canHold ? "Hold for edit and remove" : undefined}
      accessibilityActions={
        canHold
          ? [
              { name: "edit", label: "Edit" },
              { name: "remove", label: "Remove" },
            ]
          : undefined
      }
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "edit") onEdit?.();
        else if (e.nativeEvent.actionName === "remove") onRemove?.();
      }}
      style={styles.itemPress}
    >
      <Animated.View style={[styles.itemBody, dim]}>
        <FoodImage source={meal.image} name={entryIconName(meal.title)} size={44} radius={12} />
        <View style={styles.itemMain}>
          <Text style={[styles.itemTitle, { color: c.text }]} numberOfLines={1}>{name}</Text>
          {portion ? <Text style={[styles.itemAmount, { color: c.textSecondary }]}>{portion}</Text> : null}
          <Text style={[styles.itemMeta, { color: c.textSecondary }]}>
            {meal.kcal} kcal · {Math.round(meal.protein)}g protein
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );

  const card = (
    <View style={[styles.item, last && styles.itemLast, { backgroundColor: c.surface }]}>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: c.backgroundSelected }, tint]}
      />
      {divided ? <View style={[styles.itemDivider, { backgroundColor: c.separator }]} /> : null}
      {body}
      <Animated.View
        pointerEvents={held ? "auto" : "none"}
        accessibilityElementsHidden={!held}
        importantForAccessibility={held ? "auto" : "no-hide-descendants"}
        style={[styles.itemActions, actions]}
      >
        {/* The grey around the buttons is a close target, so a stray tap never
            reaches the row underneath the menu. */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onRelease}
          accessibilityRole="button"
          accessibilityLabel="Close food actions"
        />
        <Pressable
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${name}`}
          style={({ pressed }) => [
            styles.itemAction,
            {
              backgroundColor: c.surfaceElevated,
              borderColor: c.fieldBorder,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Pencil size={14} color={c.text} strokeWidth={2.2} />
          <Text style={[styles.itemActionText, { color: c.text }]}>Edit</Text>
        </Pressable>
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${name} from today’s log`}
          style={({ pressed }) => [
            styles.itemAction,
            { backgroundColor: removeFill, borderColor: "transparent", opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Trash2 size={14} color={removeInk} strokeWidth={2.2} />
          <Text style={[styles.itemActionText, { color: removeInk }]}>Remove</Text>
        </Pressable>
      </Animated.View>
    </View>
  );

  if (!onRemove) return card;

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      enabled={!held}
      friction={2}
      rightThreshold={44}
      overshootFriction={8}
      dragOffsetFromRightEdge={18}
      containerStyle={{ marginTop: -1 }}
      onSwipeableWillOpen={() => {
        if (!wentFar.current) haptics.light();
      }}
      onSwipeableOpen={() => {
        if (!wentFar.current) return;
        wentFar.current = false;
        onRemove();
      }}
      onSwipeableClose={() => {
        wentFar.current = false;
      }}
      renderRightActions={(_progress, translation) => (
        <SwipeRemove
          translation={translation}
          onPress={onRemove}
          onFar={(far) => {
            if (!far || wentFar.current) return;
            wentFar.current = true;
            haptics.select();
          }}
        />
      )}
      childrenContainerStyle={{ backgroundColor: c.surface }}
    >
      {card}
    </ReanimatedSwipeable>
  );
}

const PLATE_FILL = { duration: 900, easing: Easing.inOut(Easing.cubic) };

/** 0 → 1 with the plate's bar, so a line can strike as the green reaches it. */
function usePlateFill(done: boolean, onSettled: () => void) {
  const reduce = useReducedMotion();
  const fill = useSharedValue(done ? 1 : 0);
  const wasDone = useRef(done);

  useEffect(() => {
    const finish = (ok?: boolean) => {
      if (ok) onSettled();
    };
    if (done && !wasDone.current) {
      fill.value = 0;
      if (reduce) {
        fill.value = 1;
        onSettled();
      } else {
        fill.value = withTiming(1, PLATE_FILL, (ok) => {
          if (ok) runOnJS(finish)(true);
        });
      }
    } else if (!done && wasDone.current) {
      if (reduce) {
        fill.value = 0;
        onSettled();
      } else {
        fill.value = withTiming(0, PLATE_FILL, (ok) => {
          if (ok) runOnJS(finish)(true);
        });
      }
    }
    wasDone.current = done;
  }, [done, fill, reduce, onSettled]);

  return fill;
}

/** The plate's bar. Logging fills it from the top edge down into the logged green. */
function PlannedMarker({ fill, mark, green }: { fill: SharedValue<number>; mark: string; green: string }) {
  const bar = useSharedValue(0);
  const fillStyle = useAnimatedStyle(() => ({
    height: bar.value * fill.value,
  }));

  return (
    <View
      style={[styles.plannedMarker, { backgroundColor: mark }]}
      onLayout={(e) => {
        bar.value = e.nativeEvent.layout.height;
      }}
    >
      <Animated.View pointerEvents="none" style={[styles.plannedFill, { backgroundColor: green }, fillStyle]} />
    </View>
  );
}

/** One planned line. While the plate is logging or unlogging, the strike follows the bar. */
function PlannedCutText({
  fill,
  index,
  count,
  follow,
  rowDone,
  style,
  numberOfLines,
  children,
}: {
  fill: SharedValue<number>;
  index: number;
  count: number;
  follow: boolean;
  rowDone: boolean;
  style: object;
  numberOfLines?: number;
  children: string;
}) {
  const threshold = (index + 0.5) / Math.max(count, 1);
  // Never read the shared value while React is rendering. `null` means "not measured yet";
  // until the UI thread reports the real crossing, the row keeps its committed state.
  const [passed, setPassed] = useState<boolean | null>(null);
  useAnimatedReaction(
    () => fill.value >= threshold,
    (now, prev) => {
      if (prev == null || now !== prev) runOnJS(setPassed)(now);
    },
  );
  const cut = follow ? passed ?? rowDone : rowDone;
  return (
    <Text
      style={[style, { textDecorationLine: cut ? "line-through" : "none", opacity: cut ? 0.52 : 1 }]}
      numberOfLines={numberOfLines}
    >
      {children}
    </Text>
  );
}

function PlannedPlate({
  done,
  rows,
  mealText,
  textColor,
  mark,
  green,
  onToggleItem,
  trailing,
}: {
  done: boolean;
  rows: { id: string; text: string; done: boolean }[];
  mealText: string;
  textColor: string;
  mark: string;
  green: string;
  onToggleItem: (id: string) => void;
  trailing: React.ReactNode;
}) {
  const wasDone = useRef(done);
  const prevRows = useRef(new Map(rows.map((row) => [row.id, row.done])));
  /** The lines the fill is currently striking: all of them on release, the fresh ones on log. */
  const [follow, setFollow] = useState<{ ids: string[]; all: boolean }>({ ids: [], all: false });
  const settle = useCallback(() => setFollow({ ids: [], all: false }), []);
  const fill = usePlateFill(done, settle);

  useEffect(() => {
    if (done !== wasDone.current) {
      setFollow(
        done
          ? { ids: rows.filter((row) => !prevRows.current.get(row.id)).map((row) => row.id), all: false }
          : { ids: [], all: true },
      );
      wasDone.current = done;
    }
    prevRows.current = new Map(rows.map((row) => [row.id, row.done]));
  }, [done, rows]);

  const following = (id: string) => follow.all || follow.ids.includes(id);
  const lines = rows.length > 1 ? rows : [{ id: rows[0]?.id ?? "meal", text: mealText, done: done || !!rows[0]?.done }];

  return (
    <View style={styles.plannedItem}>
      <PlannedMarker fill={fill} mark={mark} green={green} />
      <View style={styles.plannedBody}>
        {rows.length > 1 ? (
          rows.map((row, index) => (
            <Pressable
              key={row.id}
              onPress={() => onToggleItem(row.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: row.done }}
              accessibilityLabel={`${row.text}${row.done ? ", done" : ""}`}
              style={({ pressed }) => [styles.plannedItemRow, { opacity: pressed ? 0.6 : 1 }]}
            >
              <PlannedCutText
                fill={fill}
                index={index}
                count={rows.length}
                follow={following(row.id)}
                rowDone={row.done}
                style={[styles.plannedItemText, { color: textColor }]}
                numberOfLines={1}
              >
                {row.text}
              </PlannedCutText>
            </Pressable>
          ))
        ) : (
          <PlannedCutText
            fill={fill}
            index={0}
            count={1}
            follow={following(lines[0].id)}
            rowDone={lines[0].done}
            style={[styles.plannedText, { color: textColor }]}
            numberOfLines={2}
          >
            {mealText}
          </PlannedCutText>
        )}
      </View>
      {trailing}
    </View>
  );
}

interface DayCell {
  key: string;
  weekday: string;
  day: number;
  date: Date;
}

/** Oldest first, ending today. Covers the whole history window so any day with data can be opened. */
function recentDays(): DayCell[] {
  return Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (HISTORY_DAYS - 1 - i));
    return { key: todayKey(d), weekday: WEEKDAYS[d.getDay()], day: d.getDate(), date: d };
  });
}

function fromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 12);
}

function estimatedPlanNutrition(meal: PlanMeal): PlanMeal {
  if (meal.kcal || meal.protein || meal.carbs || meal.fat) return meal;
  const estimate = estimateMeal(meal.text);
  if (!estimate) return meal;
  return {
    ...meal,
    kcal: estimate.kcal,
    protein: estimate.protein,
    carbs: estimate.carbs,
    fat: estimate.fat,
    nutritionEstimated: true,
    nutritionKcalMin: estimate.kcalMin,
    nutritionKcalMax: estimate.kcalMax,
    nutritionConfidence: estimate.confidence,
  };
}

/** Past or future days have no meal window: show the earliest meal still unticked. */
function untimedFlow(meals: PlanMeal[], tickedIds: readonly string[], times: MealTimes): DayFlow {
  const next = mealsInTimeOrder(meals, times).find((m) => !tickedIds.includes(m.id)) ?? null;
  return { meal: next, due: false, missed: false, done: !next };
}

/** "+N ml" badge that pops over the water ring after a pour. */
function WaterPop({ color, ink, amount, at }: { color: string; ink: string; amount: number; at: number }) {
  const reduced = useReducedMotion();
  // Skip pours already shown before this mount (e.g. after a tab switch).
  const [replay] = useState(() => at <= lastWaterPopAt);
  useEffect(() => {
    lastWaterPopAt = Math.max(lastWaterPopAt, at);
  }, [at]);
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: 1200, easing: Easing.out(Easing.cubic) });
  }, [p]);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.12, 0.72, 1], [0, 1, 1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: reduced ? 0 : interpolate(p.value, [0.72, 1], [0, -8], Extrapolation.CLAMP) }],
  }));
  if (replay) return null;
  return (
    <Animated.View accessible={false} pointerEvents="none" style={[styles.waterPop, style]}>
      <View style={[styles.waterPopPill, { backgroundColor: color }]}>
        <Text numberOfLines={1} style={[styles.waterPopText, { color: ink }]}>
          +{amount} ml
        </Text>
      </View>
    </Animated.View>
  );
}

/** Macro tile with grams and a hairline edge tinted by the day's share. */
function MacroTile({
  label,
  hue,
  pct,
  grams,
  frac,
  ink,
  sub,
  glass,
  track,
  delay,
  width,
  settled,
}: {
  label: string;
  hue: string;
  pct: number;
  grams: number;
  frac: number;
  ink: string;
  sub: string;
  glass: string;
  track: string;
  delay: number;
  width?: number;
  /** True once this launch has already played the opening count. */
  settled: boolean;
}) {
  const reduce = useReducedMotion();
  const [box, setBox] = useState({ w: 0, h: 0 });
  return (
    <View
      style={[styles.macro, { backgroundColor: glass }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setBox((b) => (b.w === width && b.h === height ? b : { w: width, h: height }));
      }}
    >
      <ProgressBorder width={width ?? 0} height={box.h} radius={20} progress={frac} color={hue} track={track} delay={delay} />
      <Text style={[styles.macroLabel, { color: hue }]}>{label}</Text>
      <CountUp
        value={pct}
        suffix="%"
        duration={HOME_COUNT_MS}
        easing={HOME_COUNT_EASING}
        start={HOME_COUNT_START}
        once
        instant={reduce || settled}
        style={[styles.macroVal, { color: ink }]}
      />
      <CountUp
        value={grams}
        suffix=" g"
        duration={HOME_COUNT_MS}
        easing={HOME_COUNT_EASING}
        start={HOME_COUNT_START}
        once
        instant={reduce || settled}
        style={[styles.macroG, { color: sub }]}
      />
    </View>
  );
}

/** The selected day's wash. It reads the strip's shared selection directly, so the
 *  highlight lands on the same frame as the bold date instead of fading in behind it. */
function DayWash({ index, selected }: { index: number; selected: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({
    opacity: selected.value === index ? 1 : 0,
  }));
  return <Animated.View pointerEvents="none" style={[styles.dayMark, style]} />;
}

/** The strip's labels read the same shared selection as the wash, so a tap bolds the
 *  date in the same frame instead of waiting for the day's data to rebuild. */
function DayLabels({
  day,
  name,
  index,
  selected,
}: {
  day: number;
  name: string;
  index: number;
  selected: SharedValue<number>;
}) {
  const fade = useAnimatedStyle(() => {
    const dist = Math.abs(selected.value - index);
    return { opacity: dist === 0 ? 1 : 0.85 };
  });
  const number = useAnimatedStyle(() => {
    const on = selected.value === index;
    return { fontSize: on ? 24 : 18 };
  });
  return (
    <>
      <AnimatedText style={[styles.cellWeekday, fade]}>{name}</AnimatedText>
      <AnimatedText style={[styles.cellDay, fade, number]}>{day}</AnimatedText>
    </>
  );
}

/** One receipt per run of quick plan logs, tallied instead of one card per meal. */
function showMealLoggedToast(
  toast: ReturnType<typeof useToast>,
  runRef: { current: { slot: string; kcal: number; at: number }[] },
  slot: string,
  kcal: number,
) {
  const now = Date.now();
  const last = runRef.current[runRef.current.length - 1];
  const run =
    last && now - last.at < MEAL_LOG_BURST_MS
      ? [...runRef.current, { slot, kcal, at: now }]
      : [{ slot, kcal, at: now }];
  runRef.current = run;
  const slots = [...new Set(run.map((entry) => entry.slot))];
  const [firstSlot, secondSlot] = slots;
  const total = run.reduce((sum, entry) => sum + entry.kcal, 0);
  toast.success({
    title:
      run.length === 1
        ? `${slot} logged`
        : run.length === 2 && firstSlot && secondSlot
          ? `${firstSlot} and ${secondSlot} logged`
          : `${run.length} meals logged`,
    body: total > 0 ? `${total.toLocaleString("en-US")} kcal` : undefined,
    placement: "top",
    key: "plan-meal",
  });
}

export default function HomeScreen() {
  const { colors: c, isLight } = useAppTheme();
  const reduce = useReducedMotion();
  const [openingCountDone] = useState(() => homeOpeningCountDone || reduce);
  useEffect(() => {
    if (openingCountDone) return;
    // Remember the count for the next mount without re-rendering Home in the middle of it.
    const t = setTimeout(() => {
      homeOpeningCountDone = true;
    }, HOME_COUNT_MS + 400);
    return () => clearTimeout(t);
  }, [openingCountDone]);
  const toast = useToast();
  const { first: firstName, initial, photo } = useDisplayName();
  const { profile, toggleMeal, mealsFor, waterFor, weights, historyDays, logWater, lastWaterLog, logCustomFood, removeLoggedMeal, updateLoggedMeal, today } = useNutrition();
  const { sleepFor } = useSleep();
  const { plan, ticks, toggleMeal: tickPlanMeal, toggleMealItem: tickPlanMealItem, toggleExercise: tickExercise, clearWorkout, restoreWorkout, setWorkoutFront } = usePlan();
  const [picked, setPicked] = useState<string | null>(null);
  const [weighOpen, setWeighOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [waterOpen, setWaterOpen] = useState(false);
  const [editingFood, setEditingFood] = useState<PlannedMeal | null>(null);
  /** The logged row showing its in-place Edit/Remove actions. */
  const [heldFood, setHeldFood] = useState<string | null>(null);
  const [macroRowWidth, setMacroRowWidth] = useState(0);
  const [mealSlot, setMealSlot] = useState<(typeof SLOTS)[number]>("Breakfast");
  const [celebrating, setCelebrating] = useState(false);
  const [undoOpen, setUndoOpen] = useState(false);
  /** Bumped whenever Home is focused again, so the plan deck can re-state its true height. */
  const [focusTick, setFocusTick] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setFocusTick((n) => n + 1);
    }, []),
  );
  // Leaving Home (a tab, a pushed screen) ends the in-place menu, so coming back never finds
  // a row still dimmed with its actions out.
  useFocusEffect(
    useCallback(() => () => setHeldFood(null), []),
  );
  // Any in-app overlay — a sheet, the chat, the scanner — also ends it, even when the
  // overlay was opened from outside the page (the dock's chat button, for one).
  useEffect(
    () =>
      subscribeOverlays(() => {
        if (getOverlayCount() > 0) setHeldFood(null);
      }),
    [],
  );
  /** Minutes past midnight, kept a minute at a time while Home is on screen. */
  const [minute, setMinute] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });
  const strip = useRef<ScrollView>(null);
  const selectedDay = useSharedValue(HISTORY_DAYS - 1);
  /** Meals viewport follows the active panel's measured height in both directions. */
  const slotHeight = useSharedValue(0);
  const slotHeightSeen = useRef(false);
  const slotViewport = useAnimatedStyle(() =>
    slotHeight.value > 0 ? { height: slotHeight.value } : {},
  );

  // The plan card follows the clock, so Home has to notice the clock moving: land on the next
  // minute and keep step with it, and re-read the time whenever the app comes back to the front.
  useEffect(() => {
    const readClock = () => {
      const now = new Date();
      setMinute(now.getHours() * 60 + now.getMinutes());
    };
    let interval: ReturnType<typeof setInterval> | null = null;
    const now = new Date();
    const first = setTimeout(() => {
      readClock();
      interval = setInterval(readClock, 60_000);
    }, (60 - now.getSeconds()) * 1000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      readClock();
      // A frame animation paused while the app was away can be left part-way; re-state the deck.
      setFocusTick((n) => n + 1);
    });
    return () => {
      clearTimeout(first);
      if (interval) clearInterval(interval);
      sub.remove();
    };
  }, []);


  const sel = picked ?? today;
  const isToday = sel === today;
  const days = recentDays();

  // ── The selected day ─────────────────────────────────────────────────────
  const meals = mealsFor(sel);
  const target = Math.max(profile.targetCalories, 1);
  const waterMl = waterFor(sel);
  const waterGoal = profile.waterGoalMl ?? 2000;
  const sleepH = sleepFor(sel);
  const sleepGoal = normalizeSleepGoal(profile.sleepGoalHours);
  const weightsUpTo = weights.filter((w) => w.date <= sel && Number.isFinite(w.kg) && w.kg > 0);
  const weightNow = weightsUpTo[0];
  const weightTrail = weightsUpTo.slice(0, 8).reverse();

  // ── Plan for the selected day ────────────────────────────────────────────
  const dayIndex = weekdayIndex(sel);
  const planDay = planDayOn(plan, sel);
  const planMeals = planDay ? [...planDay.meals].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)) : [];
  const tickedIds = ticks[sel]?.meals ?? [];
  const times = mealTimesOf(profile);
  const flow: DayFlow = isToday ? dayFlow(planMeals, tickedIds, minute, times) : untimedFlow(planMeals, tickedIds, times);
  const shownMeal = flow.meal ? estimatedPlanNutrition(flow.meal) : null;
  /** The meal's plate, read against the selected day's ticks: each item crossed on its own. */
  const shownMealItems = shownMeal
    ? mealItemStates(shownMeal, ticks[sel]).map((row) => ({ id: row.id, text: row.text, done: row.done }))
    : [];

  // Diary entries plus every ticked plan meal, including ticks that wrote no entry of their own;
  // a duplicate tick is already inside `meals` (see day-metrics).
  const totals = dayEaten({ diary: meals, planMeals, tickedIds, tickedItemIds: ticks[sel]?.mealItems ?? [] });
  const eaten = totals.kcal;
  const protein = totals.protein;
  const carbs = totals.carbs;
  const fat = totals.fat;
  const left = profile.targetCalories - eaten;
  const heroFill = Math.min(eaten / target, 1);
  const heroBar = useSharedValue(heroFill);
  const heroBarReady = useRef(false);
  useEffect(() => {
    if (!heroBarReady.current) {
      heroBarReady.current = true;
      heroBar.value = heroFill;
      return;
    }
    heroBar.value = reduce ? heroFill : withTiming(heroFill, { duration: 280, easing: Easing.out(Easing.cubic) });
  }, [heroFill, heroBar, reduce]);
  const heroBarStyle = useAnimatedStyle(() => ({ width: `${heroBar.value * 100}%` }));

  // Count diary entries and ticked plan meals together. NutritionProvider sits inside PlanProvider,
  // so only screens can see both stores.
  const loggedDates = new Set<string>();
  for (let i = 0; i < historyDays; i++) {
    const d = fromKey(today);
    d.setDate(d.getDate() - i);
    const key = todayKey(d);
    // A log of any size counts, as before. A day the person ticked a plan meal on counts too,
    // with the meal still in the plan — stale tick ids stay silent.
    const hasDiary = mealsFor(key).length > 0;
    const hasTick = (ticks[key]?.meals ?? []).some((id) => (planDayOn(plan, key)?.meals ?? []).some((m) => m.id === id));
    if (hasDiary || hasTick) loggedDates.add(key);
  }
  const streak = computeStreak(loggedDates, today);

  const exerciseItems = dayWorkoutItems(planDay, dayIndex);
  const tickedExercises = ticks[sel]?.exercises ?? [];
  const progress = exerciseProgress(exerciseItems, tickedExercises);
  /** Cleared means the session was finished and dismissed. An unticked exercise opens it again. */
  const hasWorkout = exerciseItems.length > 0 && (ticks[sel]?.workoutCleared !== true || !progress.complete);
  const mealTicked = planMeals.filter((m) => tickedIds.includes(m.id)).length;
  // Meals header count: diary entries that aren't a ticked plan meal's shadow, plus the ticked
  // plan meals. Planned titles dedup by text, as the Meals card does.
  const planLoggedTexts = new Set(planMeals.filter((m) => tickedIds.includes(m.id)).map((m) => m.text));
  const loggedCount = plan
    ? planLoggedTexts.size + meals.filter((m) => !planLoggedTexts.has(m.title)).length
    : meals.length;

  // The stack, in order: the meal card in front, the workout card behind it.
  const sides: StackSide[] = [];
  if (planMeals.length > 0) sides.push("meal");
  if (hasWorkout) sides.push("workout");
  // The meal card leads while a meal is left; the workout comes forward once all are ticked or
  // on a swipe. Logging hands the front back (the tick drops the pin in plan-context).
  const pin = ticks[sel]?.workoutFront;
  const frontSide: StackSide = isToday
    ? frontCard({ allMealsDone: flow.done, workoutOpen: pin != null })
    : "meal";
  const frontIndex = Math.max(0, sides.indexOf(frontSide));
  /** The last tick has landed and today's session is done: the card gets its finished beat. */
  const completeNow = isToday && hasWorkout && progress.complete;

  const activePlanSlot = mealSlot === "Breakfast" && !planMeals.some((m) => m.slot === mealSlot) ? planMeals[0]?.slot ?? "Breakfast" : mealSlot;
  const selectMealSlot = (slot: (typeof SLOTS)[number]) => setMealSlot(slot);

  /** The person asked for the other card by throwing this one away. Only the pin's presence is
   *  read; logging or unlogging a meal clears it. */
  const pickFront = (index: number) => {
    const side = sides[index];
    if (!side) return;
    setWorkoutFront(sel, side === "workout" ? { mealId: flow.meal?.id ?? null, due: flow.due } : null);
  };

  // One tick per exercise, and the card is ticked where it stands: a tick never reorders the list
  // and never swaps the cards out from under the finger.
  const toggleExerciseItem = (id: string) => {
    haptics.select();
    tickExercise(sel, id);
  };

  /** Toggle one planned-meal item. Un-ticking a partly done whole plate removes its diary entry. */
  const toggleMealItemOnCard = (meal: PlanMeal | null, itemId: string) => {
    if (!meal) return;
    haptics.select();
    if (tickedIds.includes(meal.id)) {
      const shadow = meals.find((x) => x.label === meal.slot && x.title === meal.text && x.logId);
      if (shadow?.logId) removeLoggedMeal(shadow.logId);
    }
    tickPlanMealItem(sel, itemId);
  };

  /** A run of quick plan logs reads as one tally instead of one card per meal. */
  const mealLogRun = useRef<{ slot: string; kcal: number; at: number }[]>([]);
  const showMealLogged = (slot: string, kcal: number) =>
    showMealLoggedToast(toast, mealLogRun, slot, kcal);

  /** Keys whose write is in flight this tick; taps in one frame share the same diary state. */
  const planLogLock = useRef(new Set<string>());

  /**
   * Logs a plan meal once per day: a same-frame repeat is dropped, and a lost tick on an
   * already-logged meal only restores the tick.
   */
  const logPlanMeal = (meal: PlanMeal) => {
    const key = `${sel}|${meal.slot}|${meal.text}`;
    if (planLogLock.current.has(key)) return;
    if (meals.some((m) => m.label === meal.slot && m.title === meal.text)) {
      tickPlanMeal(sel, meal.id);
      return;
    }
    planLogLock.current.add(key);
    setTimeout(() => planLogLock.current.delete(key), 1000);
    // Stated figures when present, else the estimator's; the card passes its own meal so a
    // mid-glint clock tick cannot swap it.
    const priced = planMealNumbers(meal);
    logCustomFood({
      title: meal.text,
      kcal: priced.kcal,
      protein: priced.protein,
      carbs: priced.carbs,
      fat: priced.fat,
      slot: meal.slot,
      date: sel,
      source: "manual",
    });
    tickPlanMeal(sel, meal.id);
    showMealLogged(meal.slot, priced.kcal);
  };

  const logMeal = (meal: PlanMeal) => {
    haptics.success();
    logPlanMeal(meal);
  };

  // A finished session: let the tick land, show the card's finished state for a beat, then clear it
  // away for the day — with a short offer to bring it back. Untick anything and none of this runs.
  const celebrated = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!progress.complete) celebrated.current.delete(sel);
  }, [progress.complete, sel]);
  useEffect(() => {
    if (!completeNow || celebrated.current.has(sel)) return;
    const show = setTimeout(() => setCelebrating(true), 1200);
    const finish = setTimeout(() => {
      celebrated.current.add(sel);
      setCelebrating(false);
      clearWorkout(sel);
      setUndoOpen(true);
    }, 1200 + 1800);
    return () => {
      clearTimeout(show);
      clearTimeout(finish);
    };
  }, [completeNow, sel, clearWorkout]);

  useEffect(() => {
    if (!undoOpen) return;
    const t = setTimeout(() => setUndoOpen(false), 6000);
    return () => clearTimeout(t);
  }, [undoOpen]);

  const cards: StackCardSpec[] = [];
  if (planMeals.length > 0) {
    cards.push({
      key: "meal",
      label: "Meal",
      borderColor: flow.missed ? c.red : undefined,
      render: ({ report }) => (
        <MealCardContent
          meal={shownMeal}
          missed={flow.missed}
          title={flow.meal ? flow.meal.slot : "Plan done"}
          doneCount={mealTicked}
          totalCount={planMeals.length}
          items={shownMealItems}
          onToggleItem={(itemId) => toggleMealItemOnCard(shownMeal, itemId)}
          onLog={logMeal}
          report={report}
        />
      ),
    });
  }
  if (hasWorkout) {
    cards.push({
      key: "workout",
      label: "Workout",
      clampToDeck: true,
      render: ({ report, heightSv }) => (
        <WorkoutCardContent
          items={exerciseItems}
          doneIds={tickedExercises}
          onToggle={toggleExerciseItem}
          celebrating={celebrating && completeNow}
          heightSv={heightSv}
          report={report}
        />
      ),
    });
  }

  const undoRow = undoOpen ? (
    <Pressable
      onPress={() => {
        haptics.light();
        restoreWorkout(sel);
        setUndoOpen(false);
      }}
      accessibilityRole="button"
      accessibilityLabel="Bring the workout back"
      hitSlop={8}
      style={({ pressed }) => [styles.undoRow, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Text style={[styles.undoText, { color: c.textSecondary }]}>Workout cleared</Text>
      <Text style={[styles.undoLink, { color: c.accent }]}>Undo</Text>
    </Pressable>
  ) : null;

  const ink = c.text;
  // Each metric gets its own token so the tiles read at a glance instead of as four grey glyphs.
  // These are the same tokens the charts and sleep bars already use, so the page stays coherent.
  const metricColor = {
    calories: c.amber,
    water: c.water,
    sleep: c.sleep,
    weight: c.red,
  };
  const track = c.track;
  const headerGlass = !isLight ? c.surfaceElevated : "rgba(255,255,255,0.22)";
  const headerFill = headerGlass;
  const headerInk = "#FFFFFF";
  const glass = !isLight
    ? c.surfaceElevated
    : "rgba(255,255,255,0.2)";
  // The tiles keep the glass box; only the ink follows the mode, because the wash
  // behind them runs pale in light and deep in dark.
  const macroInk = isLight
    ? { ink: "#12151B", sub: "rgba(18,21,27,0.68)" }
    : { ink: "#FFFFFF", sub: "rgba(255,255,255,0.88)" };
  const selDate = fromKey(sel);
  const selLabel = `${WEEKDAYS[selDate.getDay()]}, ${selDate.getDate()} ${MONTHS[selDate.getMonth()]}`;
  const streakLabel = streak >= historyDays ? `${historyDays}+` : `${streak}`;

  const pickDay = (key: string) => {
    const i = days.findIndex((d) => d.key === key);
    if (i < 0 || i === selectedDay.value) return;
    haptics.select();
    selectedDay.value = i;
    setPicked(key === today ? null : key);
  };

  const unlog = (m: PlannedMeal) => {
    haptics.light();
    toggleMeal(m.id);
  };

  /** Writes the planned meal's diary entry, paired with the tick by day-metrics. */
  const logPlanned = (m: PlanMeal) => {
    haptics.success();
    logPlanMeal(m);
  };

  /** Tapping "Logged" takes the log back: the tick goes, and the diary entry the tick wrote goes
      with it. The entry is matched by title and slot, the way the list dedups the pair. */
  const unlogPlanned = (m: PlanMeal) => {
    haptics.light();
    const shadow = meals.find((x) => x.label === m.slot && x.title === m.text && x.logId);
    if (shadow?.logId) removeLoggedMeal(shadow.logId);
    tickPlanMeal(sel, m.id);
    mealLogRun.current = [];
    toast.show({ title: `${m.slot} unlogged`, body: "Removed from today’s log.", placement: "top", key: "plan-meal" });
  };

  const pct = (v: number, t: number) => Math.round((v / Math.max(t, 1)) * 100);
  const frac = (v: number, t: number) => v / Math.max(t, 1);
  // Each macro heading carries its own hue — the text-weight twins of the plan card's macro bar
  // colours — so the three tiles stop reading as one grey block.
  const macroTiles = [
    { label: "Protein", p: pct(protein, profile.targetProtein), frac: frac(protein, profile.targetProtein), g: protein, ink: c.macroProteinInk },
    { label: "Carbs", p: pct(carbs, profile.targetCarbs), frac: frac(carbs, profile.targetCarbs), g: carbs, ink: c.macroCarbsInk },
    { label: "Fat", p: pct(fat, profile.targetFat), frac: frac(fat, profile.targetFat), g: fat, ink: c.macroFatInk },
  ];

  return (
    <Screen
      wash={([c.heroFrom, c.heroTo] as const)}
      washHeight={560}
      contentStyle={styles.scrollPad}
      onPageTouch={heldFood !== null ? () => setHeldFood(null) : undefined}
    >
      {/* Header */}
      <Animated.View style={styles.header}>
        <Pressable
          onPress={() => {
            router.push({ pathname: "/settings", params: { open: "profile" } });
          }}
          accessibilityRole="button"
          accessibilityLabel={`${firstName}. Open your profile`}
          style={styles.helloRow}
        >
          {photo ? (
            <FoodImage source={{ uri: photo }} size={42} radius={21} />
          ) : (
            <View style={[styles.avatar, { backgroundColor: headerFill }]}>
              <Text style={[styles.avatarText, { color: headerInk }]}>{initial}</Text>
            </View>
          )}
          <Text style={styles.helloName} numberOfLines={1}>
            {firstName}
          </Text>
        </Pressable>
        <View style={styles.headerBtns}>
          <Pressable
            onPress={() => {
              // The streak is a logging count: it opens Analyze on the Activity card.
              activityFocusState.pending = true;
              if (activityFocusState.reveal) {
                activityFocusState.reveal();
                activityFocusState.pending = false;
              }
              router.navigate("/analyze");
            }}
            accessibilityRole="button"
            accessibilityLabel={`${streak} day streak. Opens Activity in Analyze`}
            hitSlop={6}
            style={({ pressed }) => [styles.chip, { backgroundColor: headerFill, opacity: pressed ? 0.6 : 1 }]}
          >
            <Flame size={17} color={headerInk} fill={streak > 0 ? headerInk : "none"} />
            <Text style={[styles.chipText, { color: headerInk }]}>{streakLabel}</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              router.push("/settings");
            }}
            accessibilityRole="button"
            accessibilityLabel="Open settings"
            hitSlop={6}
            style={({ pressed }) => [styles.round, { backgroundColor: headerFill, opacity: pressed ? 0.6 : 1 }]}
          >
            <Settings size={HEADER_ICON_SIZE} color={headerInk} />
          </Pressable>
        </View>
      </Animated.View>

      {/* Date strip: every day inside the history window, newest on the right. */}
      <Animated.View>
        <ScrollView
          ref={strip}
          horizontal
          showsHorizontalScrollIndicator={false}
          onContentSizeChange={() => strip.current?.scrollToEnd({ animated: false })}
          contentContainerStyle={styles.strip}
        >
          {days.map((d, di) => {
            return (
              <Pressable
                key={d.key}
                onPress={() => pickDay(d.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: d.key === sel }}
                accessibilityLabel={`${d.weekday} ${d.day}${d.key === today ? ", today" : ""}`}
                style={styles.cell}
              >
                <DayWash index={di} selected={selectedDay} />
                <DayLabels
                  day={d.day}
                  name={d.key === today ? "Today" : d.weekday}
                  index={di}
                  selected={selectedDay}
                />
              </Pressable>
            );
          })}
        </ScrollView>
      </Animated.View>

      {/* Hero number */}
      <Animated.View style={styles.hero}>
        <CountUp
          value={eaten}
          duration={HOME_COUNT_MS}
          easing={HOME_COUNT_EASING}
          start={HOME_COUNT_START}
          once
          instant={reduce || openingCountDone}
          commaGap={0.03}
          style={styles.heroNum}
        />
        <Text style={styles.heroLabel}>
          Calories
        </Text>
        {/* The scale under the bar carries the goal itself, so the bar reads as 0 → goal
            without a separate badge. Tapping it still opens Settings. */}
        <Pressable
          onPress={() => {
              router.push("/settings");
            }}
          accessibilityRole="button"
          accessibilityLabel={`Daily goal ${profile.targetCalories} calories${
            eaten > 0 ? `, ${left >= 0 ? `${left.toLocaleString()} left` : `${Math.abs(left).toLocaleString()} over`}` : ""
          }. Tap to change`}
          style={({ pressed }) => [styles.heroScaleHit, { opacity: pressed ? 0.6 : 1 }]}
        >
          <View style={styles.heroTrack}>
            <Animated.View style={[styles.heroFill, heroBarStyle, { backgroundColor: eaten / target > 1.1 ? "#FFB4A8" : "#FFFFFF" }]} />
          </View>
          <View style={styles.heroScale}>
            <Text style={styles.heroScaleText}>0</Text>
            <Text style={styles.heroScaleText}>{profile.targetCalories.toLocaleString()}</Text>
          </View>
        </Pressable>
      </Animated.View>

      <Animated.View style={styles.macroRow} onLayout={(e) => setMacroRowWidth(e.nativeEvent.layout.width)}>
        {macroTiles.map((m, i) => (
          <MacroTile
            key={m.label}
            label={m.label}
            hue={m.ink}
            pct={m.p}
            grams={Math.round(m.g)}
            frac={m.frac}
            ink={macroInk.ink}
            sub={macroInk.sub}
            glass={glass}
            track={c.tintTrack}
            delay={460 + i * 90}
            width={macroRowWidth > 0 ? (macroRowWidth - 2 * 10) / 3 : 0}
            settled={openingCountDone}
          />
        ))}
      </Animated.View>

      {!isToday && (
        <Animated.View entering={FadeInDown.duration(300)} style={styles.viewing}>
          <Text style={[styles.viewingText, { color: c.textSecondary }]}>Viewing {selLabel}</Text>
          <Pressable
            onPress={() => pickDay(today)}
            accessibilityRole="button"
            accessibilityLabel="Jump to today"
            hitSlop={8}
            style={({ pressed }) => [
              styles.viewingToday,
              { backgroundColor: c.accentSoft, opacity: pressed ? 0.68 : 1 },
            ]}
          >
            <CalendarDays size={14} color={c.accent} strokeWidth={2.3} />
            <Text style={[styles.viewingLink, { color: c.accent }]}>Today</Text>
            <ArrowRight size={13} color={c.accent} strokeWidth={2.5} />
          </Pressable>
        </Animated.View>
      )}

      {/* Tiles */}
      <Animated.View style={styles.grid}>
        <View style={styles.tileWrap}>
        <Card style={styles.tile}>
          <View style={styles.tileHead}>
            <View style={[styles.headingIconCircle, { backgroundColor: "rgba(240,171,37,0.13)" }]}>
              <CaloriesIcon size={18} color={metricColor.calories} />
            </View>
            <Text style={[styles.tileTitle, { color: ink }]}>Calories</Text>
          </View>
          <View style={styles.tileBody}>
            <View>
              <CountUp
                value={eaten}
                duration={HOME_COUNT_MS}
                easing={HOME_COUNT_EASING}
                start={HOME_COUNT_START}
                once
                instant={reduce || openingCountDone}
                style={[styles.tileNum, { color: ink }]}
              />
              <Text style={[styles.tileUnit, { color: c.textSecondary }]}>kcal</Text>
            </View>
            <ProgressRing size={54} stroke={7} progress={eaten / target} color={metricColor.calories} track={track} once />
          </View>
        </Card>
        </View>

        <Pressable
          disabled={!isToday}
          onPress={() => {
            if (profile.glassMl) {
              haptics.success();
              logWater(profile.glassMl);
            } else {
              haptics.light();
              setWaterOpen(true);
            }
          }}
          onLongPress={() => {
            haptics.light();
            setWaterOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Water ${(waterMl / 1000).toFixed(1)} of ${(waterGoal / 1000).toFixed(1)} litres${
            isToday
              ? profile.glassMl
                ? `. Tap to add ${profile.glassMl} ml. Hold to log another amount`
                : ". Tap to log water"
              : ""
          }`}
          style={({ pressed }) => [styles.tileWrap, { opacity: pressed ? 0.85 : 1 }]}
        >
          <Card style={styles.tile}>
            <View style={styles.tileHead}>
              <View style={[styles.headingIconCircle, { backgroundColor: c.waterSoft }]}>
                <WaterIcon size={18} color={metricColor.water} />
              </View>
              <Text style={[styles.tileTitle, { color: ink }]}>Water</Text>
            </View>
            <View style={styles.tileBody}>
              <View>
                <CountUp
                  value={waterMl}
                  duration={HOME_COUNT_MS}
                  easing={HOME_COUNT_EASING}
                  start={HOME_COUNT_START}
                  once
                  instant={reduce || openingCountDone}
                  style={[styles.tileNum, { color: ink }]}
                />
                <Text style={[styles.tileUnit, { color: c.textSecondary }]}>ml</Text>
              </View>
              <View>
                <ProgressRing size={54} stroke={7} progress={waterMl / waterGoal} color={metricColor.water} track={track} once />
                {lastWaterLog && (
                  <WaterPop
                    key={lastWaterLog.at}
                    at={lastWaterLog.at}
                    color={metricColor.water}
                    ink={c.onLime}
                    amount={lastWaterLog.ml}
                  />
                )}
              </View>
            </View>
          </Card>
        </Pressable>

        <Pressable
          onPress={() => {
            haptics.light();
            setSleepOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={sleepH ? `Sleep ${formatSleep(sleepH)}. Tap to change` : "No sleep logged. Tap to log"}
          style={({ pressed }) => [styles.tileWrap, { opacity: pressed ? 0.85 : 1 }]}
        >
          <Card style={styles.tile}>
            <View style={styles.tileHead}>
              <View style={[styles.headingIconCircle, { backgroundColor: "rgba(123,105,229,0.12)" }]}>
                <SleepIcon size={16.5} color={metricColor.sleep} />
              </View>
              <Text style={[styles.tileTitle, { color: ink }]}>Sleep</Text>
            </View>
            <View style={styles.tileBody}>
              {sleepH ? (
                <View>
                  <CountUp
                    value={sleepH}
                    decimals={1}
                    duration={HOME_COUNT_MS}
                    easing={HOME_COUNT_EASING}
                    start={HOME_COUNT_START}
                    once
                    instant={reduce || openingCountDone}
                    style={[styles.tileNum, { color: ink }]}
                  />
                  <Text style={[styles.tileUnit, { color: c.textSecondary }]}>hrs</Text>
                </View>
              ) : (
                <SleepLogHint />
              )}
              <ProgressRing
                size={54}
                stroke={7}
                progress={sleepH ? sleepH / sleepGoal : 0}
                color={c.sleep}
                track={track}
                once
              />
            </View>
          </Card>
        </Pressable>

        <Pressable
          disabled={!isToday}
          onPress={() => {
            haptics.light();
            setWeighOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={weightNow ? `Weight ${weightNow.kg} kilograms${isToday ? ". Tap to weigh in" : ""}` : "No weigh-ins yet. Tap to weigh in"}
          style={({ pressed }) => [styles.tileWrap, { opacity: pressed ? 0.85 : 1 }]}
        >
          <Card style={styles.tile}>
            <View style={styles.tileHead}>
              <View style={[styles.headingIconCircle, { backgroundColor: "rgba(239,90,69,0.12)" }]}>
                <WeightIcon size={18} color={metricColor.weight} />
              </View>
              <Text style={[styles.tileTitle, { color: ink }]}>Weight</Text>
            </View>
            <View style={styles.tileBody}>
              <View style={styles.weightStack}>
                {weightTrail.length > 1 ? (
                  <Sparkline values={weightTrail.map((w) => w.kg)} color={metricColor.weight} track={track} height={30} />
                ) : null}
                <View>
                  {weightNow ? (
                    <CountUp
                      value={weightNow.kg}
                      decimals={1}
                      duration={HOME_COUNT_MS}
                      easing={HOME_COUNT_EASING}
                      start={HOME_COUNT_START}
                      once
                      instant={reduce || openingCountDone}
                      style={[styles.tileNum, { color: ink }]}
                    />
                  ) : (
                    <Text style={[styles.tileNum, styles.tileEmpty, { color: c.textTertiary }]}>Not set</Text>
                  )}
                  <Text style={[styles.tileUnit, { color: c.textSecondary }]}>kg</Text>
                </View>
              </View>
            </View>
          </Card>
        </Pressable>
      </Animated.View>

      {/* Plan */}
      <Animated.View style={styles.planSection}>
        {!plan ? (
          isToday && (
            <Card style={styles.planCard}>
              <Text style={[styles.sectionTitle, { color: c.text }]}>Follow a plan?</Text>
              <Text style={[styles.planSub, { color: c.textSecondary }]}>Paste one or build your own. Noeur tracks how well you stick to it.</Text>
              <View style={styles.planBtns}>
                <Pressable
                  onPress={() => router.push({ pathname: "/plans", params: { start: "paste" } })}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.planBtn, { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 }]}
                >
                  <ClipboardPaste size={16} color={c.onAccent} />
                  <Text style={[styles.planBtnText, { color: c.onAccent }]}>Paste</Text>
                </Pressable>
                <Pressable
                  onPress={() => router.push({ pathname: "/plans", params: { start: "build" } })}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.planBtn, { backgroundColor: c.backgroundElement, opacity: pressed ? 0.85 : 1 }]}
                >
                  <Plus size={16} color={c.text} />
                  <Text style={[styles.planBtnText, { color: c.text }]}>Build</Text>
                </Pressable>
              </View>
            </Card>
          )
        ) : cards.length > 0 ? (
          <CardStack cards={cards} frontIndex={frontIndex} onFrontChange={pickFront} nudge={isToday} footer={undoRow} remeasure={focusTick} />
        ) : null}
      </Animated.View>

      {/* The Meals header counts what the card below shows as eaten: plan meals ticked on the
          Plans page carry no diary entry (the tick is the log), so counting entries alone read
          "Nothing logged" right above a "Logged" chip. Entries whose title matches a ticked
          plan meal are that same tick's shadow — the card already dedups them (plannedTitles). */}
      <Animated.View>
        <View style={styles.sectionHead}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>Meals</Text>
          <Text style={[styles.sectionSub, { color: c.textSecondary }]}>
            {loggedCount === 0 ? "Nothing logged" : `${loggedCount} logged`}
          </Text>
        </View>
        <Card padded={false} style={styles.meals}>
          {plan ? (
            <SlotTabs
              value={activePlanSlot}
              onChange={selectMealSlot}
              style={styles.mealNav}
            />
          ) : null}
          <Animated.View style={plan ? [styles.slotViewport, slotViewport] : undefined}>
          {SLOTS.filter((slot) => !plan || slot === activePlanSlot).map((slot, si) => {
            const planned = planMeals.filter((m) => m.slot === slot);
            const tickedPlanned = planned.filter((m) => tickedIds.includes(m.id));
            const plannedTitles = new Set(tickedPlanned.map((m) => m.text));
            const items = meals.filter((m) => m.label === slot && !(plan && plannedTitles.has(m.title)));
            // Read the slot total from day-metrics: it includes ticked plan meals and partly
            // crossed plates.
            const partialPlanned = planned.filter(
              (m) => !tickedIds.includes(m.id) && mealItemStates(m, ticks[sel]).some((row) => row.done),
            );
            const loggedItems = items.length + tickedPlanned.length + partialPlanned.length;
            const slotKcal = dayEaten({
              diary: meals.filter((m) => m.label === slot),
              planMeals: planned,
              tickedIds,
              tickedItemIds: ticks[sel]?.mealItems ?? [],
            }).kcal;
            const content = (
              <View
                key={slot}
                onLayout={
                  plan
                    ? (e) => {
                        // Straight from layout, so the glide starts as the new panel lands, in
                        // step with its crossfade. The first measurement is the resting height.
                        const height = e.nativeEvent.layout.height;
                        if (height <= 0) return;
                        if (!slotHeightSeen.current) {
                          slotHeightSeen.current = true;
                          slotHeight.value = height;
                          return;
                        }
                        // Match the panel crossfade: the shrink lands with the leaving
                        // panel's 180ms exit, the growth with the 260ms entrance. Ease-out
                        // moves on the first frame, so the card answers the tap at once.
                        const shrinking = height < slotHeight.value;
                        slotHeight.value = reduce
                          ? height
                          : withTiming(height, {
                              duration: shrinking ? 180 : 260,
                              easing: Easing.out(Easing.cubic),
                            });
                      }
                    : undefined
                }
                style={[
                  styles.slot,
                  si > 0 && !plan && { borderTopColor: c.separator, borderTopWidth: StyleSheet.hairlineWidth },
                  // With rows, the bottom inset lives inside the last row (see `last`) so the grey
                  // held wash runs all the way to the card's edge instead of stopping above it.
                  items.length > 0 && { paddingBottom: 0 },
                  items.length === 0 && planned.length > 0 && { paddingBottom: 16 },
                ]}
              >
                <View style={styles.slotTop}>
                  <View style={styles.slotTitles}>
                    <Text style={[styles.slotName, { color: c.text }]}>{slot}</Text>
                    <Text style={[styles.slotCount, { color: c.textSecondary }]}>
                      {loggedItems > 0
                        ? `${loggedItems} food ${loggedItems === 1 ? "item" : "items"}`
                        : plan && planned.length === 0
                          ? "Not included in this plan"
                          : "Nothing logged"}
                    </Text>
                  </View>
                  {loggedItems > 0 ? (
                    <Animated.View
                      style={styles.kcalBlock}
                      entering={reduce ? undefined : slotKcalEnter}
                      exiting={reduce ? undefined : FadeOut.duration(140)}
                    >
                      <RollingNumber
                        value={Math.round(slotKcal)}
                        format={formatSlotKcal}
                        height={SLOT_KCAL_LINE}
                        textStyle={[styles.slotKcal, { color: c.text }]}
                        commaGap={0.1}
                      />
                      <Text style={[styles.kcalUnit, { color: c.textSecondary }]}>kcal</Text>
                    </Animated.View>
                  ) : null}
                </View>
                {isToday ? (
                  <Pressable
                    onPress={() => {
                      haptics.select();
                      // Open with search focused: this button means "find food", not "browse".
                      // The timestamp keeps the param unique so a second tap still re-opens it.
                      router.push({
                        pathname: "/food",
                        params: { date: sel, slot, search: String(Date.now()) },
                      });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Add food to ${slot}`}
                    style={({ pressed }) => [
                      styles.addBar,
                      {
                        // A filled control rather than an empty outline: the selected-surface
                        // token carries the colour sampled from the segmented rail. The rail
                        // draws no stroke, so the hairline rides light mode only.
                        backgroundColor: c.backgroundSelected,
                        borderColor: isLight ? c.separator : "transparent",
                        opacity: pressed ? 0.6 : 1,
                      },
                    ]}
                  >
                    <Plus size={16} color={c.text} strokeWidth={2.4} />
                    <Text style={[styles.addBarText, { color: c.text }]}>Add food</Text>
                  </Pressable>
                ) : null}
                {plan && planned.length > 0 ? (
                  <Text style={[styles.foodLabel, styles.foodLabelPlanned, { color: c.textTertiary }]}>Planned</Text>
                ) : null}
                {plan && planned.map((m) => {
                  const done = tickedIds.includes(m.id);
                  // The plate's items, crossed one by one — the same rows the card on top and the
                  // Plans page speak; the Log pill still means the whole meal.
                  const rows = mealItemStates(m, ticks[sel]);
                  return (
                    <PlannedPlate
                      key={m.id}
                      done={done}
                      rows={rows}
                      mealText={m.text}
                      textColor={c.text}
                      mark={c.ring}
                      green={c.green}
                      onToggleItem={(id) => toggleMealItemOnCard(m, id)}
                      trailing={
                        done ? (
                          <Pressable
                            onPress={() => unlogPlanned(m)}
                            accessibilityRole="button"
                            accessibilityLabel={`Unlog ${m.text}`}
                            hitSlop={6}
                            style={({ pressed }) => [styles.planLog, { backgroundColor: c.greenSoft, opacity: pressed ? 0.65 : 1 }]}
                          >
                            <Text style={[styles.planLogText, { color: c.greenText }]}>Logged</Text>
                          </Pressable>
                        ) : isToday ? (
                          <Pressable
                            onPress={() => logPlanned(m)}
                            accessibilityRole="button"
                            accessibilityLabel={`Log ${m.text}`}
                            hitSlop={6}
                            style={({ pressed }) => [styles.planLog, { backgroundColor: c.ringSoft, opacity: pressed ? 0.65 : 1 }]}
                          >
                            <Text style={[styles.planLogText, { color: c.ring }]}>Log</Text>
                          </Pressable>
                        ) : null
                      }
                    />
                  );
                })}
                {items.length > 0 ? (
                  <Text style={[styles.foodLabel, plan && planned.length > 0 && styles.foodLabelAfter, { color: c.textTertiary }]}>Logged</Text>
                ) : null}
                {items.map((m, index) => (
                  <MealFoodRow
                    key={m.id}
                    meal={m}
                    divided={index > 0}
                    last={index === items.length - 1}
                    held={heldFood === m.id}
                    onHold={isToday ? () => setHeldFood(m.id) : undefined}
                    onRelease={() => setHeldFood(null)}
                    onRemove={
                      isToday
                        ? () => {
                            setHeldFood(null);
                            unlog(m);
                          }
                        : undefined
                    }
                    onEdit={
                      isToday
                        ? () => {
                            setHeldFood(null);
                            setEditingFood(m);
                          }
                        : undefined
                    }
                  />
                ))}
              </View>
            );
            return plan ? (
              <Animated.View
                key={slot}
                entering={FadeInRight.duration(260)}
                exiting={FadeOutLeft.duration(180)}
              >
                {content}
              </Animated.View>
            ) : content;
          })}
          </Animated.View>
        </Card>
      </Animated.View>

      {editingFood ? (
        <EditFoodSheet
          key={editingFood.id}
          meal={editingFood}
          onClose={() => setEditingFood(null)}
          onSave={(patch) => {
            updateLoggedMeal(editingFood.logId ?? editingFood.id, patch);
            haptics.success();
            setEditingFood(null);
          }}
        />
      ) : null}
      <WeightSheet visible={weighOpen} onClose={() => setWeighOpen(false)} />
      <SleepSheet visible={sleepOpen} onClose={() => setSleepOpen(false)} date={sel} goalHours={sleepGoal} />
      <WaterSheet visible={waterOpen} onClose={() => setWaterOpen(false)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollPad: { paddingBottom: MASCOT_CLEARANCE },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  helloRow: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 17, fontWeight: "600", color: "#FFFFFF" },
  helloName: { fontSize: 17, fontWeight: "600", color: "#FFFFFF", maxWidth: 160 },
  headerBtns: { flexDirection: "row", alignItems: "center", gap: 8 },
  chip: {
    height: HEADER_BUTTON_SIZE,
    paddingHorizontal: 15,
    borderRadius: HEADER_BUTTON_SIZE / 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chipText: { fontSize: 16, fontWeight: "600", color: "#FFFFFF" },
  round: {
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    borderRadius: HEADER_BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },

  strip: { paddingHorizontal: 0, gap: 6, paddingVertical: 4 },
  cell: { width: CELL, paddingVertical: 8, borderRadius: 18, alignItems: "center", gap: 2 },
  dayMark: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.28)" },
  cellWeekday: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#FFFFFF",
    textShadowColor: "rgba(0,0,0,0.15)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  cellDay: {
    color: "#FFFFFF",
    fontWeight: "600",
    textShadowColor: "rgba(0,0,0,0.15)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },

  hero: { alignItems: "center", marginTop: 22 },
  heroNum: { fontSize: 96, fontWeight: "500", color: "#FFFFFF", letterSpacing: -1.92, lineHeight: 104 },
  heroLabel: { fontSize: 20, fontWeight: "600", color: "#FFFFFF", marginTop: 8 },
  heroScaleHit: { width: "62%", marginTop: 20, gap: 8 },
  heroTrack: { width: "100%", height: 5, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.25)", overflow: "hidden" },
  heroFill: { height: 5, borderRadius: 3 },
  heroScale: { flexDirection: "row", justifyContent: "space-between" },
  heroScaleText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "rgba(255,255,255,0.92)",
    textShadowColor: "rgba(0,0,0,0.15)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },

  macroRow: { flexDirection: "row", gap: 10, marginTop: 26 },
  macro: { flex: 1, borderRadius: 20, paddingVertical: 14, alignItems: "center", gap: 2 },
  macroLabel: { fontSize: 12.5, fontWeight: "600", letterSpacing: 0.15 },
  macroVal: { ...statNumber(22), transform: [{ translateX: 3 }] },
  macroG: { fontSize: 11.5, fontWeight: "600", letterSpacing: 0.15 },

  viewing: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 16, paddingHorizontal: 4 },
  viewingText: { ...TYPE.label },
  viewingToday: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999 },
  viewingLink: { fontSize: 12.5, fontWeight: "600", letterSpacing: 0.2 },

  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 22 },
  tileWrap: { width: "47.5%", flexGrow: 1 },
  tile: { flex: 1, gap: 14, padding: 16, borderRadius: 24 },
  tileHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  headingIconCircle: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  tileTitle: { ...TYPE.cardTitle },
  tileBody: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 8, minHeight: 56 },
  tileNum: { ...statNumber(26), marginLeft: -2, transform: [{ translateX: 4 }] },
  tileEmpty: { fontSize: 15, fontWeight: "600", letterSpacing: 0, marginLeft: 0 },
  tileUnit: { fontSize: 12.5, fontWeight: "600", transform: [{ translateX: 4 }] },
  waterPop: { position: "absolute", left: -24, right: -24, top: 17, alignItems: "center" },
  waterPopPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  waterPopText: { fontSize: 12, fontWeight: "600", letterSpacing: 0.15 },
  weightStack: { flex: 1, gap: 2 },

  planSection: { marginTop: 26 },
  planCard: { gap: 18, borderRadius: 24, paddingHorizontal: 18, paddingVertical: 19, overflow: "hidden" },
  planSub: { fontSize: 13.5, fontWeight: "600", lineHeight: 19 },
  planBtns: { flexDirection: "row", gap: 10 },
  planBtn: { flex: 1, height: 44, borderRadius: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  planBtnText: { fontSize: 14, fontWeight: "600", letterSpacing: 0.15 },

  undoRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 4 },
  undoText: { ...TYPE.meta },
  undoLink: { fontSize: 12.5, fontWeight: "600", letterSpacing: 0.2 },
  sectionHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: 26, marginBottom: 12 },
  sectionTitle: { fontSize: 19, fontWeight: "600", letterSpacing: -0.19 },
  sectionSub: { ...TYPE.label },
  meals: { borderRadius: 24, overflow: "hidden" },
  /** Clips the leaving panel while the card animates to the next slot's height. */
  slotViewport: { overflow: "hidden" },
  mealNav: { marginHorizontal: 12, marginTop: 10, marginBottom: 2 },
  slot: { paddingTop: 16, paddingBottom: 8 },
  slotTop: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, marginBottom: 14 },
  slotTitles: { flex: 1, gap: 2 },
  slotName: { fontSize: 20, fontWeight: "600", letterSpacing: -0.3 },
  slotCount: { fontSize: 13, fontWeight: "500" },
  kcalBlock: { alignItems: "flex-end" },
  slotKcal: { ...statNumber(26) },
  kcalUnit: { fontSize: 12, fontWeight: "500", marginTop: -2 },
  addBar: { height: 44, borderRadius: 22, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginHorizontal: 16, marginBottom: 16 },
  addBarText: { fontSize: 15, fontWeight: "600" },
  foodLabel: { ...TYPE.uppercaseLabel, paddingHorizontal: 16, marginBottom: 2 },
  foodLabelPlanned: { marginBottom: 16 },
  foodLabelAfter: { marginTop: 16 },
  plannedItem: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 36, paddingHorizontal: 16 },
  plannedMarker: { width: 4, borderRadius: 2, alignSelf: "stretch", overflow: "hidden" },
  plannedFill: { position: "absolute", top: 0, left: 0, right: 0 },
  plannedText: { flex: 1, fontSize: 14, fontWeight: "600", lineHeight: 19 },
  /** A plate's items in the Meals list: the same rows without the row's flex, plus air to tap. */
  plannedBody: { flex: 1, gap: 3 },
  plannedItemRow: { paddingVertical: 2 },
  plannedItemText: { fontSize: 14, fontWeight: "600", lineHeight: 19 },
  planLog: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  planLogText: { fontSize: 12, fontWeight: "600", letterSpacing: 0.15 },
  item: { position: "relative" },
  /** The card's bottom breathing room, owned by the last row so the held tint covers it. */
  itemLast: { paddingBottom: 8 },
  itemDivider: { position: "absolute", top: 0, left: 16, right: 16, height: StyleSheet.hairlineWidth },
  itemPress: { paddingVertical: 14, paddingHorizontal: 16 },
  itemBody: { flexDirection: "row", alignItems: "center", gap: 12 },
  itemMain: { flex: 1, minWidth: 0, gap: 1 },
  itemTitle: LIST_ITEM_NAME,
  itemAmount: { fontSize: 13, fontWeight: "500" },
  itemMeta: { fontSize: 13, fontWeight: "500" },
  itemActions: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  itemAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  itemActionText: { ...TYPE.action },
  swipeDelete: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    overflow: "hidden",
  },
  swipeDeleteText: { fontSize: 12, fontWeight: "700" },
  editField: { gap: 6, marginBottom: 14 },
  editLabel: { ...TYPE.label },
  editInput: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, minHeight: 48, fontSize: 16, fontWeight: "500" },
  editSave: { height: 52, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  editSaveText: { fontSize: 17, fontWeight: "600" },
});
