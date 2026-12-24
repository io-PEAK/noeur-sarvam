import React, { useEffect } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";

const SWEEP_MS = 1400;

/** One clock for a skeleton group so every bone’s highlight travels together. */
export function useSkeletonSweep(active = true) {
  const reduce = useReduceMotion();
  const sweep = useSharedValue(0);

  useEffect(() => {
    if (reduce || !active) {
      cancelAnimation(sweep);
      sweep.value = 0;
      return;
    }
    sweep.value = 0;
    sweep.value = withRepeat(
      withTiming(1, { duration: SWEEP_MS, easing: Easing.linear }),
      -1,
      false,
    );
    return () => cancelAnimation(sweep);
  }, [active, reduce, sweep]);

  return { sweep, reduce };
}

type SkeletonProps = {
  sweep: SharedValue<number>;
  color: string;
  /** Peak of the travelling band; defaults to a theme-aware white wash. */
  highlight?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

/**
 * Muted placeholder with a light band sweeping across it. Same idea as a web `animate-pulse`
 * skeleton, with a moving highlight instead of only fading the fill.
 */
export function Skeleton({ sweep, color, highlight, style, children }: SkeletonProps) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const peak =
    highlight ??
    (c.mode === "light" ? "rgba(255,255,255,0.78)" : "rgba(255,255,255,0.16)");
  const band = useAnimatedStyle(() => ({
    left: `${-70 + sweep.value * 170}%`,
  }));

  return (
    <View style={[styles.bone, { backgroundColor: color }, style]}>
      {!reduce ? (
        <Animated.View pointerEvents="none" style={[styles.band, band]}>
          <LinearGradient
            colors={["transparent", peak, "transparent"]}
            locations={[0.15, 0.5, 0.85]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  bone: { overflow: "hidden" },
  band: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: "55%",
  },
});
