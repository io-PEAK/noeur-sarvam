import StandardScreen from "@/components/standard/plans-index";
import { GlassIconButton } from "@/components/ui/glass-icon-button";
import { PlanLens, SelectedDayFace } from "@/components/ui/liquid-glass";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { ClipboardPaste, Pencil, Plus, Trash2 } from "lucide-react-native";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast-provider";
import { MacroBar } from "@/components/ui/macro-bar";
import { RowFill, TickBox } from "@/components/ui/plan-row";
import { Screen } from "@/components/ui/screen";
import { TickBar } from "@/components/ui/tick-bar";
import { WorkoutCard } from "@/components/ui/workout-card";
import { useAppTheme } from "@/theme/theme-context";
import { todayKey, useNutrition } from "@/data/nutrition-context";
import { usePlan } from "@/data/plan-context";
import { mealTimesOf } from "@/data/profile";
import { SLOTS } from "@/data/meals";
import { WEEKDAYS, adherenceFor, dayWorkoutItems, emptyPlan, planDayOn, weekAdherence, weekdayIndex } from "@/data/plan";
import { exerciseProgress, groupLabel } from "@/lib/workout-items";
import { mealItemStates } from "@/lib/meal-items";
import { foodWithAmount } from "@/lib/recent-meals";
import { mealWindow } from "@/lib/meal-windows";
import { haptics } from "@/lib/haptics";
import { HEADER_ICON_SIZE } from "@/constants/theme";
import { TYPE } from "@/constants/typography";

/** Dates of the current Monday-first week. */
function thisWeek(): string[] {
  const now = new Date();
  const mondayOffset = (now.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(now.getDate() - mondayOffset + i);
    return todayKey(d);
  });
}

function PlansScreen() {
  const { colors: c, isLight } = useAppTheme();
  const { today } = useNutrition();
  const { ready, plan, ticks, savePlan, clearPlan } = usePlan();
  const toast = useToast();
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Home / onboarding link here with ?start=paste|build. Handle each value once.
  const { start } = useLocalSearchParams<{ start?: string }>();
  const handledStart = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !start || handledStart.current === start) return;
    handledStart.current = start;
    if (plan) return;
    if (start === "paste") router.push("/plans/paste");
    else if (start === "build") {
      savePlan(emptyPlan("My week"));
      router.push("/plans/edit/0");
    }
  }, [ready, start, plan, savePlan]);

  const week = useMemo(() => thisWeek(), []);
  const dateKey = selected ?? today;
  // The day card is the slow part; defer its rebuild so the selected chip repaints on tap.
  const shownKey = useDeferredValue(dateKey);
  const weekAdh = weekAdherence(plan, week.filter((k) => k <= today), ticks);

  if (!ready) return <Screen><Text style={[styles.pageSub, { color: c.textSecondary }]}>Loading…</Text></Screen>;

  if (!plan) {
    return (
      <Screen contentStyle={styles.pageTail}>
        <Text style={[styles.pageTitle, { color: c.text }]}>Plans</Text>
        <Text style={[styles.pageSub, { color: c.textSecondary }]}>Follow a plan and see how you’re doing</Text>
        <Card style={styles.empty}>
          <Text style={[styles.emptyTitle, { color: c.text }]}>No plan yet</Text>
          <Text style={[styles.emptyBody, { color: c.textSecondary }]}>
            Paste a plan from AI or your dietitian, or build your own week, meal by
            meal. Then tick things off as you go and watch your week fill in.
          </Text>
          <GlassButton
            onPress={() => {
              haptics.light();
              router.push("/plans/paste");
            }}
            accessibilityRole="button"
            style={[styles.primary, { backgroundColor: c.accent }]}
          >
            <ClipboardPaste size={18} color={c.onAccentBlue} strokeWidth={2.6} />
            <Text style={[styles.primaryText, { color: c.onAccentBlue }]}>Paste a plan</Text>
          </GlassButton>
          <GlassButton tone="clear"
            onPress={() => {
              haptics.light();
              savePlan(emptyPlan("My week"));
              router.push("/plans/edit/0");
            }}
            accessibilityRole="button"
            style={[styles.primary, { backgroundColor: c.backgroundElement, marginTop: 0 }]}
          >
            <Plus size={18} color={c.text} strokeWidth={3} />
            <Text style={[styles.primaryText, { color: c.text }]}>Build one myself</Text>
          </GlassButton>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.pageTail}>
      <View style={styles.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.pageTitle, { color: c.text }]}>Plans</Text>
          <Text style={[styles.pageSub, { color: c.textSecondary, marginBottom: 0 }]}>
            {weekAdh === null ? "This week: nothing planned yet" : `This week so far: ${Math.round(weekAdh * 100)}% followed`}
          </Text>
        </View>
        <GlassIconButton
          onPress={() => {
            haptics.light();
            router.push("/plans/paste");
          }}
          accessibilityRole="button"
          accessibilityLabel="Paste a new plan"
          hitSlop={10}
        >
          <ClipboardPaste size={HEADER_ICON_SIZE} color={c.text} strokeWidth={2.2} />
        </GlassIconButton>
        <GlassIconButton
          onPress={() => {
            haptics.light();
            setConfirmDelete(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Delete plan"
          hitSlop={10}
        >
          <Trash2 size={HEADER_ICON_SIZE} color={c.red} strokeWidth={2.2} />
        </GlassIconButton>
      </View>

      {weekAdh !== null && (
        <View style={{ marginBottom: 16 }}>
          <TickBar value={weekAdh} height={16} />
        </View>
      )}

      <View style={styles.strip}>
        {week.map((k, i) => {
          const a = adherenceFor(plan, k, ticks);
          const active = k === dateKey;
          const future = k > today;
          /** Four visible states: all done, started, planned-but-untouched, and nothing planned. */
          const full = a.ratio === 1;
          const started = a.ratio !== null && a.ratio > 0 && a.ratio < 1;
          const empty = a.ratio === null;
          /** Unplanned days keep a muted dot so the strip never looks empty. */
          const tickOn = isLight ? "#416BD5" : "#98B7FF";
          const done = isLight ? "#138266" : "#6EDBC0";
          const quiet = c.textSecondary;
          const onFill = c.onAccent;
          const dotFill = full
            ? active
              ? onFill
              : done
            : started
              ? active
                ? onFill
                : tickOn
              : empty
                ? active
                  ? onFill
                  : quiet
                : "transparent";
          const dotOpacity = active ? 1 : empty ? (0.35) : future ? (0.45) : 1;
          return (
            <Pressable
              key={k}
              onPress={() => {
                haptics.select();
                setSelected(k);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${WEEKDAYS[i]}${a.ratio === null ? ", nothing planned" : `, ${Math.round(a.ratio * 100)} percent done`}`}
              style={[
                styles.dayChip,
                {
                  backgroundColor: active ? c.accent : isLight ? "#FFFFFFBC" : "#FFFFFF12",
                },
              ]}
            >
              {active && <SelectedDayFace radius={16} />}
              <Text style={[styles.dayLetter, { color: active ? c.onAccent : c.textSecondary }]}>{WEEKDAYS[i][0]}</Text>
              <View
                style={[
                  styles.dayDot,
                  {
                    backgroundColor: dotFill,
                    borderColor: active ? onFill : c.textSecondary,
                    borderWidth: full || started || empty ? 0 : future ? 1 : 1.5,
                    opacity: dotOpacity,
                  },
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      <DayBody dateKey={shownKey} />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this plan?"
        body={
          plan.name && plan.name !== "My week"
            ? `“${plan.name}” and everything ticked in it will be gone for good.`
            : "Your week and everything ticked in it will be gone for good."
        }
        confirmLabel="Delete plan"
        cancelLabel="Keep it"
        accessibilityLabel="Delete plan and everything ticked in it"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          clearPlan();
          toast.success({ title: "Plan deleted", body: "Your week is clear." });
        }}
      />
    </Screen>
  );
}


/** Day's meals and workout. Memoized separately from the week strip so a day tap repaints the chip first. */
const DayBody = React.memo(function DayBody({ dateKey }: { dateKey: string }) {
  const { colors: c } = useAppTheme();
  const { today, profile, mealsFor } = useNutrition();
  const { plan, ticks, toggleMeal, toggleMealItem, toggleExercise } = usePlan();
  if (!plan) return null;

  const idx = weekdayIndex(dateKey);
  const times = mealTimesOf(profile);
  const past = dateKey < today;
  const minutesNow = new Date().getHours() * 60 + new Date().getMinutes();
  const slotPassed = (slot: (typeof SLOTS)[number]) => {
    if (past) return true;
    if (dateKey > today) return false;
    const close = mealWindow(times[slot])?.close;
    return close !== undefined && minutesNow >= close;
  };
  const day = planDayOn(plan, dateKey);
  const meals = day ? [...day.meals].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)) : [];
  const tickedIds = ticks[dateKey]?.meals ?? [];
  const extras = mealsFor(dateKey)
    .filter((entry) => !meals.some((meal) => tickedIds.includes(meal.id) && meal.text === entry.title && meal.slot === entry.label))
    .sort((a, b) => SLOTS.indexOf(a.label as (typeof SLOTS)[number]) - SLOTS.indexOf(b.label as (typeof SLOTS)[number]));
  /** Diary entries grouped by slot label. */
  const extraGroups = extras.reduce<{ label: string; entries: typeof extras }[]>((groups, entry) => {
    const last = groups[groups.length - 1];
    if (last && last.label === entry.label) last.entries.push(entry);
    else groups.push({ label: entry.label, entries: [entry] });
    return groups;
  }, []);
  const workoutItems = dayWorkoutItems(day, idx);
  const workoutProgress = exerciseProgress(workoutItems, ticks[dateKey]?.exercises ?? []);
  const workoutGroups = [...new Set(workoutItems.map((i) => i.group).filter(Boolean))] as string[];
  const rawWorkoutTitle = (day?.workout?.title ?? "").trim();
  const workoutTitle = workoutGroups.length
    ? workoutGroups.map((g) => groupLabel(g)).join(", ")
    : groupLabel((rawWorkoutTitle.includes(":") ? rawWorkoutTitle.split(":")[0].trim() : rawWorkoutTitle) || "Workout");
  const plannedTotals = meals.reduce(
    (t, m) => ({
      kcal: t.kcal + ((m.userKcal ?? m.kcal) ?? 0),
      protein: t.protein + (m.protein ?? 0),
      carbs: t.carbs + (m.carbs ?? 0),
      fat: t.fat + (m.fat ?? 0),
      estimated: t.estimated || !!m.nutritionEstimated,
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0, estimated: false },
  );
  /** Totals for the planned meals plus the day's logged extras. */
  const dayTotals = extras.reduce(
    (t, m) => ({
      kcal: t.kcal + m.kcal,
      protein: t.protein + m.protein,
      carbs: t.carbs + m.carbs,
      fat: t.fat + m.fat,
      estimated: t.estimated,
    }),
    plannedTotals,
  );

  return (
    <>
      <Card style={{ gap: 4 }}>
        <View style={styles.cardHead}>
          <View>
            {dateKey === today && <Text style={[styles.dayKicker, { color: c.textSecondary }]}>Today</Text>}
            <Text style={[styles.cardTitle, { color: c.text }]}>{WEEKDAYS[idx]}</Text>
          </View>
          <GlassButton tone="clear"
            onPress={() => router.push(`/plans/edit/${plan.dailyTemplate ? 0 : idx}`)}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${WEEKDAYS[idx]}`}
            hitSlop={10}
            style={[styles.iconBtn, { backgroundColor: c.backgroundElement }]}
          >
            <PlanLens />
            <Pencil size={15} color={c.textSecondary} />
          </GlassButton>
        </View>

        {meals.length === 0 && extras.length === 0 && (
          <Text style={[styles.emptyBody, { color: c.textSecondary }]}>
            {day?.workout ? "No meals planned for this day." : "Nothing planned for this day."}
          </Text>
        )}
        {meals.length > 0 ? (
          <Text style={[styles.groupLabel, { color: c.textSecondary }]}>Planned</Text>
        ) : null}

        {meals.map((m) => {
          const done = ticks[dateKey]?.meals.includes(m.id) ?? false;
          const missed = !done && slotPassed(m.slot);
          const itemRows = mealItemStates(m, ticks[dateKey]);
          const kcal = (m.userKcal ?? m.kcal) ?? 0;
          const numbers = kcal > 0 ? `${m.nutritionEstimated ? "~" : ""}${kcal.toLocaleString()} kcal` : null;
          return (
            <View key={m.id} style={styles.item}>
              <View style={[styles.rowDivider, { backgroundColor: c.separator }]} />
              <RowFill done={done} missed={missed} />
              <View style={styles.mealHead}>
                <Text style={[styles.slot, { color: c.textSecondary }]} numberOfLines={2}>
                  {m.slot}
                </Text>
                <View style={styles.mealBody}>
                  <View style={styles.itemCol}>
                    {itemRows.length > 1 ? (
                      itemRows.map((row) => (
                        <Pressable
                          key={row.id}
                          onPress={() => {
                            haptics.select();
                            toggleMealItem(dateKey, row.id);
                          }}
                          hitSlop={4}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: row.done }}
                          accessibilityLabel={`${row.text}${row.done ? ", done" : ""}${!done && missed ? ", missed" : ""}`}
                          style={({ pressed }) => [styles.itemRow, { opacity: pressed ? 0.6 : 1 }]}
                        >
                          <Text
                            style={[
                              styles.itemText,
                              {
                                color: c.text,
                                textDecorationLine: row.done ? "line-through" : "none",
                                opacity: row.done ? 0.6 : 1,
                              },
                            ]}
                          >
                            {row.text}
                          </Text>
                        </Pressable>
                      ))
                    ) : (
                      <Text style={[styles.itemText, { color: c.text, textDecorationLine: done ? "line-through" : "none", opacity: done ? 0.6 : 1 }]}>
                        {m.text}
                      </Text>
                    )}
                    {m.nutritionMismatch ? (
                      <Text style={[styles.itemNumbers, { color: c.textSecondary, fontStyle: "italic" }]}>
                        Numbers don’t quite add up
                      </Text>
                    ) : null}
                  </View>
                </View>
                <Pressable
                  onPress={() => {
                    haptics.select();
                    toggleMeal(dateKey, m.id);
                  }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: done }}
                  accessibilityLabel={`${m.slot}: mark the whole meal ${done ? "not eaten" : "eaten"}`}
                  hitSlop={10}
                  style={({ pressed }) => [styles.tickSpacer, { alignSelf: "center", opacity: pressed ? 0.6 : 1 }]}
                >
                  <TickBox done={done} missed={missed} />
                </Pressable>
              </View>
              {numbers || missed ? (
                <View style={styles.numbersCol}>
                  {numbers ? (
                    <Text style={[styles.itemNumbers, { color: c.textSecondary }]}>{numbers}</Text>
                  ) : null}
                  {missed ? (
                    <Text style={[styles.missedText, { color: c.red }]}>Missed</Text>
                  ) : null}
                </View>
              ) : null}
              <MacroBar protein={m.protein} carbs={m.carbs} fat={m.fat} legend center />
            </View>
          );
        })}

        {extras.length > 0 ? (
          <Text style={[styles.groupLabel, { color: c.textSecondary }]}>{meals.length > 0 ? "Extra" : "Logged"}</Text>
        ) : null}
        {extraGroups.map((group) => (
          <View key={group.label} style={styles.item}>
            <View style={[styles.rowDivider, { backgroundColor: c.separator }]} />
            <View style={styles.extraGroup}>
              <Text style={[styles.slot, { color: c.textSecondary }]} numberOfLines={2}>
                {group.label}
              </Text>
              <View style={styles.extraRows}>
                {group.entries.map((entry) => (
                  <View key={entry.id} style={styles.extraRow}>
                    <Text style={[styles.itemText, { flex: 1, color: c.text }]} numberOfLines={2}>
                      {foodWithAmount(entry.title)}
                    </Text>
                    <Text style={[styles.itemNumbers, { color: c.textSecondary, marginRight: 4 }]}>
                      {Math.round(entry.kcal).toLocaleString()} kcal
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        ))}

        {(dayTotals.kcal > 0 || dayTotals.protein > 0 || dayTotals.carbs > 0 || dayTotals.fat > 0) && (
          <View style={styles.totalBlock}>
            <View style={styles.totalRow}>
              <Text style={[styles.groupLabel, styles.totalHeading, { color: c.textSecondary }]}>Total</Text>
              {dayTotals.kcal > 0 ? (
                <Text style={[styles.totalKcal, { color: c.text }]}>
                  {dayTotals.estimated ? "~" : ""}
                  {dayTotals.kcal.toLocaleString()} kcal
                </Text>
              ) : null}
            </View>
            <MacroBar protein={dayTotals.protein} carbs={dayTotals.carbs} fat={dayTotals.fat} legend center />
          </View>
        )}
      </Card>

      {day?.workout && workoutItems.length > 0 ? (
        <WorkoutCard
          title={workoutTitle}
          subtitle={workoutProgress.complete ? "All done, nice work" : "Tick each exercise as you finish it"}
          items={workoutItems.map((item, i) => {
            const done = ticks[dateKey]?.exercises.includes(item.id) ?? false;
            return {
              id: item.id,
              text: item.text,
              ...(item.group ? { group: groupLabel(item.group) } : {}),
              done,
              missed: !done && past,
              labelled: workoutGroups.length > 1,
              first: i === 0 || workoutItems[i - 1]?.group !== item.group,
            };
          })}
          onEdit={() =>
            router.push({ pathname: "/plans/edit/[dayIndex]", params: { dayIndex: String(plan.dailyTemplate ? 0 : idx), side: "workout" } })
          }
          onToggle={(id) => {
            haptics.select();
            toggleExercise(dateKey, id);
          }}
        />
      ) : (
        <WorkoutCard
          rest
          title="Rest Day"
          subtitle={`No exercises planned ${dateKey === today ? "today" : `for ${WEEKDAYS[idx]}`}`}
          onEdit={() =>
            router.push({ pathname: "/plans/edit/[dayIndex]", params: { dayIndex: String(plan.dailyTemplate ? 0 : idx), side: "workout" } })
          }
        />
      )}
    </>
  );
});

const styles = StyleSheet.create({
  /** Screen already clears the floating dock; the extra 16 keeps the last card off the tab bar. */
  pageTail: { paddingBottom: 16 },
  dayKicker: { fontSize: 13, fontWeight: "500", marginBottom: 2 },
  pageTitle: { ...TYPE.pageTitle },
  pageSub: { ...TYPE.pageSub, marginTop: 4, marginBottom: 20 },
  headRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 },
  iconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  empty: { gap: 10 },
  emptyTitle: { fontSize: 18, fontWeight: "600" },
  emptyBody: { fontSize: 13.5, fontWeight: "500", lineHeight: 20, marginTop: 6 },
  primary: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 52, borderRadius: 18, marginTop: 8 },
  primaryText: { fontSize: 15.5, fontWeight: "600" },
  strip: { flexDirection: "row", gap: 6, marginBottom: 14 },
  /** The session gets its own card: meals read as one list, exercises as another. */
  progressPill: {
    fontSize: 12,
    fontWeight: "700",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    overflow: "hidden",
  },
  slotBlank: { width: 76 },
  dayChip: { flex: 1, alignItems: "center", gap: 7, paddingVertical: 10, borderRadius: 16 },
  dayLetter: { ...TYPE.label, fontWeight: "600" },
  dayDot: { width: 11, height: 11, borderRadius: 5.5 },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  cardTitle: { fontSize: 22, fontWeight: "600", letterSpacing: -0.4 },
    /** Rows bleed past the card's padding so the done/missed wash reaches the edges; 18 restores the indent. */
  item: {
    flexDirection: "column",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginHorizontal: -18,
    overflow: "hidden",
  },
  rowDivider: { height: 1 },
  slot: { width: 76, fontSize: 13, fontWeight: "500", letterSpacing: 0, lineHeight: 18, alignSelf: "center", textAlign: "center" },
  /** Total row: "Total" keeps the slot column, kcal aligns with the meal rows' trailing numbers. */
  totalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingRight: 4 },
  /** Closing total block: same heading style as PLANNED and EXTRA, width matched to the rows. */
  totalBlock: { gap: 8, marginTop: 14, marginHorizontal: -18, paddingHorizontal: 16 },
  totalHeading: { marginTop: 0, marginLeft: 2 },
  totalKcal: { fontSize: 15, fontWeight: "600", letterSpacing: -0.2, fontVariant: ["tabular-nums"] },
  totalMacros: { fontSize: 12, fontWeight: "500", marginTop: 2, fontVariant: ["tabular-nums"] },
  itemText: { fontSize: 15, fontWeight: "500", lineHeight: 21 },
  /** A plate's item rows; the padding gives each row its own touch target. */
  itemRow: { paddingVertical: 2 },
  mealHead: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  mealBody: { flex: 1, minWidth: 0 },
  /** One slot's diary entries: label in the slot column, foods stacked beside it. */
  extraGroup: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  extraRows: { flex: 1, minWidth: 0, gap: 6 },
  extraRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  /** Plate column: as wide as its longest row, centred. */
  itemCol: { alignSelf: "center", gap: 6 },
  tickSpacer: { width: 28, flexShrink: 0 },
  itemNumbers: { fontSize: 12, fontWeight: "500", fontVariant: ["tabular-nums"] },
  numbersCol: { alignSelf: "flex-end", alignItems: "flex-end", gap: 2, marginRight: 4 },
  missedText: { fontSize: 12, fontWeight: "500" },
  groupLabel: { fontSize: 13, fontWeight: "500", letterSpacing: 0.52, textTransform: "uppercase", marginTop: 14 },
});

export default function ThemedScreen() {
  const { colors } = useAppTheme();
  return colors.glass ? <PlansScreen /> : <StandardScreen />;
}
