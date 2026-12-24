import { CardStack as StandardCardStack } from "./card-stack.standard";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View, useWindowDimensions } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  measure,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { GlassFace } from "@/components/ui/card";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { LOCAL_KEYS } from "@/data/local-data";
import { haptics } from "@/lib/haptics";

/**
 * Plan-card deck. The front card throws past a quarter width or on a flick; the next arrives and
 * the thrown one slides back behind. Motion runs on shared values, and UI-thread callbacks reach
 * React only through `scheduleOnRN`.
 */

const PEEK = 10;
const BACK_SCALE = 0.94;
const TILT = 0.02;
const MAX_TILT = 4;
const THROW_FRACTION = 0.28;
const FLING_SPEED = 550;
const FLING_MIN = 24;
const THROW_MS = 450;
/** The card behind has arrived by here, so the order can flip and the thrown card start its return. */
const FLIP_AT = 350;
const SLIDE_MS = 400;
const STACK_FRACTION = 0.46;
const SOLO_FRACTION = 0.55;
/** No window size yet is still no reason to draw a sliver: the deck never stands shorter than this. */
const MIN_CAP = 120;
const PAD_V = 20;
const PAD_H = 20;
/** Page content column; the fallback keeps the deck drawable before first layout. */
const PAGE_GUTTER = 20;
const PAGE_MAX = 520;
/** Below this the chrome reported padding only, not a card: keep it content-sized and wait. */
const MIN_ADOPT = PAD_V * 2 + 12;
const GROW_MS = 420;
const SHRINK_MS = 380;
// Ease-out starts moving on the first frame: an in-out curve held the old size for a beat
// before the card grew, which read as a delay after the tap.
const HEIGHT_EASE = Easing.out(Easing.cubic);
const THROW_EASE = Easing.bezier(0.3, 0.5, 0.3, 1);
const SLIDE_EASE = Easing.bezier(0.2, 0.8, 0.2, 1);
const SPRING_BACK = { damping: 20, stiffness: 220 };
const NUDGE_KEY = LOCAL_KEYS.nudge;
/** 0 at rest, 0.5 released and waiting for the hop, 1 leaving, 2 sliding back in. */
const IDLE = 0;
const RELEASED = 0.5;
const LEAVING = 1;
const RETURNING = 2;

export interface CardRenderOpts {
  /** Report the content's natural height; the card adds its own padding. */
  report: (contentHeight: number) => void;
  /** Live card height; a list clamped to the card can follow it as the stack grows. */
  heightSv: SharedValue<number>;
}

export interface StackCardSpec {
  key: string;
  /** Short name for the swap announcement ("Workout"). */
  label: string;
  /** Content height follows the deck height (a clamped list): the deck scan must not size from it. */
  clampToDeck?: boolean;
  /** A state to carry on the card's edge (a missed meal), when there is one. */
  borderColor?: string;
  render: (opts: CardRenderOpts) => React.ReactNode;
}

export interface CardStackProps {
  cards: StackCardSpec[];
  /** Which card belongs in front. A person's swipe is reported back through `onFrontChange`. */
  frontIndex: number;
  /** The person threw a card: they chose the new front. Not called for a decided swap. */
  onFrontChange: (index: number) => void;
  /** Slide the front card once, to show there is another behind it. */
  nudge?: boolean;
  /** Below the stack — an offer to bring something back. */
  footer?: React.ReactNode;
  /** A changing number that asks the deck to restate its height, e.g. after an interrupted resize. */
  remeasure?: number;
}

const pad = (value: number) => value + PAD_V * 2;

function StackCard({
  spec,
  index,
  front,
  solo,
  bootstrap,
  cap,
  heightSv,
  width,
  radius,
  frontSv,
  dragX,
  ease,
  fly,
  flyRot,
  flight,
  nudgeX,
  cross,
  onReport,
  onBootstrapLayout,
  measureRef,
}: {
  spec: StackCardSpec;
  measureRef?: AnimatedRef<Animated.View>;
  index: number;
  front: boolean;
  /** One card on the screen: it is simply in front, whatever the stack last knew. */
  solo: boolean;
  /** No measured height yet: the card lays itself out so the first paint is never clipped. */
  bootstrap: boolean;
  /** The tallest the deck may stand — the lifetime the card shows, whichever card it is. */
  cap: number;
  /** That first content-sized height, reported once so the deck can take it over unchanged. */
  onBootstrapLayout: (height: number) => void;
  heightSv: SharedValue<number>;
  width: number;
  radius: number;
  frontSv: SharedValue<number>;
  dragX: SharedValue<number>;
  ease: SharedValue<number>;
  fly: SharedValue<number>;
  flyRot: SharedValue<number>;
  flight: SharedValue<number>;
  nudgeX: SharedValue<number>;
  cross: SharedValue<number>;
  onReport: (contentHeight: number) => void;
}) {
  const { colors: c, isLight } = useAppTheme();

  /** Card position from shared values only, so a swap never catches a card between layouts. */
  const outer = useAnimatedStyle(() => {
    const live = solo || frontSv.get() === index;
    const phase = flight.get();
    const owner = phase === LEAVING ? live : phase === RETURNING ? !live : false;
    const x = (live ? dragX.get() + nudgeX.get() : 0) + (owner ? fly.get() : 0);
    const tilt = (live ? dragX.get() * TILT : 0) + (owner ? flyRot.get() : 0);
    return {
      opacity: cross.get(),
      transform: [
        { translateX: x },
        { rotate: `${Math.max(-MAX_TILT, Math.min(MAX_TILT, tilt))}deg` },
      ],
    };
  });

  /** The back card sits lower and scales from its bottom edge; both cards carry the stack height. */
  const inner = useAnimatedStyle(() => {
    const t = solo || frontSv.get() === index ? 1 : ease.get();
    return {
      height: Math.max(heightSv.get(), 1),
      transform: [{ translateY: (1 - t) * PEEK }, { scale: BACK_SCALE + (1 - BACK_SCALE) * t }],
    };
  });

  const wash = useAnimatedStyle(() => ({
    opacity: solo || frontSv.get() === index ? 0 : (1 - ease.get()) * (isLight ? 0.05 : 0.06),
  }));

  return (
    <Animated.View
      style={[styles.card, bootstrap && styles.cardBootstrap, { width, zIndex: front ? 2 : 1 }, outer]}
      pointerEvents={front ? "auto" : "none"}
      importantForAccessibility={front ? "auto" : "no-hide-descendants"}
      accessibilityElementsHidden={!front}
    >
      <Animated.View
        onLayout={bootstrap ? (e) => onBootstrapLayout(e.nativeEvent.layout.height) : undefined}
        style={[
          styles.chrome,
          !bootstrap && styles.chromeFill,
          {
            borderRadius: radius,
            // Keep overlapping cards opaque beneath the translucent Settings fill.
            backgroundColor: isLight ? (solo ? c.surface : c.background) : c.surfaceElevated,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: isLight ? "transparent" : c.hairline,
            transformOrigin: "bottom center",
          },
          // Until the deck has a height, the card is its content: it lays out in normal flow, with
          // the same cap the deck would later apply, so nothing can clip it to a sliver.
          bootstrap ? { maxHeight: cap } : inner,
        ]}
      >
        {isLight && !solo && (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.surface, borderRadius: radius }]} />
        )}
        <GlassFace radius={radius} />
        {/* The content is measured in its own absolute layer, free of the card's current height.
            A flow child can be squeezed mid-resize, report that smaller height, and leave the card
            collapsed until something forces a re-measure. While bootstrapping, the content is the
            card's height, so it sits in the flow instead. */}
        <Animated.View ref={measureRef} style={bootstrap ? styles.measureBootstrap : styles.measure}>
          {spec.render({ report: onReport, heightSv })}
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.wash,
            { borderRadius: radius, backgroundColor: isLight ? "#000000" : "#FFFFFF" },
            wash,
          ]}
        />
      </Animated.View>
      {/* The missed-meal edge sits outside the card's clip, so all four corners keep a
          continuous full-pixel stroke instead of a hairline broken by the rounded mask. */}
      {spec.borderColor ? (
        <View
          pointerEvents="none"
          style={[styles.edge, { borderRadius: radius, borderColor: spec.borderColor }]}
        />
      ) : null}
    </Animated.View>
  );
}

/** The one-time nudge: worth playing once, and only while there really are two cards. */
function useNudgeOnce(enabled: boolean): boolean {
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    AsyncStorage.getItem(NUDGE_KEY)
      .then((seen) => {
        if (alive && seen !== "1") setPending(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [enabled]);
  return pending;
}

function GlassCardStack({ cards, frontIndex, onFrontChange, nudge, footer, remeasure }: CardStackProps) {
  const reduce = useReduceMotion();
  const { height: winH, width: winW } = useWindowDimensions();
  const two = cards.length > 1;
  const radius = 30;

  /** Seed width from the page column; onLayout corrects it. */
  const [width, setWidth] = useState(() =>
    Math.max(Math.min(winW - PAGE_GUTTER * 2, PAGE_MAX), 1),
  );
  const [naturals, setNaturals] = useState<Record<string, number>>({});
  /** Which card holds the touches and the top of the pile. Flips once per swap. */
  const [shown, setShown] = useState(frontIndex);
  const [swapping, setSwapping] = useState(false);
  /**
   * Until a height is measured, the front card drives layout so the animated frame never shows a
   * sliver.
   */
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  /** Forces a fresh bootstrap card on focus when the first layout pass was missed. */
  const [bootAttempt, setBootAttempt] = useState(0);
  const nudgePending = useNudgeOnce(Boolean(nudge) && two);

  /** The front of the deck on the UI thread — the truth the cards' own styles are read from. */
  const frontSv = useSharedValue(frontIndex);
  const dragX = useSharedValue(0);
  const ease = useSharedValue(0);
  const fly = useSharedValue(0);
  const flyRot = useSharedValue(0);
  const flight = useSharedValue(IDLE);
  /** Each swap gets a number; a timer from an older swap does nothing. */
  const generation = useSharedValue(0);
  const nudgeX = useSharedValue(0);
  const cross = useSharedValue(1);
  /** The height of the cards themselves, which follows whichever card is in front. */
  const stackH = useSharedValue(0);
  /** The height the deck is heading for, so one aim is set per change of mind. */
  const heightTarget = useSharedValue(0);
  /** A drag already asked the deck to size up for the card coming forward. */
  const aimed = useSharedValue(false);

  // The throw has to clear the card it is leaving from; the screen is always wider than the card.
  const travel = Math.max(winW, 240);

  const activeFront = two ? shown : 0;
  /** The tallest the deck may stand: a card taller than this scrolls or clips inside its frame. */
  const cap = Math.max((two ? STACK_FRACTION : SOLO_FRACTION) * (winH > 0 ? winH : 0), MIN_CAP);
  const contentRef = useAnimatedRef<Animated.View>();
  const readySv = useSharedValue(false);
  const capSv = useSharedValue(cap);
  const clampSv = useSharedValue(false);
  const reduceSv = useSharedValue(reduce ? 1 : 0);
  /** Frames left in the current content scan window, started by each React commit. */
  const scanFrames = useSharedValue(0);
  /** Last UI-thread height of the front content layer. */
  const layerH = useSharedValue(0);

  useEffect(() => {
    capSv.set(cap);
    reduceSv.set(reduce ? 1 : 0);
  }, [cap, reduce, capSv, reduceSv]);

  useEffect(() => {
    clampSv.set(Boolean(cards[activeFront]?.clampToDeck));
  }, [cards, activeFront, clampSv]);

  /** First card measured: adopt its height unchanged so the animated frame moves nothing. */
  const acceptBootstrap = useCallback(
    (height: number) => {
      if (!Number.isFinite(height) || height <= MIN_ADOPT || readyRef.current) return;
      readyRef.current = true;
      heightTarget.set(height);
      stackH.set(height);
      readySv.set(true);
      setReady(true);
    },
    [heightTarget, stackH, readySv]
  );

  /** Front-card content height, capped. Cards differ, so the deck wears the front card's height. */
  const targetFor = useCallback(
    (index: number) => {
      const spec = cards[index];
      const content = spec ? naturals[spec.key] ?? 0 : 0;
      const natural = content > 0 ? pad(content) : 0;
      return natural > 0 ? Math.min(natural, cap) : 0;
    },
    [cards, naturals, cap]
  );
  const frontHeight = targetFor(activeFront);

  /** Animate the deck to a card's height: opening is slower than closing, first measure instant. */
  const aimHeight = useCallback(
    (target: number, force = false) => {
      if (target <= 0) return;
      // Re-aiming an unchanged target restarts the ease.
      const current = stackH.get();
      if (!force && Math.abs(heightTarget.get() - target) < 1) return;
      const grow = target > current;
      heightTarget.set(target);
      stackH.set(
        current > 0 && !reduce
          ? withTiming(target, { duration: grow ? GROW_MS : SHRINK_MS, easing: HEIGHT_EASE })
          : target
      );
    },
    [reduce, stackH, heightTarget]
  );

  const report = useCallback(
    (key: string, contentHeight: number) => {
      setNaturals((prev) => (prev[key] === contentHeight ? prev : { ...prev, [key]: contentHeight }));
      if (!readyRef.current || contentHeight <= 0 || cards[activeFront]?.key !== key) return;
      // Mid-swap reports still record the natural; the landing aim sizes the deck.
      if (flight.get() !== IDLE) return;
      aimHeight(Math.min(pad(contentHeight), cap));
    },
    [cards, activeFront, cap, aimHeight, flight]
  );

  /** Measure the front content on the UI thread to start resizing on the layout frame itself. */
  const scan = useCallback(() => {
    "worklet";
    if (scanFrames.get() <= 0) return;
    scanFrames.set(scanFrames.get() - 1);
    if (!readySv.get()) return;
    const box = measure(contentRef);
    if (!box || !(box.height > 0)) return;
    if (Math.abs(box.height - layerH.get()) < 0.5) return;
    // Content sizing waits while a swipe is aiming the deck at the incoming card.
    if (flight.get() !== IDLE || Math.abs(dragX.get()) > 1) return;
    // A deck-clamped card echoes the deck height; its natural comes from report().
    if (clampSv.get()) return;
    layerH.set(box.height);
    scanFrames.set(0);
    const target = Math.min(box.height, capSv.get());
    if (Math.abs(heightTarget.get() - target) < 1) return;
    const current = stackH.get();
    if (current <= 0) return;
    const grow = target > current;
    heightTarget.set(target);
    stackH.set(
      reduceSv.get() ? target : withTiming(target, { duration: grow ? GROW_MS : SHRINK_MS, easing: HEIGHT_EASE })
    );
  }, [scanFrames, contentRef, readySv, layerH, flight, dragX, capSv, heightTarget, stackH, reduceSv, clampSv]);
  const scanLoop = useFrameCallback(scan, false);
  const scanTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Scan the next frames after each commit for a changed card height.
  useEffect(() => {
    if (!readyRef.current) return;
    scanFrames.set(120);
    scanLoop.setActive(true);
    if (scanTimer.current) clearTimeout(scanTimer.current);
    scanTimer.current = setTimeout(() => {
      scanTimer.current = null;
      scanLoop.setActive(false);
    }, 1200);
  });

  useEffect(() => () => {
    if (scanTimer.current) clearTimeout(scanTimer.current);
  }, []);

  // Nothing to aim at until the bootstrap card has given the deck its first real height; the
  // handoff lands the deck already wearing it, so this effect only moves it for later changes.
  useEffect(() => {
    if (!ready) return;
    aimHeight(frontHeight);
  }, [aimHeight, frontHeight, ready]);

  // Card-height fallback when the chrome layout event is lost.
  useEffect(() => {
    if (readyRef.current || frontHeight <= 0) return;
    acceptBootstrap(frontHeight);
  }, [frontHeight, acceptBootstrap]);

  // Lost height after an interrupted animation or NaN: use the bootstrap card.
  useEffect(() => {
    if (!ready || stackH.get() > 0) return;
    const t = setTimeout(() => {
      readyRef.current = false;
      readySv.set(false);
      setReady(false);
    }, 0);
    return () => clearTimeout(t);
  }, [ready, stackH, readySv]);

  /**
   * Re-state the front card's height on focus; an interrupted resize is never corrected otherwise.
   */
  const lastRemeasure = useRef(remeasure);
  useEffect(() => {
    if (remeasure === lastRemeasure.current) return;
    lastRemeasure.current = remeasure;
    if (!readyRef.current) {
      // Refocus before first layout: remount the bootstrap card to re-fire its layout event.
      setBootAttempt((n) => n + 1);
      return;
    }
    aimHeight(targetFor(two ? shown : 0), true);
  }, [remeasure, aimHeight, targetFor, shown, two]);

  /** A swap is likely: size for the incoming card once per drag, not once per frame. */
  const aimAway = useCallback(() => {
    aimHeight(targetFor(1 - frontSv.get()));
  }, [aimHeight, frontSv, targetFor]);

  /** The drag came back: the front card keeps the height it has. */
  const aimHome = useCallback(() => {
    aimHeight(targetFor(frontSv.get()));
  }, [aimHeight, frontSv, targetFor]);

  /** The stack's own box: the cards, plus the edge of the one behind them. */
  const stackStyle = useAnimatedStyle(() => {
    const height = stackH.get();
    const safe = Number.isFinite(height) && height > 0 ? height : 1;
    return { height: safe + (two ? PEEK : 0) };
  });

  /**
   * One full swap: the front card leaves, the next arrives, and the thrown card returns behind.
   * Runs on the UI thread; timers bow out if a newer swap starts.
   */
  const runSwap = useCallback(
    (next: number, dir: number, from: number) => {
      if (!two || next === frontSv.get()) return;
      if (flight.get() === LEAVING || flight.get() === RETURNING) return;
      const mine = generation.get() + 1;
      generation.set(mine);
      // The deck sizes for the card coming forward as the throw starts. A slow drag has aimed this
      // already; a flick that outran the drag aims here.
      if (!reduce) aimHeight(targetFor(next));
      flight.set(LEAVING);
      setSwapping(true);

      const land = () => {
        if (generation.get() !== mine) return;
        frontSv.set(next);
        setShown(next);
      };
      const settle = () => {
        dragX.set(0);
        ease.set(0);
        fly.set(0);
        flyRot.set(0);
      };
      const done = () => {
        if (generation.get() !== mine) return;
        flight.set(IDLE);
        // Shared swap fade: the rest state must restore full opacity.
        cross.set(1);
        setSwapping(false);
        // The swap is over: wear the new front card's true height, even if the aim at the start
        // of the throw saw a stale report.
        aimHeight(targetFor(frontSv.get()));
        haptics.light();
        const i = frontSv.get();
        AccessibilityInfo.announceForAccessibility(`${cards[i]?.label ?? "Card"}, ${i + 1} of ${cards.length}`);
      };

      if (reduce) {
        // No travel: the front card fades, the order flips underneath, the new one fades in.
        cross.set(withTiming(0, { duration: 150, easing: Easing.out(Easing.quad) }));
        setTimeout(() => {
          if (generation.get() !== mine) return;
          settle();
          land();
          cross.set(withTiming(1, { duration: 170, easing: Easing.in(Easing.quad) }));
          setTimeout(done, 190);
        }, 160);
        return;
      }

      fly.set(from);
      flyRot.set(from * TILT);
      dragX.set(0);
      fly.set(withTiming(dir * travel * 1.25, { duration: THROW_MS, easing: THROW_EASE }));
      flyRot.set(withTiming(dir * 12, { duration: THROW_MS, easing: THROW_EASE }));
      ease.set(withTiming(1, { duration: FLIP_AT, easing: Easing.out(Easing.cubic) }));
      setTimeout(() => {
        if (generation.get() !== mine) return;
        // Behind the arriving card now: hand it the front and bring the thrown one home.
        flight.set(RETURNING);
        ease.set(0);
        land();
        fly.set(withTiming(0, { duration: SLIDE_MS, easing: SLIDE_EASE }));
        flyRot.set(withTiming(0, { duration: SLIDE_MS, easing: SLIDE_EASE }));
      }, FLIP_AT);
      setTimeout(done, FLIP_AT + SLIDE_MS);
    },
    [two, reduce, travel, cards, aimHeight, targetFor, generation, flight, frontSv, dragX, ease, fly, flyRot, cross]
  );

  /** A release that carried: the person chose, and their choice is the front from here. */
  const launch = useCallback(
    (next: number, dir: number, from: number) => {
      onFrontChange(next);
      runSwap(next, dir, from);
    },
    [onFrontChange, runSwap]
  );

  const pan = Gesture.Pan()
    .enabled(two && !swapping)
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    .onUpdate((e) => {
      "worklet";
      if (flight.get() !== IDLE) return;
      dragX.set(e.translationX);
      ease.set(Math.min(Math.abs(e.translationX) / (0.5 * Math.max(width, 1)), 1));
      // Past the throw line a release carries: let the deck size itself for the card coming forward.
      if (!aimed.get() && Math.abs(e.translationX) > width * THROW_FRACTION) {
        aimed.set(true);
        scheduleOnRN(aimAway);
      }
    })
    .onEnd((e) => {
      "worklet";
      if (flight.get() !== IDLE) return;
      const dx = e.translationX;
      const far = Math.abs(dx) > width * THROW_FRACTION;
      const flick = Math.abs(e.velocityX) > FLING_SPEED && Math.abs(dx) > FLING_MIN;
      if (far || flick) {
        flight.set(RELEASED);
        scheduleOnRN(launch, 1 - frontSv.get(), dx >= 0 ? 1 : -1, dx);
        return;
      }
      dragX.set(withSpring(0, SPRING_BACK));
      ease.set(withSpring(0, SPRING_BACK));
    })
    .onFinalize(() => {
      "worklet";
      const wasAimed = aimed.get();
      aimed.set(false);
      // Cancelled (the page took the touch, or nothing was thrown): the card comes home.
      if (flight.get() !== IDLE) return;
      dragX.set(withSpring(0, SPRING_BACK));
      ease.set(withSpring(0, SPRING_BACK));
      // Sizing the deck ahead is undone with the drag, so nothing moves that did not happen.
      if (wasAimed) scheduleOnRN(aimHome);
    });

  // A swap the screen decided — a meal came due, a card was cleared: same motion, no pick.
  // Started from a timer because the swap itself tells React one is running; the effect re-runs
  // when it lands, so a decision made mid-swap is never lost.
  useEffect(() => {
    if (swapping || !two || flight.get() !== IDLE || frontSv.get() === frontIndex) return;
    const t = setTimeout(() => runSwap(frontIndex, -1, 0), 0);
    return () => clearTimeout(t);
  }, [swapping, two, frontIndex, flight, frontSv, runSwap]);

  // At rest the deck is opaque even if a reduce-motion fade was cut short.
  useEffect(() => {
    if (swapping || flight.get() !== IDLE) return;
    cross.set(1);
  }, [swapping, flight, cross]);

  // The one-time nudge, once the screen has settled and nothing is touching the stack.
  useEffect(() => {
    if (!nudgePending || reduce || !two) return;
    const t = setTimeout(() => {
      if (flight.get() !== IDLE || Math.abs(dragX.get()) > 1) return;
      AsyncStorage.setItem(NUDGE_KEY, "1").catch(() => {});
      nudgeX.set(
        withSequence(
          withTiming(-28, { duration: 260, easing: Easing.out(Easing.cubic) }),
          withTiming(0, { duration: 460, easing: Easing.out(Easing.back(1.7)) })
        )
      );
    }, 900);
    return () => clearTimeout(t);
  }, [nudgePending, reduce, two, flight, dragX, nudgeX]);

  return (
    <View style={styles.root}>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[styles.stack, ready ? stackStyle : null, !ready && two ? styles.stackBootstrap : null]}
          onLayout={(e) => {
            const next = e.nativeEvent.layout.width;
            if (!Number.isFinite(next) || next <= 0) return;
            setWidth((current) => (Math.abs(current - next) < 0.5 ? current : next));
          }}
        >
          {width > 0
            ? cards.map((spec, index) => {
                // Before the deck knows its height only the front card draws, in flow: it is the
                // card's own height there, and the back card has nowhere to peek from yet.
                if (!ready && index !== activeFront) return null;
                return (
                  <StackCard
                    key={`${spec.key}:${bootAttempt}`}
                    spec={spec}
                    index={index}
                    front={index === activeFront}
                    solo={!two}
                    bootstrap={!ready}
                    cap={cap}
                    onBootstrapLayout={acceptBootstrap}
                    heightSv={stackH}
                    width={width}
                    radius={radius}
                    frontSv={frontSv}
                    dragX={dragX}
                    ease={ease}
                    fly={fly}
                    flyRot={flyRot}
                    flight={flight}
                    nudgeX={nudgeX}
                    cross={cross}
                    onReport={(h) => report(spec.key, h)}
                    measureRef={index === activeFront ? contentRef : undefined}
                  />
                );
              })
            : null}
        </Animated.View>
      </GestureDetector>
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: "100%", alignSelf: "stretch" },
  stack: { position: "relative" },
  /** Still room for the card behind while the deck has no height to lay it under. */
  stackBootstrap: { paddingBottom: PEEK },
  card: { position: "absolute", top: 0, left: 0 },
  /** In flow and sized by its content, until the deck takes the height over. */
  cardBootstrap: { position: "relative" },
  chrome: {
    overflow: "hidden",
  },
  /** Full-pixel edge drawn above the card, outside its rounded clip. */
  edge: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1 },
  /** The card wears the deck's height; while bootstrapping it wears its own instead. */
  chromeFill: { flex: 1 },
  /** The card body, pinned to the card and free to be taller than the frame. */
  measure: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: PAD_H,
    paddingVertical: PAD_V,
  },
  /** The same body while bootstrapping: in flow, so the card's own height is the deck's. */
  measureBootstrap: { paddingHorizontal: PAD_H, paddingVertical: PAD_V },
  wash: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  footer: { marginTop: 10 },
});

export function CardStack(props: React.ComponentProps<typeof GlassCardStack>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassCardStack {...props} /> : <StandardCardStack {...props} />;
}
