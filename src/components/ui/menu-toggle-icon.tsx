import React, { useEffect } from "react";
import Svg, { Path } from "react-native-svg";
import Animated, {
  Easing,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useReduceMotion } from "@/components/ui/ai-status";

/**
 * Web MenuToggleIcon ported 1:1: three lines morph into an X. The mark rotates -45°, the long
 * curve's dash pattern stretches and slides so its right edge becomes the second diagonal, and
 * the middle line completes the cross. 32-unit viewBox, 2.5 stroke.
 */

// The long curve: hamburger's top bar sweeps around the right side and back along the bottom.
const CURVE =
  "M27 10 13 10C10.8 10 9 8.2 9 6 9 3.5 10.8 2 13 2 15.2 2 17 3.8 17 6L17 26C17 28.2 18.8 30 21 30 23.2 30 25 28.2 25 26 25 23.8 23.2 22 21 22L7 22";
const LINE = "M7 16 27 16";
// The web swaps dasharray 12 63 → 20 300 and slides the offset to -32.42 along the same path.
const DASH_LEN: [number, number] = [12, 20];
const DASH_GAP: [number, number] = [63, 300];
const DASH_OFFSET = -32.42;

const AnimatedPath = Animated.createAnimatedComponent(Path);

export function MenuToggleIcon({
  open,
  size = 20,
  color,
  strokeWidth = 2.5,
  duration = 500,
}: {
  open: boolean;
  size?: number;
  color: string;
  strokeWidth?: number;
  duration?: number;
}) {
  const reduce = useReduceMotion();
  const t = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    t.value = reduce
      ? open
        ? 1
        : 0
      : withTiming(open ? 1 : 0, { duration, easing: Easing.inOut(Easing.ease) });
  }, [open, reduce, t, duration]);
  const rotate = useAnimatedStyle(() => ({ transform: [{ rotate: `${-45 * t.value}deg` }] }));
  const curveProps = useAnimatedProps(() => ({
    strokeDasharray: `${interpolate(t.value, [0, 1], DASH_LEN)} ${interpolate(t.value, [0, 1], DASH_GAP)}`,
    strokeDashoffset: DASH_OFFSET * t.value,
  }));
  return (
    <Animated.View style={rotate}>
      <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
        <AnimatedPath
          d={CURVE}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          animatedProps={curveProps}
        />
        <Path
          d={LINE}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Animated.View>
  );
}
