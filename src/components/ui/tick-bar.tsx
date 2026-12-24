import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useAppTheme } from "@/theme/theme-context";

interface Props {
  /** 0 to 1. */
  value: number;
  count?: number;
  height?: number;
}

/** One ruler tick: it fills while the sweep crosses this tick's own unit of the count. */
function Tick({ fill, index, height, onColor, offColor }: {
  fill: SharedValue<number>;
  index: number;
  height: number;
  onColor: string;
  offColor: string;
}) {
  const style = useAnimatedStyle(
    () => ({
      backgroundColor: interpolateColor(fill.value, [index, index + 1], [offColor, onColor]),
    }),
    [index, onColor, offColor],
  );
  return <Animated.View style={[styles.tick, { height }, style]} />;
}

/** Ruler-style progress meter: ticks lit up to `value`. One sweep across the count colours them
 *  in order. */
export function TickBar({ value, count = 30, height = 22 }: Props) {
  const { colors: c, isLight } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const on = Math.round(Math.min(Math.max(value, 0), 1) * count);
  const fill = useSharedValue(on);
  useEffect(() => {
    // One unit of sweep per tick the count moved, so a jump ripples and a single tick just fades.
    const distance = Math.abs(on - fill.value);
    fill.value = withTiming(on, { duration: reduceMotion ? 0 : 160 * Math.max(1, distance) });
  }, [on, reduceMotion, fill]);
  const onColor = c.glass ? (isLight ? "#138266" : "#6EDBC0") : isLight ? c.ring : c.lime;
  const offColor = c.glass ? (isLight ? "#BAC4D2" : "#545965") : c.trackStrong;
  return (
    <View
      style={[styles.row, { height }]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
    >
      {Array.from({ length: count }, (_, i) => (
        <Tick key={i} fill={fill} index={i} height={c.glass && i % 5 !== 0 ? height * 0.65 : height} onColor={onColor} offColor={offColor} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  tick: { width: 4, borderRadius: 2 },
});
