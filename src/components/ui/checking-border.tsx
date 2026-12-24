import React, { useEffect, useState } from "react";
import { StyleSheet, type LayoutChangeEvent } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

const AnimatedRect = Animated.createAnimatedComponent(Rect);

/** The chat composer glow's old palette — pink through violet — without the blue it used to carry. */
const PINK = "#F472B6";
const ROSE = "#EC4899";
const FUCHSIA = "#D946EF";
const VIOLET = "#A855F7";

const CORE = 4;
const HALO = 14;
const LAP_MS = 1500;
/** Share of the whole perimeter the comet covers; it bends around every corner as one stroke. */
const DASH_SHARE = 0.34;
/** Corner radius following the display's own curves, so the stroke never leaves the glass. */
const CORNER = 48;

/**
 * A single rounded outline around the whole page; the frame always carries the pink-violet
 * gradient. One dash travels the full perimeter (corners included) with a pattern exactly one
 * perimeter long, so the repeat is seamless; reduce-motion parks the dash instead of animating it.
 */
export function CheckingBorder({ active }: { active: boolean }) {
  const reduce = useReducedMotion();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const fade = useSharedValue(0);
  const travel = useSharedValue(0);

  const inset = CORE / 2;
  const w = Math.max(size.width - CORE, 0);
  const h = Math.max(size.height - CORE, 0);
  const corner = Math.min(CORNER, w / 2, h / 2);
  const perimeter = 2 * (w + h) - 8 * corner + 2 * Math.PI * corner;
  const dash = perimeter * DASH_SHARE;

  useEffect(() => {
    fade.value = withTiming(active ? 1 : 0, { duration: active ? 160 : 280 });
    if (!active || perimeter <= 0) {
      cancelAnimation(travel);
      travel.value = 0;
      return;
    }
    if (reduce) {
      travel.value = 0;
      return;
    }
    // Dash + gap add up to exactly one perimeter, so offsetting by a full perimeter lands on an
    // identical picture. Repeating that sweep never shows a jump or a restart.
    travel.value = 0;
    travel.value = withRepeat(
      withTiming(-perimeter, { duration: LAP_MS, easing: Easing.linear }),
      -1,
      false,
    );
  }, [active, fade, perimeter, reduce, travel]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((current) =>
      current.width === width && current.height === height ? current : { width, height },
    );
  };

  const cometProps = useAnimatedProps(() => ({ strokeDashoffset: travel.value }));
  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  return (
    <Animated.View
      onLayout={onLayout}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, fadeStyle]}
    >
      {perimeter > 0 ? (
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient
              id="checkBase"
              x1={0}
              y1={0}
              x2={size.width}
              y2={size.height}
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0" stopColor={PINK} stopOpacity={0.68} />
              <Stop offset="0.45" stopColor={ROSE} stopOpacity={0.74} />
              <Stop offset="0.72" stopColor={FUCHSIA} stopOpacity={0.74} />
              <Stop offset="1" stopColor={VIOLET} stopOpacity={0.68} />
            </LinearGradient>
            <LinearGradient
              id="checkComet"
              x1={0}
              y1={0}
              x2={size.width}
              y2={size.height}
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0" stopColor={PINK} />
              <Stop offset="0.45" stopColor={ROSE} />
              <Stop offset="0.72" stopColor={FUCHSIA} />
              <Stop offset="1" stopColor={VIOLET} />
            </LinearGradient>
          </Defs>

          {/* The whole page is framed from the first frame, glow included. */}
          <Rect
            x={inset}
            y={inset}
            width={w}
            height={h}
            rx={corner}
            fill="none"
            stroke="url(#checkBase)"
            strokeWidth={HALO}
            strokeOpacity={0.16}
          />
          <Rect
            x={inset}
            y={inset}
            width={w}
            height={h}
            rx={corner}
            fill="none"
            stroke="url(#checkBase)"
            strokeWidth={CORE}
          />

          {/* One dash, one path: the light runs through corners without breaking. */}
          <AnimatedRect
            x={inset}
            y={inset}
            width={w}
            height={h}
            rx={corner}
            fill="none"
            stroke="url(#checkComet)"
            strokeWidth={HALO}
            strokeOpacity={0.3}
            strokeLinecap="round"
            strokeDasharray={`${dash} ${perimeter - dash}`}
            animatedProps={cometProps}
          />
          <AnimatedRect
            x={inset}
            y={inset}
            width={w}
            height={h}
            rx={corner}
            fill="none"
            stroke="url(#checkComet)"
            strokeWidth={CORE}
            strokeLinecap="round"
            strokeDasharray={`${dash} ${perimeter - dash}`}
            animatedProps={cometProps}
          />
        </Svg>
      ) : null}
    </Animated.View>
  );
}
