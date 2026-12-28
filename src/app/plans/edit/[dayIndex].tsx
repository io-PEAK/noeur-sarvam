import { GlassFace } from "@/components/ui/card";
import StandardEditDay from "@/components/standard/plans-edit";
import { GlassIconButton } from "@/components/ui/glass-icon-button";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { Copy } from "lucide-react-native";
import { useLocalSearchParams, router } from "expo-router";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { PageHeader } from "@/components/ui/page-header";
import { ClipViewport, useClipInset } from "@/components/ui/clip-viewport";
import { useReduceMotion } from "@/components/ui/ai-status";
import { PageWash } from "@/components/ui/screen";
import { usePlanUndo, useToast } from "@/components/ui/toast-provider";
import { dismissKeyboard, useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/theme/theme-context";
import { WEEKDAYS, planVersionOn, planWithDays, type PlanDay } from "@/data/plan";
import { MealsSide } from "@/components/edit-meals";
import { WorkoutSide } from "@/components/edit-workout";
import { CopySheet } from "@/components/copy-day-sheet";
import { MoveFoodSheet } from "@/components/move-food-sheet";
import { RollingNumber } from "@/components/ui/rolling-number";
import { Meter } from "@/components/ui/meter";
import { SelectedDayFace } from "@/components/ui/liquid-glass";
import { copyDay, formatDayNames } from "@/lib/copy-day";
import { mondayOf, moveFoodLine, nextMondayOf, type FoodSpot, type MoveWeek } from "@/lib/move-food";
import {
  applyDayUpdate,
  cloneDays,
  createDayHandle,
  createParkedWorkouts,
  isWeekDirty,
  resolveDayIndex,
  type DayHandle,
} from "@/lib/week-draft";
import { splitFoods } from "@/lib/foods";
import type { Slot } from "@/data/slots";
import { estimateMeal } from "@/lib/nutrition-estimator";
import { useNutrition } from "@/data/nutrition-context";
import { usePlan } from "@/data/plan-context";
import { useAuth } from "@/auth/AuthContext";
import { usePlanEditorVoice } from "@/lib/plan-editor-voice";
import { voiceUserContext } from "@/lib/voice-agent";
import { EditorVoiceOrb } from "@/components/editor-voice-orb";
import { haptics } from "@/lib/haptics";
import { useHideDock } from "@/components/dock-visibility";
import { useBackClose, usePortal } from "@/components/ui/overlay-host";
import { Radius, glassMetrics, HEADER_ICON_SIZE } from "@/constants/theme";
import { TYPE } from "@/constants/typography";

/** Height of the totals line; the reels and the target share it so nothing shifts. */
const MACRO_LINE = 30;

function GlassEditDayPage() {
  useHideDock();
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const insets = useSafeAreaInsets();
  const clipInset = useClipInset();
  const kb = useKeyboardHeight();
  const { dayIndex: dayIndexParam, side: sideParam } = useLocalSearchParams<{ dayIndex: string; side?: string }>();
  const dayIndex = Math.max(0, Math.min(6, parseInt(dayIndexParam ?? "0", 10) || 0));
  const { plan, savePlan } = usePlan();
  const { user, getIdToken } = useAuth();
  const { profile } = useNutrition();
  const toast = useToast();
  const isTemplate = !!plan?.dailyTemplate;
  const [index, setIndex] = useState(dayIndex);
  // Defer the per-day editor remount so the week marker moves on tap and the list follows after paint.
  const contentIndex = useDeferredValue(index);
  const activeIndex = resolveDayIndex(isTemplate, contentIndex);
  // Week this screen edits. Saving writes a template starting this Monday, so past weeks keep the
  // meals they actually had (see planWithDays).
  const weekStart = useMemo(() => mondayOf(new Date()), []);
  const currentDays = plan ? (planVersionOn(plan, weekStart)?.days ?? plan.days) : null;
  // One draft per weekday, so moving along the week keeps edits that aren't saved yet.
  const [drafts, setDrafts] = useState<PlanDay[] | null>(() =>
    currentDays ? cloneDays(currentDays) : null,
  );
  const side = sideParam === "workout" ? "workout" : "meals";
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [moving, setMoving] = useState<{ dayIndex: number; slot: Slot; index: number; food: string } | null>(null);
  const [weekAsk, setWeekAsk] = useState<{ spot: FoodSpot; slot: Slot; dayIndex: number } | null>(null);

  if (plan && !drafts) {
    setDrafts(cloneDays(currentDays ?? plan.days));
  }

  const day = drafts?.[activeIndex] ?? EMPTY_DAY;
  const selectedDay = drafts?.[isTemplate ? 0 : index] ?? EMPTY_DAY;
  // The window does not resize for the keyboard, so the form takes the keyboard height and hides
  // the week strip and totals while typing. That keeps the search field and results above the keyboard.
  const writing = kb > 0;
  const setDay: React.Dispatch<React.SetStateAction<PlanDay>> = useCallback(
    (updater) => setDrafts((prev) => applyDayUpdate(prev, activeIndex, updater)),
    [activeIndex],
  );
  // The workout list follows the tapped day; the meal list is deferred, so this avoids a stale day.
  const shownIndex = resolveDayIndex(isTemplate, index);
  const setShownDay: React.Dispatch<React.SetStateAction<PlanDay>> = useCallback(
    (updater) => setDrafts((prev) => applyDayUpdate(prev, shownIndex, updater)),
    [shownIndex],
  );
  const { onUndo, clear: clearUndo } = usePlanUndo();
  const [parkedWorkouts] = useState(createParkedWorkouts);
  const activeHandle = useMemo<DayHandle>(
    () => createDayHandle({ index: activeIndex, update: setDay, parked: parkedWorkouts }),
    [activeIndex, setDay, parkedWorkouts],
  );
  const shownHandle = useMemo<DayHandle>(
    () => createDayHandle({ index: shownIndex, update: setShownDay, parked: parkedWorkouts }),
    [shownIndex, setShownDay, parkedWorkouts],
  );
  const dirty = useMemo(() => isWeekDirty(drafts, currentDays), [drafts, currentDays]);
  const voice = usePlanEditorVoice({
    mode: side === "workout" ? "workout" : "diet",
    planId: plan?.id ?? "plan",
    drafts,
    setDrafts,
    index: activeIndex,
    setIndex,
    getToken: getIdToken,
    userId: user?.uid ?? "",
    onSave: () => save(),
    userContext: voiceUserContext(profile),
    userName: user?.displayName ?? profile.name ?? "",
  });
  // The collapsed orb sits in the footer band beside Save so it never covers row controls;
  // the expanded panel floats above the footer.
  const orbBottom = Math.max(insets.bottom, 12);
  const orbExpandedBottom = 10 + 24 + 52 + Math.max(insets.bottom, 12) + 12;

  // The "Unsaved" line is part of the layout. Growing and fading it in keeps the card's lower edge
  // from jumping when it appears.
  const showUnsaved = dirty && !saveError;
  const unsavedReveal = useSharedValue(0);
  useEffect(() => {
    const next = showUnsaved ? 1 : 0;
    unsavedReveal.value = reduce ?
      next :
      withTiming(next, { duration: 220, easing: Easing.out(Easing.cubic) });
  }, [reduce, showUnsaved, unsavedReveal]);
  const unsavedStyle = useAnimatedStyle(() => ({
    opacity: unsavedReveal.value,
    transform: [{ translateY: (1 - unsavedReveal.value) * 4 }],
  }));

  /** Hand one food line to the move sheet. */
  const openMove = useCallback(
    (slot: Slot, foodIndex: number) => {
      const meal = drafts?.[activeIndex]?.meals.find((m) => m.slot === slot);
      const food = meal ? splitFoods(meal.text)[foodIndex] : undefined;
      if (!food) return;
      haptics.light();
      setMoving({ dayIndex: activeIndex, slot, index: foodIndex, food });
    },
    [drafts, activeIndex],
  );

  const dates = useMemo(() => weekDates(), []);
  const title = isTemplate ? "Every day" : WEEKDAYS[index];
  const todayIndex = new Date().getDay() === 0 ? 6 : new Date().getDay() - 1;
  const isToday = !isTemplate && index === todayIndex;
  const totals = useMemo(() => dayTotals(selectedDay), [selectedDay]);
  const calorieTarget = profile.targetCalories;
  const proteinTarget = profile.targetProtein;
  const hasCalorieTarget = calorieTarget > 0;
  const hasProteinTarget = proteinTarget > 0;

  const back = () => {
    dismissKeyboard();
    if (dirty) setDiscard(true);
    else if (router.canGoBack()) router.back();
    else router.dismissTo("/plans");
  };

  const save = async (): Promise<boolean> => {
    if (!plan || saving) return false;
    dismissKeyboard();
    setSaving(true);
    setSaveError(false);
    try {
      const days = drafts ?? currentDays ?? plan.days;
      await savePlan(planWithDays(plan, days.map((day, index) => ({ index, day })), weekStart));
      setDrafts(cloneDays(days));
      haptics.success();
      clearUndo();
      toast.success({
        title: "Plan saved",
        body: isTemplate ? "Every day is up to date." : `${title} is up to date.`,
      });
      return true;
    } catch {
      setSaveError(true);
      return false;
    } finally {
      setSaving(false);
    }
  };

  if (!plan) return null;

  return (
    <View style={[styles.root, { backgroundColor: c.background, paddingBottom: writing ? kb : 0 }]}>
      <PageWash />
      <PageHeader
        title={title}
        tag={isTemplate ? undefined : isToday ? "Today" : formatDayDate(dates[index])}
        onBack={back}
        right={
          isTemplate ? null : (
            <GlassIconButton
              onPress={() => setCopyOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Copy this day to other days"
              hitSlop={8}
            >
              <Copy size={HEADER_ICON_SIZE} color={c.text} strokeWidth={2.2} />
            </GlassIconButton>
          )
        }
      />

      {!writing && !isTemplate ? (
        <View style={styles.week}>
          <View style={styles.weekHead}>
            <View style={[styles.weekRule, { backgroundColor: c.separator }]} />
            <Text style={[styles.weekRange, { color: c.textTertiary }]}>
              {formatWeekRange(dates)}
            </Text>
            <View style={[styles.weekRule, { backgroundColor: c.separator }]} />
          </View>
          <View style={styles.weekRow}>
            {WEEKDAYS.map((name, i) => {
              const selected = i === index;
              const today = i === todayIndex;
              return (
                <Pressable
                  key={`${name}-${i}`}
                  onPress={() => {
                    if (i === index) return;
                    haptics.select();
                    dismissKeyboard();
                    setIndex(i);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${name}${today ? ", today" : ""}, ${formatDayDate(dates[i])}`}
                  style={styles.weekCell}
                >
                  <Text style={[styles.weekLetter, { color: selected ? c.text : c.textTertiary }]}>
                    {name.slice(0, 1)}
                  </Text>
                  <View style={styles.weekNumWrap}>
                    {selected ? (
                      <View style={[styles.weekCircle, { backgroundColor: c.accent }]}><SelectedDayFace radius={18} /></View>
                    ) : null}
                    <Text
                      style={[
                        styles.weekNumText,
                        { color: selected ? c.onAccent : today ? (c.lime) : c.textSecondary },
                      ]}
                    >
                      {dates[i].getDate()}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {!writing && side === "meals" ? (
        <View style={[styles.macroCard, c.glass && c.mode === "light" && { borderRadius: Radius.group }, { backgroundColor: c.glass && c.mode === "light" ? c.surface : c.mode === "light" ? "#FFFFFFED" : c.surfaceElevated, borderColor: c.glass && c.mode === "light" ? "transparent" : c.hairline }]}>
          {c.glass && c.mode === "light" && <GlassFace radius={Radius.group} />}
          <View style={styles.macroCol}>
            <Text style={[styles.macroLabel, { color: c.textSecondary }]}>Calories</Text>
            <View style={styles.macroValueRow}>
              <RollingNumber
                value={totals.kcal}
                format={formatKcal}
                height={MACRO_LINE}
                textStyle={[styles.macroValue, { color: c.text }]}
              />
              {hasCalorieTarget ? (
                <>
                  <Text style={[styles.macroSlash, { color: c.textTertiary }]}>/</Text>
                  <Text style={[styles.macroTarget, { color: c.textSecondary }]}>
                    {calorieTarget.toLocaleString("en-US")}
                  </Text>
                </>
              ) : null}
              <Text style={[styles.macroUnit, { color: c.textTertiary }]}>kcal</Text>
            </View>
            {hasCalorieTarget ? (
              <Meter value={totals.kcal} target={calorieTarget} color={glassMetrics.calories} />
            ) : null}
          </View>
          <View style={[styles.macroRule, { backgroundColor: c.separator }]} />
          <View style={styles.macroCol}>
            <Text style={[styles.macroLabel, { color: c.textSecondary }]}>Protein</Text>
            <View style={styles.macroValueRow}>
              <RollingNumber
                value={totals.protein}
                format={formatGrams}
                height={MACRO_LINE}
                textStyle={[styles.macroValue, { color: c.text }]}
              />
              {hasProteinTarget ? (
                <>
                  <Text style={[styles.macroSlash, { color: c.textTertiary }]}>/</Text>
                  <Text style={[styles.macroTarget, { color: c.textSecondary }]}>
                    {proteinTarget.toLocaleString("en-US")}
                  </Text>
                </>
              ) : null}
              <Text style={[styles.macroUnit, { color: c.textTertiary }]}>g</Text>
            </View>
            {hasProteinTarget ? (
              <Meter value={totals.protein} target={proteinTarget} color={c.macroProtein} />
            ) : null}
          </View>
        </View>
      ) : null}

      {side === "meals" ? (
        // The pills float inside this side, so it owns its own scroll area. Memoized on the shown
        // day so a tap can move the week marker before this list remounts.
        <DayEditor
          index={activeIndex}
          day={day}
          handle={activeHandle}
          onUndo={onUndo}
          onMoveFood={isTemplate ? undefined : openMove}
          voiceSlotRequest={voice.slotRequest}
          voiceFoodQuery={voice.foodQuery}
          voiceHighlight={voice.highlight}
          onSlotChange={voice.noteSlot}
          onFoodResultsChange={voice.noteFoodResults}
        />
      ) : (
        <ClipViewport style={[styles.flex, { marginHorizontal: clipInset }]}>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <WorkoutEditor
              index={shownIndex}
              day={selectedDay}
              handle={shownHandle}
              onUndo={onUndo}
              voiceExerciseQuery={voice.exerciseQuery}
              voiceHighlight={voice.highlight}
              onExerciseResultsChange={voice.noteExerciseResults}
            />
          </ScrollView>
        </ClipViewport>
      )}

      {!writing ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Animated.View
            style={[styles.unsavedWrap, unsavedStyle, { marginRight: voice.available ? 68 : 0 }]}
            pointerEvents="none"
            accessibilityElementsHidden={!showUnsaved}
            importantForAccessibility={showUnsaved ? "auto" : "no-hide-descendants"}
          >
            <Text
              style={[styles.unsaved, { color: c.amber }]}
              accessibilityLiveRegion="polite"
            >
              Unsaved
            </Text>
          </Animated.View>
          {saveError ? (
            <View style={[styles.saveRow, { marginRight: voice.available ? 68 : 0 }]}>
              <Text style={[styles.saveError, { color: c.red }]}>Couldn’t save.</Text>
              <GlassButton tone="clear"
                onPress={() => void save()}
                accessibilityRole="button"
                accessibilityLabel="Retry save"
                style={[styles.retry, { backgroundColor: c.backgroundElement }]}
              >
                <Text style={[styles.retryText, { color: c.text }]}>Retry</Text>
              </GlassButton>
            </View>
          ) : (
            <GlassButton
              onPress={() => void save()}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel="Save daily plan"
              style={[styles.save, { backgroundColor: c.accent, marginRight: voice.available ? 68 : 0 }]}
            >
              {saving ? (
                <ActivityIndicator color={c.onAccentBlue} />
              ) : (
                <Text style={[styles.saveText, { color: c.onAccentBlue }]}>Save daily plan</Text>
              )}
            </GlassButton>
          )}
        </View>
      ) : null}

      <EditorVoiceOrb
        visible={voice.available && (!writing || voice.active)}
        expanded={voice.expanded}
        active={voice.active}
        agentState={voice.agentState}
        hasSpoken={voice.hasSpoken}
        bubbles={voice.bubbles}
        statusText={voice.statusText}
        statusKind={voice.statusKind}
        transcript={voice.transcript}
        error={voice.error}
        muted={voice.muted}
        confirmation={voice.confirmation}
        bottomOffset={writing ? 12 : orbBottom}
        expandedBottomOffset={writing ? 12 : orbExpandedBottom}
        onExpand={voice.expand}
        onMinimize={voice.minimize}
        onStart={() => void voice.start()}
        onEnd={() => void voice.stop()}
        onInterrupt={voice.interrupt}
        onToggleMute={voice.toggleMute}
        onDecideConfirmation={voice.decideConfirmation}
      />

      {copyOpen ? (
        <CopySheet
          plan={plan}
          sourceIndex={isTemplate ? 0 : index}
          tab={side}
          onClose={() => setCopyOpen(false)}
          onCopy={(targets, options) => {
            setCopyOpen(false);
            void copyToDays(targets, options);
          }}
        />
      ) : null}

      {moving ? (
        <MoveFoodSheet
          food={moving.food}
          fromSlot={moving.slot}
          dayIndex={moving.dayIndex}
          todayIndex={todayIndex}
          dates={dates}
          onClose={() => setMoving(null)}
          onMove={(target) => {
            const spot: FoodSpot = { dayIndex: moving.dayIndex, slot: moving.slot, index: moving.index };
            setMoving(null);
            // A day still ahead this week can belong to either week, so ask instead of guessing.
            if (target.week === "ask") {
              setWeekAsk({ spot, slot: target.slot, dayIndex: target.dayIndex });
            } else {
              void applyMove(spot, { dayIndex: target.dayIndex, slot: target.slot, week: target.week });
            }
          }}
        />
      ) : null}

      {weekAsk ? (
        <WeekDialog
          dayName={WEEKDAYS[weekAsk.dayIndex]}
          onCancel={() => setWeekAsk(null)}
          onPick={(week) => {
            const ask = weekAsk;
            setWeekAsk(null);
            void applyMove(ask.spot, { dayIndex: ask.dayIndex, slot: ask.slot, week });
          }}
        />
      ) : null}

      {discard ? (
        <DiscardDialog
          onKeep={() => setDiscard(false)}
          onDiscard={() => {
            setDiscard(false);
            if (router.canGoBack()) router.back();
            else router.dismissTo("/plans");
          }}
        />
      ) : null}
    </View>
  );

  async function copyToDays(targets: number[], options: { meals: boolean; workout: boolean }) {
    if (!plan) return;
    haptics.success();
    // Save the source day first so unsaved edits are persisted, then apply the copy.
    const before = drafts ?? currentDays ?? plan.days;
    const { plan: newPlan } = copyDay(
      { ...plan, days: before },
      isTemplate ? 0 : index,
      targets,
      options,
    );
    const after = newPlan.days;
    await savePlan(planWithDays(plan, after.map((day, index) => ({ index, day })), weekStart));
    setDrafts(cloneDays(after));
    const names = formatDayNames(targets);
    const part = options.meals ? "meals" : "workout";
    onUndo(`Copied ${part} to ${names}`, () => {
      void savePlan(planWithDays(plan, before.map((day, index) => ({ index, day })), weekStart));
      setDrafts(cloneDays(before));
    }, true);
  }

  /**
   * Move one food line to another meal or day.
   *
   * "This week" edits the repeating template, so the food also moves for later weeks.
   * "Next week" writes a version starting Monday and leaves this week unchanged.
   */
  async function applyMove(spot: FoodSpot, target: { dayIndex: number; slot: Slot; week: MoveWeek }) {
    if (!plan) return;
    const weekKey = target.week === "next" ? nextMondayOf(new Date()) : weekStart;
    const before =
      target.week === "this"
        ? (drafts ?? currentDays ?? plan.days)
        : (planVersionOn(plan, weekKey)?.days ?? plan.days);
    const after = moveFoodLine(before, spot, { dayIndex: target.dayIndex, slot: target.slot });
    if (after === before) return;

    await savePlan(planWithDays(plan, after.map((day, index) => ({ index, day })), weekKey));
    if (target.week === "this") setDrafts(cloneDays(after));
    haptics.success();

    const dayName = WEEKDAYS[target.dayIndex];
    onUndo(
      target.week === "next"
        ? `Moved to ${target.slot}, next ${dayName}`
        : `Moved to ${target.slot}, ${dayName}`,
      () => {
        void savePlan(planWithDays(plan, before.map((day, index) => ({ index, day })), weekKey));
        if (target.week === "this") setDrafts(cloneDays(before));
      },
      true,
    );
  }
}

const DayEditor = React.memo(function DayEditor({
  index,
  day,
  handle,
  onUndo,
  onMoveFood,
  voiceSlotRequest,
  voiceFoodQuery,
  voiceHighlight,
  onSlotChange,
  onFoodResultsChange,
}: {
  index: number;
  day: PlanDay;
  handle: DayHandle;
  onUndo: (message: string, action?: () => void) => void;
  onMoveFood?: (slot: Slot, index: number) => void;
  voiceSlotRequest?: { slot: Slot; nonce: number } | null;
  voiceFoodQuery?: { text: string; slot: Slot; nonce: number } | null;
  voiceHighlight?: { day: number; slot?: Slot; text: string; nonce: number } | null;
  onSlotChange?: (slot: Slot) => void;
  onFoodResultsChange?: (names: string[]) => void;
}) {
  return (
    <MealsSide
      key={index}
      day={day}
      handle={handle}
      onUndo={onUndo}
      onMoveFood={onMoveFood}
      voiceSlotRequest={voiceSlotRequest}
      voiceFoodQuery={voiceFoodQuery}
      voiceHighlight={voiceHighlight}
      onSlotChange={onSlotChange}
      onFoodResultsChange={onFoodResultsChange}
    />
  );
});

const WorkoutEditor = React.memo(function WorkoutEditor({
  index,
  day,
  handle,
  onUndo,
  voiceExerciseQuery,
  voiceHighlight,
  onExerciseResultsChange,
}: {
  index: number;
  day: PlanDay;
  handle: DayHandle;
  onUndo: (message: string, action?: () => void) => void;
  voiceExerciseQuery?: { text: string; nonce: number } | null;
  voiceHighlight?: { day: number; text: string; nonce: number } | null;
  onExerciseResultsChange?: (names: string[]) => void;
}) {
  return (
    <WorkoutSide
      key={index}
      day={day}
      dayIndex={index}
      handle={handle}
      onUndo={onUndo}
      voiceExerciseQuery={voiceExerciseQuery}
      voiceHighlight={voiceHighlight}
      onExerciseResultsChange={onExerciseResultsChange}
    />
  );
});

const EMPTY_DAY: PlanDay = { meals: [] };

function weekDates(): Date[] {
  const now = new Date();
  const mondayOffset = now.getDay() === 0 ? -6 : 1 - now.getDay();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + mondayOffset);
  return Array.from({ length: 7 }, (_, i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
}

function formatWeekRange(dates: Date[]): string {
  const start = dates[0];
  const end = dates[6];
  const month = (d: Date) => d.toLocaleDateString("en-US", { month: "short" });
  if (start.getMonth() === end.getMonth()) return `${month(start)} ${start.getDate()} – ${end.getDate()}`;
  return `${month(start)} ${start.getDate()} – ${month(end)} ${end.getDate()}`;
}

function formatGrams(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatKcal(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function formatDayDate(date: Date | undefined): string {
  if (!date) return "";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function dayTotals(day: PlanDay): { kcal: number; protein: number; meals: number } {
  let kcal = 0;
  let protein = 0;
  let meals = 0;
  for (const meal of day.meals) {
    const text = meal.text?.trim() ?? "";
    if (!text && meal.userKcal == null) continue;
    if (text) meals += 1;
    const estimate = text ? estimateMeal(text) : null;
    kcal += meal.userKcal ?? estimate?.kcal ?? meal.kcal ?? 0;
    protein += estimate?.protein ?? meal.protein ?? 0;
  }
  return { kcal: Math.round(kcal), protein: Math.round(protein * 10) / 10, meals };
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingTop: 32, paddingBottom: 24, gap: 20 },
  week: { marginHorizontal: 20, marginTop: 4, marginBottom: 10 },
  weekHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 10,
  },
  weekRange: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.3,
    textTransform: "uppercase",
    textAlign: "center",
  },
  weekRule: { flex: 1, height: StyleSheet.hairlineWidth },
  weekRow: { flexDirection: "row" },
  weekCell: { flex: 1, alignItems: "center", gap: 5, paddingVertical: 4 },
  weekLetter: { fontSize: 9.5, fontWeight: "700", letterSpacing: 0.9 },
  weekNumWrap: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  weekCircle: {
    position: "absolute",
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  weekNumText: { fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] },
  macroCard: {
    marginHorizontal: 20,
    marginTop: 12,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "stretch",
    paddingVertical: 17,
    paddingHorizontal: 18,
  },
  macroCol: { flex: 1, gap: 7, minWidth: 0 },
  macroRule: { width: StyleSheet.hairlineWidth, alignSelf: "stretch", marginHorizontal: 14 },
  macroLabel: { ...TYPE.meta },
  macroValueRow: { flexDirection: "row", alignItems: "center", minHeight: MACRO_LINE },
  macroValue: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.6,
    lineHeight: MACRO_LINE,
    fontVariant: ["tabular-nums"],
  },
  macroSlash: {
    fontSize: 15,
    fontWeight: "500",
    lineHeight: MACRO_LINE,
    marginHorizontal: 5,
  },
  macroTarget: {
    fontSize: 14,
    fontWeight: "600",
    lineHeight: MACRO_LINE,
    fontVariant: ["tabular-nums"],
  },
  macroUnit: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.2,
    lineHeight: MACRO_LINE,
    marginLeft: 3,
  },
  footer: { paddingHorizontal: 20, paddingTop: 10 },
  // Fixed height keeps the scroll area stable while the label fades.
  unsavedWrap: { height: 24, alignItems: "center", justifyContent: "center" },
  unsaved: { fontSize: 12, lineHeight: 16, fontWeight: "700", textAlign: "center" },
  save: { height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  saveText: { fontSize: 16, fontWeight: "700" },
  saveRow: { height: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
  saveError: { ...TYPE.action },
  retry: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12 },
  retryText: { fontSize: 14, fontWeight: "700" },
  dirty: { fontSize: 12.5, fontWeight: "600", textAlign: "center", marginTop: 8 },
  dialogOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 28 },
  dialogCard: { width: "100%", maxWidth: 340, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 20 },
  dialogTitle: { ...TYPE.dialogTitle },
  dialogBody: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  dialogBtns: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 22 },
  dialogGhost: { minHeight: 44, paddingHorizontal: 18, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  dialogGhostText: { ...TYPE.action },
  dialogPrimary: { minHeight: 44, paddingHorizontal: 22, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  dialogPrimaryText: { ...TYPE.action },
  dialogCancel: { alignSelf: "center", marginTop: 14, paddingHorizontal: 16, paddingVertical: 6 },
  dialogCancelText: { fontSize: 13.5, fontWeight: "600" },
});

function DiscardDialog({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const { colors: c } = useAppTheme();
  // On the overlay layer, above the page. The breakfast search sits at zIndex 20 inside the editor,
  // so an inline dialog can lose its button row to the field.
  useBackClose(onKeep);
  usePortal(
    <View style={[styles.dialogOverlay, { backgroundColor: c.scrim }]} accessibilityViewIsModal>
      <View style={[styles.dialogCard, { backgroundColor: c.surfaceElevated, borderColor: c.separator }]}>
        <Text style={[styles.dialogTitle, { color: c.text }]}>Discard changes?</Text>
        <Text style={[styles.dialogBody, { color: c.textSecondary }]}>Your unsaved edits will be gone.</Text>
        <View style={styles.dialogBtns}>
          <GlassButton tone="clear" onPress={onKeep} accessibilityRole="button" accessibilityLabel="Keep editing" style={[styles.dialogGhost, { backgroundColor: c.backgroundSelected }]}>
            <Text style={[styles.dialogGhostText, { color: c.text }]}>Keep editing</Text>
          </GlassButton>
          <GlassButton tone="danger" onPress={onDiscard} accessibilityRole="button" accessibilityLabel="Discard" style={[styles.dialogPrimary, { backgroundColor: c.danger }]}>
            <Text style={[styles.dialogPrimaryText, { color: c.onDanger }]}>Discard</Text>
          </GlassButton>
        </View>
      </View>
    </View>,
  );
  return null;
}

/**
 * Asks whether a day still ahead this week should change now or wait until next week.
 */
function WeekDialog({
  dayName,
  onPick,
  onCancel,
}: {
  dayName: string;
  onPick: (week: MoveWeek) => void;
  onCancel: () => void;
}) {
  const { colors: c } = useAppTheme();
  useBackClose(onCancel);
  // On the overlay layer, so it sits above the move sheet that is still fading out beneath it.
  usePortal(
    <View style={[styles.dialogOverlay, { backgroundColor: c.scrim }]} accessibilityViewIsModal>
      <View style={[styles.dialogCard, { backgroundColor: c.surfaceElevated, borderColor: c.separator }]}>
        <Text style={[styles.dialogTitle, { color: c.text }]}>Move to {dayName}?</Text>
        <Text style={[styles.dialogBody, { color: c.textSecondary }]}>
          {dayName} hasn’t happened yet this week. Add it to this week’s plan, or start
          with next week?
        </Text>
        <View style={styles.dialogBtns}>
          <GlassButton tone="clear"
            onPress={() => onPick("next")}
            accessibilityRole="button"
            accessibilityLabel="Start next week"
            style={[styles.dialogGhost, { backgroundColor: c.backgroundSelected }]}
          >
            <Text style={[styles.dialogGhostText, { color: c.text }]}>Next week</Text>
          </GlassButton>
          <GlassButton
            onPress={() => onPick("this")}
            accessibilityRole="button"
            accessibilityLabel="Apply to this week"
            style={[styles.dialogPrimary, { backgroundColor: c.accent }]}
          >
            <Text style={[styles.dialogPrimaryText, { color: c.onAccentBlue }]}>This week</Text>
          </GlassButton>
        </View>
        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Cancel the move"
          style={styles.dialogCancel}
        >
          <Text style={[styles.dialogCancelText, { color: c.textSecondary }]}>Cancel</Text>
        </Pressable>
      </View>
    </View>,
  );
  return null;
}

export default function EditDayPage() {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassEditDayPage /> : <StandardEditDay />;
}
