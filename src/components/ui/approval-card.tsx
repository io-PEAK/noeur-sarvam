import { GlassButton } from "@/components/ui/glass-button";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, {
  Easing,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { ChevronRight, CircleHelp, Clock, LoaderCircle, X } from "lucide-react-native";
import { CheckIcon } from "@/components/ui/check-icon";
import { Spinner } from "@/components/ui/spinner";
import { useReduceMotion } from "@/components/ui/ai-status";
import { PlanReviewSheet } from "@/components/plan-review-sheet";
import { parsePlanText, planStats, targetFit, type PlanStats } from "@/lib/plan-parser";
import { type Plan } from "@/data/plan";
import { useAppTheme } from "@/theme/theme-context";

/**
 * Approval card for an agent-proposed change: description plus Apply / Dismiss. The assistant
 * never applies a change on its own. Plan changes add a preview and a progress checklist.
 */

export type ApprovalStatus = "pending" | "applying" | "applied" | "dismissed";

export type StepState = "waiting" | "active" | "done";

export interface ApprovalStep {
  label: string;
  /** Past tense, shown once the step has happened. */
  doneLabel: string;
  /** Right-aligned count, e.g. "28". */
  count?: string;
  state: StepState;
}

/** What applying a plan does, in order. A step with nothing to do is left out. */
export function planApplySteps(stats: PlanStats): Omit<ApprovalStep, "state">[] {
  const steps: Omit<ApprovalStep, "state">[] = [
    // A repeating day fills the whole week, so the count is the week, not the stored day.
    { label: "Read your plan", doneLabel: "Read your plan", count: `${stats.weekDays} day${stats.weekDays === 1 ? "" : "s"}` },
    { label: "Add meals", doneLabel: "Added meals", count: `${stats.appliedMeals}` },
  ];
  if (stats.workouts > 0) steps.push({ label: "Add workouts", doneLabel: "Added workouts", count: `${stats.workouts}` });
  steps.push({ label: "Save to your week", doneLabel: "Saved to your week" });
  return steps;
}

/** Summary line shown once a plan is applied. */
export function planAppliedSummary(stats: PlanStats): string {
  const meals = `${stats.appliedMeals} meal${stats.appliedMeals === 1 ? "" : "s"}`;
  const workouts = stats.workouts ? ` and ${stats.workouts} workout${stats.workouts === 1 ? "" : "s"}` : "";
  return `${meals}${workouts} added to your week`;
}

/** A macro hue at a light wash for chip fills. */
const wash = (hex: string) => `${hex}2E`;

/** Rounds to the nearest 50; the estimate is a range. */
const round50 = (n: number) => Math.round(n / 50) * 50;

function MacroChip({ label, grams, hue, ink }: { label: string; grams: number | null; hue: string; ink: string }) {
  if (grams === null) return null;
  return (
    <View style={[styles.macroChip, { backgroundColor: wash(hue) }]}>
      <Text style={[styles.macroChipText, { color: ink }]}>{`${label} ${grams} g`}</Text>
    </View>
  );
}

/** What is in the plan, and what it adds up to. The meals themselves live in the review sheet. */
function PlanPreview({
  plan,
  stats,
  dailyTemplate,
  targetKcal,
  onApply,
  onAdjustTarget,
  onFitTarget,
}: {
  plan: Plan;
  stats: PlanStats;
  dailyTemplate: boolean;
  targetKcal?: number;
  onApply: () => void;
  /** Hands back the middle of the estimate so the calorie goal can be set to it. */
  onAdjustTarget?: (kcal: number) => void;
  /** Asks the assistant to rescale the plan to the goal already set. */
  onFitTarget?: () => void;
}) {
  const { colors: c } = useAppTheme();
  const [review, setReview] = useState(false);
  const estimated = stats.estimatedMeals > 0;
  // A repeating day is described by its pattern, not by seven copies of the same counts.
  const countLine = dailyTemplate
    ? `${stats.mealsPerDay} meal${stats.mealsPerDay === 1 ? "" : "s"} a day, same every day`
    : `${stats.days} day${stats.days === 1 ? "" : "s"}, ${stats.meals} meal${stats.meals === 1 ? "" : "s"}`;
  const workoutsLine = stats.workouts
    ? `${stats.workouts} workout${stats.workouts === 1 ? "" : "s"} a week${
        stats.workouts < 7 && stats.workoutDays.length ? ` (${stats.workoutDays.join(", ")})` : ""
      }`
    : null;
  // The estimate is a band: its ends are what the app knows, its middle is what the goal is held
  // against, so repeated reads of the same plan agree.
  const low = stats.avgKcalMin !== null ? round50(stats.avgKcalMin) : null;
  const high = stats.avgKcalMax !== null ? round50(stats.avgKcalMax) : null;
  const band = low !== null && high !== null && high - low >= 100;
  const fit = stats.avgKcal !== null && targetKcal ? targetFit(stats.avgKcal, targetKcal, low !== null && high !== null ? { low, high } : undefined) : null;
  // "Adjust my target" needs the plan's numbers to agree with the computed ones: setting a goal
  // to an estimate just called wrong would mislead.
  const adjustable = !!onAdjustTarget && !stats.kcalMismatch && !stats.proteinMismatch && (stats.avgKcal ?? 0) >= 1200;
  // The ways out appear only when the plan misses the goal.
  const hatches = fit !== null && fit.tier !== "fits" && (adjustable || !!onFitTarget);
  // What the plan claims versus what the food table computed, in plain words.
  const mismatched = [
    stats.kcalMismatch ? "calories" : null,
    stats.proteinMismatch ? "protein" : null,
  ].filter((word): word is string => word !== null);

  return (
    <View style={styles.preview}>
      <Text style={[styles.line, { color: c.textSecondary }]}>
        {countLine}
        {workoutsLine ? `. ${workoutsLine}` : ""}
      </Text>

      {stats.avgKcal !== null ? (
        <>
          <View style={styles.nutriHead}>
            <Text style={[styles.line, { color: c.text }]}>
              {band
                ? `About ${low!.toLocaleString()} to ${high!.toLocaleString()} kcal a day`
                : `About ${stats.avgKcal.toLocaleString()} kcal a day`}
            </Text>
            {estimated ? (
              <View style={[styles.tag, { backgroundColor: c.backgroundSelected }]}>
                <Text style={[styles.tagText, { color: c.textSecondary }]}>Estimated</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.macroRow}>
            <MacroChip label="P" grams={stats.avgProtein} hue={c.macroProtein} ink={c.macroProteinInk} />
            <MacroChip label="C" grams={stats.avgCarbs} hue={c.macroCarbs} ink={c.macroCarbsInk} />
            <MacroChip label="F" grams={stats.avgFat} hue={c.macroFat} ink={c.macroFatInk} />
          </View>
        </>
      ) : (
        <Text style={[styles.line, { color: c.textSecondary }]}>No calorie estimates in this plan</Text>
      )}

      {stats.avgKcal !== null && stats.mealsMissingNumbers > 0 ? (
        <Text style={[styles.line, { color: c.textSecondary }]}>
          {stats.mealsMissingNumbers} meal{stats.mealsMissingNumbers === 1 ? "" : "s"}{" "}
          {stats.mealsMissingNumbers === 1 ? "has" : "have"} no calories
        </Text>
      ) : null}

      {/* The plan's own numbers disagree with the food table: say so. */}
      {mismatched.length ? (
        <Text style={[styles.line, { color: c.textSecondary }]}>
          {`This estimate doesn’t match the ${mismatched.join(" or ")} in your plan.`}
        </Text>
      ) : null}

      {stats.unpricedItems > 0 ? (
        <Text style={[styles.line, { color: c.textSecondary }]}>
          {stats.unpricedItems} item{stats.unpricedItems === 1 ? "" : "s"} couldn’t be priced, so the
          total is on the low side.
        </Text>
      ) : null}

      {fit ? <Text style={[styles.line, { color: c.textSecondary }]}>{fit.message}</Text> : null}

      {hatches ? (
        <View style={styles.hatches}>
          {adjustable ? (
            <Pressable
              onPress={() => onAdjustTarget!(stats.avgKcal!)}
              hitSlop={{ top: 4, bottom: 4 }}
              style={[styles.btn, styles.hatch, { borderColor: c.separator }]}
              accessibilityRole="button"
              accessibilityLabel={`Set my daily calorie goal to ${stats.avgKcal!.toLocaleString()}`}
            >
              <Text style={[styles.btnText, styles.hatchText, { color: c.text }]} numberOfLines={1}>
                Adjust my target
              </Text>
            </Pressable>
          ) : null}
          {onFitTarget ? (
            <GlassButton
              onPress={onFitTarget}
              hitSlop={{ top: 4, bottom: 4 }}
              style={({ pressed, hovered }) => [
                styles.btn,
                styles.hatch,
                {
                  backgroundColor: c.accent,
                  borderWidth: 0,
                  opacity: pressed ? 0.94 : 1,
                  transform: [{ scale: pressed ? 0.96 : hovered ? 1.03 : 1 }],
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Ask the assistant to make this plan fit my goal"
            >
              <Text style={[styles.btnText, { color: c.onAccentBlue }]} numberOfLines={1}>
                Make it fit my target
              </Text>
            </GlassButton>
          ) : null}
        </View>
      ) : null}

      <Pressable
        onPress={() => setReview(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Review the meals in this plan"
        style={styles.reviewRow}
      >
        <Text style={[styles.reviewText, { color: c.blue }]}>Review meals</Text>
        <ChevronRight size={14} color={c.blue} strokeWidth={2.6} />
      </Pressable>

      <PlanReviewSheet visible={review} onClose={() => setReview(false)} plan={plan} onApply={onApply} />

      {estimated ? (
        <Text style={[styles.footnote, { color: c.textTertiary }]}>
          Estimates use typical portions. You can edit any meal after applying.
        </Text>
      ) : null}
    </View>
  );
}

export function ApprovalCard({
  title,
  summary,
  status = "pending",
  onApply,
  onDismiss,
  onEdit,
  editLabel = "Edit",
  steps,
  error,
  onUndo,
  onViewPlan,
  icon,
  planText,
  planTargetKcal,
  onAdjustTarget,
  onFitTarget,
}: {
  title: string;
  summary: string;
  status?: ApprovalStatus;
  onApply: () => void;
  onEdit?: () => void;
  onDismiss: () => void;
  editLabel?: string;
  /** The apply checklist, in order. Present only while applying and for a beat after. */
  steps?: ApprovalStep[];
  /** Why the last apply failed; the card stays actionable with a retry. */
  error?: string;
  /** Restores the plan that was replaced, while the offer still stands. */
  onUndo?: () => void;
  onViewPlan?: () => void;
  /** The action's own mark while pending, replacing the generic help icon. */
  icon?: React.ReactNode;
  /** The proposed plan. Parsed here, once per text, so the preview and the apply agree. */
  planText?: string;
  /** The user's calorie goal, for the plan-versus-goal line and its two ways out. */
  planTargetKcal?: number;
  /** Sets the calorie goal to the plan's own middle. Never done for the user. */
  onAdjustTarget?: (kcal: number) => void;
  /** Asks the assistant to rescale the plan to the goal. */
  onFitTarget?: () => void;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const done = status === "applied" || status === "dismissed";

  const parsed = useMemo(
    () => (planText ? parsePlanText(planText, "My week", { estimated: true }) : null),
    [planText],
  );
  const stats = useMemo(() => (parsed ? planStats(parsed.plan) : null), [parsed]);
  const checklist = status === "applying" && steps && steps.length > 0 ? steps : null;
  const showPreview = status === "pending" && !!parsed && !!stats && !error;

  // Under reduce-motion a frozen spinner reads as a glitch, so the applying mark goes static.
  const Icon = status === "applying" ? (reduce ? Clock : LoaderCircle) : CircleHelp;
  const tint =
    status === "applied"
      ? c.green
      : status === "applying"
        ? c.accent
        : c.mode === "dark"
          ? c.text
          : c.textSecondary;

  const spin = useSharedValue(0);
  useEffect(() => {
    spin.value =
      status === "applying" && !reduce
        ? withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1, false)
        : withTiming(0, { duration: 0 });
  }, [status, reduce, spin]);
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }));

  const badge =
    status === "applied"
      ? { label: "Applied", bg: c.greenSoft, fg: c.greenText }
      : status === "dismissed"
        ? { label: "Dismissed", bg: c.separator, fg: c.textSecondary }
        : status === "applying"
          ? { label: "Applying", bg: c.accentSoft, fg: c.accent }
          : null;
  const applyColor = status === "applying" ? c.separator : c.accent;

  return (
    <Animated.View
      // Any height change — the checklist opening, the receipt replacing it — settles in.
      layout={reduce ? undefined : LinearTransition.duration(220)}
      style={[styles.card, { backgroundColor: c.chatAssistant }]}
    >
      <View style={styles.head}>
        <Animated.View style={[styles.headIcon, spinStyle]}>
          {/* The applied check draws itself in. */}
          {status === "applied" ? (
            <CheckIcon size={17} color={tint} />
          ) : status === "dismissed" ? (
            // Dismissed uses a plain red X instead of a badge.
            <X size={17} color={c.red} />
          ) : status === "applying" ? (
            <Icon size={17} color={tint} />
          ) : (
            (icon ?? <Icon size={17} color={tint} />)
          )}
        </Animated.View>
        <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
          {title}
        </Text>
        {badge ? (
          <View
            style={[styles.badge, { backgroundColor: badge.bg }]}
            accessibilityLiveRegion="polite"
          >
            <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.label}</Text>
          </View>
        ) : null}
      </View>

      {/* While applying, the checklist replaces the summary. */}
      {checklist ? (
        <View style={styles.steps} accessibilityLiveRegion="polite">
          {checklist.map((s) => (
            <View key={s.label} style={styles.stepRow}>
              <View style={styles.stepMark}>
                {s.state === "done" ? (
                  <CheckIcon size={15} color={c.green} />
                ) : s.state === "active" ? (
                  reduce ? (
                    <View style={[styles.stepDot, { backgroundColor: c.accent }]} />
                  ) : (
                    <Animated.View style={spinStyle}>
                      <LoaderCircle size={15} color={c.accent} />
                    </Animated.View>
                  )
                ) : (
                  <View style={[styles.stepRing, { borderColor: c.textTertiary }]} />
                )}
              </View>
              <Text
                style={[styles.stepLabel, { color: s.state === "waiting" ? c.textTertiary : c.text }]}
                numberOfLines={1}
              >
                {s.state === "done" ? s.doneLabel : s.label}
              </Text>
              {s.count ? (
                <Text style={[styles.stepCount, { color: c.textTertiary }]}>{s.count}</Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : (
        // A dismissed proposal never repeats the offer.
        <Text style={[styles.summary, { color: c.textSecondary }]}>
          {status === "dismissed" ? "Nothing was saved." : summary}
        </Text>
      )}

      {showPreview && parsed && stats ? (
        <PlanPreview
          plan={parsed.plan}
          stats={stats}
          dailyTemplate={parsed.dailyTemplate}
          targetKcal={planTargetKcal}
          onApply={onApply}
          onAdjustTarget={onAdjustTarget}
          onFitTarget={onFitTarget}
        />
      ) : null}

      {error && !checklist ? (
        <Text style={[styles.error, { color: c.red }]} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      {!done && (
        <View style={styles.actions}>
          {onEdit && (
            <Pressable
              onPress={onEdit}
              hitSlop={{ top: 4, bottom: 4 }}
              style={({ pressed, hovered }) => [
                styles.btn,
                {
                  backgroundColor: "transparent",
                  borderColor: c.separator,
                  borderWidth: StyleSheet.hairlineWidth,
                  opacity: pressed ? 0.7 : 1,
                  transform: [{ scale: pressed ? 0.96 : hovered ? 1.02 : 1 }],
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={editLabel}
            >
              <Text style={[styles.btnText, { color: c.text }]}>{editLabel}</Text>
            </Pressable>
          )}
          <Pressable
            onPress={onDismiss}
            disabled={status === "applying"}
            hitSlop={{ top: 4, bottom: 4 }}
            style={({ pressed, hovered }) => [
              styles.btn,
              {
                backgroundColor: "transparent",
                opacity: status === "applying" ? 0.5 : pressed ? 0.65 : 1,
                transform: [{ scale: pressed ? 0.96 : hovered ? 1.02 : 1 }],
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Dismiss without applying"
            accessibilityState={{ disabled: status === "applying" }}
          >
            <Text style={[styles.btnText, { color: c.textSecondary }]}>Dismiss</Text>
          </Pressable>
          <GlassButton
            onPress={onApply}
            disabled={status === "applying"}
            hitSlop={{ top: 4, bottom: 4 }}
            style={({ pressed, hovered }) => [
              styles.btn,
              {
                // Glass-blue fills mark Apply and Make it fit; the rest stay quiet.
                backgroundColor: applyColor,
                opacity: pressed ? 0.94 : 1,
                transform: [{ scale: pressed ? 0.96 : hovered ? 1.03 : 1 }],
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={
              status === "applying" ? "Applying, please wait" : error ? "Retry applying" : `Apply: ${title}`
            }
            accessibilityState={{ disabled: status === "applying", busy: status === "applying" }}
          >
            <View style={styles.applyRow}>
              {status === "applying" ? (
                <Spinner size="md" color={c.onAccentBlue} />
              ) : (
                <Text style={[styles.btnText, { color: c.onAccentBlue }]}>
                  {error ? "Retry" : "Apply"}
                </Text>
              )}
            </View>
          </GlassButton>
        </View>
      )}

      {status === "applied" && (onUndo || onViewPlan) ? (
        <View style={styles.actions}>
          {onUndo ? (
            <Pressable
              onPress={onUndo}
              hitSlop={{ top: 4, bottom: 4 }}
              style={({ pressed, hovered }) => [
                styles.btn,
                {
                  backgroundColor: "transparent",
                  opacity: pressed ? 0.65 : 1,
                  transform: [{ scale: pressed ? 0.96 : hovered ? 1.02 : 1 }],
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Undo applying this plan"
            >
              <Text style={[styles.btnText, { color: c.textSecondary }]}>Undo</Text>
            </Pressable>
          ) : null}
          {onViewPlan ? (
            <GlassButton
              onPress={onViewPlan}
              hitSlop={{ top: 4, bottom: 4 }}
              style={({ pressed, hovered }) => [
                styles.btn,
                {
                  backgroundColor: applyColor,
                  opacity: pressed ? 0.94 : 1,
                  transform: [{ scale: pressed ? 0.96 : hovered ? 1.03 : 1 }],
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="View your plan"
            >
              <Text style={[styles.btnText, { color: c.onAccentBlue }]}>View plan</Text>
            </GlassButton>
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  head: { flexDirection: "row", alignItems: "center", gap: 9 },
  headIcon: { width: 18, alignItems: "center" },
  headX: { width: 30, height: 30, alignItems: "center", justifyContent: "center", marginRight: -7 },
  title: { flex: 1, fontSize: 15, fontWeight: "500", lineHeight: 20, letterSpacing: -0.1 },
  badge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: "600" },
  summary: { fontSize: 13.5, lineHeight: 19 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: "500" },

  preview: { gap: 8 },
  line: { fontSize: 13.5, lineHeight: 19, fontWeight: "500" },
  nutriHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  macroRow: { flexDirection: "row", gap: 6 },
  macroChip: { flex: 1, borderRadius: 999, paddingVertical: 5, alignItems: "center" },
  macroChipText: { fontSize: 11.5, fontWeight: "700", fontVariant: ["tabular-nums"] },
  tag: { borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3 },
  tagText: { fontSize: 11.5, fontWeight: "700" },
  reviewRow: { flexDirection: "row", alignItems: "center", gap: 3, alignSelf: "flex-start", minHeight: 30 },
  reviewText: { fontSize: 13, fontWeight: "700" },
  footnote: { fontSize: 12, lineHeight: 17, fontWeight: "500" },
  /** The two ways out of a plan that misses the goal: full-width pills, one per row. */
  hatches: { flexDirection: "column", gap: 8 },
  hatch: { flex: 1, borderWidth: StyleSheet.hairlineWidth },
  hatchText: { fontWeight: "600" },

  steps: { gap: 9 },
  stepRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  stepMark: { width: 16, height: 16, alignItems: "center", justifyContent: "center" },
  stepRing: { width: 11, height: 11, borderRadius: 6, borderWidth: 1.5 },
  stepDot: { width: 7, height: 7, borderRadius: 4 },
  stepLabel: { flex: 1, fontSize: 13.5, fontWeight: "500" },
  stepCount: { fontSize: 12.5, fontWeight: "700", fontVariant: ["tabular-nums"] },

  actions: { flexDirection: "row", gap: 8, justifyContent: "flex-end", alignItems: "center" },
  btn: {
    paddingHorizontal: 14,
    minHeight: 36,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 999,
  },
  btnText: { fontSize: 13, lineHeight: 17, fontWeight: "600", textAlignVertical: "center" },
  applyRow: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
});
