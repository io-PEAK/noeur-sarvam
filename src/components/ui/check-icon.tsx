import React, { useEffect } from "react";
import Svg, { Path } from "react-native-svg";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useReduceMotion } from "@/components/ui/ai-status";

/**
 * Checkmark that draws itself over 400 ms; reduce-motion shows the finished mark.
 */

const AnimatedPath = Animated.createAnimatedComponent(Path);

// Length of "M4 12 9 17L20 6": √50 + √242 ≈ 22.63. The web animates pathLength; RN dashes the path.
const LEN = 22.63;

export function CheckIcon({ size = 15, color }: { size?: number; color: string }) {
  const reduce = useReduceMotion();
  const draw = useSharedValue(0);
  useEffect(() => {
    if (reduce) {
      draw.value = 1;
      return;
    }
    draw.value = 0;
    draw.value = withTiming(1, { duration: 400, easing: Easing.out(Easing.cubic) });
  }, [reduce, draw]);
  const pathProps = useAnimatedProps(() => ({
    // The fade finishes inside the first quarter of the draw; then only the stroke moves.
    opacity: Math.min(1, draw.value * 4),
    strokeDashoffset: LEN * (1 - draw.value),
  }));
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: 0.5 + draw.value * 0.5 }] }));
  return (
    <Animated.View style={[{ width: size, height: size }, pop]}>
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <AnimatedPath
          d="M4 12 9 17L20 6"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={`${LEN} ${LEN}`}
          animatedProps={pathProps}
        />
      </Svg>
    </Animated.View>
  );
}
