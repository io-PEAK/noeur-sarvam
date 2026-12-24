import React, { useEffect } from "react";
import Svg, { Path } from "react-native-svg";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

/** The brand mark, verbatim from the shipped icon geometry (assets/images/icon-*.svg):
 *  the black loop with its off-centre hole. The 512 viewBox scales it losslessly. */
export const LOOP_PATH =
  "M283.843 104.082C325.843 102.082 344.843 137.082 351.843 173.082C358.843 210.082 397.843 228.082 405.843 265.082C416.843 314.082 375.843 343.082 336.843 351.082C299.843 359.082 281.843 399.082 242.843 406.082C193.843 416.082 167.843 380.082 163.843 341.082C159.843 304.082 121.843 286.082 109.843 250.082C94.8433 207.082 115.843 173.082 156.843 165.082C195.843 158.082 209.843 124.082 245.843 110.082C258.843 105.082 271.843 104.082 283.843 104.082ZM295.843 195.082C281.843 178.082 256.843 184.082 243.843 203.082C229.843 225.082 209.843 233.082 197.843 249.082C181.843 270.082 187.843 293.082 209.843 302.082C230.843 311.082 248.843 320.082 264.843 311.082C283.843 301.082 288.843 277.082 308.843 260.082C332.843 241.082 328.843 221.082 311.843 210.082C305.843 206.082 300.843 201.082 295.843 195.082Z";

/**
 * The loop mark, turning clockwise forever. One place for the geometry and the turn so the
 * front door and brand moment stay in sync; reduced motion rests it.
 */
export function BrandMark({
  size = 72,
  color = "#0B0C10",
  /** One full turn, in ms. The front door turns slowly; the brand moment a touch faster. */
  duration = 12000,
}: {
  size?: number;
  color?: string;
  duration?: number;
}) {
  const reduce = useReducedMotion();
  const spin = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    spin.value = withRepeat(withTiming(360, { duration, easing: Easing.linear }), -1, false);
  }, [duration, reduce, spin]);
  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));
  return (
    <Animated.View style={spinStyle}>
      <Svg width={size} height={size} viewBox="0 0 512 512">
        <Path d={LOOP_PATH} fill={color} fillRule="evenodd" />
      </Svg>
    </Animated.View>
  );
}
