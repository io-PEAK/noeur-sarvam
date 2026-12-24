import React, { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";

/**
 * Noeur cloud icon: coloured body, white rim, two pill eyes and a highlight on transparent.
 *
 * react-native-svg has no filters, so the web version's blurred shapes become solid puffs, a
 * scaled silhouette for the rim, and a radial fade for the shine. `react()` winks; `playful` also
 * pops, throws confetti, paints a rainbow rim, or plays the current season, never the same one twice in a row.
 * `wind` stays lively without flying off. All motion respects reduce-motion.
 */

const PUFFS = [
  { cx: 115, cy: 93, r: 43 },
  { cx: 163, cy: 111, r: 39 },
  { cx: 156, cy: 155, r: 31 },
  { cx: 107, cy: 155, r: 35 },
  { cx: 72, cy: 126, r: 34 },
];
/** Fills the middle between the puffs. */
const CORE = { x: 80, y: 100, width: 80, height: 65 };
/** Two wide pills, close together, a little below the middle. */
const EYES = { y: 106, w: 18, h: 31, left: 96.5, right: 127.5 };
/** Path length of the "<" chevron that replaces the right eye when it winks. */
const CHEVRON_LEN = 38.9;
const CX = 120;
const CY = 120;

const AnimatedRect = Animated.createAnimatedComponent(Rect);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedG = Animated.createAnimatedComponent(G);

/** Year-round poke reactions. The current season is the extra one after these. */
const REACTIONS = 4;
const SEASON_KIND = 4;
const RAINBOW = ["#FF4D6D", "#FF8A3D", "#FFE14A", "#3DDC97", "#4AA3FF", "#B06BFF"] as const;

type Season = "winter" | "spring" | "summer" | "autumn";

/** Month index 0–11 for the northern hemisphere. South uses the opposite season. */
const NORTH_SEASON: Season[] = [
  "winter",
  "winter",
  "spring",
  "spring",
  "spring",
  "summer",
  "summer",
  "summer",
  "autumn",
  "autumn",
  "autumn",
  "winter",
];

const OPPOSITE: Record<Season, Season> = {
  winter: "summer",
  summer: "winter",
  spring: "autumn",
  autumn: "spring",
};

const WASH: Record<Season, readonly string[]> = {
  winter: ["#C4EDFF", "#74CBEF"],
  spring: ["#F7B4D0", "#F48FB8"],
  summer: ["#FFE56A", "#FFC107"],
  autumn: ["#FF9F2E", "#F07812"],
};

const WASH_ALPHA: Record<Season, number> = { winter: 0.5, spring: 0.72, summer: 0.96, autumn: 0.94 };

/** Scene units keep one cloud at 240; the effect overlay spans 2.8 cloud widths. */
const SCENE = 2.8;
const SCENE_MID = 336;
const CLOUD_UNITS = 240;

/** Off keeps the cloud's own seasonal dress; set true to restore the aura, rays, ribbons and flecks. */
const SHOW_SEASON_SCENE = false;

type AuraTone = { core: string; mid: string; edge: string };

const AURA: Record<Season, AuraTone> = {
  spring: { core: "#FFE3F0", mid: "#FF9DC7", edge: "#F06CA8" },
  summer: { core: "#FFF6C7", mid: "#FFCB4D", edge: "#FF9E18" },
  autumn: { core: "#FFE5BC", mid: "#FF9D42", edge: "#EF6A12" },
  winter: { core: "#F2FEFF", mid: "#A6E6FF", edge: "#59C5F4" },
};

type Ribbon = { d: string; width: number; color: string; alpha: number };

/** Wind trails that pass behind the cloud and only show at its sides. */
const RIBBONS: Record<"spring" | "autumn", Ribbon[]> = {
  spring: [
    { d: "M 52 342 C 146 286 204 352 300 326", width: 9, color: "#FFB7D5", alpha: 0.5 },
    { d: "M 620 356 C 526 296 462 362 372 330", width: 8, color: "#FFC9DF", alpha: 0.42 },
    { d: "M 78 416 C 168 384 232 418 300 394", width: 5, color: "#FF9FC8", alpha: 0.35 },
    { d: "M 584 292 C 512 264 466 292 408 282", width: 4, color: "#FFD6E6", alpha: 0.32 },
  ],
  autumn: [
    { d: "M 52 342 C 146 286 204 352 300 326", width: 9, color: "#FFB45E", alpha: 0.46 },
    { d: "M 620 356 C 526 296 462 362 372 330", width: 8, color: "#FFC57A", alpha: 0.4 },
    { d: "M 78 416 C 168 384 232 418 300 394", width: 5, color: "#F08022", alpha: 0.34 },
    { d: "M 584 292 C 512 264 466 292 408 282", width: 4, color: "#FFD08A", alpha: 0.3 },
  ],
};

const SUN_RAYS = [
  { angle: 0, length: 252, width: 12 },
  { angle: 30, length: 198, width: 8 },
  { angle: 60, length: 180, width: 7 },
  { angle: 90, length: 244, width: 11 },
  { angle: 120, length: 180, width: 7 },
  { angle: 150, length: 198, width: 8 },
  { angle: 180, length: 252, width: 12 },
  { angle: 210, length: 196, width: 8 },
  { angle: 240, length: 178, width: 7 },
  { angle: 270, length: 242, width: 11 },
  { angle: 300, length: 178, width: 7 },
  { angle: 330, length: 198, width: 8 },
];

type Fleck = {
  glyph: "petal" | "blossom" | "leaf" | "snow" | "spark" | "dust" | "drop" | "shard";
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** Degrees around the cloud center over the whole flight. */
  orbit: number;
  w: number;
  h: number;
  delay: number;
  spin: number;
  turn: number;
  color: string;
  alpha: number;
  sway: number;
  phase: number;
};

const SPRING_FLECKS: Fleck[] = [
  { glyph: "petal", x: -168, y: -44, dx: 84, dy: -54, orbit: 10, w: 25, h: 32, delay: 0, spin: -130, turn: -34, color: "#F9A8D4", alpha: 0.95, sway: 14, phase: 0.4 },
  { glyph: "petal", x: 158, y: -92, dx: -54, dy: 108, orbit: -8, w: 21, h: 27, delay: 0.06, spin: 120, turn: 46, color: "#FBCFE8", alpha: 0.9, sway: 12, phase: 1.8 },
  { glyph: "petal", x: -122, y: 116, dx: 10, dy: -98, orbit: 8, w: 22, h: 29, delay: 0.03, spin: 150, turn: -12, color: "#F472B6", alpha: 0.9, sway: 13, phase: 3.2 },
  { glyph: "petal", x: 126, y: 108, dx: 48, dy: -74, orbit: -10, w: 17, h: 23, delay: 0.1, spin: -110, turn: 24, color: "#FDA4AF", alpha: 0.85, sway: 10, phase: 2.2 },
  { glyph: "petal", x: -206, y: 30, dx: 64, dy: -34, orbit: 6, w: 15, h: 20, delay: 0.12, spin: 90, turn: 8, color: "#FBCFE8", alpha: 0.8, sway: 8, phase: 1.1 },
  { glyph: "petal", x: 194, y: 40, dx: -24, dy: -58, orbit: -6, w: 14, h: 18, delay: 0.08, spin: -150, turn: -12, color: "#F9A8D4", alpha: 0.8, sway: 8, phase: 4 },
  { glyph: "petal", x: -78, y: -158, dx: 44, dy: 34, orbit: 14, w: 16, h: 21, delay: 0.16, spin: 70, turn: -20, color: "#FFD1E3", alpha: 0.85, sway: 9, phase: 5.1 },
  { glyph: "blossom", x: -186, y: -118, dx: 48, dy: 38, orbit: 8, w: 26, h: 26, delay: 0.04, spin: 70, turn: 0, color: "#FF9FC6", alpha: 0.95, sway: 10, phase: 0.6 },
  { glyph: "blossom", x: 172, y: 128, dx: 38, dy: -20, orbit: -8, w: 19, h: 19, delay: 0.14, spin: -50, turn: 0, color: "#FFC0D9", alpha: 0.85, sway: 8, phase: 2.7 },
  { glyph: "spark", x: -120, y: -146, dx: 18, dy: 50, orbit: 0, w: 17, h: 17, delay: 0.02, spin: 30, turn: 0, color: "#FFB7D5", alpha: 0.95, sway: 5, phase: 1 },
  { glyph: "spark", x: 154, y: -136, dx: -22, dy: 48, orbit: 0, w: 13, h: 13, delay: 0.1, spin: -20, turn: 0, color: "#FFD9E8", alpha: 0.9, sway: 4, phase: 2.2 },
  { glyph: "drop", x: 148, y: 78, dx: 22, dy: 52, orbit: 0, w: 10, h: 15, delay: 0.18, spin: 0, turn: 0, color: "#CFF6FF", alpha: 0.85, sway: 3, phase: 1.5 },
];

const SUMMER_FLECKS: Fleck[] = [
  { glyph: "spark", x: -156, y: -100, dx: 20, dy: -22, orbit: 4, w: 18, h: 18, delay: 0, spin: 30, turn: 0, color: "#FFE97A", alpha: 0.95, sway: 5, phase: 0.3 },
  { glyph: "spark", x: 150, y: -118, dx: -18, dy: 26, orbit: -4, w: 16, h: 16, delay: 0.05, spin: -20, turn: 0, color: "#FFF6C2", alpha: 0.95, sway: 4, phase: 1.7 },
  { glyph: "spark", x: -202, y: 42, dx: 26, dy: -10, orbit: 6, w: 13, h: 13, delay: 0.09, spin: 40, turn: 0, color: "#FFD24A", alpha: 0.9, sway: 4, phase: 2.6 },
  { glyph: "spark", x: 196, y: 65, dx: -26, dy: -12, orbit: -6, w: 17, h: 17, delay: 0.12, spin: -30, turn: 0, color: "#FFE8A3", alpha: 0.95, sway: 5, phase: 3.9 },
  { glyph: "spark", x: -124, y: 118, dx: 14, dy: 34, orbit: 3, w: 12, h: 12, delay: 0.16, spin: 20, turn: 0, color: "#FFDF7A", alpha: 0.9, sway: 4, phase: 4.6 },
  { glyph: "spark", x: 126, y: 136, dx: -14, dy: 28, orbit: -3, w: 14, h: 14, delay: 0.2, spin: -25, turn: 0, color: "#FFF1B8", alpha: 0.9, sway: 4, phase: 5.2 },
  { glyph: "spark", x: -50, y: -176, dx: 12, dy: 34, orbit: 0, w: 11, h: 11, delay: 0.07, spin: 15, turn: 0, color: "#FFF3C4", alpha: 0.85, sway: 3, phase: 1.1 },
  { glyph: "dust", x: 168, y: -40, dx: 16, dy: 36, orbit: 0, w: 8, h: 8, delay: 0.02, spin: 0, turn: 0, color: "#FFE08A", alpha: 0.8, sway: 3, phase: 0.8 },
  { glyph: "dust", x: -170, y: -28, dx: 22, dy: 24, orbit: 0, w: 7, h: 7, delay: 0.11, spin: 0, turn: 0, color: "#FFD766", alpha: 0.75, sway: 2, phase: 2.1 },
  { glyph: "dust", x: 76, y: 158, dx: -8, dy: -20, orbit: 0, w: 9, h: 9, delay: 0.18, spin: 0, turn: 0, color: "#FFEC9E", alpha: 0.7, sway: 2, phase: 3.3 },
];

const AUTUMN_FLECKS: Fleck[] = [
  { glyph: "leaf", x: -156, y: -232, dx: 30, dy: 332, orbit: 5, w: 40, h: 40, delay: 0, spin: 150, turn: 12, color: "#F57C00", alpha: 0.95, sway: 12, phase: 0.5 },
  { glyph: "leaf", x: 166, y: -212, dx: -26, dy: 322, orbit: -4, w: 44, h: 44, delay: 0.08, spin: -140, turn: -24, color: "#E65100", alpha: 0.95, sway: 13, phase: 1.9 },
  { glyph: "leaf", x: -214, y: -150, dx: 14, dy: 300, orbit: 3, w: 30, h: 30, delay: 0.16, spin: 120, turn: 8, color: "#FFB300", alpha: 0.9, sway: 9, phase: 3.1 },
  { glyph: "leaf", x: 220, y: -130, dx: -16, dy: 292, orbit: -3, w: 32, h: 32, delay: 0.24, spin: -110, turn: -10, color: "#EF6C00", alpha: 0.9, sway: 10, phase: 4.2 },
  { glyph: "leaf", x: -132, y: -260, dx: 26, dy: 356, orbit: 6, w: 26, h: 26, delay: 0.04, spin: 100, turn: 26, color: "#F9A825", alpha: 0.9, sway: 9, phase: 2.4 },
  { glyph: "leaf", x: 124, y: -244, dx: -18, dy: 344, orbit: -6, w: 24, h: 24, delay: 0.12, spin: -90, turn: -18, color: "#D84315", alpha: 0.88, sway: 8, phase: 5.4 },
  { glyph: "leaf", x: -70, y: -196, dx: 10, dy: 318, orbit: 2, w: 22, h: 22, delay: 0.32, spin: 80, turn: 20, color: "#FF8F00", alpha: 0.85, sway: 7, phase: 0.9 },
  { glyph: "leaf", x: 80, y: -184, dx: -8, dy: 310, orbit: -2, w: 20, h: 20, delay: 0.4, spin: -70, turn: -14, color: "#FF6D00", alpha: 0.85, sway: 6, phase: 3.6 },
  { glyph: "dust", x: 156, y: 104, dx: -12, dy: 22, orbit: 0, w: 8, h: 8, delay: 0.02, spin: 0, turn: 0, color: "#FFD18A", alpha: 0.8, sway: 3, phase: 0.6 },
  { glyph: "dust", x: -158, y: 78, dx: 18, dy: 18, orbit: 0, w: 7, h: 7, delay: 0.07, spin: 0, turn: 0, color: "#FFE0A6", alpha: 0.75, sway: 2, phase: 1.8 },
  { glyph: "dust", x: 44, y: -154, dx: 4, dy: 34, orbit: 0, w: 9, h: 9, delay: 0.13, spin: 0, turn: 0, color: "#FFC46B", alpha: 0.8, sway: 2, phase: 3.7 },
  { glyph: "dust", x: -52, y: 166, dx: 8, dy: 16, orbit: 0, w: 7, h: 7, delay: 0.19, spin: 0, turn: 0, color: "#FFB85C", alpha: 0.7, sway: 2, phase: 5 },
];

const WINTER_FLECKS: Fleck[] = [
  { glyph: "snow", x: -148, y: -110, dx: 18, dy: 96, orbit: 12, w: 24, h: 24, delay: 0, spin: 80, turn: 0, color: "#B7ECFF", alpha: 0.95, sway: 8, phase: 0.4 },
  { glyph: "snow", x: 152, y: -126, dx: -12, dy: 110, orbit: -10, w: 28, h: 28, delay: 0.05, spin: -70, turn: 0, color: "#E8FBFF", alpha: 0.95, sway: 9, phase: 1.6 },
  { glyph: "snow", x: -190, y: 34, dx: 34, dy: 74, orbit: 8, w: 18, h: 18, delay: 0.1, spin: 60, turn: 0, color: "#8FD8F2", alpha: 0.9, sway: 7, phase: 2.8 },
  { glyph: "snow", x: 188, y: 62, dx: -24, dy: 58, orbit: -8, w: 16, h: 16, delay: 0.14, spin: -50, turn: 0, color: "#CFF3FF", alpha: 0.9, sway: 6, phase: 4.1 },
  { glyph: "shard", x: -108, y: 148, dx: 10, dy: -46, orbit: 0, w: 14, h: 20, delay: 0.06, spin: 30, turn: -12, color: "#9FE2F8", alpha: 0.85, sway: 3, phase: 0.8 },
  { glyph: "shard", x: 122, y: 152, dx: -12, dy: -38, orbit: 0, w: 12, h: 18, delay: 0.12, spin: -25, turn: 14, color: "#C4F0FF", alpha: 0.85, sway: 3, phase: 2.3 },
  { glyph: "spark", x: -92, y: -160, dx: 10, dy: 46, orbit: 0, w: 16, h: 16, delay: 0.02, spin: 25, turn: 0, color: "#6FC7E8", alpha: 0.9, sway: 4, phase: 1 },
  { glyph: "spark", x: 84, y: -172, dx: -8, dy: 42, orbit: 0, w: 14, h: 14, delay: 0.08, spin: -20, turn: 0, color: "#9FE6FF", alpha: 0.9, sway: 4, phase: 2.5 },
  { glyph: "spark", x: 206, y: -32, dx: -16, dy: 30, orbit: 0, w: 12, h: 12, delay: 0.16, spin: 15, turn: 0, color: "#7FD4F2", alpha: 0.85, sway: 3, phase: 3.6 },
  { glyph: "dust", x: -152, y: 116, dx: 14, dy: -26, orbit: 0, w: 8, h: 8, delay: 0.04, spin: 0, turn: 0, color: "#A8E4FF", alpha: 0.8, sway: 2, phase: 1.2 },
  { glyph: "dust", x: 162, y: 118, dx: -10, dy: -22, orbit: 0, w: 7, h: 7, delay: 0.11, spin: 0, turn: 0, color: "#CFF3FF", alpha: 0.75, sway: 2, phase: 3 },
  { glyph: "dust", x: 8, y: 188, dx: 10, dy: -18, orbit: 0, w: 9, h: 9, delay: 0.18, spin: 0, turn: 0, color: "#9ADCF5", alpha: 0.7, sway: 2, phase: 4.4 },
];

const FLECKS: Record<Season, Fleck[]> = {
  spring: SPRING_FLECKS,
  summer: SUMMER_FLECKS,
  autumn: AUTUMN_FLECKS,
  winter: WINTER_FLECKS,
};

/** Squash, grow, hold, and shrink timings, shared with the `<` eye. */
const POP_SQUASH = 70;
const POP_GROW = 600;
const POP_HOLD = 300;
const POP_BACK = 480;

/** Last playful reaction, shared so a different cloud cannot repeat the one just shown. */
let lastShown = -1;

function isSouthern(zone: string) {
  return (
    /^(Australia|Antarctica)\//.test(zone) ||
    /^(Pacific\/(Auckland|Chatham|Fiji|Tongatapu)|America\/(Argentina|Buenos_Aires|Sao_Paulo|Santiago|Punta_Arenas|Montevideo|Asuncion|Coyhaique)|Africa\/(Johannesburg|Maputo|Harare|Windhoek|Gaborone|Maseru|Mbabane|Lusaka))/.test(
      zone,
    )
  );
}

/** Meteorological season for this timezone; the southern hemisphere uses the opposite months. */
function seasonOf(now = new Date()): Season {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  const north = NORTH_SEASON[now.getMonth()];
  return isSouthern(zone) ? OPPOSITE[north] : north;
}

type ConfettiPiece = {
  /** Degrees from center, with 0 to the right and -90 up. */
  angle: number;
  dist: number;
  fall: number;
  color: string;
  w: number;
  h: number;
  round: number;
  spin: number;
  lag: number;
};

/** Short fountain so the pieces stay beside the cloud instead of leaving the row. */
const CONFETTI: ConfettiPiece[] = [
  { angle: -90, dist: 0.92, fall: 0.5, color: "#FF4D6D", w: 7, h: 7, round: 4, spin: 200, lag: 0 },
  { angle: -66, dist: 1.02, fall: 0.58, color: "#FF8A3D", w: 5, h: 9, round: 3, spin: -240, lag: 0.02 },
  { angle: -114, dist: 0.98, fall: 0.56, color: "#FFE14A", w: 8, h: 4, round: 2, spin: 220, lag: 0 },
  { angle: -46, dist: 0.8, fall: 0.66, color: "#3DDC97", w: 6, h: 6, round: 3, spin: -160, lag: 0.04 },
  { angle: -136, dist: 0.74, fall: 0.6, color: "#4AA3FF", w: 4, h: 8, round: 2, spin: 180, lag: 0.03 },
  { angle: -78, dist: 1.12, fall: 0.44, color: "#B06BFF", w: 6, h: 6, round: 3, spin: -280, lag: 0.05 },
  { angle: -102, dist: 0.62, fall: 0.38, color: "#FF5AA5", w: 5, h: 5, round: 3, spin: 140, lag: 0.01 },
  { angle: -32, dist: 0.7, fall: 0.72, color: "#7C5CFF", w: 8, h: 3.5, round: 2, spin: 260, lag: 0.06 },
  { angle: -154, dist: 0.52, fall: 0.54, color: "#2EC4B6", w: 5, h: 5, round: 3, spin: -140, lag: 0.02 },
  { angle: -18, dist: 0.5, fall: 0.74, color: "#FFD23F", w: 4, h: 7, round: 2, spin: 120, lag: 0.05 },
  { angle: -122, dist: 1.08, fall: 0.46, color: "#FF6B6B", w: 4, h: 4, round: 2, spin: -200, lag: 0.03 },
  { angle: -56, dist: 0.58, fall: 0.48, color: "#5B8CFF", w: 3.5, h: 3.5, round: 2, spin: 90, lag: 0 },
];

/** Any index in `0..count-1` except `last`, when there is another choice. */
function pickKind(count: number, last: number) {
  let kind = Math.floor(Math.random() * count);
  if (count > 1 && kind === last) {
    kind = (kind + 1 + Math.floor(Math.random() * (count - 1))) % count;
  }
  return kind;
}

type Tone = "blue" | "orange";

const ORANGE = {
  light: {
    rim: "#FFF9F5",
    halo: "rgba(240, 100, 60, 0.22)",
    body: ["#F45434", "#FA7342", "#FFB175"] as [string, string, string],
    eye: ["#FFFFFF", "#FFE8DB"] as [string, string],
  },
  dark: {
    rim: "#E7DDD2",
    halo: "rgba(155, 126, 100, 0.24)",
    body: ["#765E55", "#967569", "#B89A88"] as [string, string, string],
    eye: ["#FFFDF8", "#E8DCD0"] as [string, string],
  },
};

/* ── Eye life ────────────────────────────────────────────────────────── */

export interface GlowCloudHandle {
  /** Poke reaction: wink, pop, confetti, rainbow rim, or the current season, never twice in a row. */
  react: () => void;
}

type GlowCloudProps = {
  size?: number;
  tone?: Tone;
  /** Gentle up-and-down bob (for the standalone mascot, not for chat avatars). */
  float?: boolean;
  /** Enable the livelier idle face (random blinks, squints and winks). */
  wind?: boolean;
  /** Chat taps shuffle reactions; other clouds keep the squish-and-wink. */
  playful?: boolean;
};

export const GlowCloud = forwardRef<GlowCloudHandle, GlowCloudProps>(function GlowCloud(
  { size = 26, tone = "blue", float = false, wind = false, playful = false },
  ref,
) {
  const { colors: c, isLight } = useAppTheme();
  const reduce = useReduceMotion();
  const motion = !reduce;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const lensId = `gcLens${uid}`;
  const rainId = `gcRain${uid}`;
  const iceClip = `gcIceFace${uid}`;
  const washId = (s: Season) => `gcWash${s}${uid}`;
  const lastKind = useRef(-1);
  const tappedAt = useRef(0);
  const confettiTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confettiOn, setConfettiOn] = useState(false);
  const [seasonFx, setSeasonFx] = useState<Season | null>(null);

  // ── Blink ──────────────────────────────────────────────────────────
  // The wind mascot gets the livelier random eye scheduler below instead.
  const blink = useSharedValue(1);
  useEffect(() => {
    if (!motion || wind) {
      blink.value = 1;
      return;
    }
    blink.value = withRepeat(
      withSequence(
        withDelay(5200 + Math.random() * 2600, withTiming(1, { duration: 0 })),
        withTiming(0.14, { duration: 280, easing: Easing.inOut(Easing.cubic) }),
        withDelay(180, withTiming(1, { duration: 460, easing: Easing.out(Easing.cubic) })),
      ),
      -1,
      false,
    );
  }, [motion, wind, blink]);

  // ── Eye life: one random event at a time ───────────────────────────
  // Never overlapping: a full blink, left squint, right wink drawn as a "<" chevron, or a drowsy
  // half-close. A random pause follows each, and no type repeats twice in a row.
  const winkL = useSharedValue(1);
  const winkR = useSharedValue(1);
  const chev = useSharedValue(1);
  useEffect(() => {
    if (!motion || !wind) {
      winkL.value = 1;
      winkR.value = 1;
      chev.value = 1;
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    let last = -1;
    const close = (
      v: SharedValue<number>,
      target: number,
      hold: number,
      durClose = 160,
      durOpen = 260,
    ) => {
      v.value = withSequence(
        withTiming(target, { duration: durClose, easing: Easing.inOut(Easing.cubic) }),
        withDelay(hold, withTiming(1, { duration: durOpen, easing: Easing.out(Easing.cubic) })),
      );
    };
    const schedule = (wait: number) => {
      timer = setTimeout(() => {
        let kind = Math.floor(Math.random() * 4);
        if (kind === last) kind = (kind + 1) % 4;
        last = kind;
        let dur = 840;
        if (kind === 0) {
          // both eyes close — a full blink
          close(winkL, 0, 420);
          close(winkR, 0, 420);
        } else if (kind === 1) {
          // left eye squints shut for a beat
          close(winkL, 0, 700, 160, 300);
          dur = 1160;
        } else if (kind === 2) {
          // right eye winks — the pill shuts and a "<" stroke draws itself in its place
          close(winkR, 0, 800, 160, 300);
          chev.value = withSequence(
            withTiming(0, { duration: 200, easing: Easing.inOut(Easing.cubic) }),
            withDelay(800, withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) })),
          );
          dur = 1320;
        } else {
          // slow drowsy half-close
          close(winkL, 0.35, 900, 700, 800);
          close(winkR, 0.35, 900, 700, 800);
          dur = 2400;
        }
        schedule(dur + 7000 + Math.random() * 4000);
      }, wait);
    };
    schedule(2500 + Math.random() * 2500);
    return () => clearTimeout(timer);
  }, [motion, wind, winkL, winkR, chev]);

  // The eyes animate their own geometry: react-native-svg does not apply scale/rotation through
  // animatedProps, but core attrs do update.
  // 1 is a resting eye; lower is the squint for confetti, the rainbow rim, and the winter freeze.
  const smile = useSharedValue(1);
  // 0 at rest, 1 popped big, and a negative value is the squash before the pop.
  const pop = useSharedValue(0);
  // Extra eye height for the spring blossom; 0 is the resting eye.
  const wide = useSharedValue(0);
  const eyePropsL = useAnimatedProps(() => {
    const sy = Math.max(0.12, Math.min(blink.value, winkL.value, smile.value));
    const tall = 1 + Math.max(0, Math.min(pop.value, 1.2)) * 0.26 + wide.value;
    const w = EYES.w * (1 - (1 - winkL.value) * 0.2);
    return {
      x: EYES.left + (EYES.w - w) / 2,
      y: EYES.y + EYES.h * (1 - sy * tall),
      width: w,
      height: EYES.h * sy * tall,
      rx: w / 2,
    };
  });

  // Wink: a quick dip of the right eye, played by react().
  const wink = useSharedValue(1);
  const eyePropsR = useAnimatedProps(() => {
    const sy = Math.max(0.12, Math.min(blink.value, wink.value, winkR.value, smile.value));
    const tall = 1 + Math.max(0, Math.min(pop.value, 1.2)) * 0.26 + wide.value;
    const w = EYES.w * (1 - (1 - winkR.value) * 0.2);
    return {
      x: EYES.right + (EYES.w - w) / 2,
      y: EYES.y + EYES.h * (1 - sy * tall),
      width: w,
      height: EYES.h * sy * tall * (0.05 + 0.95 * chev.value),
      rx: w / 2,
    };
  });

  // The right wink's closed shape: a "<" chevron that draws in as the eye shuts and undraws as it
  // opens, using the same dash technique as the wind strokes.
  const chevronProps = useAnimatedProps(() => ({
    strokeDashoffset: CHEVRON_LEN * chev.value,
  }));

  // ── Squish (poke reaction) ─────────────────────────────────────────
  const squish = useSharedValue(0);
  const confetti = useSharedValue(0);
  const rainbow = useSharedValue(0);
  const frost = useSharedValue(0);
  const washGain = useSharedValue(0);
  const shiver = useSharedValue(0);
  const snow = useSharedValue(0);
  useEffect(() => {
    return () => {
      if (confettiTimer.current) clearTimeout(confettiTimer.current);
      if (snowTimer.current) clearTimeout(snowTimer.current);
    };
  }, []);
  useImperativeHandle(
    ref,
    () => ({
      react: () => {
        if (!motion) return;
        // A second press in the same tap is ignored so the next tap cannot repeat the reaction on screen.
        const now = Date.now();
        if (now - tappedAt.current < 140) return;
        tappedAt.current = now;
        const count = playful ? REACTIONS + 1 : 1;
        const previous = playful ? lastShown : lastKind.current;
        const kind = pickKind(count, previous);
        if (playful) lastShown = kind;
        else lastKind.current = kind;
        if (kind !== 0) {
          squish.value = 0;
          wink.value = 1;
        }
        if (kind !== 1) {
          pop.value = 0;
          if (playful) chev.value = 1;
        }
        if (kind !== 2) {
          confetti.value = 0;
          if (confettiTimer.current) {
            clearTimeout(confettiTimer.current);
            confettiTimer.current = null;
          }
          setConfettiOn(false);
        }
        if (kind !== 2 && kind !== 3 && kind !== SEASON_KIND) smile.value = 1;
        if (kind !== 3) rainbow.value = 0;
        if (kind !== SEASON_KIND) {
          frost.value = 0;
          shiver.value = 0;
          wide.value = 0;
          snow.value = 0;
          if (snowTimer.current) {
            clearTimeout(snowTimer.current);
            snowTimer.current = null;
          }
          setSeasonFx(null);
        }
        if (kind === 0) {
          squish.value = withSequence(
            withTiming(0.9, { duration: 0 }),
            withSpring(0, { stiffness: 220, damping: 9 }),
          );
          wink.value = withSequence(
            withDelay(140, withTiming(0.14, { duration: 220, easing: Easing.inOut(Easing.cubic) })),
            withDelay(160, withTiming(1, { duration: 360, easing: Easing.out(Easing.cubic) })),
          );
          return;
        }
        if (kind === 1) {
          pop.value = withSequence(
            withTiming(-0.14, { duration: POP_SQUASH, easing: Easing.out(Easing.quad) }),
            withTiming(1.08, { duration: 460, easing: Easing.out(Easing.cubic) }),
            withTiming(1, { duration: POP_GROW - 460, easing: Easing.inOut(Easing.quad) }),
            withDelay(POP_HOLD, withTiming(0, { duration: POP_BACK, easing: Easing.inOut(Easing.cubic) })),
          );
          wink.value = withSequence(
            withDelay(POP_SQUASH, withTiming(0.12, { duration: POP_GROW, easing: Easing.inOut(Easing.cubic) })),
            withDelay(POP_HOLD, withTiming(1, { duration: POP_BACK, easing: Easing.inOut(Easing.cubic) })),
          );
          chev.value = withSequence(
            withDelay(POP_SQUASH, withTiming(0, { duration: POP_GROW, easing: Easing.inOut(Easing.cubic) })),
            withDelay(POP_HOLD, withTiming(1, { duration: POP_BACK, easing: Easing.inOut(Easing.cubic) })),
          );
          return;
        }
        if (kind === 2) {
          setConfettiOn(true);
          confetti.value = withSequence(
            withTiming(0, { duration: 0 }),
            withTiming(1, { duration: 860, easing: Easing.out(Easing.cubic) }),
          );
          squish.value = withSequence(
            withTiming(0.65, { duration: 0 }),
            withSpring(0, { stiffness: 240, damping: 9 }),
          );
          smile.value = withSequence(
            withTiming(0.42, { duration: 140, easing: Easing.out(Easing.cubic) }),
            withDelay(260, withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) })),
          );
          if (confettiTimer.current) clearTimeout(confettiTimer.current);
          confettiTimer.current = setTimeout(() => {
            confettiTimer.current = null;
            setConfettiOn(false);
          }, 980);
          return;
        }
        if (kind === 3) {
          rainbow.value = withSequence(
            withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) }),
            withDelay(560, withTiming(0, { duration: 340, easing: Easing.inOut(Easing.cubic) })),
          );
          smile.value = withSequence(
            withTiming(0.38, { duration: 200, easing: Easing.out(Easing.cubic) }),
            withDelay(500, withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) })),
          );
          return;
        }
        const s = seasonOf();
        setSeasonFx(s);
        snow.value = withSequence(
          withTiming(0, { duration: 0 }),
          withTiming(1, { duration: 2300, easing: Easing.linear }),
        );
        washGain.value = WASH_ALPHA[s];
        frost.value = withSequence(
          withDelay(40, withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) })),
          withDelay(1380, withTiming(0, { duration: 500, easing: Easing.inOut(Easing.cubic) })),
        );
        wide.value = 0;
        if (s === "spring") {
          shiver.value = withSequence(
            withTiming(0, { duration: 0 }),
            withTiming(3.4, { duration: 300, easing: Easing.out(Easing.cubic) }),
            withTiming(-2.4, { duration: 360, easing: Easing.inOut(Easing.cubic) }),
            withTiming(1.4, { duration: 320, easing: Easing.inOut(Easing.cubic) }),
            withTiming(0, { duration: 380, easing: Easing.out(Easing.cubic) }),
          );
          smile.value = 1;
          wide.value = withSequence(
            withDelay(120, withTiming(0.32, { duration: 380, easing: Easing.out(Easing.cubic) })),
            withDelay(460, withTiming(0, { duration: 400, easing: Easing.inOut(Easing.cubic) })),
          );
        } else if (s === "summer") {
          shiver.value = withSequence(
            withTiming(2.6, { duration: 80 }),
            withTiming(-2.6, { duration: 90 }),
            withTiming(1.8, { duration: 80 }),
            withTiming(-1.4, { duration: 80 }),
            withTiming(0, { duration: 90 }),
          );
          smile.value = withSequence(
            withDelay(80, withTiming(0.4, { duration: 280, easing: Easing.out(Easing.cubic) })),
            withDelay(520, withTiming(1, { duration: 360, easing: Easing.inOut(Easing.cubic) })),
          );
        } else if (s === "autumn") {
          smile.value = 1;
          shiver.value = withSequence(
            withTiming(5.5, { duration: 300, easing: Easing.out(Easing.cubic) }),
            withDelay(480, withTiming(-1.4, { duration: 340, easing: Easing.inOut(Easing.cubic) })),
            withTiming(0, { duration: 420, easing: Easing.out(Easing.cubic) }),
          );
        } else {
          shiver.value = withSequence(
            withTiming(3.4, { duration: 55 }),
            withTiming(-3.4, { duration: 65 }),
            withTiming(2.2, { duration: 60 }),
            withTiming(-1.6, { duration: 60 }),
            withTiming(0, { duration: 90 }),
          );
          smile.value = withSequence(
            withDelay(100, withTiming(0.55, { duration: 320, easing: Easing.inOut(Easing.cubic) })),
            withDelay(860, withTiming(1, { duration: 380, easing: Easing.inOut(Easing.cubic) })),
          );
        }
        if (snowTimer.current) clearTimeout(snowTimer.current);
        snowTimer.current = setTimeout(() => {
          snowTimer.current = null;
          setSeasonFx(null);
        }, 2400);
      },
    }),
    [motion, playful, squish, wink, pop, confetti, rainbow, smile, chev, frost, shiver, snow, wide, washGain],
  );

  // ── Float bob ──────────────────────────────────────────────────────
  const bob = useSharedValue(0);
  useEffect(() => {
    if (!float || !motion) {
      bob.value = 0;
      return;
    }
    // One sine curve played forward and back by the reverse repeat; two separate timings changed
    // direction at the top and read as a snap.
    bob.value = withRepeat(
      withTiming(-3.5, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [float, motion, bob]);

  const cloudStyle = useAnimatedStyle(() => {
    const grow = 1 + pop.value * 0.78 + rainbow.value * 0.04;
    return {
      transform: [
        { translateY: bob.value - Math.max(pop.value, 0) * 6 },
        { rotate: `${shiver.value}deg` },
        { scaleX: (1 + squish.value * 0.1) * grow },
        { scaleY: (1 - squish.value * 0.12) * grow },
      ],
    };
  });
  const rainOpacity = useAnimatedProps(() => ({ opacity: rainbow.value }));
  const frostOpacity = useAnimatedProps(() => ({ opacity: frost.value * washGain.value }));

  const pal = tone === "orange" ? ORANGE[isLight ? "light" : "dark"] : c.cloud;
  const silhouette = (
    <>
      {PUFFS.map((p, i) => (
        <Circle key={i} {...p} />
      ))}
      <Rect {...CORE} />
    </>
  );

  return (
    <View
      accessible={false}
      collapsable={false}
      style={{ width: size, height: size, overflow: "visible" }}
    >
      {confettiOn ? <ConfettiBurst progress={confetti} size={size} /> : null}
      {SHOW_SEASON_SCENE && playful && seasonFx ? (
        <SeasonBackdrop season={seasonFx} progress={snow} size={size} isLight={isLight} uid={uid} />
      ) : null}
      <Animated.View
        style={[
          cloudStyle,
          {
            width: size,
            height: size,
            transformOrigin: "50% 75%",
            zIndex: 1,
          },
        ]}
        accessible={false}
      >
        <Svg width={size} height={size} viewBox="0 0 240 240">
          <Defs>
            <RadialGradient id="gcBody" cx="120" cy="108" r="78" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={pal.body[0]} />
              <Stop offset="0.6" stopColor={pal.body[1]} />
              <Stop offset="1" stopColor={pal.body[2]} />
            </RadialGradient>
            <LinearGradient id="gcEye" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={pal.eye[0]} />
              <Stop offset="1" stopColor={pal.eye[1]} />
            </LinearGradient>
            {playful && (
              <LinearGradient id={rainId} gradientUnits="userSpaceOnUse" x1="0" y1="34" x2="240" y2="206">
                {RAINBOW.map((color, i) => (
                  <Stop key={color} offset={i / (RAINBOW.length - 1)} stopColor={color} />
                ))}
              </LinearGradient>
            )}
            {playful &&
              (Object.keys(WASH) as Season[]).map((s) => (
                <LinearGradient
                  key={s}
                  id={washId(s)}
                  gradientUnits="userSpaceOnUse"
                  x1="0"
                  y1="42"
                  x2="0"
                  y2="198"
                >
                  {WASH[s].map((color, i) => (
                    <Stop key={color} offset={i / (WASH[s].length - 1)} stopColor={color} />
                  ))}
                </LinearGradient>
              ))}
            <RadialGradient id="gcShine" cx="0.5" cy="0.5" r="0.5">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.4" />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </RadialGradient>
            {c.glass && (
              <LinearGradient id={lensId} gradientUnits="userSpaceOnUse" x1="109" y1="50" x2="131" y2="190">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.86" />
                <Stop offset="0.26" stopColor="#FFFFFF" stopOpacity="0.18" />
                <Stop offset="0.48" stopColor="#FFFFFF" stopOpacity="0" />
                <Stop offset="0.76" stopColor="#06225F" stopOpacity="0.26" />
                <Stop offset="0.94" stopColor="#A4F5FF" stopOpacity="0.44" />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0.78" />
              </LinearGradient>
            )}
            <ClipPath id={iceClip}>
              <G>{silhouette}</G>
            </ClipPath>
          </Defs>

          {/* Halo, rim: the same silhouette scaled up, standing in for the web blurs */}
          <G fill={pal.halo} transform={`translate(${CX} 133) scale(1.12) translate(${-CX} -133)`}>
            {silhouette}
          </G>
          <G fill={pal.rim} transform={`translate(${CX} 127) scale(1.05) translate(${-CX} -127)`}>
            {silhouette}
          </G>
          {playful && (
            <AnimatedG
              fill={`url(#${rainId})`}
              opacity={0}
              animatedProps={rainOpacity}
              transform={`translate(${CX} 127) scale(1.18) translate(${-CX} -127)`}
            >
              {silhouette}
            </AnimatedG>
          )}
          {/* The colored body sits smaller and slightly low, so the rim reaches further in at the top */}
          <G
            fill="url(#gcBody)"
            transform={`translate(0 2) translate(${CX} ${CY}) scale(0.9 0.87) translate(${-CX} ${-CY})`}
          >
            {silhouette}
            {c.glass && (
              <G clipPath={`url(#${iceClip})`}>
                <Rect x="36" y="48" width="168" height="144" fill={`url(#${lensId})`} />
                <Path d="M32 42 H208 V82 Q119 75 32 126 Z" fill="#FFFFFF" opacity="0.16" />
                <Path
                  d="M85 78 Q95 57 119 60 M158 80 Q176 77 187 94 M47 125 Q48 111 60 104"
                  fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" opacity="0.7"
                />
                <Path d="M88 173 Q104 188 123 176 M151 177 Q169 180 177 164"
                  fill="none" stroke="#E1FFFF" strokeWidth="4" strokeLinecap="round" opacity="0.55" />
              </G>
            )}
          </G>

          <Ellipse cx="104" cy="80" rx="34" ry="15" fill="url(#gcShine)" />

          {playful && seasonFx && (
            <AnimatedG
              fill={`url(#${washId(seasonFx)})`}
              opacity={0}
              animatedProps={frostOpacity}
              transform={`translate(${CX} 124) scale(1.06) translate(${-CX} -124)`}
            >
              {silhouette}
            </AnimatedG>
          )}

          {seasonFx === "winter" && (
            <AnimatedG clipPath={`url(#${iceClip})`} opacity={0} animatedProps={frostOpacity}>
              <Rect x="28" y="36" width="196" height="184" fill="#DFF8FF" opacity="0.5" />
              <Path d="M120 40 L203 92 L174 162 L70 170 L35 98 Z" fill="#BCEBFF" opacity="0.34" />
              <Path d="M35 98 L120 40 L120 170 Z" fill="#FFFFFF" opacity="0.2" />
              <Path d="M203 92 L174 162 L120 170 Z" fill="#57C4F5" opacity="0.22" />
              <G fill="none" stroke="#FFFFFF" strokeWidth="1.8" opacity="0.68">
                <Path d="M28 120 L96 74 L153 86 L208 128" />
                <Path d="M96 74 L106 184" />
                <Path d="M153 86 L168 184" />
                <Path d="M60 48 L28 120" />
                <Path d="M208 128 L196 48" />
                <Path d="M106 184 L153 86" />
              </G>
              <Path
                d="M48 112 L96 74 L153 86 L196 128 L158 178 L82 174 Z"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="2.2"
                opacity="0.58"
              />
            </AnimatedG>
          )}

          {seasonFx === "spring" && (
            <AnimatedG opacity={0} animatedProps={frostOpacity}>
              <Ellipse cx="84" cy="139" rx="16" ry="7.5" fill="#FF8FBF" opacity="0.5" />
              <Ellipse cx="156" cy="139" rx="16" ry="7.5" fill="#FF8FBF" opacity="0.5" />
            </AnimatedG>
          )}

          {[EYES.left, EYES.right].map((x, i) => (
            <AnimatedRect
              key={x}
              x={x}
              y={EYES.y}
              width={EYES.w}
              height={EYES.h}
              rx={EYES.w / 2}
              fill="url(#gcEye)"
              animatedProps={i === 0 ? eyePropsL : eyePropsR}
            />
          ))}

          {/* The right eye's `<` shape, for the wind wink and the big pop. */}
          {(wind || playful) && motion && (
            <AnimatedPath
              d="M145 108 L131 121.5 L145 135"
              fill="none"
              stroke="url(#gcEye)"
              strokeWidth={4.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={`${CHEVRON_LEN} ${CHEVRON_LEN}`}
              animatedProps={chevronProps}
            />
          )}
        </Svg>
        {playful && seasonFx ? (
          <SeasonDress season={seasonFx} progress={snow} size={size} uid={uid} />
        ) : null}
      </Animated.View>
      {SHOW_SEASON_SCENE && playful && seasonFx ? (
        <SeasonFlecks season={seasonFx} progress={snow} size={size} />
      ) : null}
    </View>
  );
});

function ConfettiBurst({ progress, size }: { progress: SharedValue<number>; size: number }) {
  const box = size * 3.2;
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        width: box,
        height: box,
        left: (size - box) / 2,
        top: (size - box) / 2,
      }}
    >
      {CONFETTI.map((piece, i) => (
        <ConfettiBit key={i} piece={piece} progress={progress} size={size} />
      ))}
    </View>
  );
}

function ConfettiBit({
  piece,
  progress,
  size,
}: {
  piece: ConfettiPiece;
  progress: SharedValue<number>;
  size: number;
}) {
  const style = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, (progress.value - piece.lag) / (1 - piece.lag)));
    const rad = (piece.angle * Math.PI) / 180;
    const dist = size * (0.34 + piece.dist * t);
    const fade = t < 0.12 ? t / 0.12 : Math.max(0, 1 - (t - 0.42) / 0.58);
    return {
      opacity: fade,
      transform: [
        { translateX: Math.cos(rad) * dist },
        { translateY: Math.sin(rad) * dist + size * piece.fall * t * t },
        { rotate: `${t * piece.spin}deg` },
        { scale: 0.4 + Math.sin(t * Math.PI) * 0.7 },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: "50%",
          top: "50%",
          width: piece.w,
          height: piece.h,
          marginLeft: -piece.w / 2,
          marginTop: -piece.h / 2,
          borderRadius: piece.round,
          backgroundColor: piece.color,
          opacity: 0,
        },
        style,
      ]}
    />
  );
}

/** Warm glow, sunburst or wind ribbons behind the cloud, sharing the seasonal clock. */
function SeasonBackdrop({
  season,
  progress,
  size,
  isLight,
  uid,
}: {
  season: Season;
  progress: SharedValue<number>;
  size: number;
  isLight: boolean;
  uid: string;
}) {
  const box = size * SCENE;
  const auraId = `gcAura${uid}`;
  const rayId = `gcRay${uid}`;
  const tone = AURA[season];
  const glow = useAnimatedStyle(() => {
    const t = progress.value;
    const appear = Math.min(1, t / 0.12);
    const fade = t < 0.74 ? 1 : Math.max(0, 1 - (t - 0.74) / 0.26);
    const breathe = 0.94 + 0.06 * Math.sin(t * Math.PI * 2.2);
    return { opacity: appear * fade, transform: [{ scale: breathe }] };
  });
  const rays = useAnimatedStyle(() => {
    const t = progress.value;
    const appear = Math.min(1, t / 0.16);
    const fade = t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.3);
    return {
      opacity: appear * fade,
      transform: [{ rotate: `${-24 + t * 38}deg` }, { scale: 0.9 + t * 0.08 }],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.scene,
        { width: box, height: box, left: (size - box) / 2, top: (size - box) / 2, zIndex: 0 },
        glow,
      ]}
    >
      <Svg width={box} height={box} viewBox="0 0 672 672">
        <Defs>
          <RadialGradient id={auraId} cx={SCENE_MID} cy={SCENE_MID} r="258" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={tone.core} stopOpacity={isLight ? 0.56 : 0.48} />
            <Stop offset="0.26" stopColor={tone.mid} stopOpacity={isLight ? 0.34 : 0.3} />
            <Stop offset="0.62" stopColor={tone.edge} stopOpacity="0.14" />
            <Stop offset="1" stopColor={tone.edge} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx={SCENE_MID} cy={SCENE_MID} r="258" fill={`url(#${auraId})`} />
        {season !== "summer" &&
          season !== "winter" &&
          RIBBONS[season].map((ribbon, i) => (
            <Path
              key={i}
              d={ribbon.d}
              fill="none"
              stroke={ribbon.color}
              strokeWidth={ribbon.width}
              strokeLinecap="round"
              opacity={ribbon.alpha}
            />
          ))}
      </Svg>
      {season === "summer" && (
        <Animated.View style={[StyleSheet.absoluteFill, rays]}>
          <Svg width={box} height={box} viewBox="0 0 672 672">
            <Defs>
              <RadialGradient id={rayId} cx={SCENE_MID} cy={SCENE_MID} r="252" gradientUnits="userSpaceOnUse">
                <Stop offset="0.18" stopColor={tone.mid} stopOpacity="0.5" />
                <Stop offset="0.55" stopColor={tone.core} stopOpacity="0.26" />
                <Stop offset="1" stopColor={tone.core} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            {SUN_RAYS.map((ray) => (
              <Path
                key={ray.angle}
                d={`M ${SCENE_MID - ray.width / 2} ${SCENE_MID} L ${SCENE_MID} ${SCENE_MID - ray.length} L ${SCENE_MID + ray.width / 2} ${SCENE_MID} Z`}
                fill={`url(#${rayId})`}
                transform={`rotate(${ray.angle} ${SCENE_MID} ${SCENE_MID})`}
              />
            ))}
          </Svg>
        </Animated.View>
      )}
    </Animated.View>
  );
}

/** Petals, leaves, flakes and sparks orbiting the cloud, drawn over it. */
function SeasonFlecks({
  season,
  progress,
  size,
}: {
  season: Season;
  progress: SharedValue<number>;
  size: number;
}) {
  const box = size * SCENE;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.scene,
        { width: box, height: box, left: (size - box) / 2, top: (size - box) / 2, zIndex: 2 },
      ]}
    >
      {FLECKS[season].map((fleck, i) => (
        <SeasonFleck key={i} fleck={fleck} progress={progress} size={size} box={box} />
      ))}
      {season === "summer" ? <HeatShimmer progress={progress} box={box} /> : null}
    </View>
  );
}

function SeasonFleck({
  fleck,
  progress,
  size,
  box,
}: {
  fleck: Fleck;
  progress: SharedValue<number>;
  size: number;
  box: number;
}) {
  const unit = size / CLOUD_UNITS;
  const w = fleck.w * unit;
  const h = fleck.h * unit;
  const style = useAnimatedStyle(() => {
    const t = progress.value;
    const p = Math.min(1, Math.max(0, (t - fleck.delay) / (1 - fleck.delay)));
    const appear = Math.min(1, p / 0.14);
    const fade = p < 0.82 ? 1 : Math.max(0, 1 - (p - 0.82) / 0.18);
    const ease = 1 - Math.pow(1 - p, 2.6);
    const rad = (fleck.orbit * Math.PI * ease) / 180;
    const orbitX = fleck.x * Math.cos(rad) - fleck.y * Math.sin(rad);
    const orbitY = fleck.x * Math.sin(rad) + fleck.y * Math.cos(rad);
    const sway = Math.sin(p * Math.PI * 2.2 + fleck.phase) * fleck.sway * Math.sin(p * Math.PI);
    return {
      opacity: appear * fade * fleck.alpha,
      transform: [
        { translateX: (orbitX + fleck.dx * ease + sway) * unit },
        { translateY: (orbitY + fleck.dy * ease) * unit },
        { rotate: `${fleck.turn + fleck.spin * ease}deg` },
        { scale: 0.4 + 0.6 * appear },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.fleck, { width: w, height: h, left: box / 2 - w / 2, top: box / 2 - h / 2 }, style]}
    >
      <SeasonGlyph glyph={fleck.glyph} color={fleck.color} w={w} h={h} />
    </Animated.View>
  );
}

function HeatShimmer({ progress, box }: { progress: SharedValue<number>; box: number }) {
  const style = useAnimatedStyle(() => {
    const t = progress.value;
    const appear = Math.min(1, t / 0.18);
    const fade = t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28);
    return {
      opacity: appear * fade * 0.75,
      transform: [{ translateY: Math.sin(t * Math.PI * 2.4) * 4 }],
    };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Svg width={box} height={box} viewBox="0 0 672 672">
        <G fill="none" stroke="#FFC45C" strokeLinecap="round" opacity="0.55">
          <Path d="M 106 438 C 122 420 136 456 152 438 C 166 422 178 452 192 440" strokeWidth="4" />
          <Path d="M 468 426 C 484 408 498 444 514 426 C 528 410 540 440 554 428" strokeWidth="3.4" />
          <Path d="M 428 462 C 440 448 452 476 466 462" strokeWidth="2.6" />
        </G>
      </Svg>
    </Animated.View>
  );
}

function SeasonGlyph({
  glyph,
  color,
  w,
  h,
}: {
  glyph: Fleck["glyph"];
  color: string;
  w: number;
  h: number;
}) {
  if (glyph === "petal") {
    return (
      <Svg width={w} height={h} viewBox="0 0 24 32">
        <Path d="M12 1 C20 9 20 20 12 31 C4 20 4 9 12 1 Z" fill={color} />
        <Path
          d="M12 7 C14 13 14 20 12 26"
          stroke="#FFFFFF"
          strokeOpacity="0.5"
          strokeWidth="1.3"
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
    );
  }
  if (glyph === "blossom") {
    return (
      <Svg width={w} height={h} viewBox="0 0 32 32">
        {[0, 1, 2, 3, 4].map((i) => (
          <Ellipse
            key={i}
            cx="16"
            cy="9.6"
            rx="5.6"
            ry="7.4"
            fill={color}
            transform={`rotate(${i * 72} 16 16)`}
          />
        ))}
        <Circle cx="16" cy="16" r="4" fill="#FFE7A3" />
        <Circle cx="16" cy="16" r="1.7" fill="#F2B54B" />
      </Svg>
    );
  }
  if (glyph === "leaf") {
    return (
      <Svg width={w} height={h} viewBox="0 0 24 24">
        <Path
          d="M12 2.2 C13.2 5.2 13.8 7.4 14 9.1 C16.3 8.1 18.8 7 21.4 6.2 C20.4 8.9 19.2 11.1 17.9 12.8 C19.8 13.3 21.8 14 23.2 14.8 C20.8 16.3 18.4 17.5 16.2 18.3 C16.9 20 17.3 21.5 17.4 23 C15.5 21.8 13.7 20.7 12 19.7 C10.3 20.7 8.5 21.8 6.6 23 C6.7 21.5 7.1 20 7.8 18.3 C5.6 17.5 3.2 16.3 0.8 14.8 C2.2 14 4.2 13.3 6.1 12.8 C4.8 11.1 3.6 8.9 2.6 6.2 C5.2 7 7.7 8.1 10 9.1 C10.2 7.4 10.8 5.2 12 2.2 Z"
          fill={color}
          stroke="#7A3712"
          strokeOpacity="0.5"
          strokeWidth="0.8"
        />
        <G stroke="#FFF1D6" strokeOpacity="0.6" strokeWidth="1.1" strokeLinecap="round" fill="none">
          <Path d="M12 19.7 L12 23.7 M12 9 L12 18" />
          <Path d="M12 12.8 L8.6 16 M12 12.8 L15.4 16" />
        </G>
      </Svg>
    );
  }
  if (glyph === "snow") {
    return (
      <Svg width={w} height={h} viewBox="0 0 24 24">
        <G stroke={color} strokeWidth="1.8" strokeLinecap="round" fill="none">
          {[0, 60, 120].map((angle) => (
            <G key={angle} transform={`rotate(${angle} 12 12)`}>
              <Path d="M12 2 V22" />
              <Path d="M9 5 L12 7.4 L15 5" />
              <Path d="M9 19 L12 16.6 L15 19" />
            </G>
          ))}
        </G>
        <Circle cx="12" cy="12" r="1.8" fill={color} />
      </Svg>
    );
  }
  if (glyph === "spark") {
    return (
      <Svg width={w} height={h} viewBox="0 0 24 24">
        <Path
          d="M12 0 C13.4 7.2 16.8 10.6 24 12 C16.8 13.4 13.4 16.8 12 24 C10.6 16.8 7.2 13.4 0 12 C7.2 10.6 10.6 7.2 12 0 Z"
          fill={color}
        />
        <Circle cx="12" cy="12" r="2.4" fill="#FFFFFF" fillOpacity="0.8" />
      </Svg>
    );
  }
  if (glyph === "drop") {
    return (
      <Svg width={w} height={h} viewBox="0 0 20 28">
        <Path
          d="M10 1 C15 9 19 14 19 19 C19 24 15 27 10 27 C5 27 1 24 1 19 C1 14 5 9 10 1 Z"
          fill={color}
          stroke="#FFFFFF"
          strokeOpacity="0.6"
          strokeWidth="1.2"
        />
        <Ellipse cx="7" cy="19" rx="2" ry="3.4" fill="#FFFFFF" fillOpacity="0.7" />
      </Svg>
    );
  }
  if (glyph === "shard") {
    return (
      <Svg width={w} height={h} viewBox="0 0 24 24">
        <Path d="M12 0 L21 10 L12 24 L3 10 Z" fill={color} />
        <Path d="M12 3 L16.6 10 L12 20 L7.4 10 Z" fill="#FFFFFF" fillOpacity="0.5" />
      </Svg>
    );
  }
  return (
    <Svg width={w} height={h} viewBox="0 0 16 16">
      <Circle cx="8" cy="8" r="7" fill={color} />
      <Circle cx="6" cy="6" r="3" fill="#FFFFFF" fillOpacity="0.65" />
    </Svg>
  );
}

/** Flower crown, sunglasses, an acorn or hanging icicles, popped in over the cloud. */
function SeasonDress({
  season,
  progress,
  size,
  uid,
}: {
  season: Season;
  progress: SharedValue<number>;
  size: number;
  uid: string;
}) {
  const box = size * SCENE;
  const lensId = `gcLens${uid}`;
  const dripId = `gcDrip${uid}`;
  const style = useAnimatedStyle(() => {
    const t = progress.value;
    const appear = Math.min(1, t / 0.18);
    const fade = t < 0.8 ? 1 : Math.max(0, 1 - (t - 0.8) / 0.2);
    const pop = 1 - Math.pow(1 - appear, 3);
    const settle = Math.sin(Math.min(1, t / 0.5) * Math.PI) * 0.045;
    return {
      opacity: appear * fade,
      transform: [{ translateY: (1 - pop) * -10 }, { scale: 0.55 + 0.45 * pop + settle }],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.scene,
        { width: box, height: box, left: (size - box) / 2, top: (size - box) / 2, zIndex: 3 },
        style,
      ]}
    >
      <Svg width={box} height={box} viewBox="-336 -336 672 672">
        {season === "summer" && (
          <Defs>
            <LinearGradient id={lensId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#414B58" />
              <Stop offset="0.55" stopColor="#1A1F27" />
              <Stop offset="1" stopColor="#0E1218" />
            </LinearGradient>
          </Defs>
        )}
        {season === "winter" && (
          <Defs>
            <LinearGradient id={dripId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#F4FDFF" stopOpacity="0.95" />
              <Stop offset="0.55" stopColor="#C8F2FF" stopOpacity="0.9" />
              <Stop offset="1" stopColor="#8ED9F7" stopOpacity="0.75" />
            </LinearGradient>
          </Defs>
        )}
        {season === "spring" && <SpringDress />}
        {season === "summer" && <SummerDress lensId={lensId} />}
        {season === "autumn" && <AutumnDress />}
        {season === "winter" && <WinterDress dripId={dripId} />}
      </Svg>
    </Animated.View>
  );
}

function Flower({
  cx,
  cy,
  r,
  tilt,
  petal,
}: {
  cx: number;
  cy: number;
  r: number;
  tilt: number;
  petal: string;
}) {
  return (
    <G transform={`translate(${cx} ${cy}) rotate(${tilt})`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Ellipse
          key={i}
          cx="0"
          cy={-r * 0.56}
          rx={r * 0.34}
          ry={r * 0.5}
          fill={petal}
          transform={`rotate(${i * 72})`}
        />
      ))}
      <Circle r={r * 0.24} fill="#FFE08A" />
      <Circle r={r * 0.1} fill="#F0B34E" />
    </G>
  );
}

function SpringDress() {
  return (
    <G>
      <Path d="M8 -64 C5 -80 9 -92 17 -104" stroke="#5CBF7A" strokeWidth="4" fill="none" strokeLinecap="round" />
      <Path d="M9 -84 C-4 -91 -11 -101 -9 -111 C4 -107 13 -98 9 -84 Z" fill="#6FD28C" />
      <Path d="M14 -93 C26 -100 37 -96 41 -89 C34 -81 22 -82 14 -93 Z" fill="#8BE6A4" />
      <Path d="M-56 -36 C-68 -48 -67 -62 -58 -70 C-49 -62 -46 -48 -56 -36 Z" fill="#79D693" />
      <Path d="M48 -44 C56 -62 70 -68 82 -66 C77 -50 63 -42 48 -44 Z" fill="#93E7AC" />
      <Flower cx={-46} cy={-54} r={24} tilt={-12} petal="#FF9FC6" />
      <Flower cx={34} cy={-62} r={19} tilt={18} petal="#FFB3D4" />
      <Flower cx={-2} cy={-76} r={12} tilt={-6} petal="#FFC7DE" />
    </G>
  );
}

function SummerDress({ lensId }: { lensId: string }) {
  return (
    <G>
      <Path d="M-31.5 -2.5 L-42 1" stroke="#161A20" strokeWidth="4.5" strokeLinecap="round" />
      <Path d="M32 -2.5 L42.5 1" stroke="#161A20" strokeWidth="4.5" strokeLinecap="round" />
      <Rect
        x="-31.5"
        y="-10.5"
        width="29.5"
        height="22.5"
        rx="10"
        fill={`url(#${lensId})`}
        stroke="#2D3440"
        strokeWidth="1.6"
      />
      <Rect
        x="2.5"
        y="-10.5"
        width="29.5"
        height="22.5"
        rx="10"
        fill={`url(#${lensId})`}
        stroke="#2D3440"
        strokeWidth="1.6"
      />
      <Path
        d="M-2.5 -4.5 C-1.5 -8.2 1.5 -8.2 3 -4.5"
        stroke="#252C36"
        strokeWidth="2.8"
        fill="none"
        strokeLinecap="round"
      />
      <Path d="M-25 -6.5 L-15 3.5" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" opacity="0.6" />
      <Path d="M9 -6.5 L19 3.5" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" opacity="0.46" />
      <Path d="M-27 -8 L-20 -8" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" opacity="0.35" />
      <Path d="M7 -8 L14 -8" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity="0.28" />
      <G transform="translate(54 -22)">
        <Path
          d="M0 -15 C6 -6 10 -1 10 5 C10 12 5 16 0 16 C-5 16 -10 12 -10 5 C-10 -1 -6 -6 0 -15 Z"
          fill="#A8E4FF"
          stroke="#E6FAFF"
          strokeWidth="1.4"
        />
        <Ellipse cx="-3" cy="5" rx="2.4" ry="4.2" fill="#FFFFFF" opacity="0.7" />
      </G>
    </G>
  );
}

function AutumnDress() {
  return (
    <G>
      <G transform="translate(36 -84) rotate(8) scale(1.1)">
        <Path
          d="M-12 0 C-12 -10 12 -10 12 0 C12 12 5 22 0 26 C-5 22 -12 12 -12 0 Z"
          fill="#DA8F4B"
          stroke="#8A4E22"
          strokeWidth="1.4"
        />
        <Ellipse cx="-4" cy="9" rx="4" ry="7" fill="#F2BC82" opacity="0.85" />
        <Path d="M-14 -1 C-14 -12 14 -12 14 -1 L14 3 C14 8 -14 8 -14 3 Z" fill="#6B3A18" />
        <Path
          d="M-10 0 C-6 3 6 3 10 0 M-9 4 C-4 7 4 7 9 4"
          stroke="#3F210C"
          strokeWidth="1.6"
          opacity="0.7"
          fill="none"
        />
        <Path d="M0 -8 C1 -13 4 -15 7 -17" stroke="#3F210C" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      </G>
      <G transform="translate(-54 -62) rotate(-18) scale(1.7)">
        <G transform="translate(-12 -12)">
          <Path
            d="M12 2.2 C13.2 5.2 13.8 7.4 14 9.1 C16.3 8.1 18.8 7 21.4 6.2 C20.4 8.9 19.2 11.1 17.9 12.8 C19.8 13.3 21.8 14 23.2 14.8 C20.8 16.3 18.4 17.5 16.2 18.3 C16.9 20 17.3 21.5 17.4 23 C15.5 21.8 13.7 20.7 12 19.7 C10.3 20.7 8.5 21.8 6.6 23 C6.7 21.5 7.1 20 7.8 18.3 C5.6 17.5 3.2 16.3 0.8 14.8 C2.2 14 4.2 13.3 6.1 12.8 C4.8 11.1 3.6 8.9 2.6 6.2 C5.2 7 7.7 8.1 10 9.1 C10.2 7.4 10.8 5.2 12 2.2 Z"
            fill="#E65100"
            stroke="#7A3712"
            strokeOpacity="0.5"
            strokeWidth="0.8"
          />
          <G stroke="#FFF1D6" strokeWidth="1" strokeLinecap="round" fill="none" opacity="0.55">
            <Path d="M12 19.7 L12 23.7 M12 9 L12 18" />
            <Path d="M12 12.8 L8.6 16 M12 12.8 L15.4 16" />
          </G>
        </G>
      </G>
    </G>
  );
}

const ICICLES = [
  { x: -64, y: 56, len: 30, w: 8 },
  { x: -38, y: 63, len: 40, w: 9 },
  { x: -6, y: 65, len: 24, w: 7 },
  { x: 26, y: 61, len: 36, w: 8 },
  { x: 54, y: 56, len: 26, w: 7 },
  { x: -90, y: 44, len: 17, w: 5.5 },
  { x: 82, y: 46, len: 20, w: 5.5 },
  { x: 106, y: 36, len: 13, w: 4 },
];

function WinterDress({ dripId }: { dripId: string }) {
  return (
    <G>
      {ICICLES.map((ice) => (
        <G key={`${ice.x}-${ice.y}`}>
          <Path
            d={`M ${ice.x - ice.w} ${ice.y} C ${ice.x - ice.w * 0.2} ${ice.y + ice.len * 0.5} ${ice.x - ice.w * 0.1} ${ice.y + ice.len * 0.85} ${ice.x} ${ice.y + ice.len} C ${ice.x + ice.w * 0.1} ${ice.y + ice.len * 0.85} ${ice.x + ice.w * 0.4} ${ice.y + ice.len * 0.5} ${ice.x + ice.w} ${ice.y} Z`}
            fill={`url(#${dripId})`}
            stroke="#A8E4FF"
            strokeWidth="1"
          />
          <Path
            d={`M ${ice.x - ice.w * 0.35} ${ice.y + 3} L ${ice.x - ice.w * 0.15} ${ice.y + ice.len * 0.6}`}
            stroke="#FFFFFF"
            strokeWidth="1.3"
            strokeLinecap="round"
            opacity="0.75"
          />
          <Circle cx={ice.x} cy={ice.y + ice.len} r={ice.w * 0.22} fill="#FFFFFF" opacity="0.9" />
        </G>
      ))}
    </G>
  );
}

const styles = StyleSheet.create({
  scene: { position: "absolute" },
  fleck: { position: "absolute" },
});
