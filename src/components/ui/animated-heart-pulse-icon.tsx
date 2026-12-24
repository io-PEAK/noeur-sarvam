import React, { useEffect, useRef } from "react";
import Svg, { Path } from "react-native-svg";
import Animated, { Easing, useAnimatedProps, useSharedValue, withDelay, withSequence, withTiming } from "react-native-reanimated";

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Heart + ECG icon: the heart scales and the pulse line squishes on activation. */
export function AnimatedHeartPulseIcon({ size = 13, color = "#fff", active = false }: { size?: number; color?: string; active?: boolean }) {
  const heartScale = useSharedValue(1);
  const pulseScaleY = useSharedValue(1);
  const wasActive = useRef(active);

  useEffect(() => {
    if (active && !wasActive.current) {
      const t = setTimeout(() => {
        heartScale.value = withSequence(
          withTiming(1.07, { duration: 210, easing: Easing.inOut(Easing.ease) }),
          withTiming(0.97, { duration: 210, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 180, easing: Easing.inOut(Easing.ease) }),
        );
        pulseScaleY.value = withDelay(
          30,
          withSequence(
            withTiming(1.4, { duration: 210, easing: Easing.inOut(Easing.ease) }),
            withTiming(0.8, { duration: 210, easing: Easing.inOut(Easing.ease) }),
            withTiming(1, { duration: 140, easing: Easing.inOut(Easing.ease) }),
          ),
        );
      }, 220);
      return () => clearTimeout(t);
    }
    if (!active) {
      heartScale.value = 1;
      pulseScaleY.value = 1;
    }
    wasActive.current = active;
  }, [active, heartScale, pulseScaleY]);

  const heartProps = useAnimatedProps(() => ({ scale: heartScale.value, origin: "12, 12" }));
  const pulseProps = useAnimatedProps(() => ({ scaleY: pulseScaleY.value, origin: "12, 13" }));

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <AnimatedPath
        animatedProps={heartProps}
        d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"
      />
      <AnimatedPath
        animatedProps={pulseProps}
        d="M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27"
      />
    </Svg>
  );
}