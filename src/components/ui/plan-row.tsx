import { TickBox as StandardTickBox, RowFill as StandardRowFill } from "./plan-row.standard";
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { useAppTheme } from "@/theme/theme-context";

/** No row wash: status is carried by the tick box and text only. */
function GlassRowFill(_props: { done: boolean; missed: boolean }) {
  return null;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** One stroke that draws itself: the dash offset runs from the path's full length down to zero. */
function DrawnStroke({ d, length, delay, duration, color, width }: {
  d: string;
  length: number;
  delay: number;
  duration: number;
  color: string;
  width: number;
}) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(1);
  // The static hidden offset guards the first paint before the animated value attaches; it hands
  // over a frame later so the stroke can't stay hidden when animation is unavailable.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setArmed(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => {
    progress.value = reduceMotion
      ? 0
      : withDelay(delay, withTiming(0, { duration, easing: Easing.out(Easing.cubic) }));
  }, [delay, duration, reduceMotion, progress]);
  const dashed = useAnimatedProps(() => ({ strokeDashoffset: progress.value }));
  return (
    <AnimatedPath
      d={d}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDashoffset={armed ? undefined : length}
      strokeDasharray={length}
      fill="none"
      animatedProps={dashed}
    />
  );
}

/** The tick box: an ink filled check when ticked, a filled red cross badge when missed, else a hollow ring. */
function GlassTickBox({ done, missed }: { done: boolean; missed: boolean }) {
  const { colors: c, isLight } = useAppTheme();
  const cross = isLight ? c.onDanger : c.background;
  const shell = useAnimatedStyle(
    () => ({
      backgroundColor: done
        ? withTiming(c.accent, { duration: 150 })
        : missed
          ? withTiming(c.danger, { duration: 150 })
          : withTiming("transparent", { duration: 120 }),
      borderColor: done
        ? withTiming(c.accent, { duration: 150 })
        : missed
          ? withTiming(c.danger, { duration: 150 })
          : withTiming(c.textTertiary, { duration: 120 }),
    }),
    [done, missed, c],
  );
  return (
    <View style={styles.boxCell}>
      <Animated.View style={[styles.box, shell]}>
        {done ? (
          <Svg width={12} height={12} viewBox="0 0 16 16">
            <DrawnStroke d="M3.6 8.4 L6.9 11.6 L12.4 5.2" length={13.5} delay={110} duration={480} color={c.onAccent} width={2.3} />
          </Svg>
        ) : missed ? (
          <Svg width={12} height={12} viewBox="0 0 16 16">
            <DrawnStroke d="M4.7 4.7 L11.3 11.3" length={9.8} delay={70} duration={320} color={cross} width={2.3} />
            <DrawnStroke d="M11.3 4.7 L4.7 11.3" length={9.8} delay={240} duration={320} color={cross} width={2.3} />
          </Svg>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  boxCell: { width: 20, alignSelf: "center", alignItems: "center" },
  box: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});

export function TickBox(props: React.ComponentProps<typeof GlassTickBox>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassTickBox {...props} /> : <StandardTickBox {...props} />;
}

export function RowFill(props: React.ComponentProps<typeof GlassRowFill>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassRowFill {...props} /> : <StandardRowFill {...props} />;
}
