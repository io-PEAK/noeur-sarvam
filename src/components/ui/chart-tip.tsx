import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Svg, { Path } from "react-native-svg";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useAppTheme } from "@/theme/theme-context";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useTooltipGroup } from "@/components/ui/screen";

/** Opacity for marks a selection is not on, shared so every chart dims the same amount. */
export const DIMMED = 0.45;

/** Close an open chart tooltip as soon as its page scrolls or another tip opens. */
export function useDismissOnScroll(open: boolean, dismiss: () => void) {
  const group = useTooltipGroup();
  const cb = useRef(dismiss);
  useEffect(() => {
    cb.current = dismiss;
  }, [dismiss]);
  useEffect(() => {
    if (!open || !group) return;
    return group.subscribe(() => cb.current());
  }, [open, group]);
}

interface ChartTipProps {
  /** Anchor centre, in the coordinate space of the chart that renders it. */
  x: number;
  y: number;
  /** Width of that space, so the chip never leaves the card. */
  containerWidth: number;
  /** "auto" flips under the anchor when there is no room above. */
  place?: "auto" | "above" | "below";
  /** How far the chip may reach above the chart's box before "auto" flips below. */
  headroom?: number;
  /** Extra px the chip may lean past the chart's box on either side, using the card's padding. */
  slack?: number;
  /** Colour of the tapped element; the border and tail carry it back to the selection. */
  tint?: string;
  /** Gap kept between the chip and the container's edges. */
  margin?: number;
  /** Fixed outer width. Without it the chip measures its content, capped by `maxWidth`. */
  width?: number;
  /** Supply to make the tip close itself when the page scrolls. */
  onDismiss?: () => void;
  children: React.ReactNode;
}

const noop = () => {};

/** Tail geometry: a smooth curved pointer whose base is part of the chip's border path. */
const TAIL_W = 20;
const TAIL_H = 8;
// 1dp beyond the tip keeps the rounded stroke cap inside the SVG viewport.
const TAIL_PAD = 1;
const TIP_RADIUS = 9;
const BORDER_W = StyleSheet.hairlineWidth;

function tipPaths(boxW: number, boxH: number, tailX: number, below: boolean) {
  const half = BORDER_W / 2;
  const r = Math.max(TIP_RADIUS - half, 0);
  const x0 = half;
  const x1 = Math.max(boxW - half, x0 + 2 * r);
  const y0 = (below ? TAIL_H + TAIL_PAD : 0) + half;
  const y1 = Math.max(y0 + boxH - BORDER_W, y0 + 2 * r);
  const tx = Math.min(Math.max(tailX, x0 + r), Math.max(x1 - r - TAIL_W, x0 + r));

  const tailCurve = below
    ? `C ${tx + 4} ${y0}, ${tx + 6.8} ${y0 - 1.4}, ${tx + 8.2} ${y0 - 4.2} C ${tx + 9.1} ${y0 - 6}, ${tx + 9.5} ${y0 - 8}, ${tx + 10} ${y0 - 8} C ${tx + 10.5} ${y0 - 8}, ${tx + 10.9} ${y0 - 6}, ${tx + 11.8} ${y0 - 4.2} C ${tx + 13.2} ${y0 - 1.4}, ${tx + 16} ${y0}, ${tx + 20} ${y0}`
    : `C ${tx + 16} ${y1}, ${tx + 13.2} ${y1 + 1.4}, ${tx + 11.8} ${y1 + 4.2} C ${tx + 10.9} ${y1 + 6}, ${tx + 10.5} ${y1 + 8}, ${tx + 10} ${y1 + 8} C ${tx + 9.5} ${y1 + 8}, ${tx + 9.1} ${y1 + 6}, ${tx + 8.2} ${y1 + 4.2} C ${tx + 6.8} ${y1 + 1.4}, ${tx + 4} ${y1}, ${tx} ${y1}`;

  const topSeg = below ? `L ${tx} ${y0} ${tailCurve} L ${x1 - r} ${y0}` : `L ${x1 - r} ${y0}`;
  const botSeg = below ? `L ${x0 + r} ${y1}` : `L ${tx + 20} ${y1} ${tailCurve} L ${x0 + r} ${y1}`;

  const outline =
    `M ${x0 + r} ${y0} ${topSeg} ` +
    `A ${r} ${r} 0 0 1 ${x1} ${y0 + r} ` +
    `L ${x1} ${y1 - r} ` +
    `A ${r} ${r} 0 0 1 ${x1 - r} ${y1} ${botSeg} ` +
    `A ${r} ${r} 0 0 1 ${x0} ${y1 - r} ` +
    `L ${x0} ${y0 + r} ` +
    `A ${r} ${r} 0 0 1 ${x0 + r} ${y0} Z`;

  // Overlap 1dp inside the chip's solid fill so anti-aliasing never shows a seam at the base.
  const tailFill = below
    ? `M ${tx} ${y0 + 1} L ${tx} ${y0} ${tailCurve} L ${tx + 20} ${y0 + 1} Z`
    : `M ${tx + 20} ${y1 - 1} L ${tx + 20} ${y1} ${tailCurve} L ${tx} ${y1 - 1} Z`;

  return { outline, tailFill };
}

/** Solid tint at 55% over the chip's base colour, so the border reads the same on any
    backdrop. Other colour formats pass through untouched. */
const tintMix = (col: string, base: readonly [number, number, number]) => {
  if (col.length !== 7 || col[0] !== "#") return col;
  const n = parseInt(col.slice(1), 16);
  const mix = (t: number, c: number) => Math.round(t * 0.55 + c * 0.45);
  return `rgb(${mix((n >> 16) & 255, base[0])}, ${mix((n >> 8) & 255, base[1])}, ${mix(n & 255, base[2])})`;
};

/** Floating chip anchored to a chart point. Measures its content in a hidden twin, clamps to the
 *  chart width, flips under the anchor when there is no room above, and points back with a tinted
 *  tail. Never takes touches — the chart owns the taps. */
export function ChartTip({ x, y, containerWidth, place = "auto", headroom = 64, tint, margin = 2, slack = 0, width, onDismiss, children }: ChartTipProps) {
  const { isLight } = useAppTheme();
  const reduce = useReduceMotion();
  const group = useTooltipGroup();
  const [size, setSize] = useState<{ w: number; h: number; rawH: number } | null>(null);
  const [box, setBox] = useState<{ size: { w: number; h: number; rawH: number }; w: number; h: number } | null>(null);

  // Opening a tip closes every other one. Declared first so it runs before the subscriptions
  // below, keeping the new tip from catching its own announcement.
  const announced = useRef(false);
  useEffect(() => {
    if (announced.current) return;
    announced.current = true;
    group?.announce();
  }, [group]);

  useDismissOnScroll(!!onDismiss, onDismiss ?? noop);

  const posX = useSharedValue(0);
  const posY = useSharedValue(0);
  // 0 until the first placement is written: the chip is in the tree but invisible, so no
  // stray frame shows it at the layer's origin.
  const ready = useSharedValue(0);
  const placed = useRef(false);

  // One clamp for the hidden measurement and the visible chip, so the first position and
  // every later glide agree.
  const geometry = (w: number, h: number) => {
    // `slack` lets an edge anchor lean over the card's padding so the tail tip lands on the
    // point instead of stopping short.
    const left = Math.min(
      Math.max(x - w / 2, margin - slack),
      Math.max(containerWidth + slack - w - margin, margin),
    );
    const above = y - h - TAIL_H;
    const below = place === "below" || (place === "auto" && above < -headroom);
    const top = place === "above" ? above : below ? y + TAIL_H : above;
    const tailX = Math.min(Math.max(x - left - TAIL_W / 2, 10), Math.max(w - TAIL_W - 10, 10));
    return { left, top, below, tailX };
  };

  const sizeW = size?.w ?? 0;
  const sizeH = size?.h ?? 0;
  const { left, top, below, tailX } = geometry(sizeW, sizeH);

  // The chip rides a full-width layer and is placed by transform: left/top made Yoga shrink it to
  // the space beside the anchor, wrapping text differently from the hidden twin.
  useEffect(() => {
    if (!size) return;
    if (!placed.current) {
      // First placement lands on the anchor, then reveals; gliding from the layer's origin is
      // the "tooltip opens in the wrong spot, then slides" bug.
      placed.current = true;
      posX.value = left;
      posY.value = top;
      ready.value = 1;
      return;
    }
    const glide = (target: number) =>
      reduce ? target : withTiming(target, { duration: 170, easing: Easing.out(Easing.cubic) });
    posX.value = glide(left);
    posY.value = glide(top);
  }, [left, top, size, reduce, posX, posY, ready]);
  const layerStyle = useAnimatedStyle(() => ({
    opacity: ready.value,
    transform: [{ translateX: posX.value }, { translateY: posY.value }],
  }));
  const measure = (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        const w = Math.ceil(width);
        const h = Math.ceil(height);
        if (!w || !h) return;
        setSize((s) => (s && s.w === w && s.h === h && s.rawH === height ? s : { w, h, rawH: height }));
      }}
      style={[styles.tip, styles.measure, width !== undefined && { width, maxWidth: width }]}
    >
      {children}
    </View>
  );

  if (!size) return measure;

  const bg = isLight ? "#FDFEFF" : "#202835";
  const edge = tint ? tintMix(tint, isLight ? [253, 254, 255] : [32, 40, 53]) : isLight ? "rgba(18,21,27,0.16)" : "rgba(255,255,255,0.2)";

  const boxW = box && box.size === size ? box.w : (width ?? sizeW);
  const boxH = box && box.size === size ? box.h : size.rawH;
  const svgH = boxH + TAIL_H + TAIL_PAD;
  const { outline, tailFill } = tipPaths(boxW, boxH, tailX, below);

  return (
    <>
      {measure}
      <Animated.View pointerEvents="none" style={[styles.layer, layerStyle]}>
        <View
          onLayout={(e) => {
            const { width: bw, height: bh } = e.nativeEvent.layout;
            if (!bw || !bh) return;
            setBox((b) => (b && b.size === size && b.w === bw && b.h === bh ? b : { size, w: bw, h: bh }));
          }}
          style={[
            styles.tip,
            { width: width ?? sizeW, backgroundColor: bg },
            width !== undefined && { maxWidth: width },
          ]}
        >
          {children}
          {/* Single continuous path for the box border and tail so they never separate by a
              subpixel step, placed inside the chip so it paints above Android's shadow. */}
          <View
            pointerEvents="none"
            style={[styles.frame, { width: boxW, height: svgH, top: below ? -(TAIL_H + TAIL_PAD) : 0 }]}
          >
            <Svg width={boxW} height={svgH}>
              <Path d={tailFill} fill={bg} />
              <Path
                d={outline}
                fill="none"
                stroke={edge}
                strokeWidth={BORDER_W}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </View>
        </View>
      </Animated.View>
    </>
  );
}

/** Hero line: the value the tap selected, on its own. */
export function TipTitle({ children }: { children: React.ReactNode }) {
  const { colors: c } = useAppTheme();
  return <Text style={[styles.title, { color: c.text }]}>{children}</Text>;
}

/** Quiet context line under the hero. A macro colour or icon leads; long text wraps
    instead of clipping. */
export function TipSub({ color, icon, children }: { color?: string; icon?: React.ReactNode; children: React.ReactNode }) {
  const { colors: c } = useAppTheme();
  if (icon)
    return (
      <View style={styles.subRow}>
        <View style={styles.subIcon}>{icon}</View>
        <Text numberOfLines={2} style={[styles.sub, { color: c.textSecondary }]}>{children}</Text>
      </View>
    );
  if (!color) return <Text numberOfLines={2} style={[styles.sub, styles.subText, { color: c.textSecondary }]}>{children}</Text>;
  return (
    <View style={styles.subRow}>
      <View style={[styles.subDot, { backgroundColor: color }]} />
      <Text numberOfLines={2} style={[styles.sub, { color: c.textSecondary }]}>{children}</Text>
    </View>
  );
}

/** Quiet footnote a busy tip closes with, such as when it happened. */
export function TipMeta({ children }: { children: React.ReactNode }) {
  const { colors: c } = useAppTheme();
  return <Text numberOfLines={1} style={[styles.meta, { color: c.textTertiary }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  /** Full-width anchor layer: the chip is laid out at its natural width, then translated. */
  layer: { position: "absolute", left: 0, right: 0, top: 0, zIndex: 10 },
  tip: {
    position: "absolute",
    left: 0,
    top: 0,
    zIndex: 10,
    paddingHorizontal: 12 + BORDER_W,
    paddingVertical: 10 + BORDER_W,
    borderRadius: TIP_RADIUS,
    maxWidth: 224,
    shadowColor: "#0B121E",
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  frame: {
    position: "absolute",
    left: 0,
    zIndex: 11,
  },
  measure: { left: 0, top: 0, opacity: 0, elevation: 0, shadowOpacity: 0 },
  title: { fontSize: 15, fontWeight: "500", letterSpacing: -0.3, lineHeight: 19, fontVariant: ["tabular-nums"] },
  sub: { fontSize: 11.5, fontWeight: "500", lineHeight: 16 },
  subText: { marginTop: 4 },
  subRow: { flexDirection: "row", alignItems: "flex-start", gap: 6, marginTop: 4 },
  // Both leads centre on the sub's first line, so a wrapped second line hangs clean under the text.
  subDot: { width: 7, height: 7, borderRadius: 3.5, marginTop: 4.5 },
  subIcon: { marginTop: 2 },
  meta: { fontSize: 10.5, fontWeight: "500", lineHeight: 13, marginTop: 6 },
});
