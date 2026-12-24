import React from "react";
import { useAppTheme } from "@/theme/theme-context";
import { MetricSheen } from "./liquid-glass";
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

/** One colour's share of a segmented bar. */
export interface SegmentPart {
  /** Stable identity, used for the measured frame reports. */
  key: string;
  /** Relative width: the parts divide whatever the gaps leave. */
  weight: number;
  color: string;
  opacity?: number;
}

interface SegmentBarProps {
  parts: SegmentPart[];
  height: number;
  /** Space between parts. Defaults to 4. */
  gap?: number;
  /** Corner radius where two parts meet. Defaults to a quarter of the height capped at 4dp;
   *  the bar's outer ends always take half the height (a full capsule). */
  innerRadius?: number;
  /** Smallest width a part may take, so a rounding-error share still reads. */
  minWidth?: number;
  /** 0→1 clock for the grow animation. Omit to draw the bar at rest. */
  progress?: SharedValue<number>;
  /** Each part's measured frame, in the bar's coordinate space. */
  onPartLayout?: (key: string, frame: { x: number; width: number }) => void;
  style?: StyleProp<ViewStyle>;
}

function Segment({
  part,
  first,
  last,
  cap,
  inner,
  minWidth,
  progress,
  onLayout,
}: {
  part: SegmentPart;
  /** First drawn part: its outer left end is a full capsule. */
  first: boolean;
  /** Last drawn part: its outer right end is a full capsule. */
  last: boolean;
  cap: number;
  inner: number;
  minWidth?: number;
  progress?: SharedValue<number>;
  onLayout?: (e: LayoutChangeEvent) => void;
}) {
  const { colors } = useAppTheme();
  const grow = useAnimatedStyle(() => {
    const p = progress ? progress.value : 1;
    const style: ViewStyle = {
      // Weight, not width: gaps come off the total first, so they stay equal and the bar never
      // overflows.
      flexGrow: Math.max(p * part.weight, 0.0001),
    };
    // Ramps with the clock so nothing shows before the bar starts.
    if (minWidth && part.weight > 0) style.minWidth = p * minWidth;
    return style;
  });
  return (
    <Animated.View
      onLayout={onLayout}
      style={[
        {
          flexBasis: 0,
          overflow: "hidden",
          flexShrink: 1,
          backgroundColor: part.color,
          opacity: part.opacity ?? 1,
          borderTopLeftRadius: first ? cap : inner,
          borderBottomLeftRadius: first ? cap : inner,
          borderTopRightRadius: last ? cap : inner,
          borderBottomRightRadius: last ? cap : inner,
        },
        grow,
      ]}
    >
      {colors.glass && <MetricSheen />}
    </Animated.View>
  );
}

/**
 * Bar split into coloured parts: capsule outer ends, a small radius where parts meet, and real
 * gaps that show the surface behind them.
 */
export function SegmentBar({
  parts,
  height,
  gap = 4,
  innerRadius,
  minWidth,
  progress,
  onPartLayout,
  style,
}: SegmentBarProps) {
  const cap = height / 2;
  const inner = Math.min(innerRadius ?? Math.min(4, height / 4), cap);
  // The caps follow the parts that actually draw; a zero weight leaves no sliver to round.
  const firstShown = parts.findIndex((p) => p.weight > 0);
  const lastShown = parts.reduce((last, p, i) => (p.weight > 0 ? i : last), -1);
  return (
    <View style={[{ flexDirection: "row", height, gap }, style]}>
      {parts.map((part, i) => (
        <Segment
          key={part.key}
          part={part}
          first={i === firstShown}
          last={i === lastShown}
          cap={cap}
          inner={inner}
          minWidth={minWidth}
          progress={progress}
          onLayout={
            onPartLayout
              ? (e) => {
                  const { x, width } = e.nativeEvent.layout;
                  onPartLayout(part.key, { x, width });
                }
              : undefined
          }
        />
      ))}
    </View>
  );
}
