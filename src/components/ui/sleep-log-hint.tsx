import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { useAppTheme } from "@/theme/theme-context";

export function SleepLogHint() {
  const { colors } = useAppTheme();
  const reduced = useReducedMotion();
  const phase = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    // Both marks rest for the second half of each cycle.
    phase.value = withRepeat(withTiming(1, { duration: 2400, easing: Easing.linear }), -1);
    return () => cancelAnimation(phase);
  }, [phase, reduced]);

  const first = useAnimatedStyle(() => ({
    opacity: interpolate(phase.value, [0, 0.13, 0.36, 1], [0.55, 1, 0.55, 0.55]),
  }));
  const second = useAnimatedStyle(() => ({
    opacity: interpolate(phase.value, [0, 0.1, 0.23, 0.46, 1], [0.72, 0.72, 1, 0.72, 0.72]),
  }));

  return (
    <View pointerEvents="none" style={styles.hint}>
      <Animated.View style={first}>
        <ChevronRight size={20} strokeWidth={1.8} color={colors.sleep} />
      </Animated.View>
      <Animated.View style={[styles.second, second]}>
        <ChevronRight size={20} strokeWidth={1.8} color={colors.sleep} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { flexDirection: "row", alignSelf: "center", marginLeft: 4, top: 8 },
  second: { marginLeft: -12 },
});
