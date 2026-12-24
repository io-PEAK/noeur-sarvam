import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AnimatedText, Text } from "@/components/ui/app-text";
import { Check } from "lucide-react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Sheet } from "@/components/ui/sheet";
import { useAppTheme } from "@/theme/theme-context";
import { WEEKDAYS, type Plan } from "@/data/plan";
import { haptics } from "@/lib/haptics";

import { TYPE } from "@/constants/typography";
interface CopySheetProps {
  plan: Plan;
  sourceIndex: number;
  tab: "meals" | "workout";
  onClose: () => void;
  onCopy: (targets: number[], options: { meals: boolean; workout: boolean }) => void;
}

/** "Copy this day to…": pick the days, then copy the active tab's part. */
export function CopySheet({ plan, sourceIndex, tab, onClose, onCopy }: CopySheetProps) {
  const { colors: c, isLight } = useAppTheme();
  // Dark mode reads grey-violet `blue` as washed out, so the enabled button here uses the dark
  // Save-day CTA's accent fill and dark ink.
  const action = !isLight ? c.accent : c.blue;
  const actionInk = !isLight ? c.onAccent : "#FFFFFF";
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const sourceName = WEEKDAYS[sourceIndex] ?? "this day";
  const isRestDay = !plan.days[sourceIndex]?.workout;
  const isMeals = tab === "meals";

  const title = isMeals
    ? `Copy ${sourceName}'s meals to other days`
    : `Copy ${sourceName}'s workout to other days`;

  const subtitle = isMeals
    ? "Replaces their meals."
    : isRestDay
      ? "Sets those days to rest."
      : "Replaces their workout.";

  const toggle = (i: number) => {
    if (i === sourceIndex) return;
    haptics.select();
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };

  const otherDays = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== sourceIndex);
  const selectedArr = [...selected];
  const canCopy = selected.size > 0;

  // One short timing drives the CTA's fill and ink, so picking the first day colours
  // the button instead of snapping it.
  const active = useSharedValue(canCopy ? 1 : 0);
  useEffect(() => {
    active.value = withTiming(canCopy ? 1 : 0, { duration: 180 });
  }, [active, canCopy]);
  const buttonStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      active.value,
      [0, 1],
      [c.blueSoft, action],
    ),
  }));
  const buttonTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(active.value, [0, 1], [action, actionInk]),
  }));

  const buttonLabel = selected.size === 0
    ? "Choose days"
    : `Copy to ${selected.size} day${selected.size === 1 ? "" : "s"}`;

  return (
    <Sheet visible onClose={onClose} title={title} subtitle={subtitle}>
      <View style={styles.days}>
        {otherDays.map((i) => {
          const isSelected = selected.has(i);
          return (
            <View key={i} style={styles.dayWrap}>
              <Pressable
                onPress={() => toggle(i)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                accessibilityLabel={WEEKDAYS[i]}
                style={({ pressed }) => [
                  styles.dayCell,
                  {
                    backgroundColor: isSelected
                      ? "rgba(59, 123, 235, 0.14)"
                      : c.surface,
                    borderColor: isSelected ? action : c.separator,
                    borderWidth: isSelected ? 1.5 : 1,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Text style={[styles.dayLabel, { color: isSelected ? action : c.text }]}>
                  {WEEKDAYS[i].slice(0, 3)}
                </Text>
              </Pressable>
              {isSelected ? (
                <View style={[styles.checkBadge, { backgroundColor: action, borderColor: isLight ? c.backgroundSelected : c.surfaceElevated }]}>
                  <Check size={11} color={actionInk} strokeWidth={3} />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      <Pressable
        onPress={() => {
          if (!canCopy) return;
          haptics.success();
          onCopy(selectedArr, { meals: isMeals, workout: !isMeals });
        }}
        disabled={!canCopy}
        accessibilityRole="button"
        accessibilityLabel={buttonLabel}
        style={styles.copyBtn}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.copyBtnFill, buttonStyle]}
        />
        <AnimatedText style={[styles.copyBtnText, buttonTextStyle]}>
          {buttonLabel}
        </AnimatedText>
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  days: { flexDirection: "row", gap: 8, marginBottom: 24, paddingTop: 8, paddingRight: 4 },
  dayWrap: { flex: 1, position: "relative" },
  dayCell: { minHeight: 52, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  dayLabel: { ...TYPE.action },
  checkBadge: {
    position: "absolute",
    top: -2,
    right: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  copyBtn: { height: 52, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  copyBtnFill: { borderRadius: 24 },
  copyBtnText: { fontSize: 16, fontWeight: "700" },
});
