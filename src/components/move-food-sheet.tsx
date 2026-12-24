import { GlassButton } from "@/components/ui/glass-button";
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { Sheet } from "@/components/ui/sheet";
import { FoodImage } from "@/components/ui/food-image";
import { PickSurface } from "@/components/ui/pick-surface";
import { useAppTheme } from "@/theme/theme-context";
import { SLOTS, type Slot } from "@/data/slots";
import { WEEKDAYS } from "@/data/plan";
import { haptics } from "@/lib/haptics";
import { asksWhichWeek, weekForDay, type MoveWeek } from "@/lib/move-food";

interface MoveFoodSheetProps {
  /** The line as it reads on the plan. */
  food: string;
  /** The meal it sits in now. */
  fromSlot: Slot;
  /** The day open in the editor (Monday = 0). */
  dayIndex: number;
  /** Today's weekday index, Monday = 0. */
  todayIndex: number;
  /** This week's dates, Monday first — the strip's numbers. */
  dates: Date[];
  onClose: () => void;
  /**
   * `week` is "ask" when the target day is still ahead this week: the caller owns that question,
   * because it is the only place that can write either week.
   */
  onMove: (target: { dayIndex: number; slot: Slot; week: MoveWeek | "ask" }) => void;
}

/**
 * The move picker for one planned food: which meal and which day. The week follows from the
 * calendar: a day already passed sends the move to next week, while a day still ahead can be
 * either, so the caller asks once the person commits to a day.
 */
export function MoveFoodSheet({
  food,
  fromSlot,
  dayIndex,
  todayIndex,
  dates,
  onClose,
  onMove,
}: MoveFoodSheetProps) {
  const { colors: c, isLight } = useAppTheme();
  const [slot, setSlot] = useState<Slot>(fromSlot);
  const [day, setDay] = useState(dayIndex);

  const sameSpot = day === dayIndex && slot === fromSlot;
  const week: MoveWeek | "ask" =
    day === dayIndex
      ? "this"
      : asksWhichWeek(day, todayIndex)
        ? "ask"
        : weekForDay(day, todayIndex);

  const dayName = WEEKDAYS[day];
  const note = sameSpot
    ? "Pick a different meal or day."
    : day === dayIndex
      ? `Stays on ${dayName}, in ${slot.toLowerCase()}.`
      : week === "next"
        ? `${dayName} has already passed this week, so it lands next week.`
        : day === todayIndex
          ? `${dayName} is today, so it lands today.`
          : `${dayName} is still ahead this week. You’ll pick the week when you move.`;

  const move = () => {
    if (sameSpot) return;
    haptics.success();
    onMove({ dayIndex: day, slot, week });
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Move item"
      footer={
        <GlassButton
          onPress={move}
          disabled={sameSpot}
          accessibilityRole="button"
          accessibilityLabel={sameSpot ? "Pick a meal or day" : `Move to ${slot}`}
          style={[styles.moveBtn, { backgroundColor: sameSpot ? c.backgroundElement : c.accent }]}
        >
          <Text style={[styles.moveBtnText, { color: sameSpot ? c.textTertiary : c.onAccentBlue }]}>
            {sameSpot ? "Pick a meal or day" : `Move to ${slot}`}
          </Text>
        </GlassButton>
      }
    >
      <View style={[styles.foodCard, { backgroundColor: c.surface, borderColor: c.separator }]}>
        <FoodImage name={food} size={44} radius={16} />
        <View style={styles.foodMain}>
          <Text style={[styles.foodName, { color: c.text }]} numberOfLines={2}>
            {food}
          </Text>
          <Text style={[styles.foodMeta, { color: c.textSecondary }]}>From {fromSlot}</Text>
        </View>
      </View>

      <Text style={[styles.label, { color: c.textTertiary }]}>Meal</Text>
      <View style={styles.meals}>
        {SLOTS.map((name) => {
          const selected = name === slot;
          return (
            <PickSurface
              key={name}
              selected={selected}
              onPress={() => {
                if (name === slot) return;
                haptics.select();
                setSlot(name);
              }}
              accessibilityLabel={name}
              containerStyle={styles.mealWrap}
              style={styles.mealChip}
              idleColor={c.surface}
              checkSize={20}
              checkTop={-5}
              checkRight={-6}
            >
              <Text
                style={[styles.mealChipText, { color: selected ? c.onAccent : c.textSecondary }]}
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
              >
                {name}
              </Text>
            </PickSurface>
          );
        })}
      </View>

      <Text style={[styles.label, { color: c.textTertiary }]}>Day</Text>
      <View style={styles.days}>
        {dates.map((date, i) => {
          const selected = i === day;
          const today = i === todayIndex;
          return (
            <Pressable
              key={`${WEEKDAYS[i]}-${i}`}
              onPress={() => {
                if (i === day) return;
                haptics.select();
                setDay(i);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${WEEKDAYS[i]} ${date.getDate()}${today ? ", today" : ""}`}
              style={styles.dayCell}
            >
              <Text
                style={[styles.dayLetter, { color: selected ? c.text : c.textTertiary }]}
                maxFontSizeMultiplier={1.2}
              >
                {WEEKDAYS[i].slice(0, 1)}
              </Text>
              <View style={styles.dayNum}>
                {selected ? <View style={[styles.dayDisc, { backgroundColor: c.accent }]} /> : null}
                <Text
                  style={[
                    styles.dayNumText,
                    { color: selected ? c.onAccent : today ? (isLight ? c.ring : c.lime) : c.textSecondary },
                  ]}
                  maxFontSizeMultiplier={1.2}
                >
                  {date.getDate()}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.note, { color: c.textSecondary }]}>{note}</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  foodCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  foodMain: { flex: 1, minWidth: 0, gap: 2 },
  foodName: { fontSize: 15.5, fontWeight: "700", letterSpacing: -0.2 },
  foodMeta: { fontSize: 12.5, fontWeight: "500" },

  label: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.7,
    marginTop: 20,
    marginBottom: 9,
  },
  meals: { flexDirection: "row", gap: 7 },
  mealWrap: { flex: 1, minWidth: 0 },
  mealChip: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  mealChipText: { fontSize: 12.5, fontWeight: "700", letterSpacing: -0.1 },

  days: { flexDirection: "row" },
  dayCell: { flex: 1, alignItems: "center", gap: 5, paddingVertical: 2 },
  dayLetter: { fontSize: 9.5, fontWeight: "700", letterSpacing: 0.9 },
  dayNum: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  dayDisc: { position: "absolute", width: 36, height: 36, borderRadius: 18 },
  dayNumText: { fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] },

  note: { fontSize: 12.5, fontWeight: "500", lineHeight: 18, marginTop: 16 },

  moveBtn: { height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  moveBtnText: { fontSize: 16, fontWeight: "700" },
});
