import { GlassButton } from "@/components/ui/glass-button";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { X } from "lucide-react-native";
import { useReduceMotion } from "@/components/ui/ai-status";
import { BODY, BODY_SEMI } from "@/auth/auth-tokens";
import { useAppTheme } from "@/theme/theme-context";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";

interface ToastProps {
  title: string;
  body?: string;
  /** The small glyph that leads the toast, e.g. a logout arrow. */
  icon: React.ReactNode;
  /** 0 is the card in front; 1 and deeper sit behind it, peeking out above. */
  depth?: number;
  /** Undo receipts wait with a full clock until they reach the front of the stack. */
  holdUntilFront?: boolean;
  /** The card's distance from its edge in the open list, in px; `depth` sets the closed slot. */
  offset?: number;
  /** More than one live card is on screen, so tapping the front opens the list. */
  stacked?: boolean;
  /** The list is open: every card is tappable and every clock is paused. */
  expanded?: boolean;
  /** Room reserved for the open list, so every card stays inside its wrapper's touch bounds. */
  containerHeight?: number;
  /** The front card was tapped while others sit behind it. */
  onExpand?: () => void;
  /** A tap asked the open list to fold back into the stack. */
  onCollapse?: () => void;
  /** Reports the card's measured height so the open list can space the cards apart. */
  onHeight?: (height: number) => void;
  /**
   * The card owns the front: it takes touches, runs its clock and is read out. A card can be
   * visually in front while the one above it is still sliding away, and must wait its turn.
   */
  interactive?: boolean;
  /** The card is leaving; keep it above the cards it slides past. */
  topmost?: boolean;
  /**
   * Fires when this card starts its exit. The stack hands the front to the next card at that
   * moment, so the next card moves in while this one leaves instead of after it is gone.
   */
  onLeaveStart?: () => void;
  /** Which edge the toast belongs to; defaults to the top, below the notch. */
  placement?: "top" | "bottom";
  /** How long the toast stays before sliding away, in ms. */
  duration?: number;
  /** Bumped when the same notification is updated: the exit is cancelled and the clock starts over. */
  revision?: number;
  /** An overlay is covering the page; keep the card mounted but out of sight. */
  hidden?: boolean;
  /** Tapping the card runs this, then the card leaves. The close chip still only dismisses. */
  onPress?: () => void;
  /** A one-tap action on the trailing edge, e.g. Undo. Runs, then the card leaves. */
  action?: { label: string; onPress: () => void };
  /** Fires after the exit animation has finished. */
  onDone: () => void;
}

/** How far each card behind the front one lifts, and how much it shrinks. */
const STACK_STEP = 11;
const STACK_SHRINK = 0.022;

/** The card's motion: it rises into place and sinks away on the same spring. */
const CARD_SPRING = { stiffness: 240, damping: 26, mass: 0.9 };

/** A flick faster than this leaves even if the drag itself was short. */
const SWIPE_VELOCITY = 850;

/** The least front time an expired card gets before it may leave, so tucked copy is still read. */
const MIN_READ = 1200;

/** Same for cards offering Undo, which need a longer chance to be tapped. */
const MIN_READ_ACTION = 2400;

/**
 * Fixed toast skins. Light is a white card on a pale page; dark is the ink card used over
 * photography and the night theme. Only surface and text invert.
 */
const SURFACE = {
  light: {
    card: "#FFFFFF",
    border: "rgba(23, 32, 48, 0.07)",
    title: "#141821",
    body: "rgba(23, 32, 48, 0.64)",
    close: "#FFFFFF",
    closeChip: "#0B0C10",
    action: "rgba(23, 32, 48, 0.08)",
    actionInk: "#141821",
    shadow: "0 14px 30px -12px rgba(23, 32, 48, 0.22), 0 2px 6px rgba(23, 32, 48, 0.06)",
  },
  dark: {
    card: "#17181C",
    border: "rgba(255, 255, 255, 0.09)",
    title: "#FFFFFF",
    body: "rgba(244, 247, 251, 0.62)",
    close: "#0B0C10",
    closeChip: "#FFFFFF",
    action: "rgba(255, 255, 255, 0.12)",
    actionInk: "#FFFFFF",
    shadow: "0 12px 24px -12px rgba(8, 12, 20, 0.48), 0 2px 6px rgba(8, 12, 20, 0.14)",
  },
};

/** Glyph colours that stay legible on whichever skin is showing. */
export function useToastInk() {
  const { isLight } = useAppTheme();
  return useMemo(
    () =>
      isLight
        ? { info: "#000000", success: "#17845A", error: "#C7452F" }
        : { info: "#FFFFFF", success: "#5FD69B", error: "#FF8A80" },
    [isLight],
  );
}

/** Notification over the page; drops from the top by default, pass `placement="bottom"` for the dock. */
export function Toast({
  title,
  body,
  icon,
  depth = 0,
  offset,
  stacked = false,
  expanded = false,
  containerHeight = 120,
  onExpand,
  onCollapse,
  onHeight,
  interactive = depth === 0,
  holdUntilFront = false,
  topmost = false,
  onLeaveStart,
  placement = "top",
  duration = 3700,
  revision = 0,
  hidden = false,
  onPress,
  action,
  onDone,
}: ToastProps) {
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const { isLight } = useAppTheme();
  const skin = isLight ? SURFACE.light : SURFACE.dark;
  const shown = useSharedValue(reduce ? 1 : 0);
  const back = useSharedValue(offset ?? depth * STACK_STEP);
  const shrink = useSharedValue(depth * STACK_SHRINK);
  /** The revision whose card is on its way out; a newer copy of the notification is not it. */
  const [leavingAt, setLeavingAt] = useState<number | null>(null);
  const leaving = leavingAt === revision;
  /** The revision whose card ran its clock out while tucked and waits for a read turn. */
  const [expiredAt, setExpiredAt] = useState<number | null>(null);
  const expired = expiredAt === revision;
  /** Time left on this card's clock; time spent paused does not drain it. */
  const clockLeft = useRef(duration);
  /** Front time this card has had, so an expired one waits only for the unread part. */
  const frontMs = useRef(0);
  const interactiveRef = useRef(interactive);
  useEffect(() => {
    interactiveRef.current = interactive;
  });
  const doneRef = useRef(onDone);
  const leaveStartRef = useRef(onLeaveStart);
  useEffect(() => {
    doneRef.current = onDone;
    leaveStartRef.current = onLeaveStart;
  });
  // Tell the stack the moment the exit begins, not when it ends: the next card can start
  // moving in behind this one instead of standing still for the length of the exit.
  useEffect(() => {
    if (leaving) leaveStartRef.current?.();
  }, [leaving]);

  // Always clear the tab dock's slot, whether or not this route shows it: a full-page route
  // can close into one underneath the toast, and a card that jumps when the dock arrives is
  // worse than one that keeps the same edge everywhere.
  const bottom = Math.max(insets.bottom, 8) + 72;
  // The window no longer resizes for the keyboard, so a bottom card would sit underneath it.
  // The dock slides away while typing, so the card rides up to rest just above the keys.
  const keyboard = useKeyboardHeight();
  const kbExtra = keyboard > 0 ? Math.max(0, keyboard + insets.bottom + 12 - bottom) : 0;
  // Born at the lifted height when the keys are already up, so it never starts under them.
  const kbLift = useSharedValue(kbExtra);
  useEffect(() => {
    kbLift.value = reduce ? kbExtra : withTiming(kbExtra, { duration: 240, easing: Easing.out(Easing.cubic) });
  }, [kbExtra, kbLift, reduce]);
  // Top toast tucks 1px into the safe-area inset, clearing the camera cutout.
  const top = Math.max(insets.top - 1, 8);
  const atTop = placement === "top";

  // Horizontal swipe dismisses a card in the stack or the open list; a short drag springs back.
  const swipeX = useSharedValue(0);
  const [dragging, setDragging] = useState(false);
  const { width: windowW } = useWindowDimensions();
  const pan = Gesture.Pan()
    .enabled((interactive || expanded) && !hidden && !leaving)
    // Only sideways intent moves the card; a vertical drag never activates the pan.
    .activeOffsetX([-10, 10])
    .onStart(() => {
      "worklet";
      runOnJS(setDragging)(true);
    })
    .onUpdate((e) => {
      "worklet";
      swipeX.value = e.translationX;
    })
    .onEnd((e) => {
      "worklet";
      const flick = Math.abs(e.velocityX) > SWIPE_VELOCITY;
      const far = Math.abs(e.translationX) > Math.min(windowW * 0.28, 120);
      if (!flick && !far) {
        swipeX.value = reduce ? 0 : withSpring(0, CARD_SPRING);
        return;
      }
      if (reduce) {
        runOnJS(onDone)();
        return;
      }
      // A flick decides its own side, even if the finger finished back near the middle.
      const dir =
        flick && e.velocityX !== 0 ? Math.sign(e.velocityX) : Math.sign(e.translationX);
      if (onLeaveStart) runOnJS(onLeaveStart)();
      swipeX.value = withTiming(
        dir * windowW,
        { duration: 170, easing: Easing.in(Easing.cubic) },
        (finished) => {
          if (finished) runOnJS(onDone)();
        },
      );
    })
    .onFinalize(() => {
      "worklet";
      runOnJS(setDragging)(false);
    });

  // One effect owns every write to the shared value: rise on mount, sink on the same spring when
  // the timer or a button sets `leaving`. A newer revision of the same notification settles back in.
  useEffect(() => {
    if (leaving) {
      if (reduce) {
        doneRef.current();
        return;
      }
      const finish = () => doneRef.current();
      shown.value = withSpring(0, CARD_SPRING, (finished) => {
        if (finished) runOnJS(finish)();
      });
      return;
    }
    shown.value = reduce
      ? 1
      : withDelay(
          20,
          // A soft drop rather than a linear slide: the card decelerates into its slot and
          // settles with the faintest overshoot, so a receipt never snaps into place.
          withSpring(1, CARD_SPRING),
        );
  }, [leaving, reduce, shown]);

  // The open list spaces the cards apart; folding it back eases each one into its stack slot.
  const targetOffset = offset ?? depth * STACK_STEP;
  useEffect(() => {
    back.value = reduce
      ? targetOffset
      : withTiming(targetOffset, {
          duration: expanded ? 320 : 240,
          easing: Easing.out(Easing.cubic),
        });
  }, [back, expanded, reduce, targetOffset]);

  // A card in the open list is whole; tucked cards keep their slight shrink.
  useEffect(() => {
    const target = expanded ? 0 : depth * STACK_SHRINK;
    shrink.value = reduce
      ? target
      : withTiming(target, { duration: 240, easing: Easing.out(Easing.cubic) });
  }, [depth, expanded, reduce, shrink]);

  // A fresh copy of the notification gets the full clock again.
  useEffect(() => {
    clockLeft.current = duration;
    frontMs.current = 0;
  }, [duration, revision]);

  // Front time is banked so an expired card only waits for what it never got to show.
  useEffect(() => {
    if (!interactive || expanded) return;
    const start = Date.now();
    return () => {
      frontMs.current += Date.now() - start;
    };
  }, [expanded, interactive]);

  // An undo receipt tucked behind another keeps its full time until it reaches the front, so
  // the older delete (and its Undo) is still there after the newer one has gone.
  useEffect(() => {
    if ((holdUntilFront && !interactive) || dragging || expanded || leaving) return;
    const start = Date.now();
    const timer = setTimeout(() => {
      clockLeft.current = 0;
      if (interactiveRef.current) setLeavingAt(revision);
      else setExpiredAt(revision);
    }, clockLeft.current);
    return () => {
      clearTimeout(timer);
      clockLeft.current = Math.max(0, clockLeft.current - (Date.now() - start));
    };
  }, [dragging, duration, expanded, holdUntilFront, interactive, leaving, revision]);

  // An expired card leaves once it has held the front for the minimum read time.
  useEffect(() => {
    if (!expired || !interactive || dragging || leaving || expanded) return;
    const wait = Math.max(0, (action ? MIN_READ_ACTION : MIN_READ) - frontMs.current);
    if (wait === 0) {
      setLeavingAt(revision);
      return;
    }
    const timer = setTimeout(() => setLeavingAt(revision), wait);
    return () => clearTimeout(timer);
  }, [action, dragging, expanded, expired, interactive, leaving, revision]);

  useEffect(() => {
    if (!interactive) return;
    const text = body ? `${title}. ${body}` : title;
    AccessibilityInfo.announceForAccessibility(
      action ? `${text}. ${action.label} available.` : text,
    );
  }, [title, body, interactive, action]);

  const travel = (atTop ? top : bottom) + 140;
  // The two edges mirror each other: a bottom card rises and its deck peeks above; a top card
  // drops in and its deck peeks below.
  const direction = atTop ? -1 : 1;
  const touchable = !hidden && !leaving && (interactive || expanded);
  const anim = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [
      { translateX: swipeX.value },
      {
        translateY:
          direction * (travel * (1 - shown.value) - back.value) -
          (atTop ? 0 : kbLift.value),
      },
      { scale: (0.98 + 0.02 * shown.value) * (1 - shrink.value) },
    ],
  }));

  const canOpen = stacked && !expanded;
  const canPress = Boolean(expanded || canOpen || onPress);
  const handlePress = () => {
    if (expanded) {
      onCollapse?.();
      if (onPress) {
        onPress();
        setLeavingAt(revision);
      }
      return;
    }
    if (canOpen) {
      onExpand?.();
      return;
    }
    if (onPress) {
      onPress();
      setLeavingAt(revision);
    }
  };

  return (
    <Animated.View
      pointerEvents={touchable ? "box-none" : "none"}
      accessibilityElementsHidden={!touchable}
      importantForAccessibility={!touchable ? "no-hide-descendants" : "auto"}
      style={[
        styles.wrap,
        atTop ? { top } : { bottom },
        { height: containerHeight },
        atTop && styles.wrapTop,
        // The card on its way out stays over the card that is arriving in its place.
        { zIndex: topmost ? 61 : 60 - depth },
        anim,
        hidden && styles.hidden,
      ]}
    >
      <GestureDetector gesture={pan}>
        <View
          onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}
          style={[
            styles.card,
            {
              // Every card keeps its own surface. A lighter card behind the front one made the
              // stack read as a colour change instead of depth; the offset and scale say that.
              backgroundColor: skin.card,
              borderColor: skin.border,
              // Only the front card floats in the stack. Shadows on the tucked-in cards pile up
              // into a dark band; with the list open, every card is its own surface again.
              boxShadow: depth === 0 || expanded ? skin.shadow : "none",
            },
          ]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          <Pressable
            onPress={canPress ? handlePress : undefined}
            disabled={!canPress}
            accessibilityRole={canPress ? "button" : undefined}
            accessibilityHint={
              expanded
                ? onPress
                  ? "Opens this notification"
                  : "Closes the notification list"
                : canOpen
                  ? "Shows all notifications"
                  : onPress
                    ? "Opens the place this was saved"
                    : undefined
            }
            style={styles.tap}
          >
            <View style={styles.icon}>{icon}</View>

            <View style={styles.copy}>
              <Text style={[styles.title, { color: skin.title }]}>{title}</Text>
              {body ? (
                <Text numberOfLines={2} style={[styles.body, { color: skin.body }]}>
                  {body}
                </Text>
              ) : null}
            </View>
          </Pressable>

          {action ? (
            <Pressable
              onPress={() => {
                action.onPress();
                setLeavingAt(revision);
              }}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              hitSlop={8}
              style={({ pressed }) => [
                styles.action,
                { backgroundColor: skin.action, opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <Text style={[styles.actionText, { color: skin.actionInk }]}>{action.label}</Text>
            </Pressable>
          ) : null}

          {action ? null : (
            <GlassButton tone="clear"
              onPress={() => setLeavingAt(revision)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss notification"
              hitSlop={12}
              style={({ pressed }) => [
                styles.close,
                { backgroundColor: skin.closeChip, opacity: pressed ? 0.55 : 1 },
              ]}
            >
              <X size={10} color={skin.close} strokeWidth={1.8} />
            </GlassButton>
          )}
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 16,
    right: 16,
    // A real height keeps the close chip inside the parent's touch bounds on Android; the
    // cards themselves are pinned to the edge and grow away from it.
    justifyContent: "flex-end",
    alignItems: "center",
    zIndex: 50,
  },
  wrapTop: { justifyContent: "flex-start" },
  hidden: { opacity: 0 },
  card: {
    width: "100%",
    maxWidth: 520,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingLeft: 16,
    paddingRight: 14,
    paddingVertical: 13,
    // Close to a pill, but with enough flat side left that the copy does not curve away.
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
  },
  icon: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  tap: { flex: 1, flexDirection: "row", alignItems: "center", gap: 11 },
  copy: { flex: 1 },
  title: {
    fontFamily: BODY_SEMI,
    fontSize: 14,
    lineHeight: 19,
    letterSpacing: 0.15,
  },
  body: {
    fontFamily: BODY,
    fontSize: 12.5,
    lineHeight: 17,
    marginTop: 1,
  },
  action: {
    minHeight: 26,
    paddingHorizontal: 11,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: {
    fontFamily: BODY_SEMI,
    fontSize: 12.5,
    lineHeight: 16,
    letterSpacing: 0.1,
  },
  close: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
});
