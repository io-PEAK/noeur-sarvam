import { GlassButton } from "@/components/ui/glass-button";
import React, { useState } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, { FadeIn } from "react-native-reanimated";
import { Dumbbell } from "lucide-react-native";
import { Sheet } from "@/components/ui/sheet";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { SLOTS } from "@/data/meals";
import { WEEKDAYS, planDayFor, type Plan, type PlanMeal, type PlanWorkout } from "@/data/plan";
import { haptics } from "@/lib/haptics";

import { TYPE } from "@/constants/typography";
/**
 * The whole plan, out of the chat bubble: the card keeps the summary, this sheet keeps the
 * detail, one day at a time. Each day shows its name and total, then slot / items / numbers
 * on one line each.
 */
interface Props {
  visible: boolean;
  onClose: () => void;
  plan: Plan;
  /** Runs the same apply as the card behind the sheet. */
  onApply: () => void;
}

export function PlanReviewSheet({ visible, onClose, plan, onApply }: Props) {
  const { colors: c } = useAppTheme();
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Review meals"
      subtitle={plan.dailyTemplate ? "The same day, every day" : undefined}
      footer={
        <View style={styles.footer}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close the meal review"
            style={styles.footGhost}
          >
            <Text style={[styles.footText, { color: c.textSecondary }]}>Dismiss</Text>
          </Pressable>
          <GlassButton
            onPress={() => {
              haptics.success();
              onClose();
              onApply();
            }}
            accessibilityRole="button"
            accessibilityLabel="Apply this plan"
            style={[styles.footApply, { backgroundColor: c.mode === "dark" ? c.accent : c.blue }]}
          >
            <Text style={[styles.footText, { color: c.onAccentBlue }]}>Apply</Text>
          </GlassButton>
        </View>
      }
    >
      <Days plan={plan} />
    </Sheet>
  );
}

const grams = (m: { protein?: number; carbs?: number; fat?: number }) =>
  [
    m.protein !== undefined ? `P ${m.protein} g` : null,
    m.carbs !== undefined ? `C ${m.carbs} g` : null,
    m.fat !== undefined ? `F ${m.fat} g` : null,
  ]
    .filter(Boolean)
    .join(", ");

/** "~480 kcal, P 21 g, C 55 g, F 18 g" — the spoken form, for the row's accessibility label. */
function numbersOf(m: PlanMeal) {
  return [
    m.kcal !== undefined || m.userKcal !== undefined ? `${m.nutritionEstimated ? "~" : ""}${(m.userKcal ?? m.kcal)!.toLocaleString()} kcal` : null,
    grams(m),
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The numbers line: calories quiet, P / C / F in the same macro inks the card's chips use.
 */
function NumberRun({
  kcal,
  estimated,
  protein,
  carbs,
  fat,
  style,
}: {
  kcal?: number;
  estimated?: boolean;
  protein?: number;
  carbs?: number;
  fat?: number;
  style: StyleProp<TextStyle>;
}) {
  const { colors: c } = useAppTheme();
  const parts: React.ReactNode[] = [];
  if (kcal !== undefined) {
    parts.push(
      <Text key="kcal" style={{ color: c.textSecondary }}>
        {estimated ? "~" : ""}
        {kcal.toLocaleString()} kcal
      </Text>,
    );
  }
  if (protein !== undefined) {
    parts.push(
      <Text key="p" style={{ color: c.macroProteinInk }}>
        P {protein} g
      </Text>,
    );
  }
  if (carbs !== undefined) {
    parts.push(
      <Text key="c" style={{ color: c.macroCarbsInk }}>
        C {carbs} g
      </Text>,
    );
  }
  if (fat !== undefined) {
    parts.push(
      <Text key="f" style={{ color: c.macroFatInk }}>
        F {fat} g
      </Text>,
    );
  }
  if (parts.length === 0) return null;
  return (
    <Text style={[styles.numberRun, { color: c.textTertiary }, style]}>
      {parts.map((part, i) => (
        <React.Fragment key={i}>
          {i > 0 ? ", " : null}
          {part}
        </React.Fragment>
      ))}
    </Text>
  );
}

/**
 * "(Upper Body): Push-ups 3x6-15, Backpack rows 3x8-15, Pike push-ups 3x6-12" arrives as one
 * line. Split it into a heading and a list, matching the meal rows.
 */
function workoutLines(w: PlanWorkout) {
  const source = w.details ? `${w.title}; ${w.details}` : w.title;
  const items = source
    .split(/\s*[;·]\s*|\s*,\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  // A leading "(Upper Body):" names the session; a colon inside an item ("Squats: 3x10") is just
  // notation, so the heading only takes over when what follows it is another exercise.
  let head = "";
  const lead = items[0] ?? "";
  const colon = lead.indexOf(":");
  if (colon > 0) {
    const name = lead.slice(0, colon).trim().replace(/^[([]|[)\]]$/g, "");
    const tail = lead.slice(colon + 1).trim();
    if (name.length <= 32 && /\p{L}/u.test(name) && /\p{L}/u.test(tail)) {
      head = name;
      if (tail) items.splice(0, 1, tail);
      else items.shift();
    }
  }
  return head ? { lead: head, steps: items } : { lead: items[0] ?? "", steps: items.slice(1) };
}

/** The selected day, held here so the sheet resets to the first day each time it opens. */
function Days({ plan }: { plan: Plan }) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const [sel, setSel] = useState(() => {
    if (plan.dailyTemplate) return 0;
    const first = plan.days.findIndex((d) => d.meals.length || d.workout);
    return first >= 0 ? first : 0;
  });
  const day = planDayFor(plan, sel);
  const meals = day ? [...day.meals].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)) : [];
  const totals = meals.reduce(
    (t, m) => ({
      kcal: t.kcal + ((m.userKcal ?? m.kcal) ?? 0),
      protein: t.protein + (m.protein ?? 0),
      carbs: t.carbs + (m.carbs ?? 0),
      fat: t.fat + (m.fat ?? 0),
      any: t.any || m.kcal !== undefined || m.protein !== undefined || m.carbs !== undefined || m.fat !== undefined,
      estimated: t.estimated || !!m.nutritionEstimated,
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0, any: false, estimated: false },
  );
  const workout = day?.workout ? workoutLines(day.workout) : null;

  return (
    <>
      {plan.dailyTemplate ? null : (
        <View style={styles.strip}>
          {WEEKDAYS.map((weekday, i) => {
            const planned = !!(plan.days[i]?.meals.length || plan.days[i]?.workout);
            const active = i === sel;
            return (
              <Pressable
                key={weekday}
                onPress={() => {
                  haptics.select();
                  setSel(i);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={weekday}
                style={[
                  styles.dayChip,
                  {
                    backgroundColor: active ? c.accent : c.backgroundElement,
                    borderColor: active ? c.accent : c.separator,
                    opacity: planned ? 1 : 0.45,
                  },
                ]}
              >
                <Text style={[styles.dayLetter, { color: active ? c.onAccent : c.textSecondary }]}>
                  {weekday[0]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {/* A new day fades in the way a new message does, so the switch is legible rather than a snap. */}
      <Animated.View key={sel} entering={reduce ? undefined : FadeIn.duration(200)}>
        <View style={styles.dayHead}>
          <Text style={[styles.dayName, { color: c.text }]}>
            {plan.dailyTemplate ? "Every day" : WEEKDAYS[sel]}
          </Text>
          <View style={styles.dayTotals}>
            {totals.kcal > 0 ? (
              <Text style={[styles.dayKcal, { color: c.textSecondary }]}>
                {totals.estimated ? "~" : ""}
                {totals.kcal.toLocaleString()} kcal
              </Text>
            ) : null}
            {totals.any ? (
              <NumberRun
                protein={totals.protein > 0 ? totals.protein : undefined}
                carbs={totals.carbs > 0 ? totals.carbs : undefined}
                fat={totals.fat > 0 ? totals.fat : undefined}
                style={styles.dayMacros}
              />
            ) : null}
          </View>
        </View>

        {meals.length === 0 && !workout ? (
          <Text style={[styles.empty, { color: c.textSecondary }]}>Nothing planned for this day.</Text>
        ) : null}

        {meals.map((m) => {
          const numbers = numbersOf(m);
          return (
            <View
              key={m.id}
              style={[styles.row, { borderColor: c.separator }]}
              accessible
              accessibilityLabel={`${m.slot}: ${m.text}${numbers ? `, ${numbers}` : ""}`}
            >
              <Text style={[styles.slot, { color: c.textTertiary }]} numberOfLines={2}>
                {m.slot}
              </Text>
              <View style={styles.copy}>
                <Text style={[styles.items, { color: c.text }]}>{m.text}</Text>
                <NumberRun
                  kcal={m.userKcal ?? m.kcal}
                  estimated={m.nutritionEstimated}
                  protein={m.protein}
                  carbs={m.carbs}
                  fat={m.fat}
                  style={styles.numbers}
                />
                {m.nutritionMismatch ? (
                  <Text style={[styles.numbers, { color: c.textSecondary, fontStyle: "italic" }]}>
                    Numbers don’t quite add up
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}

        {workout ? (
          <View
            style={[styles.row, { borderColor: c.separator }]}
            accessible
            accessibilityLabel={`Workout: ${day?.workout?.title ?? ""}`}
          >
            <View style={styles.slotIcon}>
              <View style={[styles.workoutTile, { backgroundColor: c.greenSoft }]}>
                <Dumbbell size={14} color={c.green} />
              </View>
            </View>
            <View style={styles.copy}>
              <Text style={[styles.items, { color: c.text }]}>{workout.lead}</Text>
              {workout.steps.map((step, i) => (
                <Text key={i} style={[styles.step, { color: c.textSecondary }]}>
                  {step}
                </Text>
              ))}
            </View>
          </View>
        ) : null}
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: "row", gap: 6, marginBottom: 16 },
  dayChip: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 16, borderWidth: 1 },
  dayLetter: { ...TYPE.label },

  dayHead: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 2 },
  dayName: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
  dayTotals: { alignItems: "flex-end" },
  dayKcal: { ...TYPE.label, fontVariant: ["tabular-nums"] },
  dayMacros: { fontSize: 12, fontWeight: "500", marginTop: 2 },

  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  slot: { width: 76, fontSize: 12, fontWeight: "600", lineHeight: 18, paddingTop: 1 },
  slotIcon: { width: 76 },
  workoutTile: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    // Rests on the same top line as the session name instead of sitting up near the divider.
    marginTop: 5,
  },
  copy: { flex: 1, gap: 3 },
  items: { fontSize: 14.5, fontWeight: "400", lineHeight: 20 },
  numbers: { fontSize: 12, fontWeight: "500", lineHeight: 17 },
  numberRun: { fontVariant: ["tabular-nums"] },
  step: { fontSize: 13, fontWeight: "400", lineHeight: 18 },
  empty: { fontSize: 13.5, fontWeight: "500", lineHeight: 19, paddingVertical: 12 },

  footer: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 },
  footGhost: { minHeight: 44, paddingHorizontal: 14, justifyContent: "center" },
  footApply: { minHeight: 44, paddingHorizontal: 22, justifyContent: "center", borderRadius: 999 },
  footText: { fontSize: 14, fontWeight: "700" },
});
