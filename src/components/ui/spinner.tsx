import React, { useEffect } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useAppTheme } from "@/theme/theme-context";

type SpinnerSize = "sm" | "md" | "lg" | "xl";

interface SpinnerProps {
  size?: SpinnerSize;
  /** Blade color; defaults to the theme's primary ink. */
  color?: string;
  style?: StyleProp<ViewStyle>;
}

const SIZE: Record<SpinnerSize, number> = { sm: 14, md: 21, lg: 24, xl: 30 };
/** Blade opacities for the iOS comet tail: solid at the motion front, falling off fast behind. */
const OPACITY = [
  1, 0.86, 0.72, 0.58, 0.47, 0.38, 0.3, 0.24, 0.19, 0.15, 0.11, 0.08,
];

/**
 * The iOS 12-blade spinner: one linear rotation, blades at graduated opacity. Holds still under
 * reduce motion.
 */
export function Spinner({ size = "md", color, style }: SpinnerProps) {
  const { colors: c } = useAppTheme();
  const ink = color ?? c.text;
  const s = SIZE[size];
  const reduce = useReducedMotion();

  const rotate = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    rotate.value = withRepeat(
      withTiming(360, { duration: 1000, easing: Easing.linear }),
      -1,
      false,
    );
  }, [reduce, rotate]);
  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotate.value}deg` }],
  }));

  const bladeW = Math.max(1.5, s * 0.105);
  const bladeH = s * 0.3;

  return (
    <View
      style={[{ width: s, height: s }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[StyleSheet.absoluteFill, ringStyle]}>
        {Array.from({ length: 12 }).map((_, i) => (
          // A full-bleed rotor per blade, rotated i·30°, with the blade pinned to the ring's top
          // edge; rotation about the container's centre spreads them evenly.
          <View
            key={i}
            style={[
              styles.bladeArm,
              { transform: [{ rotate: `${i * 30}deg` }] },
            ]}
          >
            <View
              style={{
                width: bladeW,
                height: bladeH,
                borderRadius: bladeW / 2,
                backgroundColor: ink,
                opacity: OPACITY[i % OPACITY.length],
                marginTop: s * 0.08,
              }}
            />
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  bladeArm: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
  },
});
