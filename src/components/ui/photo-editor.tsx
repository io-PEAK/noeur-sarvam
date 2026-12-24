import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image as RNImage,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Brush, Crop, RotateCw, Undo2 } from "lucide-react-native";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Path } from "react-native-svg";
import { haptics } from "@/lib/haptics";
import { useBackClose } from "@/components/ui/overlay-host";
import { useReduceMotion } from "@/components/ui/ai-status";

/**
 * Editor for composer photos: a crop rectangle over a fitted image, or markup from a small colour
 * palette. Done bakes both into one JPEG. Gestures work in screen space; source pixels are
 * computed only on save, so the preview and the file agree.
 */

export interface EditedPhoto {
  uri: string;
  width: number;
  height: number;
}

interface Props {
  uri: string;
  onCancel: () => void;
  onDone: (photo: EditedPhoto) => void;
  /** Header title; defaults to the generic editor title. */
  title?: string;
  /** Header confirm action; "Done" for chat edits, "Save" from the profile dialog. */
  confirmLabel?: string;
  /** Starting crop ratio, where 0 is free. */
  initialRatio?: number;
  /** Fixed-ratio mode: hides the crop/draw switch and ratio presets (profile photo). */
  lockRatio?: boolean;
}

type Mode = "crop" | "draw";
type Point = { x: number; y: number };
type Stroke = { color: string; width: number; points: Point[] };
type Frame = { x: number; y: number; w: number; h: number };

/** Space around the fitted image so its edges and corner handles stay reachable, and far enough
 *  from the screen edge that a corner drag isn't taken by Android's back gesture. */
const STAGE_PAD = 32;
/** Room at the top of the stage for the Crop/Draw switch to sit just above the photo. */
const MODE_H = 36;
const MODE_GAP = 36;
const MODE_TOP = 8;
const TOOLS_H = 43;
/** Below the photo: the same gap as the switch above, the tool row, and room for the home bar. */
const ROW_BOTTOM = 34;
const STAGE_BOTTOM = MODE_GAP + TOOLS_H + ROW_BOTTOM;
const STAGE_TOP = MODE_TOP + MODE_H + MODE_GAP;
/** The crop layer is clipped to the photo, with this much room so corner handles aren't shaved. */
const CHROME_BLEED = 3;
/** Smallest crop the hands can comfortably produce, in screen pixels. */
const MIN_CROP = 64;
/** How near a corner a touch has to land to grab that corner instead of moving the box. */
const HANDLE_HIT = 40;
/** Longest side of the saved photo; big enough for a full-screen look, small enough to stay quick. */
const SAVE_MAX_SIDE = 1600;
/** Freehand line thickness, in points. */
const STROKE_WIDTH = 4;

const RATIOS: { value: number; label: string }[] = [
  { value: 0, label: "Free" },
  { value: 1, label: "1:1" },
  { value: 4 / 5, label: "4:5" },
  { value: 16 / 9, label: "16:9" },
];

/** The six markers from the draw reference; the dark one gets a faint edge below. */
const DRAW_COLORS = [
  { value: "#FFFFFF", name: "White" },
  { value: "#111111", name: "Black" },
  { value: "#FF3B30", name: "Red" },
  { value: "#FFCC00", name: "Yellow" },
  { value: "#34C759", name: "Green" },
  { value: "#0A84FF", name: "Blue" },
];

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Centres the largest rectangle of `ratio` inside `frame`; ratio 0 means the whole frame. */
function fitCrop(frame: Frame, ratio: number): Frame {
  if (!ratio) return frame;
  const w = Math.min(frame.w, frame.h * ratio);
  const h = w / ratio;
  return { x: frame.x + (frame.w - w) / 2, y: frame.y + (frame.h - h) / 2, w, h };
}

function clamp(value: number, low: number, high: number) {
  "worklet";
  const lo = Math.min(low, high);
  const hi = Math.max(low, high);
  return Math.min(Math.max(value, lo), hi);
}

/** The crop to draw; the whole photo until the placement worklet has written a usable rectangle. */
function cropFor(frame: Frame | null, x: number, y: number, w: number, h: number): Frame {
  "worklet";
  if (!frame) return { x: 0, y: 0, w: 0, h: 0 };
  if (x <= 0 || y <= 0 || w <= 0 || h <= 0) return frame;
  return { x, y, w, h };
}

/** Shared-value writes live in module scope: the compiler lint (`react-hooks/immutability`)
 *  forbids mutating hook-owned values inline. Pass `duration` to ease to the rectangle. */
function placeCrop(
  x: SharedValue<number>,
  y: SharedValue<number>,
  w: SharedValue<number>,
  h: SharedValue<number>,
  rect: Frame,
  duration = 0,
) {
  "worklet";
  if (duration > 0) {
    const config = { duration };
    x.value = withTiming(rect.x, config);
    y.value = withTiming(rect.y, config);
    w.value = withTiming(rect.w, config);
    h.value = withTiming(rect.h, config);
    return;
  }
  x.value = rect.x;
  y.value = rect.y;
  w.value = rect.w;
  h.value = rect.h;
}

function startStroke(
  path: SharedValue<string>,
  points: SharedValue<number[]>,
  x: number,
  y: number,
) {
  "worklet";
  points.value = [x, y];
  path.value = `M ${x} ${y}`;
}

function extendStroke(
  path: SharedValue<string>,
  points: SharedValue<number[]>,
  x: number,
  y: number,
) {
  "worklet";
  points.value = [...points.value, x, y];
  path.value = `${path.value} L ${x} ${y}`;
}

function clearStroke(path: SharedValue<string>, points: SharedValue<number[]>) {
  "worklet";
  path.value = "";
  points.value = [];
}

/** `M x y L x y ...` for one committed stroke, in the frame's current screen units. */
function outline(points: Point[], width: number, height: number): string {
  return points
    .map((point, i) => `${i === 0 ? "M" : "L"} ${point.x * width} ${point.y * height}`)
    .join(" ");
}

/** Reads the pixel size of a file, falling back to Expo's loader for sources RN can't size. */
async function sizeOf(uri: string): Promise<{ w: number; h: number }> {
  try {
    return await new Promise((resolve, reject) => {
      RNImage.getSize(
        uri,
        (w, h) => (w > 0 && h > 0 ? resolve({ w, h }) : reject(new Error("empty"))),
        reject,
      );
    });
  } catch {
    const image = await Image.loadAsync(uri);
    const w = Math.round(image.width * image.scale);
    const h = Math.round(image.height * image.scale);
    if (!(w > 0 && h > 0)) throw new Error("empty");
    return { w, h };
  }
}

type CropChromeProps = {
  frame: Frame;
  x: SharedValue<number>;
  y: SharedValue<number>;
  w: SharedValue<number>;
  h: SharedValue<number>;
};

/** The crop overlay. Mounts only after the photo frame exists, so Reanimated's cached first
 *  style is the full photo, never a 0×0 box that shows a lone top-left corner. */
function CropChrome({ frame, x, y, w, h }: CropChromeProps) {
  // The layer's coordinate space starts at the photo (minus the handle bleed), so the dim and
  // the crop box are relative to it rather than to the stage. Each style falls back to the full
  // photo until the crop values have landed.
  const dimTop = useAnimatedStyle(() => {
    const r = cropFor(frame, x.value, y.value, w.value, h.value);
    return {
      left: CHROME_BLEED,
      top: CHROME_BLEED,
      width: frame.w,
      height: Math.max(0, r.y - frame.y),
    };
  });
  const dimBottom = useAnimatedStyle(() => {
    const r = cropFor(frame, x.value, y.value, w.value, h.value);
    return {
      left: CHROME_BLEED,
      top: r.y + r.h - frame.y + CHROME_BLEED,
      width: frame.w,
      height: Math.max(0, frame.y + frame.h - (r.y + r.h)),
    };
  });
  const dimLeft = useAnimatedStyle(() => {
    const r = cropFor(frame, x.value, y.value, w.value, h.value);
    return {
      left: CHROME_BLEED,
      top: r.y - frame.y + CHROME_BLEED,
      width: Math.max(0, r.x - frame.x),
      height: r.h,
    };
  });
  const dimRight = useAnimatedStyle(() => {
    const r = cropFor(frame, x.value, y.value, w.value, h.value);
    return {
      left: r.x + r.w - frame.x + CHROME_BLEED,
      top: r.y - frame.y + CHROME_BLEED,
      width: Math.max(0, frame.x + frame.w - (r.x + r.w)),
      height: r.h,
    };
  });
  const cropBox = useAnimatedStyle(() => {
    const r = cropFor(frame, x.value, y.value, w.value, h.value);
    return {
      left: r.x - frame.x + CHROME_BLEED,
      top: r.y - frame.y + CHROME_BLEED,
      width: r.w,
      height: r.h,
    };
  });

  return (
    <View
      pointerEvents="none"
      style={[
        styles.chromeClip,
        {
          left: frame.x - CHROME_BLEED,
          top: frame.y - CHROME_BLEED,
          width: frame.w + CHROME_BLEED * 2,
          height: frame.h + CHROME_BLEED * 2,
        },
      ]}
    >
      <Animated.View style={[styles.dim, dimTop]} />
      <Animated.View style={[styles.dim, dimBottom]} />
      <Animated.View style={[styles.dim, dimLeft]} />
      <Animated.View style={[styles.dim, dimRight]} />

      <Animated.View
        style={[
          styles.crop,
          {
            left: CHROME_BLEED,
            top: CHROME_BLEED,
            width: frame.w,
            height: frame.h,
          },
          cropBox,
        ]}
      >
        <View style={[styles.gridLine, styles.gridV1]} />
        <View style={[styles.gridLine, styles.gridV2]} />
        <View style={[styles.gridLine, styles.gridH1]} />
        <View style={[styles.gridLine, styles.gridH2]} />
        <View style={[styles.corner, styles.cornerTL]} />
        <View style={[styles.corner, styles.cornerTR]} />
        <View style={[styles.corner, styles.cornerBR]} />
        <View style={[styles.corner, styles.cornerBL]} />
      </Animated.View>
    </View>
  );
}

export function PhotoEditor({
  uri,
  onCancel,
  onDone,
  title = "Edit photo",
  confirmLabel = "Done",
  initialRatio = 0,
  lockRatio = false,
}: Props) {
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const [source, setSource] = useState<{ w: number; h: number } | null>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [turns, setTurns] = useState(0);
  const [ratio, setRatio] = useState(initialRatio);
  const [mode, setMode] = useState<Mode>("crop");
  const [color, setColor] = useState(DRAW_COLORS[2].value);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const savingRef = useRef(false);
  const ratioRef = useRef(initialRatio);
  const plateRef = useRef<View>(null);

  // The crop rectangle is shared, not React state: a drag must never wait on a render.
  const cropX = useSharedValue(0);
  const cropY = useSharedValue(0);
  const cropW = useSharedValue(0);
  const cropH = useSharedValue(0);
  const frameSV = useSharedValue<Frame>({ x: 0, y: 0, w: 0, h: 0 });
  const ratioSV = useSharedValue(initialRatio);
  const start = useSharedValue<Frame>({ x: 0, y: 0, w: 0, h: 0 });
  /** 0 none, 1 move, 2 top-left, 3 top-right, 4 bottom-left, 5 bottom-right. */
  const modeSV = useSharedValue(0);

  // Live ink: the path is built on the UI thread so the line follows the finger without a
  // React render per move. Committed strokes are ordinary state and scale with the frame.
  const livePath = useSharedValue("");
  const livePts = useSharedValue<number[]>([]);
  const liveProps = useAnimatedProps(() => ({ d: livePath.value }));

  const cancel = () => {
    if (!savingRef.current) onCancel();
  };
  useBackClose(cancel);

  useEffect(() => {
    let cancelled = false;
    sizeOf(uri)
      .then((size) => {
        if (!cancelled) setSource(size);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn’t open that photo.");
      });
    return () => {
      cancelled = true;
    };
  }, [uri]);

  // The picture is contained inside the stage; this rectangle is both the visible plate and the
  // coordinate space the crop lives in. Odd quarter-turns swap the axes.
  const frame = useMemo<Frame | null>(() => {
    if (!source || stage.w <= 0 || stage.h <= 0) return null;
    const rw = turns % 2 === 1 ? source.h : source.w;
    const rh = turns % 2 === 1 ? source.w : source.h;
    const availW = Math.max(1, stage.w - STAGE_PAD * 2);
    const availH = Math.max(1, stage.h - STAGE_TOP - STAGE_BOTTOM);
    const scale = Math.min(availW / rw, availH / rh);
    const w = rw * scale;
    const h = rh * scale;
    return { x: (stage.w - w) / 2, y: STAGE_TOP + (availH - h) / 2, w, h };
  }, [source, stage, turns]);

  // New frame (photo loaded, rotation, layout change): start from the full plate again. Render
  // styles fall back to the full frame until these values land, so no partial crop appears.
  useLayoutEffect(() => {
    if (!frame) return;
    frameSV.value = frame;
    placeCrop(cropX, cropY, cropW, cropH, fitCrop(frame, ratioRef.current));
  }, [frame, frameSV, cropX, cropY, cropW, cropH]);

  const chooseRatio = (value: number) => {
    if (!frame || savingRef.current) return;
    ratioRef.current = value;
    ratioSV.value = value;
    setRatio(value);
    haptics.light();
    placeCrop(cropX, cropY, cropW, cropH, fitCrop(frame, value), reduce ? 0 : 190);
  };

  const chooseMode = (next: Mode) => {
    if (savingRef.current || next === mode) return;
    haptics.light();
    setMode(next);
  };

  const rotate = () => {
    if (!source || savingRef.current) return;
    haptics.light();
    // Markup is attached to the picture, so a quarter-turn carries it along: in normalised
    // frame coordinates a clockwise turn is (u, v) -> (1 - v, u).
    if (strokes.length) {
      setStrokes((prev) =>
        prev.map((stroke) => ({
          ...stroke,
          points: stroke.points.map((point) => ({ x: 1 - point.y, y: point.x })),
        })),
      );
    }
    setTurns((t) => (t + 1) % 4);
  };

  const undo = () => {
    if (!strokes.length || savingRef.current) return;
    haptics.light();
    setStrokes((prev) => prev.slice(0, -1));
  };

  /** Committed strokes are stored against the image, not the screen, so rotation and a window
   *  resize keep the mark on the same piece of food. */
  const commitStroke = (flat: number[], ink: string, width: number, fw: number, fh: number) => {
    if (flat.length < 4 || fw <= 0 || fh <= 0) return;
    const points: Point[] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      points.push({
        x: Math.min(1, Math.max(0, flat[i] / fw)),
        y: Math.min(1, Math.max(0, flat[i + 1] / fh)),
      });
    }
    setStrokes((prev) => [...prev, { color: ink, width, points }]);
  };

  const apply = async () => {
    if (!source || !frame || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const ImageManipulator = await import("expo-image-manipulator");
      const rotatedW = turns % 2 === 1 ? source.h : source.w;
      const rotatedH = turns % 2 === 1 ? source.w : source.h;
      const crop = cropFor(frame, cropX.value, cropY.value, cropW.value, cropH.value);

      let plateUri = uri;
      let plateW = rotatedW;
      let plateH = rotatedH;

      // With ink on the photo there is no vector composite in ImageManipulator, so the plate
      // (rotated photo + SVG strokes) is captured exactly as shown and then cropped.
      if (strokes.length && plateRef.current) {
        const { captureRef } = await import("react-native-view-shot");
        const shot = await captureRef(plateRef.current, {
          format: "jpg",
          quality: 0.95,
          result: "tmpfile",
        });
        const size = await sizeOf(shot);
        plateUri = shot;
        plateW = size.w;
        plateH = size.h;
      }

      const sx = plateW / frame.w;
      const sy = plateH / frame.h;
      const originX = clamp(Math.round((crop.x - frame.x) * sx), 0, plateW - 1);
      const originY = clamp(Math.round((crop.y - frame.y) * sy), 0, plateH - 1);
      const width = clamp(Math.round(crop.w * sx), 1, plateW - originX);
      const height = clamp(Math.round(crop.h * sy), 1, plateH - originY);

      const ctx = ImageManipulator.ImageManipulator.manipulate(plateUri);
      // The capture already contains the quarter-turn; only the raw source needs rotating.
      if (!strokes.length && turns) ctx.rotate(turns * 90);
      ctx.crop({ originX, originY, width, height });
      if (Math.max(width, height) > SAVE_MAX_SIDE) {
        const shrink = SAVE_MAX_SIDE / Math.max(width, height);
        ctx.resize({
          width: Math.round(width * shrink),
          height: Math.round(height * shrink),
        });
      }
      const image = await ctx.renderAsync();
      const out = await image.saveAsync({
        format: ImageManipulator.SaveFormat.JPEG,
        compress: 0.9,
      });
      haptics.success();
      onDone({ uri: out.uri, width: out.width, height: out.height });
    } catch {
      setError("Couldn’t save that edit. Try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const pan = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => {
      const f = frameSV.value;
      const placed = cropX.value > 0 && cropY.value > 0 && cropW.value > 0 && cropH.value > 0;
      const x = placed ? cropX.value : f.x;
      const y = placed ? cropY.value : f.y;
      const w = placed ? cropW.value : f.w;
      const h = placed ? cropH.value : f.h;
      const corners = [
        { mode: 2, d: Math.hypot(e.x - x, e.y - y) },
        { mode: 3, d: Math.hypot(e.x - (x + w), e.y - y) },
        { mode: 4, d: Math.hypot(e.x - x, e.y - (y + h)) },
        { mode: 5, d: Math.hypot(e.x - (x + w), e.y - (y + h)) },
      ] as const;
      let nearest: { mode: number; d: number } = corners[0];
      for (const corner of corners) {
        if (corner.d < nearest.d) nearest = corner;
      }
      if (nearest.d <= HANDLE_HIT) {
        modeSV.value = nearest.mode;
      } else if (e.x >= x && e.x <= x + w && e.y >= y && e.y <= y + h) {
        modeSV.value = 1;
      } else {
        modeSV.value = 0;
      }
      start.value = { x, y, w, h };
    })
    .onUpdate((e) => {
      const m = modeSV.value;
      const s = start.value;
      const b = frameSV.value;
      if (!m || b.w <= 0) return;

      if (m === 1) {
        placeCrop(cropX, cropY, cropW, cropH, {
          x: clamp(s.x + e.translationX, b.x, b.x + b.w - s.w),
          y: clamp(s.y + e.translationY, b.y, b.y + b.h - s.h),
          w: s.w,
          h: s.h,
        });
        return;
      }

      const isLeft = m === 2 || m === 4;
      const isTop = m === 2 || m === 3;
      const right = s.x + s.w;
      const bottom = s.y + s.h;

      if (ratioSV.value <= 0) {
        const left = isLeft
          ? clamp(s.x + e.translationX, b.x, right - MIN_CROP)
          : s.x;
        const nextRight = isLeft
          ? right
          : clamp(right + e.translationX, s.x + MIN_CROP, b.x + b.w);
        const top = isTop
          ? clamp(s.y + e.translationY, b.y, bottom - MIN_CROP)
          : s.y;
        const nextBottom = isTop
          ? bottom
          : clamp(bottom + e.translationY, s.y + MIN_CROP, b.y + b.h);
        placeCrop(cropX, cropY, cropW, cropH, {
          x: left,
          y: top,
          w: nextRight - left,
          h: nextBottom - top,
        });
        return;
      }

      // Locked aspect: the opposite corner is the anchor. Pick whichever axis the finger moved
      // more relative to the ratio, then derive the other side from it.
      const r = ratioSV.value;
      const anchorX = isLeft ? right : s.x;
      const anchorY = isTop ? bottom : s.y;
      const cornerX = isLeft ? s.x : right;
      const cornerY = isTop ? s.y : bottom;
      const byX = Math.abs(cornerX + e.translationX - anchorX);
      const byY = Math.abs(cornerY + e.translationY - anchorY) * r;
      const wanted = Math.abs(e.translationX) >= Math.abs(e.translationY) * r ? byX : byY;
      const maxByX = isLeft ? anchorX - b.x : b.x + b.w - anchorX;
      const maxByY = (isTop ? anchorY - b.y : b.y + b.h - anchorY) * r;
      const maxW = Math.min(maxByX, maxByY);
      if (maxW <= 1) return;
      const w = clamp(wanted, Math.min(MIN_CROP, maxW), maxW);
      const h = w / r;
      placeCrop(cropX, cropY, cropW, cropH, {
        x: isLeft ? anchorX - w : anchorX,
        y: isTop ? anchorY - h : anchorY,
        w,
        h,
      });
    })
    .onFinalize(() => {
      modeSV.value = 0;
    });

  const draw = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => {
      const f = frameSV.value;
      if (e.x < f.x || e.x > f.x + f.w || e.y < f.y || e.y > f.y + f.h) {
        clearStroke(livePath, livePts);
        return;
      }
      startStroke(livePath, livePts, e.x - f.x, e.y - f.y);
    })
    .onUpdate((e) => {
      if (!livePts.value.length) return;
      const f = frameSV.value;
      extendStroke(
        livePath,
        livePts,
        clamp(e.x - f.x, 0, f.w),
        clamp(e.y - f.y, 0, f.h),
      );
    })
    .onEnd(() => {
      const f = frameSV.value;
      if (livePts.value.length >= 4) {
        runOnJS(commitStroke)(livePts.value, color, STROKE_WIDTH, f.w, f.h);
      }
      clearStroke(livePath, livePts);
    })
    .onFinalize(() => {
      clearStroke(livePath, livePts);
    });

  const onStageLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setStage((prev) => (prev.w === width && prev.h === height ? prev : { w: width, h: height }));
  };

  const ready = !!frame && !!source;
  // Odd quarter-turns draw the unrotated picture through a swapped, centred box, so the
  // rotated result fills the frame exactly like the saved file will.
  const innerW = frame ? (turns % 2 === 1 ? frame.h : frame.w) : 0;
  const innerH = frame ? (turns % 2 === 1 ? frame.w : frame.h) : 0;

  return (
    <Animated.View
      entering={reduce ? undefined : FadeIn.duration(150)}
      exiting={reduce ? undefined : FadeOut.duration(140)}
      style={[StyleSheet.absoluteFill, styles.root]}
      accessibilityViewIsModal
      role="dialog"
      aria-label="Edit photo"
    >
      <Animated.View
        entering={reduce ? undefined : FadeInDown.duration(180)}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <Text style={styles.title}>{title}</Text>
        <View style={styles.headerRow}>
          <View style={styles.headerSide}>
            <Pressable
              onPress={cancel}
              disabled={saving}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Cancel editing"
              style={({ pressed }) => [pressed && styles.pressed, saving && styles.dimmed]}
            >
              <Text style={styles.headerText}>Cancel</Text>
            </Pressable>
          </View>

          <View style={[styles.headerSide, styles.headerRight]}>
            {saving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Pressable
                onPress={apply}
                disabled={!ready}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Apply edit"
                style={({ pressed }) => [pressed && styles.pressed, !ready && styles.dimmed]}
              >
                <Text style={[styles.headerText, styles.done]}>{confirmLabel}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </Animated.View>

      <View style={styles.stageWrap}>
        <GestureDetector gesture={mode === "draw" ? draw : pan}>
          <View style={styles.stage} onLayout={onStageLayout}>
            {ready && frame ? (
              <>
                <View
                  ref={plateRef}
                  collapsable={false}
                  style={[
                    styles.plate,
                    { left: frame.x, top: frame.y, width: frame.w, height: frame.h },
                  ]}
                  pointerEvents="none"
                >
                  <View
                    style={{
                      position: "absolute",
                      left: (frame.w - innerW) / 2,
                      top: (frame.h - innerH) / 2,
                      width: innerW,
                      height: innerH,
                      transform: [{ rotate: `${turns * 90}deg` }],
                    }}
                  >
                    <Image
                      source={{ uri }}
                      style={styles.image}
                      contentFit="cover"
                      transition={0}
                      accessibilityLabel="Photo being edited"
                    />
                  </View>

                  <Svg width={frame.w} height={frame.h} style={StyleSheet.absoluteFill}>
                    {strokes.map((stroke, i) => (
                      <Path
                        key={`${i}-${stroke.points.length}`}
                        d={outline(stroke.points, frame.w, frame.h)}
                        stroke={stroke.color}
                        strokeWidth={stroke.width}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        fill="none"
                      />
                    ))}
                    <AnimatedPath
                      animatedProps={liveProps}
                      stroke={color}
                      strokeWidth={STROKE_WIDTH}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  </Svg>
                </View>

                {mode === "crop" ? (
                  <CropChrome frame={frame} x={cropX} y={cropY} w={cropW} h={cropH} />
                ) : null}
              </>
            ) : (
              <ActivityIndicator color="rgba(255,255,255,0.8)" />
            )}
          </View>
        </GestureDetector>

        {!lockRatio && ready && frame ? (
          <View
            pointerEvents="box-none"
            style={[styles.modeFloat, { top: frame.y - MODE_H - MODE_GAP }]}
          >
            <View style={styles.modes}>
              <Pressable
                onPress={() => chooseMode("crop")}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Crop"
                accessibilityState={{ selected: mode === "crop" }}
                style={({ pressed }) => [
                  styles.mode,
                  mode === "crop" && styles.modeOn,
                  pressed && styles.pressed,
                ]}
              >
                <Crop
                  size={14}
                  color={mode === "crop" ? "#111114" : "rgba(255,255,255,0.82)"}
                  strokeWidth={2.2}
                />
                <Text style={[styles.modeText, mode === "crop" && styles.modeTextOn]}>
                  Crop
                </Text>
              </Pressable>
              <Pressable
                onPress={() => chooseMode("draw")}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Draw"
                accessibilityState={{ selected: mode === "draw" }}
                style={({ pressed }) => [
                  styles.mode,
                  mode === "draw" && styles.modeOn,
                  pressed && styles.pressed,
                ]}
              >
                <Brush
                  size={14}
                  color={mode === "draw" ? "#111114" : "rgba(255,255,255,0.82)"}
                  strokeWidth={2.2}
                />
                <Text style={[styles.modeText, mode === "draw" && styles.modeTextOn]}>
                  Draw
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {ready && frame ? (
          <View
            pointerEvents="box-none"
            style={[
              styles.toolsFloat,
              // The avatar editor has no ratio row below the photo, so give the lone rotate
              // action more breathing room instead of leaving it hugging the crop frame.
              { top: frame.y + frame.h + (lockRatio ? MODE_GAP + 24 : MODE_GAP) },
            ]}
          >
            {mode === "crop" ? (
              <Animated.View
                key="crop-tools"
                entering={reduce ? undefined : FadeInUp.duration(140)}
                style={styles.tools}
              >
                {!lockRatio && <View style={styles.toolSpacer} />}
                {!lockRatio && (
                  <View style={styles.presets}>
                    {RATIOS.map((option) => {
                      const selected = ratio === option.value;
                      return (
                        <Pressable
                          key={option.label}
                          onPress={() => chooseRatio(option.value)}
                          disabled={!ready || saving}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          accessibilityLabel={`Crop ${option.label}`}
                          style={({ pressed }) => [
                            styles.preset,
                            selected && styles.presetOn,
                            pressed && styles.pressed,
                            (!ready || saving) && styles.dimmed,
                          ]}
                        >
                          <Text style={[styles.presetText, selected && styles.presetTextOn]}>
                            {option.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                <Pressable
                  onPress={rotate}
                  disabled={!ready || saving}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Rotate photo"
                  style={({ pressed }) => [
                    styles.roundTool,
                    !lockRatio && styles.toolAfter,
                    pressed && styles.pressed,
                    (!ready || saving) && styles.dimmed,
                  ]}
                >
                  <RotateCw size={19} color="#FFFFFF" strokeWidth={2.2} />
                </Pressable>
              </Animated.View>
            ) : (
              <Animated.View
                key="draw-tools"
                entering={reduce ? undefined : FadeInUp.duration(140)}
                style={styles.tools}
              >
                <View style={styles.palette}>
                  {DRAW_COLORS.map((ink) => {
                    const selected = color === ink.value;
                    return (
                      <Pressable
                        key={ink.value}
                        onPress={() => {
                          if (saving) return;
                          haptics.light();
                          setColor(ink.value);
                        }}
                        disabled={saving}
                        accessibilityRole="button"
                        accessibilityLabel={`Draw ${ink.name}`}
                        accessibilityState={{ selected }}
                        style={({ pressed }) => [
                          styles.swatchWrap,
                          selected && styles.swatchWrapOn,
                          pressed && styles.pressed,
                        ]}
                      >
                        <View
                          style={[
                            styles.swatch,
                            ink.value === "#111111" && styles.swatchDark,
                            { backgroundColor: ink.value },
                          ]}
                        />
                      </Pressable>
                    );
                  })}
                </View>
                <Pressable
                  onPress={undo}
                  disabled={!strokes.length || saving}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Undo last stroke"
                  style={({ pressed }) => [
                    styles.roundTool,
                    pressed && styles.pressed,
                    (!strokes.length || saving) && styles.dimmed,
                  ]}
                >
                  <Undo2 size={19} color="#FFFFFF" strokeWidth={2.2} />
                </Pressable>
              </Animated.View>
            )}
          </View>
        ) : null}
      </View>

      {error ? (
        <View
          pointerEvents="none"
          style={[styles.errorWrap, { paddingBottom: insets.bottom + 14 }]}
        >
          <Text style={styles.error}>{error}</Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: "#000000", zIndex: 30 },
  header: {
    paddingHorizontal: 18,
    paddingBottom: 8,
  },
  title: { color: "#FFFFFF", fontSize: 15.5, fontWeight: "600", textAlign: "center" },
  headerRow: {
    marginTop: 12,
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
  },
  headerSide: { flex: 1, alignItems: "flex-start" },
  headerRight: { alignItems: "flex-end" },
  headerText: { color: "rgba(255,255,255,0.92)", fontSize: 15.5, fontWeight: "500" },
  done: { fontWeight: "700" },
  modes: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    padding: 3,
    borderRadius: 999,
    backgroundColor: "rgba(28,28,32,0.72)",
  },
  mode: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  modeOn: { backgroundColor: "#FFFFFF" },
  modeText: { color: "rgba(255,255,255,0.82)", fontSize: 12.5, fontWeight: "600" },
  modeTextOn: { color: "#111114" },
  stageWrap: { flex: 1 },
  stage: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  /** Sits above the photo, outside the gesture target so tapping it never starts a crop/draw. */
  modeFloat: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 2,
  },
  plate: { position: "absolute", overflow: "hidden", backgroundColor: "#0B0B0D" },
  image: { width: "100%", height: "100%" },
  /** Clips the crop chrome to the photo, with a few points of room for the corner handles. */
  chromeClip: { position: "absolute", overflow: "hidden" },
  dim: { position: "absolute", backgroundColor: "rgba(0,0,0,0.56)" },
  crop: {
    position: "absolute",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.95)",
  },
  gridLine: { position: "absolute", backgroundColor: "rgba(255,255,255,0.34)" },
  gridV1: { left: "33.33%", top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  gridV2: { left: "66.66%", top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  gridH1: { top: "33.33%", left: 0, right: 0, height: StyleSheet.hairlineWidth },
  gridH2: { top: "66.66%", left: 0, right: 0, height: StyleSheet.hairlineWidth },
  corner: {
    position: "absolute",
    width: 20,
    height: 20,
    borderColor: "#FFFFFF",
    borderTopWidth: 3,
    borderLeftWidth: 3,
  },
  cornerTL: { left: -2, top: -2 },
  cornerTR: { right: -2, top: -2, transform: [{ rotate: "90deg" }] },
  cornerBR: { right: -2, bottom: -2, transform: [{ rotate: "180deg" }] },
  cornerBL: { left: -2, bottom: -2, transform: [{ rotate: "270deg" }] },
  /** Sits directly below the photo with the same gap the switch has above it. */
  toolsFloat: {
    position: "absolute",
    left: 0,
    right: 0,
    height: TOOLS_H,
    paddingHorizontal: 16,
    zIndex: 2,
  },
  tools: {
    minHeight: 43,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  presets: { flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 1 },
  preset: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  presetOn: { backgroundColor: "#FFFFFF", borderColor: "#FFFFFF" },
  presetText: { color: "rgba(255,255,255,0.88)", fontSize: 12.5, fontWeight: "600" },
  presetTextOn: { color: "#111114" },
  palette: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 7,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "rgba(28,28,32,0.86)",
  },
  swatchWrap: {
    width: 31,
    height: 31,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
  },
  swatchWrapOn: { borderColor: "#FFFFFF" },
  swatch: {
    width: 23,
    height: 23,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
  /** Black would otherwise disappear into the palette, making the row look uneven. */
  swatchDark: { borderWidth: 1.5, borderColor: "rgba(255,255,255,0.42)" },
  roundTool: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(28,28,32,0.72)",
  },
  /** Keeps the presets centred while the rotate button sits further to their right. */
  toolSpacer: { width: 52 },
  /** Extra breathing room before the rotate button. */
  toolAfter: { marginLeft: 14 },
  pressed: { opacity: 0.65 },
  dimmed: { opacity: 0.45 },
  /** Save errors float over the empty space at the bottom, so they never move the stage. */
  errorWrap: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 0,
    alignItems: "center",
    zIndex: 3,
  },
  error: {
    color: "#FF8A80",
    fontSize: 12.5,
    fontWeight: "600",
    textAlign: "center",
  },
});
