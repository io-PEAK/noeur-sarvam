import React, { useEffect, useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Defs, Path, RadialGradient, Stop, Text as SvgText } from "react-native-svg";
import { arc } from "d3-shape";
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { DIMMED } from "@/components/ui/chart-tip";
import { pressPoint } from "@/components/ui/press-point";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useCountProgress, usePageVisible } from "@/components/ui/page-visible";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";

/** SVG pieces whose geometry moves on the UI thread. */
const APath = Animated.createAnimatedComponent(Path);
const AText = Animated.createAnimatedComponent(SvgText);

/**
 * Calories by time of day as a petal wheel: eight three-hour slots, each a pale ghost petal from
 * hub to rim. A logged slot draws its real petal inside the ghost, and only the outer radius
 * animates. A petal carries its slot's time; the tapped block's number is read out under the wheel.
 */

const BLOCKS = 8;
/** One slot's angle. */
const SLOT = (Math.PI * 2) / BLOCKS;
/** The visual gap between neighbours, in pixels at the rim. */
const GAP = 6;
/** Corner rounding. The real petal rounds tighter, so its tip stays pointed at the hub. */
const GHOST_CORNER = 12;
const REAL_CORNER = 6;
/** The hub the petals grow from, as a share of the full radius. */
const HOLE = 0.1;
/** The real petal is inset this much per side beyond the ghost's own gap — a hairline rim. */
const SIDE = 3;
/** A full petal stops this far short of the ghost's rim. */
const OUTER_RIM = 4;
/** A logged slot reaches at least this far from the hub, or a snack would vanish. */
const MIN_LEN = 40;
/** A full petal is this share of the day's goal in one slot — days stay comparable this way. */
const CAP_SHARE = 0.5;
/** The day's biggest slot may reach this much past the cap, so the tallest petal reads as tallest. */
const PEAK_SHARE = 1.15;
/** Every label rides this one ring, as a share of the full radius, unless a petal draws it inside itself. */
const TEXT_AT = 0.7;
/** The stacked label's type: the range's size, the AM/PM's, and the gap between its two lines. */
const RANGE_SIZE = 13;
const MER_SIZE = 9;
/** Baselines sit this far apart beyond their own ascents: a slot with room to spare should not
 *  stack its AM/PM against the range's numerals. */
const LABEL_GAP = 4;
/** Half the drawn height of that stack — how far its top and bottom edges sit off its centre. */
const LABEL_HALF = (RANGE_SIZE + MER_SIZE) * 0.375 + LABEL_GAP / 2;
/** The label box, taken generous: half the widest range's width, and the box's corner diagonal. */
const LABEL_HW = 15;
const LABEL_DIAG = Math.hypot(LABEL_HW, LABEL_HALF);
/** Shrinking keeps a label inside a small petal; below this it isn't worth reading. */
const LABEL_MIN = 0.7;
/** Half a slot: the angle from a petal's bisector to either edge. */
const HALF = Math.PI / BLOCKS;

/** Slot `i`'s bisector, measured clockwise from 12 o'clock like d3's own angles. */
const midOf = (i: number) => i * SLOT + SLOT / 2;
/** A point at radius `r` on that bisector, in the chart's centre-relative coordinates. */
const at = (i: number, r: number) => ({ x: Math.sin(midOf(i)) * r, y: -Math.cos(midOf(i)) * r });
/** The real petal's half-width at radius `r` under d3's padRadius padding — the wedge's own room. */
const wedgeHalf = (r: number, pad: number) => (r > 0 ? r * Math.tan(Math.max(0, HALF - Math.asin(Math.min(1, pad / r)))) : 0);

/** The numbers a petal's outline needs, in d3's own angle frame — small enough to carry into a worklet. */
interface WedgeSpec {
  /** The slot's start and end angle, already shifted by d3's quarter turn. */
  a0: number;
  a1: number;
  /** The hub both petal and ghost start from. */
  r0: number;
  /** The padRadius the side padding is read against — the wheel's own radius. */
  rp: number;
  /** Half the padAngle: how far each side is pulled in past the ghost's gap. */
  ap: number;
  /** The requested corner rounding; d3 may reduce it when the wedge is tight. */
  rc: number;
}

/** d3's epsilon and its line-line intersection, as a worklet. */
const EPS = 1e-12;
function isect(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): [number, number] | null {
  "worklet";
  const x10 = x1 - x0;
  const y10 = y1 - y0;
  const x32 = x3 - x2;
  const y32 = y3 - y2;
  let t = y32 * x10 - x32 * y10;
  if (t * t < EPS) return null;
  t = (x32 * (y0 - y2) - y32 * (x0 - x2)) / t;
  return [x0 + t * x10, y0 + t * y10];
}

/** The circle tangent to a side and the outer ring at a corner — d3's `cornerTangents`. */
function cornerTangents(x0: number, y0: number, x1: number, y1: number, r1: number, rc: number, cw: boolean) {
  "worklet";
  const x01 = x0 - x1;
  const y01 = y0 - y1;
  const lo = (cw ? rc : -rc) / Math.sqrt(x01 * x01 + y01 * y01);
  const ox = lo * y01;
  const oy = -lo * x01;
  const x11 = x0 + ox;
  const y11 = y0 + oy;
  const x10 = x1 + ox;
  const y10 = y1 + oy;
  const x00 = (x11 + x10) / 2;
  const y00 = (y11 + y10) / 2;
  const dx = x10 - x11;
  const dy = y10 - y11;
  const d2 = dx * dx + dy * dy;
  const r = r1 - rc;
  const D = x11 * y10 - x10 * y11;
  const d = (dy < 0 ? -1 : 1) * Math.sqrt(Math.max(0, r * r * d2 - D * D));
  let cx = (D * dy - dx * d) / d2;
  let cy = (-D * dx - dy * d) / d2;
  const cx1 = (D * dy + dx * d) / d2;
  const cy1 = (-D * dx + dy * d) / d2;
  const dx0 = cx - x00;
  const dy0 = cy - y00;
  const dx1 = cx1 - x00;
  const dy1 = cy1 - y00;
  if (dx0 * dx0 + dy0 * dy0 > dx1 * dx1 + dy1 * dy1) {
    cx = cx1;
    cy = cy1;
  }
  return { cx, cy, x01: -ox, y01: -oy, x11: cx * (r1 / r - 1), y11: cy * (r1 / r - 1) };
}

/** Numbers at d3's own precision, to keep the animated string short. */
const pf = (n: number) => {
  "worklet";
  return Math.round(n * 1000) / 1000;
};

/** One arc of the outline — every arc d3 draws for this petal runs clockwise. */
const arcCmd = (cx: number, cy: number, r: number, to: number) => {
  "worklet";
  return `A${pf(r)} ${pf(r)} 0 0 1 ${pf(cx + r * Math.cos(to))} ${pf(cy + r * Math.sin(to))}`;
};

/**
 * The real petal's outline at radius `r1`, d3's `arc` as a worklet. Hub-start padding collapses
 * the inner ring to a point, so only the outer end carries corners; one number moves it.
 */
function wedgeD(s: WedgeSpec, r1: number): string {
  "worklet";
  const mid = (s.a0 + s.a1) / 2;
  const x10 = s.r0 * Math.cos(mid);
  const y10 = s.r0 * Math.sin(mid);
  const p1 = Math.asin(Math.min(1, (s.rp / r1) * Math.sin(s.ap)));
  if (!(s.a1 - s.a0 - 2 * p1 > EPS)) {
    return `M${pf(r1 * Math.cos(mid))} ${pf(r1 * Math.sin(mid))}L${pf(x10)} ${pf(y10)}Z`;
  }
  const a01 = s.a0 + p1;
  const a11 = s.a1 - p1;
  const x01 = r1 * Math.cos(a01);
  const y01 = r1 * Math.sin(a01);
  const x11 = r1 * Math.cos(a11);
  const y11 = r1 * Math.sin(a11);
  const rc = Math.min(Math.abs(r1 - s.r0) / 2, s.rc);
  let rc1 = rc;
  const oc = isect(x01, y01, x10, y10, x11, y11, x10, y10);
  if (oc) {
    const ax = x01 - oc[0];
    const ay = y01 - oc[1];
    const bx = x11 - oc[0];
    const by = y11 - oc[1];
    const den = Math.sqrt(ax * ax + ay * ay) * Math.sqrt(bx * bx + by * by);
    const cosv = den > 0 ? Math.min(1, Math.max(-1, (ax * bx + ay * by) / den)) : 1;
    const kc = 1 / Math.sin(Math.acos(cosv) / 2);
    rc1 = Math.min(rc, (r1 - Math.sqrt(oc[0] * oc[0] + oc[1] * oc[1])) / (kc + 1));
  } else {
    rc1 = 0;
  }
  if (rc1 > EPS) {
    const t0 = cornerTangents(x10, y10, x01, y01, r1, rc1, true);
    const t1 = cornerTangents(x11, y11, x10, y10, r1, rc1, true);
    let d = `M${pf(t0.cx + t0.x01)} ${pf(t0.cy + t0.y01)}`;
    if (rc1 < rc) {
      d += arcCmd(t0.cx, t0.cy, rc1, Math.atan2(t1.y01, t1.x01));
    } else {
      d += arcCmd(t0.cx, t0.cy, rc1, Math.atan2(t0.y11, t0.x11));
      d += arcCmd(0, 0, r1, Math.atan2(t1.cy + t1.y11, t1.cx + t1.x11));
      d += arcCmd(t1.cx, t1.cy, rc1, Math.atan2(t1.y01, t1.x01));
    }
    return d + `L${pf(x10)} ${pf(y10)}Z`;
  }
  return `M${pf(x01)} ${pf(y01)}A${pf(r1)} ${pf(r1)} 0 0 1 ${pf(x11)} ${pf(y11)}L${pf(x10)} ${pf(y10)}Z`;
}

/** Where the fill's tip must reach for a slot's label to ink in, near edge to just past far. */
const labelInkAt = (i: number, labelR: number, scale: number, rOut: number, rStart: number) => {
  const th = midOf(i);
  const along = LABEL_HW * Math.abs(Math.sin(th)) + LABEL_HALF * Math.abs(Math.cos(th));
  const at = Math.min(labelR + along * scale + 2, rOut);
  const start = Math.min(Math.max(labelR - along * scale - 2, rStart), at - 3);
  return { inkStart: start, inkRun: at - start };
};

/** Where a slot's label sits: out along the petal if its wedge fits, else back on the ring. */
const placeLabel = (i: number, rOut: number, ringR: number, pad: number, hub: number) => {
  const th = midOf(i);
  const c = Math.abs(Math.cos(th));
  const s = Math.abs(Math.sin(th));
  // A box corner sits this far out along the petal's own radius, and this far across it.
  const along = LABEL_HW * s + LABEL_HALF * c;
  const across = LABEL_HW * c + LABEL_HALF * s;
  const tip = rOut - 1.5;
  for (let scale = 1; scale >= LABEL_MIN - 1e-6; scale -= 0.05) {
    const P = along * scale;
    const Q = LABEL_DIAG * scale;
    const S = across * scale;
    if (Q > tip) continue;
    // Its centre: as far out as its farthest corner clears the tip, but no further than the ring.
    const r = Math.min(ringR, Math.sqrt(tip * tip - Q * Q + P * P) - P);
    // Clear of the hub, and the wedge at its nearest corner wide enough to hold it.
    if (r < hub + Q) continue;
    if (wedgeHalf(Math.sqrt(Math.max(0, r * r - 2 * r * P + Q * Q)), pad) >= S) return { r, scale };
  }
  return null;
};
/** Baselines for a small centred stack of lines, top to bottom, given each line's font size. */
const stackY = (mid: number, sizes: number[]) => {
  const gap = LABEL_GAP;
  const asc = sizes.map((s) => s * 0.75);
  const total = asc.reduce((s, a) => s + a, 0) + gap * (asc.length - 1);
  let y = mid - total / 2;
  return asc.map((a) => {
    const baseline = y + a;
    y = baseline + gap;
    return baseline;
  });
};

interface SlotGeo {
  ghostD: string;
  /** The real petal's outline recipe, or null for an empty slot. */
  spec: WedgeSpec | null;
  rOut: number;
  /** The slot's label: its range over its AM/PM. */
  range: string;
  mer: string;
  /** Shrunk to fit a small petal's wedge; 1 at the ring. */
  scale: number;
  /** The petal is long enough to carry the label itself, over its own blue. */
  inside: boolean;
  /** Where the label rides: the one ring, or out along the petal's own length. */
  labelR: number;
  /** Where the fill's tip has to reach for the label to start inking in, and over how far. */
  inkStart: number;
  inkRun: number;
}

/** The label inks in as the fill's tip sweeps under it, from its near edge to past its far one. */
function useLabelFade(grow: SharedValue<number>, rStart: number, rOut: number, inkStart: number, run: number) {
  return useAnimatedProps(() => {
    const r1 = rStart + (rOut - rStart) * grow.value;
    return { opacity: Math.min(1, Math.max(0, (r1 - inkStart) / run)) };
  });
}

/** One real petal: grows from the hub along its own radius, pops when chosen, dims when not. */
function PetalLayer({
  index,
  dimmed,
  selected,
  size,
  petalFill,
  spec,
  rOut,
  rStart,
  petalInk,
  label,
  inkStart,
  inkRun,
  textX,
  textY,
}: {
  index: number;
  active: boolean;
  dimmed: boolean;
  selected: boolean;
  size: number;
  petalFill: { base: string; tip: string; selected: string | null };
  spec: WedgeSpec;
  rOut: number;
  rStart: number;
  petalInk: { range: string; mer: string };
  label: { range: string; mer: string; scale: number } | null;
  inkStart: number;
  inkRun: number;
  textX: number;
  textY: number;
}) {
  const reduce = useReduceMotion();
  const grow = useCountProgress(usePageVisible(), { duration: reduce ? 0 : 700, delay: reduce ? 0 : 150 + index * 45 });
  const pop = useSharedValue(selected ? 1 : 0);
  const dim = useSharedValue(dimmed ? 1 : 0);

  useEffect(() => {
    pop.value = reduce ? (selected ? 1 : 0) : withSpring(selected ? 1 : 0, { stiffness: 320, damping: 26, mass: 0.7 });
    dim.value = withTiming(dimmed ? 1 : 0, { duration: 220 });
  }, [selected, dimmed, reduce, pop, dim]);

  // Only the outer end moves: the fill grows out of the hub, its tip keeping the petal's
  // own corner rounding the whole way. The chosen one leans a little further out of the ring.
  const petalProps = useAnimatedProps(() => ({ d: wedgeD(spec, rStart + (rOut - rStart) * grow.value) }));
  const rangeFade = useLabelFade(grow, rStart, rOut, inkStart, inkRun);
  const merFade = useLabelFade(grow, rStart, rOut, inkStart, inkRun);

  const style = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.05 * pop.value }],
    opacity: 1 - dim.value * (1 - DIMMED),
  }));

  const half = size / 2;
  const gradId = `petalFill${index}`;
  // The petal's own label in the petal's ink, once it is long enough to hold it.
  const lines = label
    ? [
        { text: label.range, size: RANGE_SIZE * label.scale, weight: "600", fill: petalInk.range, spacing: 0, mono: true, animated: rangeFade },
        { text: label.mer, size: MER_SIZE * label.scale, weight: "600", fill: petalInk.mer, spacing: 0.8 * label.scale, mono: false, animated: merFade },
      ]
    : [];
  const ys = stackY(textY, lines.map((l) => l.size));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
      <Svg width={size} height={size} viewBox={`${-half} ${-half} ${size} ${size}`}>
        <Defs>
          {/* The token's base → tip: deeper blue toward the tip in light, brighter lilac-white in dark. */}
          <RadialGradient id={gradId} gradientUnits="userSpaceOnUse" cx={0} cy={0} r={rOut}>
            <Stop offset={Math.min(spec.r0 / rOut, 1)} stopColor={petalFill.base} />
            <Stop offset={1} stopColor={petalFill.tip} />
          </RadialGradient>
        </Defs>
        {/* The full petal under the animated one, so a platform that can't move `d` still draws it. */}
        <APath d={wedgeD(spec, rOut)} animatedProps={petalProps} fill={selected && petalFill.selected ? petalFill.selected : `url(#${gradId})`} />
        {lines.map((l, k) => (
          <AText
            key={`l${k}`}
            animatedProps={l.animated}
            x={textX}
            y={ys[k]}
            fontSize={l.size}
            fontWeight={l.weight}
            letterSpacing={l.spacing || undefined}
            fontFeatureSettings={l.mono ? "'tnum' 1" : undefined}
            fill={l.fill}
            textAnchor="middle"
          >
            {l.text}
          </AText>
        ))}
      </Svg>
    </Animated.View>
  );
}

interface PetalChartProps {
  /** One value per three-hour block, midnight first. */
  values: number[];
  /** Slot labels matching `values` ("6a"): a petal reads "6–9" over "AM", and speaks "6 AM to 9 AM". */
  ticks: string[];
  /** The whole day's goal; a full petal reads as its share of it. */
  goal?: number;
  size?: number;
  /** The page is on screen: the wheel replays its growth whenever this turns true. */
  active: boolean;
  /** The tapped slot, or null for the day as a whole. */
  selected: number | null;
  onSelect: (index: number | null) => void;
}

export function PetalChart({ values, ticks, goal = 0, size = 276, active, selected, onSelect }: PetalChartProps) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const half = size / 2;
  /** The petals end here; no labels live outside, so the wheel fills its box. */
  const R = half - 6;
  const r0 = R * HOLE;
  /** The shortest a logged petal can be — its tip stops here from the hub. */
  const rStart = r0 + MIN_LEN;
  const span = R - r0 - OUTER_RIM;
  const peak = Math.max(...values, 0);
  const cap = Math.max(goal * CAP_SHARE, peak * PEAK_SHARE, 1);
  const total = values.reduce((s, v) => s + Math.max(v, 0), 0);
  /** The ring labels fall back to — empty slots and petals too small to hold their own. */
  const ringR = R * TEXT_AT;
  /** The real petal's side padding, as a linear inset at the rim — what pinches its leaf shape. */
  const ap = (GAP + 2 * SIDE) / (2 * R);
  const pad = R * Math.sin(ap);

  /** Per slot: the range stacked in the petal ("6–9"), its half-day ("AM"), and the full spoken form. */
  const times = useMemo(
    () =>
      ticks.map((t, i) => {
        const hour = t.slice(0, -1);
        const mer = t.endsWith("a") ? "AM" : "PM";
        const next = ticks[(i + 1) % BLOCKS] ?? "";
        return { range: `${hour}–${next.slice(0, -1)}`, mer, full: `${hour} ${mer} to ${next.slice(0, -1)} ${next.endsWith("a") ? "AM" : "PM"}` };
      }),
    [ticks],
  );

  const geo = useMemo<SlotGeo[]>(() => {
    const ghostArc = arc().cornerRadius(GHOST_CORNER).padAngle(GAP / R).padRadius(R);
    return values.map((v, i) => {
      const a0 = i * SLOT;
      const a1 = a0 + SLOT;
      const t = times[i] ?? { range: "", mer: "", full: "" };
      const ghostD = ghostArc({ innerRadius: r0, outerRadius: R, startAngle: a0, endAngle: a1 }) ?? "";
      const empty: SlotGeo = {
        ghostD,
        spec: null,
        rOut: 0,
        range: t.range,
        mer: t.mer,
        scale: 1,
        inside: false,
        labelR: ringR,
        inkStart: rStart,
        inkRun: 1,
      };
      if (v <= 0) return empty;

      // The value moves one thing: how far out the petal reaches from the hub. It never
      // pokes past its ghost, and an odd day's biggest slot still stops a shade short of the rim.
      const rOut = Math.max(rStart, r0 + span * Math.sqrt(Math.min(v / cap, 1)));
      const spec: WedgeSpec = { a0: a0 - Math.PI / 2, a1: a1 - Math.PI / 2, r0, rp: R, ap, rc: REAL_CORNER };

      // The petal takes its label over its own fill if it can hold it; else the ring keeps it, muted.
      const place = placeLabel(i, rOut, ringR, pad, r0);
      const labelR = place?.r ?? ringR;
      const ink = place ? labelInkAt(i, labelR, place.scale, rOut, rStart) : { inkStart: rStart, inkRun: 1 };
      return {
        ghostD,
        spec,
        rOut,
        range: t.range,
        mer: t.mer,
        scale: place?.scale ?? 1,
        inside: place !== null,
        labelR,
        ...ink,
      };
    });
  }, [values, times, cap, R, r0, rStart, span, ringR, ap, pad]);

  const ghostFade = useSharedValue(0);
  useEffect(() => {
    if (!active) {
      ghostFade.value = 0;
      return;
    }
    ghostFade.value = reduce ? 1 : withDelay(40, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }));
  }, [active, reduce, ghostFade]);
  const ghostStyle = useAnimatedStyle(() => ({ opacity: ghostFade.value }));

  const onTap = (px: number, py: number) => {
    const dx = px - half;
    const dy = py - half;
    const dist = Math.hypot(dx, dy);
    // The hub and the space past the rim are "nothing": a tap there clears the choice.
    if (dist < r0 + 8 || dist > R + 10) {
      if (selected !== null) {
        haptics.select();
        onSelect(null);
      }
      return;
    }
    const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
    const idx = Math.min(Math.floor(deg / (360 / BLOCKS)), BLOCKS - 1);
    haptics.select();
    onSelect(selected === idx ? null : idx);
  };

  return (
    <View style={{ width: size, height: size }}>
      {/* Ghosts: the day's full shape, so empty hours still hold their place. */}
      <Animated.View style={[StyleSheet.absoluteFill, ghostStyle]} pointerEvents="none">
        <Svg width={size} height={size} viewBox={`${-half} ${-half} ${size} ${size}`}>
          {geo.map((g, i) => (
            <Path key={`g${i}`} d={g.ghostD} fill={c.petalGhost} />
          ))}
          {/* Every slot whose petal can't carry its label keeps it out here, on the ghost. */}
          {geo.map((g, i) => {
            if (g.inside) return null;
            const p = at(i, g.labelR);
            const [yRange, yMer] = stackY(p.y, [RANGE_SIZE, MER_SIZE]);
            return (
              <React.Fragment key={`gt${i}`}>
                <SvgText x={p.x} y={yRange} fontSize={RANGE_SIZE} fontWeight="600" fontFeatureSettings="'tnum' 1" fill={c.petalInk.ghost} textAnchor="middle">
                  {g.range}
                </SvgText>
                <SvgText x={p.x} y={yMer} fontSize={MER_SIZE} fontWeight="600" letterSpacing={0.8} fill={c.petalInk.ghostMer} textAnchor="middle">
                  {g.mer}
                </SvgText>
              </React.Fragment>
            );
          })}
        </Svg>
      </Animated.View>

      {/* One petal per logged slot, over its ghost. */}
      {geo.map((g, i) =>
        g.spec !== null ? (
          <PetalLayer
            key={`p${i}`}
            index={i}
            active={active}
            dimmed={selected !== null && selected !== i}
            selected={selected === i}
            size={size}
            petalFill={c.petalFill}
            spec={g.spec}
            rOut={g.rOut}
            rStart={rStart}
            petalInk={c.petalInk}
            label={g.inside ? { range: g.range, mer: g.mer, scale: g.scale } : null}
            inkStart={g.inkStart}
            inkRun={g.inkRun}
            textX={at(i, g.labelR).x}
            textY={at(i, g.labelR).y}
          />
        ) : null,
      )}

      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={`Calories by time of day. ${Math.round(total).toLocaleString()} kilocalories today. ${geo
          .map((g, i) => (values[i] > 0 ? `${times[i]?.full ?? ""}: ${Math.round(values[i]).toLocaleString()}` : null))
          .filter((s) => s !== null)
          .join(". ") || "Nothing logged yet"}`}
        accessibilityHint="Tap a petal for that block’s number"
        onPress={(e) => {
          const p = pressPoint(e);
          if (p) onTap(p.x, p.y);
        }}
      />
    </View>
  );
}
