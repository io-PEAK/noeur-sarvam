import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { MetricSheen } from "./liquid-glass";

/**
 * Thin progress bar for a value against its goal. Width is animated through a shared value so
 * updates move smoothly; starts empty on mount and settles instantly with reduced motion.
 */
export function Meter({
  value,
  target,
  color,
  label,
}: {
  value: number;
  target: number;
  color: string;
  /** Accessible label; omit to keep the bar decorative. */
  label?: string;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const share = target > 0 ? Math.min(Math.max(value / target, 0), 1) : 0;
  const progress = useSharedValue(reduce ? share : 0);
  useEffect(() => {
    progress.value = reduce ? share : withTiming(share, { duration: 420, easing: Easing.out(Easing.cubic) });
  }, [progress, reduce, share]);
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  return (
    <View
      style={[styles.track, { backgroundColor: c.track }]}
      accessible={!!label}
      accessibilityRole={label ? "progressbar" : undefined}
      accessibilityLabel={label}
      accessibilityValue={label ? { min: 0, max: 100, now: Math.round(share * 100) } : undefined}
    >
      <Animated.View style={[styles.fill, { backgroundColor: color }, fill]}>
        {c.glass && <MetricSheen />}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 2, overflow: "hidden" },
});
