import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";

/**
 * Pill on a card head: icon plus value, with a label that wipes in on tap. A hidden twin measures
 * the label's natural width so the wrapper grows to exactly it.
 */
export function Chip({ icon, label, value, fill }: { icon: React.ReactNode; label: string; value: string; fill?: string }) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const [open, setOpen] = useState(false);
  const [labelW, setLabelW] = useState(0);
  const p = useSharedValue(0);

  useEffect(() => {
    if (reduce) p.value = open ? 1 : 0;
    else p.value = withTiming(open ? 1 : 0, { duration: 200, easing: Easing.out(Easing.cubic) });
  }, [open, reduce, p]);

  const labelStyle = useAnimatedStyle(() => ({
    width: labelW * p.value,
    marginLeft: 4 * p.value,
    opacity: p.value,
  }));

  return (
    <Pressable
      onPress={() => {
        haptics.select();
        setOpen((o) => !o);
      }}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}`}
      accessibilityState={{ expanded: open }}
      style={[styles.chip, { backgroundColor: fill ?? c.accentSoft }]}
    >
      {icon}
      <Animated.View style={[styles.chipLabelWrap, labelStyle]}>
        <Text numberOfLines={1} style={[styles.chipLabel, { color: c.textSecondary, width: labelW || undefined }]}>
          {label}
        </Text>
      </Animated.View>
      <Text style={[styles.chipValue, { color: c.text }]}>{value}</Text>
      <Text
        numberOfLines={1}
        onLayout={(e) => {
          const w = Math.ceil(e.nativeEvent.layout.width);
          setLabelW((prev) => (prev === w ? prev : w));
        }}
        style={[styles.chipLabel, styles.chipMeasure]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", height: 26, borderRadius: 13, paddingHorizontal: 10 },
  chipLabelWrap: { overflow: "hidden", alignItems: "flex-end" },
  chipLabel: { fontSize: 11.5, fontWeight: "600", letterSpacing: 0.15 },
  chipMeasure: { position: "absolute", left: 0, top: 0, opacity: 0 },
  chipValue: { fontSize: 11.5, fontWeight: "600", letterSpacing: 0.15, marginLeft: 4 },
});
