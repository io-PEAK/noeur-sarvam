import React from "react";
import Animated, {
  Easing,
  useAnimatedStyle,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Check } from "lucide-react-native";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";

/**
 * The app's selection tick: a hollow ring becomes a solid disc when on while the check springs
 * in and folds back when off. Size is the disc's diameter; everything else scales with it. `tone`
 * fills the disc, defaulting to primary ink; callers can pass `colors.green`.
 */
export function Tick({
  on,
  size = 24,
  tone,
  ink,
}: {
  on: boolean;
  size?: number;
  tone?: string;
  ink?: string;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const fill = tone ?? c.accent;
  const mark = ink ?? c.onAccent;

  const ring = useAnimatedStyle(
    () => ({
      backgroundColor: withTiming(on ? fill : "rgba(0, 0, 0, 0)", {
        duration: reduce ? 0 : 170,
        easing: Easing.out(Easing.cubic),
      }),
      borderColor: withTiming(on ? fill : c.textTertiary, {
        duration: reduce ? 0 : 170,
        easing: Easing.out(Easing.cubic),
      }),
    }),
    [on, reduce, fill, c],
  );

  const check = useAnimatedStyle(
    () => ({
      opacity: withTiming(on ? 1 : 0, { duration: reduce ? 0 : 140 }),
      transform: [
        {
          scale: reduce
            ? on
              ? 1
              : 0.4
            : withSpring(on ? 1 : 0.4, { damping: 13, stiffness: 360, mass: 0.55 }),
        },
      ],
    }),
    [on, reduce],
  );

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ring,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: size >= 24 ? 1.5 : 1.25,
        },
        ring,
      ]}
    >
      <Animated.View style={check}>
        <Check size={Math.round(size * 0.54)} color={mark} strokeWidth={3} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = {
  ring: { alignItems: "center", justifyContent: "center" } as const,
};
