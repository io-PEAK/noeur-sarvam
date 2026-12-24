import { LogRing as StandardLogRing } from "./log-ring.standard";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "@/components/ui/app-text";
import Svg, { Circle, Path, Text as SvgText } from "react-native-svg";
import { ChartTip, DIMMED, useDismissOnScroll } from "@/components/ui/chart-tip";
import { SegmentBar, type SegmentPart } from "@/components/ui/segment-bar";
import { pressPoint } from "@/components/ui/press-point";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";
import { parseQuery } from "@/lib/portion";
import { displayFoodName, plateParts } from "@/lib/recent-meals";
import { SLOTS, type Slot } from "@/data/slots";

/**
 * Week logs as a clock: seven weekday rings (Monday innermost), 24 hourly sectors each, midnight
 * at the top. Meals extrude coloured by slot and sized by calories; water sits flat and blue.
 * Fixed isometric camera with a flat-map toggle; tapping a mark shows its log in a tip.
 */

/* ── Data in ─────────────────────────────────────────────────────────────────────────────────── */

export interface LogRingMeal {
  slot: Slot;
  title: string;
  kcal: number;
  /** Epoch ms the log was written. 0 or missing means it has no clock time and is skipped. */
  at: number;
}

export interface LogRingWater {
  ml: number;
  at: number;
}

/** One day's logs. Index 0 is Monday. */
export interface LogRingDay {
  meals: LogRingMeal[];
  water: LogRingWater[];
}

interface LogRingProps {
  /** Exactly seven days, Monday first. */
  days: LogRingDay[];
  /** Camera view, controlled by the switch in the foot row. */
  mode: "2d" | "3d";
}

/* ── Geometry constants (ring units) ─────────────────────────────────────────────────────────── */

const R0 = 3.45; // inner radius of the Monday ring
const RING_STEP = 1.15;
const BAND = 0.95;
const CELL_GAP = 0.035; // radians trimmed off each side of a sector
const R_OUT = R0 + 6 * RING_STEP + BAND; // outer edge of the Sunday ring
const LABEL_PAD_X = 1.9; // gap between the ring and the label dial, across (ring units)
const LABEL_PAD_TILT = 1.2; // extra across-gap once the disc tilts, where its rim reads closest
const LABEL_PAD_Y = 1.55; // …and around, where the tilted disc is compressed
const LABEL_HW = 1.45; // half a label's width, so the frame reserves room for the text
const LABEL_HH = 0.75; // half a label's height
const MAX_H = 4.4;
const WAVE = 0.42;
const TOGGLE_MS = 650;
const YAW_3D = Math.PI / 4;
const ELEV_3D = (34 * Math.PI) / 180;

/** Monday-first, matching the ring order. */
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function useRhythmColors() {
  const { colors: c } = useAppTheme();
  const slotColors = c.glass
    ? [c.macroFat, c.steps, c.macroCarbs, c.sleep]
    : [c.trackStrong, c.textTertiary, c.textSecondary, c.text];
  const waterColor = c.glass ? (c.mode === "light" ? "#0879B8" : "#56CAFF") : c.blue;
  return { slotColors, waterColor };
}

export function LogRhythmIcon() {
  const { slotColors, waterColor } = useRhythmColors();
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
      {[...slotColors, waterColor].map((color, index) => (
        <Path
          key={index}
          d="M13.56 3.14 A9 9 0 0 1 19.95 7.78"
          transform={`rotate(${index * 72} 12 12)`}
          stroke={color}
          strokeWidth={3}
          strokeLinecap="round"
          fill="none"
        />
      ))}
      <Circle cx={12} cy={12} r={3} fill={waterColor} />
    </Svg>
  );
}

const SLOT_INDEX = SLOTS.reduce<Record<string, number>>((acc, s, i) => {
  acc[s] = i;
  return acc;
}, {});

/* ── Small maths helpers ─────────────────────────────────────────────────────────────────────── */

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOutCubic = (x: number) => {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
/** Blocks sweep in around the clock: everything at hour h shares one rise order. */
const riseAt = (t: number, order: number) => easeOutCubic((t - order * 0.36) / (1 - WAVE));

/** The four footprint corners of a radial sector, inner-start → outer-start → outer-end → inner-end. */
function sectorPts(r0: number, r1: number, a0: number, a1: number, gap: number): number[] {
  const p = a0 + gap;
  const q = a1 - gap;
  return [
    Math.cos(p) * r0,
    Math.sin(p) * r0,
    Math.cos(p) * r1,
    Math.sin(p) * r1,
    Math.cos(q) * r1,
    Math.sin(q) * r1,
    Math.cos(q) * r0,
    Math.sin(q) * r0,
  ];
}

/** Darken a #rrggbb colour; anything else (rgba tokens) passes through untouched. */
function shade(color: string, k: number): string {
  if (color.length !== 7 || color[0] !== "#") return color;
  const n = parseInt(color.slice(1), 16);
  const ch = (v: number) => Math.round(Math.min(255, Math.max(0, v * k)));
  return `rgb(${ch((n >> 16) & 255)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`;
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/* ── Build: logs → geometry ──────────────────────────────────────────────────────────────────── */

interface RingBlock {
  key: string;
  day: number;
  hour: number;
  order: number;
  slot: number; // dominant slot index
  kcal: number;
  /** Water that landed in the same cell, carried into the tip. */
  waterMl: number;
  h: number;
  items: LogRingMeal[];
  pts: number[];
  cx: number;
  cy: number;
}

interface RingWaterCell {
  key: string;
  day: number;
  hour: number;
  ml: number;
  count: number;
  at: number;
  pts: number[];
  cx: number;
  cy: number;
}

interface BuiltRing {
  cells: number[][];
  blocks: RingBlock[];
  water: RingWaterCell[];
  labels: { a: number; text: string }[];
  meals: number;
  waters: number;
  /** Tallest block in the data — the top of the label dial lifts by this. */
  hMax: number;
}

function center(pts: number[]): { cx: number; cy: number } {
  return { cx: (pts[0] + pts[2] + pts[4] + pts[6]) / 4, cy: (pts[1] + pts[3] + pts[5] + pts[7]) / 4 };
}

function buildRing(days: LogRingDay[]): BuiltRing {
  const cells: number[][] = [];
  for (let d = 0; d < 7; d++) {
    const rIn = R0 + d * RING_STEP;
    for (let h = 0; h < 24; h++) {
      // Each sector is centred on its clock position, so an hour label points at the middle of
      // its own sector instead of the seam between two.
      const a0 = -Math.PI / 2 + ((h - 0.5) / 24) * Math.PI * 2;
      cells.push(sectorPts(rIn, rIn + BAND, a0, a0 + Math.PI / 12, CELL_GAP));
    }
  }

  const mealMap = new Map<string, LogRingMeal[]>();
  const waterMap = new Map<string, LogRingWater[]>();
  for (let d = 0; d < 7; d++) {
    for (const m of days[d]?.meals ?? []) {
      if (m.at <= 0) continue;
      const key = `${d}-${new Date(m.at).getHours()}`;
      const list = mealMap.get(key);
      if (list) list.push(m);
      else mealMap.set(key, [m]);
    }
    for (const w of days[d]?.water ?? []) {
      if (w.at <= 0 || w.ml <= 0) continue;
      const key = `${d}-${new Date(w.at).getHours()}`;
      const list = waterMap.get(key);
      if (list) list.push(w);
      else waterMap.set(key, [w]);
    }
  }

  let meals = 0;
  const blocks: RingBlock[] = [];
  for (const [key, list] of mealMap) {
    const [d, hour] = key.split("-").map(Number);
    const items = [...list].sort((a, b) => a.at - b.at);
    meals += items.length;
    const kcal = items.reduce((s, m) => s + m.kcal, 0);
    let slot = SLOT_INDEX[items[0].slot] ?? 0;
    let best = -1;
    for (const m of items) {
      if (m.kcal > best) {
        best = m.kcal;
        slot = SLOT_INDEX[m.slot] ?? 0;
      }
    }
    const pts = cells[d * 24 + hour];
    blocks.push({
      key: `m-${key}`,
      day: d,
      hour,
      order: hour / 24,
      slot,
      kcal,
      waterMl: (waterMap.get(key) ?? []).reduce((s, w) => s + w.ml, 0),
      h: 0.35 + clamp01(kcal / 900) * (MAX_H - 0.35),
      items,
      pts,
      ...center(pts),
    });
  }

  let waters = 0;
  const water: RingWaterCell[] = [];
  for (const [key, list] of waterMap) {
    const [d, hour] = key.split("-").map(Number);
    const items = [...list].sort((a, b) => a.at - b.at);
    waters += items.length;
    const pts = cells[d * 24 + hour];
    water.push({
      key: `w-${key}`,
      day: d,
      hour,
      ml: items.reduce((s, w) => s + w.ml, 0),
      count: items.length,
      at: items[0].at,
      pts,
      ...center(pts),
    });
  }

  const hMax = blocks.reduce((m, b) => Math.max(m, b.h), 0);

  const labels = [0, 3, 6, 9, 12, 15, 18, 21].map((h) => {
    const a = -Math.PI / 2 + (h / 24) * Math.PI * 2;
    return {
      a,
      text: h === 0 ? "12 AM" : h === 12 ? "12 PM" : `${h % 12} ${h < 12 ? "AM" : "PM"}`,
    };
  });

  return { cells, blocks, water, labels, meals, waters, hMax };
}

/* ── Camera, fitting, projection ─────────────────────────────────────────────────────────────── */

interface Cam {
  cs: number;
  sn: number;
  se: number;
  ce: number;
}

interface Frame extends Cam {
  ox: number;
  oy: number;
  s: number;
}

/** e = 0 is the flat map (straight down), e = 1 the fixed isometric view. */
function cameraAt(e: number): Cam {
  const yaw = YAW_3D * e;
  const elev = lerp(Math.PI / 2, ELEV_3D, e);
  return { cs: Math.cos(yaw), sn: Math.sin(yaw), se: Math.sin(elev), ce: Math.cos(elev) };
}

const sxOf = (f: Frame, x: number, y: number) => f.ox + (x * f.cs - y * f.sn) * f.s;
const syOf = (f: Frame, x: number, y: number, z: number) =>
  f.oy + ((x * f.sn + y * f.cs) * f.se - z * f.ce) * f.s;

/** Hour labels sit on a clock dial — midnight at the top, noon at the bottom — shaped like the
 *  tilted disc. Tall blocks stretch the dial evenly, so the top and bottom halves stay mirrored. */
function labelOffset(a: number, se: number, lift: number): { x: number; y: number } {
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  return {
    x: ux * (R_OUT + LABEL_PAD_X + (1 - se) * LABEL_PAD_TILT),
    y: uy * (R_OUT * se + LABEL_PAD_Y + lift),
  };
}

/** Fit the ring and its label dial into the stage. Blocks count at full height so the rise
 *  never shifts the frame, and the dial reserves room for the text itself. */
function frameFor(w: number, hStage: number, e: number, built: BuiltRing): Frame {
  const cam = cameraAt(e);
  const lift = built.hMax * cam.ce;
  let minx = -R_OUT;
  let maxx = R_OUT;
  let miny = -(R_OUT * cam.se + lift);
  let maxy = R_OUT * cam.se;
  for (const l of built.labels) {
    const p = labelOffset(l.a, cam.se, lift);
    minx = Math.min(minx, p.x - LABEL_HW);
    maxx = Math.max(maxx, p.x + LABEL_HW);
    miny = Math.min(miny, p.y - LABEL_HH);
    maxy = Math.max(maxy, p.y + LABEL_HH);
  }
  const pad = lerp(14, 20, e);
  const bw = Math.max(maxx - minx, 1e-6);
  const bh = Math.max(maxy - miny, 1e-6);
  const s = Math.max(Math.min((w - pad * 2) / bw, (hStage - pad * 2) / bh), 1e-6);
  const ox = pad + (w - pad * 2 - bw * s) / 2 - minx * s;
  const oy = pad + (hStage - pad * 2 - bh * s) / 2 - miny * s;
  return { ...cam, ox, oy, s };
}

/** A footprint quad projected onto the screen at height z. */
function quadAt(f: Frame, pts: number[], z: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const x = pts[i * 2];
    const y = pts[i * 2 + 1];
    out.push(sxOf(f, x, y), syOf(f, x, y, z));
  }
  return out;
}

const quadD = (q: number[]) =>
  `M${q[0].toFixed(1)} ${q[1].toFixed(1)}L${q[2].toFixed(1)} ${q[3].toFixed(1)}L${q[4].toFixed(1)} ${q[5].toFixed(1)}L${q[6].toFixed(1)} ${q[7].toFixed(1)}Z`;

function inQuad(q: number[], x: number, y: number): boolean {
  let sign = 0;
  for (let k = 0; k < 4; k++) {
    const kk = (k + 1) & 3;
    const ax = q[k * 2];
    const ay = q[k * 2 + 1];
    const bx = q[kk * 2];
    const by = q[kk * 2 + 1];
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(cross) < 1e-9) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return sign !== 0;
}

/** Hit test for the whole prism, not just its cap. Side faces run from the footprint to the cap,
 *  and sampling a few cross-sections left the middle of a tall face dead. The footprint moves
 *  only vertically, so its span at x, extended by the cap's rise, covers the face. */
function inSweptQuad(q: number[], rise: number, x: number, y: number): boolean {
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = 0; k < 4; k++) {
    const kk = (k + 1) & 3;
    const ax = q[k * 2];
    const ay = q[k * 2 + 1];
    const bx = q[kk * 2];
    const by = q[kk * 2 + 1];
    if (x < Math.min(ax, bx) || x > Math.max(ax, bx)) continue;
    if (Math.abs(bx - ax) < 1e-9) {
      lo = Math.min(lo, ay, by);
      hi = Math.max(hi, ay, by);
    } else {
      const t = (x - ax) / (bx - ax);
      const yy = ay + (by - ay) * t;
      lo = Math.min(lo, yy);
      hi = Math.max(hi, yy);
    }
  }
  if (lo === Infinity) return false;
  return y >= lo + Math.min(rise, 0) && y <= hi + Math.max(rise, 0);
}

/* ── Frame painting ──────────────────────────────────────────────────────────────────────────── */

interface Sel {
  kind: "meal" | "water";
  key: string;
  x: number;
  y: number;
}

interface PathSpec {
  key: string;
  d: string;
  fill: string;
  opacity: number;
}

interface FrameParts {
  base: string;
  water: string;
  waterOpacity: number;
  blocks: PathSpec[];
  highlight: string | null;
  labels: { x: number; y: number; text: string }[];
}

function buildParts(
  built: BuiltRing,
  w: number,
  hStage: number,
  e: number,
  t: number,
  slotColors: string[],
  sel: Sel | null,
): FrameParts {
  const f = frameFor(w, hStage, e, built);

  const base: string[] = [];
  for (const c of built.cells) base.push(quadD(quadAt(f, c, 0)));

  const water: string[] = [];
  for (const wc of built.water) water.push(quadD(quadAt(f, wc.pts, 0.02)));
  const waterOpacity = sel !== null && sel.kind !== "water" ? DIMMED : 1;

  // Painter order: far to near, so a front block can cover one behind it.
  const blocks = [...built.blocks].sort(
    (a, b) => a.cx * f.sn + a.cy * f.cs - (b.cx * f.sn + b.cy * f.cs),
  );
  const out: PathSpec[] = [];
  let highlight: string | null = null;
  for (const b of blocks) {
    const rise = riseAt(t, b.order);
    const zt = b.h * rise;
    const top = quadAt(f, b.pts, zt);
    const fill = slotColors[b.slot] ?? slotColors[0];
    const dimmed = sel !== null && !(sel.kind === "meal" && sel.key === b.key);
    // Fades in with its own rise, so a not-yet-risen block never sits on the floor as a flat cell.
    const opacity = (dimmed ? DIMMED : 1) * clamp01(rise * 3);

    // Which way the projected top quad winds decides which side faces face the camera.
    let a2 = 0;
    for (let k = 0; k < 4; k++) {
      const kk = (k + 1) & 3;
      a2 += top[k * 2] * top[kk * 2 + 1] - top[kk * 2] * top[k * 2 + 1];
    }
    const sg = a2 >= 0 ? 1 : -1;

    if (zt * f.ce * f.s > 0.5) {
      for (let j = 0; j < 4; j++) {
        const jn = (j + 1) & 3;
        const xa = b.pts[j * 2];
        const ya = b.pts[j * 2 + 1];
        const xb = b.pts[jn * 2];
        const yb = b.pts[jn * 2 + 1];
        const dx = xb - xa;
        const dy = yb - ya;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (sg * dy) / len;
        const ny = (-sg * dx) / len;
        if (nx * f.sn + ny * f.cs <= 0.02) continue;
        const sh = Math.max(0.48, Math.min(0.96, 0.74 - 0.16 * (nx * f.cs - ny * f.sn)));
        out.push({
          key: `${b.key}-s${j}`,
          d: quadD([
            sxOf(f, xa, ya),
            syOf(f, xa, ya, 0),
            sxOf(f, xb, yb),
            syOf(f, xb, yb, 0),
            sxOf(f, xb, yb),
            syOf(f, xb, yb, zt),
            sxOf(f, xa, ya),
            syOf(f, xa, ya, zt),
          ]),
          fill: shade(fill, sh),
          opacity,
        });
      }
    }

    out.push({ key: b.key, d: quadD(top), fill, opacity });
    if (sel?.kind === "meal" && sel.key === b.key) highlight = quadD(top);
  }

  if (sel?.kind === "water") {
    const wc = built.water.find((x) => x.key === sel.key);
    if (wc) highlight = quadD(quadAt(f, wc.pts, 0.02));
  }

  return {
    base: base.join(""),
    water: water.join(""),
    waterOpacity,
    blocks: out,
    highlight,
    // Labels ride the dial just outside the ring, lifted clear of any tall blocks.
    labels: built.labels.map((l) => {
      const p = labelOffset(l.a, f.se, built.hMax * f.ce);
      return { x: f.ox + p.x * f.s, y: f.oy + p.y * f.s + 4, text: l.text };
    }),
  };
}

/** Front-most mark under the finger, searched against the frame as it is drawn. */
function pick(built: BuiltRing, w: number, hStage: number, e: number, t: number, px: number, py: number): Sel | null {
  const f = frameFor(w, hStage, e, built);
  const blocks = [...built.blocks].sort(
    (a, b) => b.cx * f.sn + b.cy * f.cs - (a.cx * f.sn + a.cy * f.cs),
  );
  for (const b of blocks) {
    const zt = Math.max(b.h * riseAt(t, b.order), 0.001);
    const base = quadAt(f, b.pts, 0);
    const cap = quadAt(f, b.pts, zt);
    if (inSweptQuad(base, cap[1] - base[1], px, py)) {
      // The anchor rides the cap's centre, not its back edge — the tip then lands on the
      // face, not a few pixels above what the finger actually picked.
      return {
        kind: "meal",
        key: b.key,
        x: (cap[0] + cap[2] + cap[4] + cap[6]) / 4,
        y: (cap[1] + cap[3] + cap[5] + cap[7]) / 4,
      };
    }
  }
  for (const wc of built.water) {
    const q = quadAt(f, wc.pts, 0.02);
    if (inQuad(q, px, py)) {
      return { kind: "water", key: wc.key, x: (q[0] + q[2] + q[4] + q[6]) / 4, y: (q[1] + q[3] + q[5] + q[7]) / 4 };
    }
  }
  return null;
}

/* ── Camera toggle engine (one rAF loop) ────────────────────────────────────────────────────── */

interface RingAnim {
  t: number;
  e: number;
  eFrom: number;
  eTo: number;
  eStart: number;
  eDur: number;
  running: boolean;
  raf: number;
}

/** The map mounts already risen. Its old entrance drove a React render per frame for 1.35 s,
 *  and it replayed on every visit — the single biggest cost in landing on this page. The
 *  controlled 3D/2D toggle still animates on demand. */
function newRingAnim(): RingAnim {
  return { t: 1, e: 1, eFrom: 1, eTo: 1, eStart: 0, eDur: 0, running: false, raf: 0 };
}

function stepRingAnim(a: RingAnim, now: number): { t: number; e: number; done: boolean } {
  let e = a.e;
  if (a.eDur > 0) {
    const p = clamp01((now - a.eStart) / a.eDur);
    e = lerp(a.eFrom, a.eTo, easeInOutCubic(p));
    if (p >= 1) {
      e = a.eTo;
      a.eDur = 0;
    }
  }
  a.e = e;
  return { t: 1, e, done: a.eDur === 0 };
}

function runRingAnim(a: RingAnim, set: (s: { t: number; e: number }) => void) {
  if (a.running) return;
  a.running = true;
  const tick = (now: number) => {
    const s = stepRingAnim(a, now);
    set({ t: s.t, e: s.e });
    if (s.done) {
      a.running = false;
      a.raf = 0;
      return;
    }
    a.raf = requestAnimationFrame(tick);
  };
  a.raf = requestAnimationFrame(tick);
}

/** Retarget the camera animation; kept module-level so no impure clock call sits in the component. */
function toggleRing(a: RingAnim, to: number, reduce: boolean, set: (s: { t: number; e: number }) => void) {
  if (a.eDur === 0 && a.e === to) return;
  if (reduce) {
    a.e = to;
    set({ t: a.t, e: to });
    return;
  }
  a.eFrom = a.e;
  a.eTo = to;
  a.eStart = performance.now();
  a.eDur = TOGGLE_MS;
  runRingAnim(a, set);
}

/* ── Tips ────────────────────────────────────────────────────────────────────────────────────── */

/** What the tip shows for one cell: a calorie hero, a slot-coloured split bar and one compact
 *  row per log. The full plate lives in the meals card above; this is a glance, not a receipt. */
interface RingTip {
  day: string;
  time: string;
  kcal: number;
  waterMl: number;
  glasses: number;
  /** At most one row per log. `more` counts the other foods on a multi-food plate. */
  rows: { slot: Slot; name: string; more: number; kcal: number }[];
}

/** First food on a plate, plus how many others it carried. "4 rotis, 1 bowl dal, 1 serving
 *  vegetable sabzi" reads as "Rotis +2" in the row; the full title stays in the meal card. */
function foodGist(title: string): { name: string; more: number } {
  const parts = plateParts(title);
  if (!parts) return { name: displayFoodName(title), more: 0 };
  const names = parts
    .map((p) => parseQuery(p).text.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const head = names[0] ?? displayFoodName(title);
  return { name: head.charAt(0).toUpperCase() + head.slice(1), more: Math.max(names.length - 1, 0) };
}

function mealTip(b: RingBlock): RingTip {
  return {
    day: DAY_NAMES[b.day],
    time: clock(b.items[0].at),
    kcal: Math.round(b.kcal),
    waterMl: Math.round(b.waterMl),
    glasses: 0,
    rows: b.items.map((m) => ({ slot: m.slot, ...foodGist(m.title), kcal: m.kcal })),
  };
}

function waterTip(wc: RingWaterCell): RingTip {
  return {
    day: DAY_NAMES[wc.day],
    time: clock(wc.at),
    kcal: 0,
    waterMl: Math.round(wc.ml),
    glasses: wc.count,
    rows: [],
  };
}

/** Solid water drop. Lucide's Droplet is stroke-only — its child path pins fill to none — so a
 *  filled drop needs its own path: a sharp apex curving into a round belly, which reads at 15 px
 *  where a circle with a nub looks like a bomb. */
function Drop({ size, color, style }: { size: number; color: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>
      <Path
        d="M12 2.2c2.5 4.4 7 7.6 7 12.6a7 7 0 1 1-14 0c0-5 4.5-8.2 7-12.6Z"
        fill={color}
      />
    </Svg>
  );
}

/** The redesigned tip body: date/time/count on top, the calorie hero beside the water figure,
 *  a slot-coloured split bar under it, then compact per-log rows. */
function RingTipBody({ tip, slotColors, waterColor }: { tip: RingTip; slotColors: readonly string[]; waterColor: string }) {
  const { colors: c } = useAppTheme();
  const waterOnly = tip.rows.length === 0;
  const shown = tip.rows.slice(0, 4);
  const hidden = tip.rows.length - shown.length;
  const count = waterOnly
    ? `${tip.glasses} ${tip.glasses === 1 ? "glass" : "glasses"}`
    : `${tip.rows.length} ${tip.rows.length === 1 ? "log" : "logs"}`;
  const segColor = (slot: Slot) => slotColors[SLOT_INDEX[slot] ?? 0];

  return (
    <View>
      <Text numberOfLines={1} style={[styles.tipMeta, { color: c.textTertiary }]}>
        {`${tip.day} · ${tip.time} · ${count}`}
      </Text>

      <View style={styles.tipHero}>
        {waterOnly ? (
          <View style={[styles.tipHeroLine, styles.tipHeroCenter]}>
            <Drop size={16} color={waterColor} style={styles.tipHeroDrop} />
            <Text style={[styles.tipNumber, { color: waterColor }]}>{tip.waterMl.toLocaleString()}</Text>
            <Text style={[styles.tipUnit, { color: waterColor, opacity: 0.72 }]}> ml</Text>
          </View>
        ) : (
          <>
            <View style={styles.tipHeroLine}>
              <Text style={[styles.tipNumber, { color: c.text }]}>{tip.kcal.toLocaleString()}</Text>
              <Text style={[styles.tipUnit, { color: c.textSecondary }]}> kcal</Text>
            </View>
            {tip.waterMl > 0 && (
              <View style={styles.tipWater}>
                <Drop size={15} color={waterColor} />
                <Text style={[styles.tipWaterText, { color: waterColor }]}>{`${tip.waterMl.toLocaleString()} ml`}</Text>
              </View>
            )}
          </>
        )}
      </View>

      <SegmentBar
        parts={
          waterOnly
            ? [{ key: "water", weight: 1, color: waterColor }]
            : tip.rows.map((r, i): SegmentPart => ({
                key: `${r.slot}-${i}`,
                weight: Math.max(Math.round(r.kcal), 1),
                color: segColor(r.slot),
              }))
        }
        height={5}
        gap={2}
        minWidth={4}
        style={styles.tipBar}
      />

      {!waterOnly && (
        <View style={styles.tipRows}>
          {shown.map((r, i) => (
            <View key={`${r.slot}-${i}`} style={styles.tipRow}>
              <View style={[styles.tipDot, { backgroundColor: segColor(r.slot) }]} />
              <Text style={[styles.tipSlot, { color: c.text }]}>{r.slot}</Text>
              <Text numberOfLines={1} style={[styles.tipFood, { color: c.textSecondary }]}>
                {r.more > 0 ? `${r.name} +${r.more}` : r.name}
              </Text>
              <Text style={[styles.tipKcal, { color: c.text }]}>{Math.round(r.kcal).toLocaleString()}</Text>
            </View>
          ))}
          {hidden > 0 && (
            <Text style={[styles.tipMore, { color: c.textTertiary }]}>
              {`+${hidden} more ${hidden === 1 ? "log" : "logs"}`}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

/* ── Component ───────────────────────────────────────────────────────────────────────────────── */

function GlassLogRing({ days, mode }: LogRingProps) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const [w, setW] = useState(0);
  const [frame, setFrame] = useState<{ t: number; e: number }>({ t: 1, e: 1 });
  const [sel, setSel] = useState<Sel | null>(null);
  const animRef = useRef<RingAnim | null>(null);
  if (animRef.current === null) animRef.current = newRingAnim();
  const built = useMemo(() => buildRing(days), [days]);
  const stageH = w > 0 ? Math.round(Math.max(224, Math.min(w * 0.9, 360))) : 250;
  const { slotColors, waterColor } = useRhythmColors();
  const selMeal = sel?.kind === "meal" ? built.blocks.find((b) => b.key === sel.key) : undefined;
  const selWater = sel?.kind === "water" ? built.water.find((x) => x.key === sel.key) : undefined;
  // A selection whose mark no longer exists (a log was removed) is simply ignored.
  const liveSel = sel && (selMeal || selWater) ? sel : null;
  const parts = w > 0 ? buildParts(built, w, stageH, frame.e, frame.t, slotColors, liveSel) : null;

  useDismissOnScroll(sel !== null, () => setSel(null));

  // The foot switch flips the camera: retarget the same engine on demand.
  useEffect(() => {
    const a = animRef.current;
    if (!a) return;
    const to = mode === "3d" ? 1 : 0;
    const id = requestAnimationFrame(() => {
      setSel(null);
      toggleRing(a, to, reduce, setFrame);
    });
    return () => cancelAnimationFrame(id);
  }, [mode, reduce]);

  const onTap = (px: number, py: number) => {
    const hit = w > 0 ? pick(built, w, stageH, frame.e, frame.t, px, py) : null;
    if (!hit) {
      setSel(null);
      return;
    }
    haptics.select();
    setSel((prev) => (prev && prev.key === hit.key ? null : hit));
  };

  const tip = selMeal ? mealTip(selMeal) : selWater ? waterTip(selWater) : null;
  const tipTint = selMeal ? slotColors[selMeal.slot] : waterColor;
  const a11y = `Weekly log map: ${built.meals} meal${built.meals === 1 ? "" : "s"} and ${built.waters} water log${built.waters === 1 ? "" : "s"} in the last 7 days`;

  return (
    <View style={styles.wrap}>
      <View
        style={{ height: stageH, width: "100%" }}
        onLayout={(e) => {
          const nw = Math.floor(e.nativeEvent.layout.width);
          setW((prev) => (prev === nw ? prev : nw));
        }}
      >
        {parts && (
          <>
            <Svg width={w} height={stageH}>
              <Path d={parts.base} fill={c.track} stroke={c.surface} strokeWidth={1} />
              {parts.water !== "" && (
                <Path
                  d={parts.water}
                  fill={waterColor}
                  fillOpacity={parts.waterOpacity * clamp01((frame.t - 0.3) / 0.4)}
                  stroke={c.surface}
                  strokeWidth={1}
                />
              )}
              {parts.blocks.map((p) => (
                <Path key={p.key} d={p.d} fill={p.fill} opacity={p.opacity} />
              ))}
              {parts.highlight !== null && (
                <Path d={parts.highlight} fill="none" stroke={c.text} strokeWidth={1.6} strokeLinejoin="round" />
              )}
              {parts.labels.map((l) => (
                <SvgText
                  key={l.text}
                  x={l.x}
                  y={l.y}
                  fill={c.textSecondary}
                  fontSize={11}
                  fontWeight="600"
                  textAnchor="middle"
                >
                  {l.text}
                </SvgText>
              ))}
            </Svg>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={(e) => {
                const p = pressPoint(e);
                if (p) onTap(p.x, p.y);
              }}
              accessibilityRole="button"
              accessibilityLabel={a11y}
              accessibilityHint="Tap a mark to see what was logged"
            />
            {sel && tip && (
              <ChartTip
                x={sel.x}
                y={sel.y}
                containerWidth={w}
                place="above"
                width={252}
                tint={tipTint}
                onDismiss={() => setSel(null)}
              >
                <RingTipBody tip={tip} slotColors={slotColors} waterColor={waterColor} />
              </ChartTip>
            )}
          </>
        )}
      </View>

      <View style={styles.legend}>
        {SLOTS.map((name, i) => (
          <View key={name} style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: slotColors[i] }]} />
            <Text style={[styles.legendText, { color: c.textSecondary }]}>{name}</Text>
          </View>
        ))}
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: waterColor }]} />
          <Text style={[styles.legendText, { color: c.textSecondary }]}>Water</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 12 },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    columnGap: 10,
    rowGap: 6,
    marginTop: 10,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, fontWeight: "600" },
  modeBox: { position: "absolute", right: 0 },
  modeRow: { flexDirection: "row", borderRadius: 12, borderWidth: 1, padding: 2, gap: 2 },
  modePill: { position: "absolute", top: 2, bottom: 2, left: 0, width: 34, borderRadius: 9 },
  modeBtn: { width: 34, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center", zIndex: 1 },
  // Log-rhythm tip: a tiny stat card, not a paragraph. Everything below the hairline meta is
  // scanned in one pass — hero number, split bar, then one row per log.
  tipMeta: { fontSize: 10.5, fontWeight: "500", letterSpacing: 0.05 },
  tipHero: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 3 },
  tipHeroLine: { flexDirection: "row", alignItems: "baseline" },
  tipHeroCenter: { alignItems: "center" },
  tipHeroDrop: { marginRight: 5, marginBottom: 1 },
  tipNumber: { fontSize: 25, fontWeight: "500", letterSpacing: -0.9, lineHeight: 29, fontVariant: ["tabular-nums"] },
  tipUnit: { fontSize: 12.5, fontWeight: "500", letterSpacing: -0.1 },
  tipWater: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 3 },
  tipWaterText: { fontSize: 13, fontWeight: "500", letterSpacing: -0.2, fontVariant: ["tabular-nums"] },
  tipBar: { marginTop: 9 },
  tipRows: { marginTop: 10, gap: 8 },
  tipRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  tipDot: { width: 7, height: 7, borderRadius: 4 },
  tipSlot: { fontSize: 12.5, fontWeight: "500", letterSpacing: -0.15 },
  tipFood: { flex: 1, fontSize: 11.5, fontWeight: "500", letterSpacing: -0.05 },
  tipKcal: { fontSize: 12.5, fontWeight: "500", letterSpacing: -0.2, fontVariant: ["tabular-nums"] },
  tipMore: { fontSize: 10.5, fontWeight: "500", marginTop: -1 },
});

export function LogRing(props: React.ComponentProps<typeof GlassLogRing>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassLogRing {...props} /> : <StandardLogRing {...props} />;
}
