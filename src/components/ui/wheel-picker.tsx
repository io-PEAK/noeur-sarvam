import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { useAppTheme } from "@/theme/theme-context";
import { useReduceMotion } from "@/components/ui/ai-status";
import { haptics } from "@/lib/haptics";

/**
 * A straight reel of rows: numbers ride one column past a rounded band, fading and shrinking
 * with distance from the centre.
 *
 * `WheelReel` lays wheels in a row and draws one band behind them all; a value pair shares a
 * single highlight.
 *
 * Controlled: `value` is the row to rest on, and the parent's answer is the truth; a refused
 * pick glides home.
 */

/** Released flicks are capped at this many rows per millisecond before the decay sees them. */
const MAX_VELOCITY = 0.1;
/** The decay's rate: at 0.94 a capped flick coasts about 17 rows and is done inside a second. */
const DECAY = 0.94;
const WRAP_COPIES = 5;
const WRAP_CENTER_COPY = 2;
/** Drag resistance past the first and last rows, and how far past them the reel may bow. */
const RUBBER = 0.3;
const RUBBER_LIMIT = 0.9;
/** The detent snap is quick and settles without overshoot. */
const DETENT = { duration: 200, dampingRatio: 1 } as const;
/** Web only: rows per pixel of wheel delta, how long the wheel may idle before the snap, and
 *  the multiplier for line-scaled deltas. */
const WHEEL_SENS = 0.012;
const WHEEL_SETTLE = 110;
const LINE_DELTA = 16;
/** How fast a row fades and shrinks per row of distance from the centre, and the floor it holds. */
const FADE_PER_ROW = 0.36;
const SHRINK_PER_ROW = 0.08;
const FADE_FLOOR = 0.13;
/** Digits-only wheels dim the crisp window by this much per row of drift. */
const DIGIT_FADE_PER_ROW = 0.8;
/** Height of the ramps that melt the reel's ends into the sheet. */
const EDGE_FADE = 26;
/** How long a refused answer waits for a second answer render before the wheel rolls home. */
const ANSWER_WAIT_MS = 80;

/* ── Shared-value plumbing ────────────────────────────────────────────────────────────────────
 * Every write to a shared value lives in a module-level helper: the React compiler lint forbids
 * mutating hook-owned values inside the component, and these helpers are callable from worklets
 * on the UI thread and from plain JS alike. */

function setFlag(flag: SharedValue<boolean>, on: boolean) {
  "worklet";
  flag.value = on;
}

/** The pan takes the reel from wherever it is — mid-flight included. */
function wheelTakeover(
  scroll: SharedValue<number>,
  start: SharedValue<number>,
  dragging: SharedValue<boolean>,
  settling: SharedValue<boolean>,
) {
  "worklet";
  dragging.value = true;
  settling.value = false;
  cancelAnimation(scroll);
  start.value = scroll.value;
}

/** One frame of the drag: 1:1 with the finger, with rubber past either end. */
function wheelFollow(scroll: SharedValue<number>, start: SharedValue<number>, dy: number, itemHeight: number, last: number) {
  "worklet";
  const next = start.value - dy / itemHeight;
  const resisted = next < 0 ? next * RUBBER : next > last ? last + (next - last) * RUBBER : next;
  scroll.value = Math.min(Math.max(resisted, -RUBBER_LIMIT), last + RUBBER_LIMIT);
}

/** Fall the reel into `row` and stamp it; the landing tick lets JS clear settling after a no-op. */
function settleWheel(
  scroll: SharedValue<number>,
  resting: SharedValue<number>,
  landed: SharedValue<number>,
  row: number,
) {
  "worklet";
  scroll.value = withSpring(row, DETENT, (finished) => {
    "worklet";
    if (!finished) return;
    resting.value = row;
    landed.value += 1;
  });
}

/** Release: coast if there is speed, then fall into the nearest detent. */
function wheelRelease(
  scroll: SharedValue<number>,
  settling: SharedValue<boolean>,
  resting: SharedValue<number>,
  landed: SharedValue<number>,
  velocityY: number,
  itemHeight: number,
  last: number,
) {
  "worklet";
  settling.value = true;
  const from = scroll.value;
  // A release beyond either end has nowhere to coast: it springs straight back inside.
  if (from < 0 || from > last) {
    settleWheel(scroll, resting, landed, Math.min(Math.max(Math.round(from), 0), last));
    return;
  }
  const v = Math.min(Math.max(-velocityY / 1000 / itemHeight, -MAX_VELOCITY), MAX_VELOCITY);
  scroll.value = withDecay({ velocity: v * 1000, deceleration: DECAY, clamp: [0, last] }, (finished) => {
    "worklet";
    if (!finished) return;
    settleWheel(scroll, resting, landed, Math.min(Math.max(Math.round(scroll.value), 0), last));
  });
}

/** A glide the wheel was sent on (a value change, a preset, a refusal roll-back) — no gesture
 *  involved, so it clears its own settling flag and still stamps where it landed. */
function glideWheel(
  scroll: SharedValue<number>,
  settling: SharedValue<boolean>,
  resting: SharedValue<number>,
  target: number,
) {
  "worklet";
  settling.value = true;
  scroll.value = withSpring(target, DETENT, (finished) => {
    "worklet";
    if (!finished) return;
    settling.value = false;
    resting.value = target;
  });
}

/** Web only: the DOM wheel nudges the same value the reel reads, pinned to the row range. */
function wheelNudge(scroll: SharedValue<number>, delta: number, last: number) {
  "worklet";
  scroll.value = Math.min(Math.max(scroll.value + delta * WHEEL_SENS, 0), last);
}

/* ── Components ─────────────────────────────────────────────────────────────────────────────── */

export interface WheelPickerProps {
  /** Row labels in order. Must be unique — they are the row identity. */
  options: string[];
  /** The settled row; must be one of `options`. An unknown value leaves the wheel parked. */
  value: string;
  /** Fired when the wheel comes to rest on a row — including rows a value change sent it to,
   *  so a parent that refuses the pick can answer by keeping the value it already had and the
   *  wheel will roll back. Silent when a settle lands back on the row it started from. */
  onChange?: (value: string) => void;
  /** Bump to park on `value` instead of gliding when a clock opens on a tapped time. */
  jumpNonce?: number;
  /** Screen-reader name for the wheel, e.g. "Hours". */
  label: string;
  /** Unit drawn beside the centred value only, e.g. "h". */
  suffix?: string;
  /** Loop past either end; reduced motion uses repeated rows without the drum animation. */
  wrap?: boolean;
  /** Fixed digit slot: a unit letter never nudges the number sideways. */
  numWidth?: number;
  /** Fixed slot for the unit letter, reserved on every row. */
  unitWidth?: number;
  /** Row height in points; also the detent. */
  itemHeight?: number;
  /** How many rows the window shows. */
  visibleCount?: number;
  /** Fixed width: the reel measures its band across the pair. */
  width?: number;
  style?: StyleProp<ViewStyle>;
  /** True while the wheel owns a drag, so an enclosing sheet can hold its own scroll back. */
  onDragChange?: (dragging: boolean) => void;
  /** The colour the reel fades into at its edges. Defaults to the sheet colour. */
  surface?: string;
  /** Ink for the selected row. Defaults to the theme's text colour. */
  ink?: string;
  /** Ink for the rows away from the centre. Defaults to the theme's tertiary text. */
  muted?: string;
  /** Ink for the unit beside a centred value. Defaults to the selected row's ink. */
  secondary?: string;
  /** The band behind the centred row. `null` leaves it to the enclosing `WheelReel`. */
  band?: string | null;
}

export interface WheelReelProps {
  /** Width of the highlight band, centred behind the wheels. */
  bandWidth: number;
  /** Space between two wheels. */
  gap?: number;
  /** Fixed glyph between the wheels, such as a clock colon. */
  separator?: string;
  /** Band colour. Defaults to the theme's selected fill; `null` draws none. */
  band?: string | null;
  surface?: string;
  ink?: string;
  muted?: string;
  secondary?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/** Pull an index into [0, last] — -1 (a value that is not a row) parks at the top. */
function clampIndex(index: number, last: number): number {
  "worklet";
  return Math.min(Math.max(index, 0), Math.max(last, 0));
}

/** Hex → the same colour at zero alpha; transparent black would grey the fade. */
function fadeOut(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0)`;
}

/** The copy of `target` nearest the current row: a wrap glides the short way. */
function nearestRow(target: number, current: number, count: number): number {
  return target + Math.round((current - target) / count) * count;
}

/** Move a settled row into the middle copy; repeating rows keep the screen still. */
function recenterReel(scroll: SharedValue<number>, resting: SharedValue<number>, row: number) {
  "worklet";
  scroll.value = row;
  resting.value = row;
}

/** Park the reel on `row` with no glide. */
function placeWheel(
  scroll: SharedValue<number>,
  resting: SharedValue<number>,
  row: number,
) {
  "worklet";
  cancelAnimation(scroll);
  scroll.value = row;
  resting.value = row;
}

/**
 * The unit holds its slot on every row and rides the band row; the number never shifts as the
 * selection moves.
 */
function WheelLabel({
  label,
  suffix,
  crisp,
  ink,
  muted,
  secondary,
  numWidth,
  unitWidth,
}: {
  label: string;
  suffix?: string;
  crisp: boolean;
  ink: string;
  muted: string;
  secondary: string;
  numWidth?: number;
  unitWidth?: number;
}) {
  return (
    <View style={styles.labelRow}>
      <Text
        style={[
          styles.rowValue,
          { color: crisp ? ink : muted, fontWeight: crisp ? "600" : "500" },
          numWidth !== undefined && { width: numWidth, textAlign: "center" },
        ]}
      >
        {label}
      </Text>
      {suffix ? (
        // The unit rides its row; the band clip ends it with the digit.
        <Text
          style={[
            styles.rowUnit,
            { color: crisp ? secondary : muted, opacity: crisp ? 1 : 0 },
            unitWidth !== undefined && { width: unitWidth, textAlign: "center" },
          ]}
          numberOfLines={1}
        >
          {suffix}
        </Text>
      ) : null}
    </View>
  );
}

interface DrumRowProps {
  index: number;
  label: string;
  suffix?: string;
  numWidth?: number;
  unitWidth?: number;
  scroll: SharedValue<number>;
  itemHeight: number;
  hideBeyond: number;
  /** The centre-window copy: ink and bold, the one that reads as selected. */
  crisp: boolean;
  /** Palette override for a reel on a card that is not the app's sheet. */
  ink: string;
  muted: string;
  secondary: string;
}

function DrumRow({
  index,
  label,
  suffix,
  numWidth,
  unitWidth,
  scroll,
  itemHeight,
  hideBeyond,
  crisp,
  ink,
  muted,
  secondary,
}: DrumRowProps) {
  const motion = useAnimatedStyle(() => {
    const d = index - scroll.value;
    if (d > hideBeyond || d < -hideBeyond) return { opacity: 0 };
    const away = Math.abs(d);
    // Without units, the crisp layer lights only the digit nearest the band.
    const opacity =
      crisp && !suffix
        ? Math.max(0, 1 - away * DIGIT_FADE_PER_ROW)
        : Math.max(FADE_FLOOR, 1 - away * FADE_PER_ROW);
    return {
      // Fade out the muted copy beneath the selected digits on transparent reels.
      opacity: crisp ? opacity : opacity * Math.min(1, away * 2),
      transform: [{ translateY: d * itemHeight }, { scaleY: Math.max(0.82, 1 - away * SHRINK_PER_ROW) }],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.drumRow, { height: itemHeight, marginTop: -itemHeight / 2 }, motion]}>
      <WheelLabel
        label={label}
        suffix={suffix}
        crisp={crisp}
        ink={ink}
        muted={muted}
        secondary={secondary}
        numWidth={numWidth}
        unitWidth={unitWidth}
      />
    </Animated.View>
  );
}

/** One band centred behind every wheel; children are the wheels. */
export function WheelReel({
  bandWidth,
  gap = 20,
  band,
  separator,
  surface,
  ink,
  muted,
  secondary,
  style,
  children,
}: WheelReelProps) {
  const { colors: c } = useAppTheme();
  const fill = band === undefined ? c.backgroundSelected : band;
  const inkColor = ink ?? c.text;
  return (
    <View style={[styles.reel, style]}>
      {fill ? (
        <View
          pointerEvents="none"
          style={[styles.reelBand, { width: bandWidth, backgroundColor: fill }]}
        />
      ) : null}
      <View style={[styles.reelRow, { gap }]}>
        {React.Children.map(children, (child) =>
          React.isValidElement<WheelPickerProps>(child)
            ? React.cloneElement(child, {
                band: null,
                surface: child.props.surface ?? surface,
                ink: child.props.ink ?? ink,
                muted: child.props.muted ?? muted,
                secondary: child.props.secondary ?? secondary,
              })
            : child,
        )}
      </View>
      {separator ? (
        <View
          pointerEvents="none"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.reelSeparator}
        >
          <Text style={[styles.reelSeparatorText, { color: inkColor }]}>{separator}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function WheelPicker({
  options,
  value,
  onChange,
  label,
  suffix,
  wrap = true,
  numWidth,
  unitWidth,
  itemHeight = 44,
  visibleCount = 5,
  width,
  style,
  onDragChange,
  jumpNonce = 0,
  surface,
  ink,
  muted,
  secondary,
  band,
}: WheelPickerProps) {
  const { colors: c } = useAppTheme();
  const inkColor = ink ?? c.text;
  const mutedColor = muted ?? c.textTertiary;
  const secondaryColor = secondary ?? inkColor;
  const bandColor = band === null ? null : (band ?? c.backgroundSelected);
  /** The edges melt into whatever the reel sits on. */
  const fade = surface ?? c.sheet;
  // Reduce motion gets the flat list below: same rows, no reel, no springs.
  const reduce = useReduceMotion();
  const count = options.length;
  /** Repeated rows leave room for a fast flick to cross the seam without hitting a list edge. */
  const rows = wrap
    ? Array.from({ length: count * WRAP_COPIES }, (_, i) => options[i % count])
    : options;
  const last = rows.length - 1;
  const logicalLast = Math.max(count - 1, 0);
  const height = itemHeight * visibleCount;
  const hideBeyond = Math.ceil(visibleCount / 2) + 0.5;

  const initialIndex = clampIndex(options.indexOf(value), logicalLast);
  const initialRow = wrap ? count * WRAP_CENTER_COPY + initialIndex : initialIndex;
  const scroll = useSharedValue(initialRow);
  const start = useSharedValue(0);
  const dragging = useSharedValue(false);
  const settling = useSharedValue(false);
  /** Increments on every completed settle; a no-op landing still reaches JS. */
  const landed = useSharedValue(0);
  /** The row the wheel last rested on; reports are stamped from here so they cannot race. */
  const resting = useSharedValue(initialRow);
  const jumped = useRef(jumpNonce);
  /** The value of the last committed render, readable from report callbacks. */
  const valueRef = useRef(value);
  /** A value just reported that the parent has not answered yet. */
  const pendingValue = useRef<string | null>(null);
  const answerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLayoutEffect(() => {
    if (jumpNonce === jumped.current || reduce) return;
    jumped.current = jumpNonce;
    const target = options.indexOf(value);
    if (target < 0) return;
    const next = wrap ? count * WRAP_CENTER_COPY + target : target;
    placeWheel(scroll, resting, next);
  }, [jumpNonce, value, reduce, wrap, count, scroll, resting, options]);

  const frameRef = useRef<View>(null);
  const listRef = useRef<ScrollView>(null);
  /** The flat list's own idea of where it is: -1 until it has been placed once. */
  const listOffset = useRef(-1);
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notifyDrag = useCallback((on: boolean) => onDragChange?.(on), [onDragChange]);
  const endSettle = useCallback(() => {
    // A reported pick stays parked until the parent answers it.
    if (pendingValue.current !== null) return;
    setFlag(settling, false);
  }, [settling]);
  const fireTick = useCallback(() => haptics.select(), []);
  const reportSettled = useCallback((row: number) => onChange?.(options[row]), [onChange, options]);
  /** A settle the parent never took rolls the wheel home when the answer window closes. */
  const answerSettle = useCallback(() => {
    answerTimer.current = null;
    const held = pendingValue.current;
    pendingValue.current = null;
    if (held === null || dragging.value) return;
    const target = options.indexOf(valueRef.current);
    if (target < 0) {
      setFlag(settling, false);
      return;
    }
    const next = wrap ? clampIndex(nearestRow(target, scroll.value, count), last) : target;
    if (Math.abs(scroll.value - next) < 0.002) {
      setFlag(settling, false);
      return;
    }
    glideWheel(scroll, settling, resting, next);
  }, [count, dragging, last, options, resting, scroll, settling, wrap]);
  const reportRested = useCallback(
    (row: number) => {
      if (count === 0) return;
      const index = wrap ? row % count : row;
      const next = options[index];
      if (answerTimer.current) {
        clearTimeout(answerTimer.current);
        answerTimer.current = null;
      }
      if (next !== valueRef.current) {
        // Hold the settled row while the parent answers; the timer homes a refused pick.
        pendingValue.current = next;
        answerTimer.current = setTimeout(answerSettle, ANSWER_WAIT_MS);
      } else {
        pendingValue.current = null;
        setFlag(settling, false);
      }
      if (wrap) {
        const center = count * WRAP_CENTER_COPY + index;
        if (row < count * WRAP_CENTER_COPY || row >= count * (WRAP_CENTER_COPY + 1)) {
          recenterReel(scroll, resting, center);
        }
      }
      reportSettled(index);
    },
    [answerSettle, count, options, reportSettled, resting, scroll, settling, wrap],
  );

  // Runs every render: the parent's answer settles the pick, or a refused one glides home.
  useEffect(() => {
    valueRef.current = value;
    const target = options.indexOf(value);
    if (target < 0) return;
    if (reduce) {
      if (settling.value) return;
      const targetRow = wrap ? count * WRAP_CENTER_COPY + target : target;
      if (Math.abs(listOffset.current - targetRow * itemHeight) < 1) return;
      listOffset.current = targetRow * itemHeight;
      listRef.current?.scrollTo({ y: targetRow * itemHeight, animated: false });
      return;
    }
    if (pendingValue.current !== null) {
      if (value !== pendingValue.current) return;
      // The parent took the pick; the wheel is already parked on it.
      pendingValue.current = null;
      if (answerTimer.current) {
        clearTimeout(answerTimer.current);
        answerTimer.current = null;
      }
      setFlag(settling, false);
      return;
    }
    if (dragging.value || settling.value) return;
    const next = wrap ? clampIndex(nearestRow(target, scroll.value, count), last) : target;
    if (Math.abs(scroll.value - next) < 0.002) return;
    glideWheel(scroll, settling, resting, next);
  });

  // A unmount during the answer window must not leave a timer that writes shared values.
  useEffect(
    () => () => {
      if (answerTimer.current) clearTimeout(answerTimer.current);
    },
    [],
  );

  // A tick each time the nearest logical row changes; a wrap's recenter keeps the same value.
  useAnimatedReaction(
    () => {
      const row = clampIndex(Math.round(scroll.value), last);
      return count > 0 ? row % count : row;
    },
    (row, prev) => {
      if (prev === null || row === prev) return;
      runOnJS(fireTick)();
    },
  );

  // …and one report each time the wheel settles on a new row.
  useAnimatedReaction(
    () => resting.value,
    (row, prev) => {
      if (prev === null || row === prev) return;
      runOnJS(reportRested)(row);
    },
  );

  // A settle on the same row reports nothing; this tick clears the flag for the next glide.
  useAnimatedReaction(
    () => landed.value,
    (n, prev) => {
      if (prev === null || n === prev) return;
      runOnJS(endSettle)();
    },
  );

  const pan = Gesture.Pan()
    .activeOffsetY([-6, 6])
    .onBegin(() => {
      "worklet";
      wheelTakeover(scroll, start, dragging, settling);
      runOnJS(notifyDrag)(true);
    })
    .onUpdate((e) => {
      "worklet";
      wheelFollow(scroll, start, e.translationY, itemHeight, last);
    })
    .onEnd((e) => {
      "worklet";
      wheelRelease(scroll, settling, resting, landed, e.velocityY, itemHeight, last);
    })
    .onFinalize(() => {
      "worklet";
      setFlag(dragging, false);
      runOnJS(notifyDrag)(false);
    });

  // Web has no wheel gesture in RNGH: the DOM event nudges the same shared value the reel
  // reads, and after a short idle window the reel snaps to the nearest row.
  useEffect(() => {
    if (reduce || Platform.OS !== "web") return;
    const node = frameRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== "function") return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setFlag(settling, true);
      wheelNudge(scroll, e.deltaMode === 1 ? e.deltaY * LINE_DELTA : e.deltaY, last);
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(() => {
        settleWheel(scroll, resting, landed, clampIndex(Math.round(scroll.value), last));
      }, WHEEL_SETTLE);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      node.removeEventListener("wheel", onWheel);
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
    };
  }, [landed, reduce, scroll, settling, resting, last]);

  const step = useCallback(
    (direction: 1 | -1) => {
      const at = options.indexOf(value);
      if (at < 0) return;
      const next = wrap ? (at + direction + count) % count : clampIndex(at + direction, logicalLast);
      if (next !== at) reportSettled(next);
    },
    [count, logicalLast, options, reportSettled, value, wrap],
  );

  const onAccessibilityAction = useCallback(
    (e: AccessibilityActionEvent) => {
      step(e.nativeEvent.actionName === "increment" ? 1 : -1);
    },
    [step],
  );

  const tapRow = useCallback(
    (row: number) => {
      if (count === 0) return;
      haptics.select();
      const index = wrap ? row % count : row;
      const targetRow = wrap ? count * WRAP_CENTER_COPY + index : row;
      listOffset.current = targetRow * itemHeight;
      listRef.current?.scrollTo({ y: targetRow * itemHeight, animated: false });
      reportSettled(index);
    },
    [count, itemHeight, reportSettled, wrap],
  );

  const listRested = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (count === 0) return;
      const row = clampIndex(Math.round(e.nativeEvent.contentOffset.y / itemHeight), last);
      const index = wrap ? row % count : row;
      const targetRow = wrap ? count * WRAP_CENTER_COPY + index : row;
      setFlag(settling, false);
      notifyDrag(false);
      if (wrap && row !== targetRow) {
        listOffset.current = targetRow * itemHeight;
        listRef.current?.scrollTo({ y: targetRow * itemHeight, animated: false });
      }
      if (options[index] !== value) reportSettled(index);
    },
    [count, itemHeight, last, notifyDrag, options, reportSettled, settling, value, wrap],
  );

  const mounted = useMemo(() => Array.from({ length: last + 1 }, (_, i) => i), [last]);

  const frame: StyleProp<ViewStyle> = [
    styles.col,
    { height },
    width !== undefined ? { width } : null,
    style,
  ];

  const bandView = bandColor ? (
    <View
      pointerEvents="none"
      style={[
        styles.ownBand,
        {
          height: itemHeight,
          marginTop: -itemHeight / 2,
          borderRadius: itemHeight / 2,
          backgroundColor: bandColor,
        },
      ]}
    />
  ) : null;

  if (reduce) {
    return (
      <View style={frame}>
        {bandView}
        <ScrollView
          ref={listRef}
          style={styles.fill}
          contentContainerStyle={{ paddingVertical: (height - itemHeight) / 2 }}
          snapToInterval={itemHeight}
          snapToAlignment="start"
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
          scrollEventThrottle={16}
          accessibilityLabel={label}
          onScroll={(e) => {
            listOffset.current = e.nativeEvent.contentOffset.y;
          }}
          onScrollBeginDrag={() => {
            setFlag(settling, true);
            notifyDrag(true);
          }}
          onScrollEndDrag={listRested}
          onMomentumScrollEnd={listRested}
        >
          {rows.map((opt, i) => (
            <Pressable
              key={`${opt}-${i}`}
              onPress={() => tapRow(i)}
              accessibilityRole="button"
              // Read as one value: the row's digits and unit are separate Text nodes.
              accessibilityLabel={suffix ? `${opt} ${suffix}` : opt}
              accessibilityState={{ selected: opt === value }}
              style={[styles.flatRow, { height: itemHeight }]}
            >
              <WheelLabel
                label={opt}
                suffix={suffix}
                crisp={opt === value}
                ink={inkColor}
                muted={mutedColor}
                secondary={secondaryColor}
                numWidth={numWidth}
                unitWidth={unitWidth}
              />
            </Pressable>
          ))}
        </ScrollView>
      </View>
    );
  }

  return (
    <GestureDetector gesture={pan}>
      <View
        ref={frameRef}
        style={frame}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{
          min: 0,
          max: logicalLast,
          now: initialIndex,
          text: suffix ? `${value} ${suffix}` : value,
        }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={onAccessibilityAction}
      >
        {bandView}

        {/* Repeated rows stay mounted so a fast flick never waits for JS to paint its next row. */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {mounted.map((i) => (
            <DrumRow
              key={`${rows[i]}-${i}`}
              index={i}
              label={rows[i]}
              suffix={suffix}
              numWidth={numWidth}
              unitWidth={unitWidth}
              scroll={scroll}
              itemHeight={itemHeight}
              hideBeyond={hideBeyond}
              crisp={false}
              ink={inkColor}
              muted={mutedColor}
              secondary={secondaryColor}
            />
          ))}
        </View>

        {/* The centre window: the same nearby rows again, in ink and bold, clipped to the band. */}
        <View
          pointerEvents="none"
          style={[
            styles.clip,
            {
              height: itemHeight,
              marginTop: -itemHeight / 2,
            },
          ]}
        >
          {mounted.map((i) => (
            <DrumRow
              key={`${rows[i]}-${i}`}
              index={i}
              label={rows[i]}
              suffix={suffix}
              numWidth={numWidth}
              unitWidth={unitWidth}
              scroll={scroll}
              itemHeight={itemHeight}
              hideBeyond={hideBeyond}
              crisp
              ink={inkColor}
              muted={mutedColor}
              secondary={secondaryColor}
            />
          ))}
        </View>

        {/* The edges fade into the sheet. */}
        <LinearGradient
          pointerEvents="none"
          colors={[fade, fadeOut(fade)]}
          style={[styles.fadeTop, { height: EDGE_FADE }]}
        />
        <LinearGradient
          pointerEvents="none"
          colors={[fadeOut(fade), fade]}
          style={[styles.fadeBottom, { height: EDGE_FADE }]}
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  reel: { alignItems: "center", justifyContent: "center" },
  reelRow: { flexDirection: "row", alignItems: "flex-start" },
  reelBand: { position: "absolute", top: "50%", marginTop: -22, height: 44, borderRadius: 22 },
  reelSeparator: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  reelSeparatorText: { fontSize: 24, fontWeight: "600" },
  col: { overflow: "hidden" },
  ownBand: { position: "absolute", left: 0, right: 0, top: "50%" },
  clip: { position: "absolute", left: 0, right: 0, top: "50%", overflow: "hidden" },
  drumRow: {
    position: "absolute",
    left: 0,
    right: 0,
    top: "50%",
    alignItems: "center",
    justifyContent: "center",
  },
  fadeTop: { position: "absolute", left: 0, right: 0, top: 0 },
  fadeBottom: { position: "absolute", left: 0, right: 0, bottom: 0 },
  fill: { flex: 1 },
  flatRow: { alignItems: "center", justifyContent: "center" },
  rowValue: { fontSize: 24, fontWeight: "500", letterSpacing: -0.5, fontVariant: ["tabular-nums"] },
  rowUnit: { fontSize: 17, fontWeight: "500", marginLeft: 3 },
  labelRow: { flexDirection: "row", alignItems: "baseline" },
});
