import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";

const APath = Animated.createAnimatedComponent(Path);

interface ProgressBorderProps {
  /** Optional seed sizes; the container measures itself, so these are only a fallback. */
  width?: number;
  height?: number;
  radius: number;
  /** 0 to 1 — the share of the edge that lights up. Anything past 1 reads as full. */
  progress: number;
  /** The tile's own hue: the live share is drawn in it so the edge never looks imported. */
  color: string;
  track: string;
  thickness?: number;
  delay?: number;
}

/**
 * Hairline edge around a rounded box whose live share rises from the bottom in the tile's hue over
 * a faint track. Two half-outlines start at the bottom midpoint and meet at the top when full; a
 * wide, near-invisible halo keeps the edge soft. The SVG measures its own container.
 */
export function ProgressBorder({ width: seedW = 0, height: seedH = 0, radius, progress, color, track, thickness = 1.25, delay = 420 }: ProgressBorderProps) {
  const reduce = useReducedMotion();
  const [containerBox, setContainerBox] = useState({ w: 0, h: 0 });
  const ref = useRef<View>(null);

  // onLayout is the preferred source, but it can be dropped for views mounted inside an animated
  // wrapper on Android, so re-measure after the entrance settles. The seed size keeps the border
  // visible in the meantime.
  const onLayout = (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) setContainerBox({ w: width, h: height });
  };
  useEffect(() => {
    const read = () => {
      ref.current?.measure((_x, _y, w, h) => {
        if (w > 0 && h > 0) setContainerBox({ w, h });
      });
    };
    const id1 = setTimeout(read, 460);
    const id2 = setTimeout(read, 900);
    return () => {
      clearTimeout(id1);
      clearTimeout(id2);
    };
  }, []);

  const width = containerBox.w > 0 ? containerBox.w : seedW;
  const height = containerBox.h > 0 ? containerBox.h : seedH;
  const inset = thickness / 2;
  const w = width - thickness;
  const h = height - thickness;
  const r = Math.max(radius - inset, 0);
  // A rounded rect's outline: straight spans, swapped for quarter-arcs at the corners.
  const perimeter = Math.max(2 * (w + h - 4 * r) + 2 * Math.PI * r, 0);
  const target = Math.min(Math.max(progress, 0), 1);
  const p = useSharedValue(0);
  const firstRun = useRef(true);
  useEffect(() => {
    if (reduce) {
      p.value = target;
      return;
    }
    if (firstRun.current) {
      firstRun.current = false;
      p.value = withDelay(delay, withTiming(target, { duration: 1100, easing: Easing.out(Easing.cubic) }));
      return;
    }
    p.value = withTiming(target, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [target, delay, p, reduce]);
  // Each half extends past the top midpoint to cover the butt-cap seam.
  const half = perimeter / 2;
  const cap = Math.min(1, thickness);
  const solid = half + cap + 0.5;
  const animated = useAnimatedProps(() => ({ strokeDashoffset: solid * (1 - p.value) }));
  if (!(width > 0) || !(height > 0)) return null;
  const x0 = inset;
  const y0 = inset;
  const x1 = inset + w;
  const y1 = inset + h;
  const cx = inset + w / 2;
  // Both start at the bottom edge's midpoint: the right half anticlockwise, the left clockwise,
  // so they rise together and meet at the top midpoint. Butt caps: round caps doubled the colour
  // at the shared start and end into dark dots.
  const halves = [
    `M${cx} ${y1}L${x1 - r} ${y1}A${r} ${r} 0 0 0 ${x1} ${y1 - r}L${x1} ${y0 + r}A${r} ${r} 0 0 0 ${x1 - r} ${y0}L${cx - cap} ${y0}`,
    `M${cx} ${y1}L${x0 + r} ${y1}A${r} ${r} 0 0 1 ${x0} ${y1 - r}L${x0} ${y0 + r}A${r} ${r} 0 0 1 ${x0 + r} ${y0}L${cx + cap} ${y0}`,
  ];
  return (
    <View ref={ref} style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={onLayout}>
      <Svg width="100%" height="100%">
        <Rect x={x0} y={y0} width={w} height={h} rx={r} ry={r} stroke={track} strokeOpacity={0.9} strokeWidth={thickness} fill="none" />
        {target > 0 && (
          <>
            {halves.map((d, i) => (
              <APath
                key={`halo-${i}`}
                d={d}
                animatedProps={animated}
                stroke={color}
                strokeOpacity={0.05}
                strokeWidth={thickness * 2.6}
                fill="none"
                strokeDasharray={`${solid} ${half + cap}`}
                strokeLinecap="butt"
              />
            ))}
            {halves.map((d, i) => (
              <APath
                key={`line-${i}`}
                d={d}
                animatedProps={animated}
                stroke={color}
                strokeOpacity={target >= 1 ? 0.26 : 0.2}
                strokeWidth={thickness}
                fill="none"
                strokeDasharray={`${solid} ${half + cap}`}
                strokeLinecap="butt"
              />
            ))}
          </>
        )}
      </Svg>
    </View>
  );
}
