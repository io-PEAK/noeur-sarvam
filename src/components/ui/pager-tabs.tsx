import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { AnimatedText } from "@/components/ui/app-text";
import Animated, {
  Easing,
  cancelAnimation,
  interpolateColor,
  runOnJS,
  runOnUI,
  scrollTo,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/typography";
import { useReduceMotion } from "@/components/ui/ai-status";
import { ClipViewport } from "@/components/ui/clip-viewport";
import { GlassFace } from "@/components/ui/liquid-glass";
import { PagerPageCtx, PageVisibleCtx } from "@/components/ui/page-visible";
import { haptics } from "@/lib/haptics";

/**
 * Analyze pager: labelled tab row over a page-snapping horizontal scroll view. Pages slide
 * natively at full size and opacity; the pill follows the scroll offset, not taps. All four
 * pages stay mounted after a short warm-up, so a tab tap never has to build a page while the
 * glide is running. Each page reports its offset, driving the collapsing header. Pages are
 * separated by a gutter, so their cards never touch mid-swipe.
 */

export interface PagerTab {
  key: string;
  label: string;
}

/** The page viewport height, so cards can reveal against their fold without threading the
 *  measured height through every page builder. */
export const PageHeightCtx = React.createContext(0);

/** Keep the horizontal pager still for a beat after the page scrolls vertically: a vertical
 *  drag always carries some sideways component, and the paging ScrollView would otherwise
 *  steal it and flip to the neighbouring tab. */
const VERTICAL_HOLD_MS = 240;

/** What callers (deep links, the Home streak chip) can do to the pager from outside. */
export interface PagerHandle {
  /** Glide to a page exactly the way a tap on its tab would. */
  goTo: (index: number) => void;
  /** Scroll a page's own vertical scroller, to open straight onto a card. */
  scrollPageTo: (index: number, y: number, animated?: boolean) => void;
}

interface SegmentedPagerProps {
  tabs: readonly PagerTab[];
  /** The settled page, owned by the caller so header/content can react to it. */
  active: number;
  onActive: (index: number) => void;
  /** Vertical offset of the active page's scroll view (0 when it is at its top). */
  scrollY: SharedValue<number>;
  /** Extra room at the bottom of every page so content clears the floating tab bar. */
  bottomPad: number;
  /** Close any open chart tip when a drag starts. */
  onDragStart?: () => void;
  /** Fires when a tap-driven glide lands — used to chain a reveal animation. */
  onGlideEnd?: () => void;
  /** Optional lucide icons shown (fading in) on the active tab only. */
  icons?: React.ComponentType<{ size?: number; color?: string; active?: boolean }>[];
  /** Bumped by the screen when it regains focus. The page is already active in that case,
   *  so without it the charts would stay settled after a trip to another tab. */
  focusTick?: number;
  /** `replay` is 0 for pager pages: their charts hold their finished values on return. */
  renderPage: (index: number, active: boolean, replay: number) => React.ReactNode;
}

const PAD = 4;

const SNAP = { stiffness: 420, damping: 35, mass: 0.85 };

/** Gutter between pages, only visible while a swipe is in flight: at rest the viewport is exactly
 *  one page wide. Matching the page's own side gutter keeps two pages from reading as one card
 *  when they pass each other. */
const PAGE_GAP = 28;

/** Shared-value writes live in module scope: the compiler lint (`react-hooks/immutability`)
 *  forbids mutating hook-owned values and props inline. These two run on the UI thread. */
function setActive(activeSV: SharedValue<number>, index: number) {
  'worklet';
  activeSV.value = index;
}

/** Only the visible page owns the header's scroll value. */
function ownScroll(scrollY: SharedValue<number>, y: number) {
  'worklet';
  scrollY.value = y;
}

/** Records the finger-driven offset without writing a shared value inline. */
function trackScroll(scrollX: SharedValue<number>, x: number) {
  'worklet';
  scrollX.value = x;
}

/** Locks the horizontal pager for a beat and re-arms on every vertical frame. */
function armVerticalBusy(verticalBusy: SharedValue<number>) {
  'worklet';
  verticalBusy.value = 1;
  verticalBusy.value = withTiming(0, { duration: VERTICAL_HOLD_MS, easing: Easing.linear });
}

function pressTo(s: SharedValue<number>, to: number, reduce: boolean) {
  s.value = reduce ? to : withSpring(to, { damping: 18, stiffness: 180 });
}

/** Animated scroll position driven by taps. Animating from the current offset on the UI thread
 *  avoids Android's native smooth-scroll delay, and the index commits on landing so the page
 *  rebuild never stalls the motion. */
function startGlide(
  glideX: SharedValue<number>,
  scrollX: SharedValue<number>,
  to: number,
  reduce: boolean,
  spring: boolean,
  onEnd: () => void,
) {
  'worklet';
  glideX.value = scrollX.value;
  if (reduce) {
    glideX.value = to;
    onEnd();
    return;
  }
  if (spring) {
    glideX.value = withSpring(to, SNAP, (finished) => {
      if (finished) onEnd();
    });
    return;
  }
  glideX.value = withTiming(to, { duration: 280, easing: Easing.out(Easing.cubic) }, (finished) => {
    if (finished) onEnd();
  });
}

/** Lift writes live in a plain function: the compiler lint forbids mutating hook-owned values inline. */
function startLift(lift: SharedValue<number>) {
  lift.value = withSequence(withTiming(1, { duration: 90 }), withTiming(0, { duration: 225 }));
}

/** Tab cell: label plus the press spring (damping 18 / stiffness 180) the rest of the app uses. */
function TabCell({ label, on, onPress, scrollX, index, step, Icon }: { label: string; on: boolean; onPress: () => void; scrollX: SharedValue<number>; index: number; step: number; Icon?: React.ComponentType<{ size?: number; color?: string; active?: boolean }> }) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const s = useSharedValue(1);
  const press = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  const labelStyle = useAnimatedStyle(() => {
    const f = step > 0 ? scrollX.value / step : 0;
    const dist = Math.abs(f - index);
    // Fade across the whole step. A hard cutoff snaps the colour and icon, so the tab just left
    // blinks.
    const t = Math.min(Math.max(1 - dist, 0), 1);
    return { color: interpolateColor(t, [0, 1], [c.textSecondary, c.glass ? c.onAccent : c.navPill.ink]) };
  });
  const iconStyle = useAnimatedStyle(() => {
    const f = step > 0 ? scrollX.value / step : 0;
    const dist = Math.abs(f - index);
    const t = Math.min(Math.max(1 - dist, 0), 1);
    return { opacity: t, transform: [{ scale: 0.6 + 0.4 * t }] };
  });
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => pressTo(s, 0.94, reduce)}
      onPressOut={() => pressTo(s, 1, reduce)}
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      style={[styles.cell, c.glass ? { height: 36 } : null]}
    >
      <Animated.View style={[press, { flexDirection: "row", alignItems: "center", gap: 6 }]}>
        {Icon && (
          <Animated.View style={[styles.tabIcon, iconStyle]}>
            <Icon size={13} color={c.glass ? c.onAccent : c.navPill.ink} active={on} />
          </Animated.View>
        )}
        <AnimatedText numberOfLines={1} style={[styles.label, labelStyle, { fontWeight: "600" }, c.glass ? { fontSize: 13.5 } : null]}>
          {label}
        </AnimatedText>
      </Animated.View>
    </Pressable>
  );
}

/** 1 while this index is the committed page. Deriving it from the committed index instead of
 *  the scroll offset means counters, rings and bars start after the slide has landed, not while
 *  it is still moving — those entrance animations were the frames dropped in every switch. */
function PageVisibility({
  index,
  activeSV,
  children,
}: {
  index: number;
  activeSV: SharedValue<number>;
  children: React.ReactNode;
}) {
  const pageVisible = useDerivedValue(() => (activeSV.value === index ? 1 : 0));
  return <PageVisibleCtx.Provider value={pageVisible as SharedValue<number>}>{children}</PageVisibleCtx.Provider>;
}

function PagerPage({
  index,
  width,
  height,
  scrollY,
  activeSV,
  verticalBusy,
  bottomPad,
  onDragStart,
  scrollRef,
  children,
}: {
  index: number;
  width: number;
  height: number;
  scrollY: SharedValue<number>;
  activeSV: SharedValue<number>;
  verticalBusy: SharedValue<number>;
  bottomPad: number;
  onDragStart?: () => void;
  scrollRef?: React.Ref<Animated.ScrollView>;
  children: React.ReactNode;
}) {
  const handler = useAnimatedScrollHandler({
    onBeginDrag: () => {
      // The finger is moving vertically: lock the horizontal pager before its own slop can
      // steal the gesture. This fires on the UI thread alongside the native scroll.
      armVerticalBusy(verticalBusy);
    },
    onScroll: (e) => {
      // A hidden neighbour scrolling on its own (rare, but possible mid-swipe)
      // must not move the header.
      if (activeSV.value !== index) return;
      ownScroll(scrollY, e.contentOffset.y);
      // Every vertical frame re-arms the hold. The pager only unlocks once the page has
      // been still for a moment, so a diagonal vertical drag can never page sideways.
      armVerticalBusy(verticalBusy);
    },
  });
  return (
    <Animated.View style={{ width, height }}>
      <Animated.ScrollView
        ref={scrollRef}
        style={styles.pageScroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        onScroll={handler}
        onScrollBeginDrag={onDragStart}
        scrollEventThrottle={16}
      >
        {children}
      </Animated.ScrollView>
    </Animated.View>
  );
}

export const SegmentedPager = forwardRef<PagerHandle, SegmentedPagerProps>(function SegmentedPager(
  { tabs, active, onActive, scrollY, bottomPad, onDragStart, onGlideEnd, icons, focusTick, renderPage },
  handleRef,
) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const { width: winW, height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [w, setW] = useState(0);
  const [h, setH] = useState(0);
  // Until the rail is measured, draw the open page at the window size so the first visit is not an empty ground.
  const drawW = w > 0 ? w : Math.max(Math.min(winW - 40, 560), 1);
  const drawH = h > 0 ? h : Math.max(winH - insets.top - 210, 1);
  // Page pitch: one page plus the gutter that only appears while sliding. Every offset the
  // pager writes or reads is in these units, so snapping always lands exactly on a page.
  const step = w > 0 ? w + PAGE_GAP : 0;
  const scrollX = useSharedValue(0);
  const lift = useSharedValue(0);
  const activeSV = useSharedValue(active);
  // >= 0 while a tap-driven glide is in flight: the halfway crossing must not commit
  // the pages it passes over, only the one the user asked for.
  const glideTo = useSharedValue(-1);
  // Native scroll events are only trusted while a finger is down. A tap glide owns the
  // offset itself; a layout pass can report 0 and would otherwise flash the old tab.
  const dragging = useSharedValue(false);
  // 1 while a page is scrolling vertically. Applied as a native prop on the UI thread, so
  // the pager locks before a vertical drag can cross its horizontal touch slop.
  const verticalBusy = useSharedValue(0);
  const pagerProps = useAnimatedProps(() => ({ scrollEnabled: verticalBusy.value === 0 }));
  const ref = useAnimatedRef<Animated.ScrollView>();
  // Shared scroll offset. scrollTo() reads it every frame on the UI thread, independent of JS
  // work.
  const glideX = useSharedValue(0);
  const isWeb = Platform.OS === "web";
  useAnimatedReaction(
    () => glideX.value,
    (x, prev) => {
      'worklet';
      // Skip the mount pass. After that, the pill and page follow the glide itself, not the
      // native scroll event, which made the tap lag.
      if (prev === null) return;
      scrollX.value = x;
      if (!isWeb) scrollTo(ref, x, 0, false);
    },
  );
  // One vertical scroller per mounted page, so the outside can scroll a page it names.
  const pageScrolls = useRef<(Animated.ScrollView | null)[]>([]);
  const scrollRefs = useMemo(
    () =>
      tabs.map((_, i) => (node: Animated.ScrollView | null) => {
        pageScrolls.current[i] = node;
      }),
    [tabs],
  );
  // A goTo that arrived before the rail had been measured: commit the page now, resolve
  // the horizontal scroll the moment the width is known.
  const pendingGo = useRef<number | null>(null);
  // Pages past the active neighbour mount during the first quiet moment, not at tap time.
  // Building a cold page inside a gesture was the biggest frame drop in a tab switch.
  const [warm, setWarm] = useState(false);

  useEffect(() => {
    if (h <= 0) return;
    const id = setTimeout(() => setWarm(true), 500);
    return () => clearTimeout(id);
  }, [h]);

  useEffect(() => {
    setActive(activeSV, active);
  }, [active, activeSV]);

  // Set when a glide has already settled, so the scroll event and the timing callback
  // don't both rebuild the page.
  const landed = useRef(-1);
  // The settled page. A tap keeps this put until the glide lands, the same way the
  // Daily/Week/Month pill moves first and only then rebuilds its charts.
  const finishGlide = useCallback((i: number) => {
    if (landed.current === i) return;
    landed.current = i;
    // A glide can lose its native scroll to a competing gesture even though the JS side
    // completed. Put the pager on the page the rail just committed, so the visible page
    // and the selected tab can never stay split.
    if (step > 0) ref.current?.scrollTo({ x: i * step, y: 0, animated: false });
    onActive(i);
    onGlideEnd?.();
  }, [step, ref, onActive, onGlideEnd]);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      if (dragging.value) trackScroll(scrollX, e.contentOffset.x);
      if (step <= 0 || glideTo.value >= 0 || dragging.value) return;
      // Commit only a page the scroll has come to rest on. Committing at the halfway point
      // rebuilt every page in the middle of the drag; the rail already follows scrollX, so
      // nothing on screen needs the state change until the page lands.
      const x = scrollX.value;
      const idx = Math.round(x / step);
      const clamped = Math.max(Math.min(idx, tabs.length - 1), 0);
      if (clamped !== activeSV.value && Math.abs(x - idx * step) < 1) {
        setActive(activeSV, clamped);
        runOnJS(onActive)(clamped);
      }
    },
    onBeginDrag: () => {
      dragging.value = true;
      // A drag cancels any tap glide so the scroll follows the finger.
      if (glideTo.value >= 0) {
        glideTo.value = -1;
        cancelAnimation(glideX);
      }
    },
    onEndDrag: (e) => {
      const vx = e.velocity?.x ?? 0;
      if (Math.abs(vx) >= 0.05) return;
      // No fling: the snap will settle on the nearest page. Commit it before the snap so the
      // header and accessibility state are ready when it lands.
      dragging.value = false;
      if (step <= 0 || glideTo.value >= 0) return;
      const idx = Math.round(scrollX.value / step);
      const clamped = Math.max(Math.min(idx, tabs.length - 1), 0);
      if (clamped !== activeSV.value) {
        setActive(activeSV, clamped);
        runOnJS(onActive)(clamped);
      }
    },
    onMomentumBegin: () => {
      dragging.value = true;
    },
    onMomentumEnd: (e) => {
      dragging.value = false;
      if (step <= 0 || glideTo.value >= 0) return;
      const idx = Math.round(e.contentOffset.x / step);
      const clamped = Math.max(Math.min(idx, tabs.length - 1), 0);
      if (clamped !== activeSV.value) {
        setActive(activeSV, clamped);
        runOnJS(onActive)(clamped);
      }
    },
  });

  const pick = useCallback((i: number) => {
    // `active` is the settled page. Mid-glide, the shared target is the one a second tap
    // should compare against, so tapping back still reverses.
    if (i === (glideTo.value >= 0 ? glideTo.value : active)) return;
    haptics.select();
    landed.current = -1;
    // The destination is already mounted (all pages warm up after first layout), so the
    // glide can start without a React render. Only the shared target is written here.
    commitGlideTarget(glideTo, i);
    const land = () => {
      'worklet';
      scrollX.value = i * step;
      glideTo.value = -1;
      setActive(activeSV, i);
      runOnJS(finishGlide)(i);
    };
    if (Platform.OS === "web") ref.current?.scrollTo({ x: i * step, animated: !reduce });
    if (c.glass && !reduce) startLift(lift);
    runOnUI(startGlide)(glideX, scrollX, i * step, reduce, c.glass, land);
  }, [step, reduce, active, activeSV, finishGlide, glideTo, glideX, scrollX, ref, c.glass, lift]);

  const goTo = useCallback((i: number) => {
    if (i === (glideTo.value >= 0 ? glideTo.value : active)) return;
    // A tab tap is a page change like a drag: close any open chart tip before the glide.
    onDragStart?.();
    // Normally every page is warm, so the glide starts with no render. A tap inside the
    // first half-second of the screen's life mounts the rest; the glide still owns the frame.
    if (!warm) setWarm(true);
    if (w <= 0) {
      // Too early to glide: commit the page now and scroll once the rail is measured.
      pendingGo.current = i;
      setActive(activeSV, i);
      onActive(i);
      return;
    }
    pick(i);
  }, [w, warm, active, activeSV, onActive, pick, glideTo, onDragStart]);

  useEffect(() => {
    if (step > 0 && pendingGo.current !== null) {
      const i = pendingGo.current;
      pendingGo.current = null;
      if (Platform.OS === "web") ref.current?.scrollTo({ x: i * step, animated: !reduce });
      else runOnUI(startGlide)(glideX, scrollX, i * step, reduce, c.glass, () => {
        'worklet';
        scrollX.value = i * step;
        glideTo.value = -1;
        setActive(activeSV, i);
        runOnJS(finishGlide)(i);
      });
    }
  }, [step, reduce, glideX, scrollX, ref, glideTo, activeSV, finishGlide, c.glass]);

  useImperativeHandle(handleRef, () => ({
    goTo,
    scrollPageTo: (i: number, y: number, animated = !reduce) => {
      pageScrolls.current[i]?.scrollTo({ y: Math.max(y, 0), animated });
    },
  }), [goTo, reduce]);

  // The pill is inset the same amount on both sides of its cell, so it sits dead-centre under
  // the label at rest and while it glides.
  const pad = c.glass ? 3 : PAD;
  const inset = c.glass ? 0 : 4;
  const cellW = w > 0 ? (w - pad * 2) / tabs.length : 0;
  const indicator = useAnimatedStyle(() => {
    const frac = step > 0 ? scrollX.value / step : 0;
    return {
      transform: [{ translateX: pad + inset + frac * cellW }, { scaleX: 1 + lift.value * 0.15 }, { scaleY: 1 + lift.value * 0.29 }],
      shadowOpacity: lift.value * 0.24,
    };
  });

  return (
    <View style={styles.root}>
      <View style={[styles.rail, { backgroundColor: c.glass ? "transparent" : c.background, padding: pad }]} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
        {cellW > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pill,
              {
                top: pad,
                bottom: pad,
                width: Math.max(cellW - inset * 2, 0),
                backgroundColor: c.glass ? c.accent : c.navPill.fill,
                borderColor: c.navPill.rim,
                borderWidth: c.glass ? 0 : 1,
                borderRadius: c.glass ? 19 : 18,
              },
              indicator,
            ]}
          >
            {c.glass ? <GlassFace kind="ink" radius={18} /> : null}
          </Animated.View>
        )}
        {tabs.map((t, i) => (
          <TabCell key={t.key} label={t.label} on={i === active} onPress={() => goTo(i)} scrollX={scrollX} index={i} step={step} Icon={icons?.[i]} />
        ))}
      </View>

      {/* The page area. Its height is measured once: the collapsing header changes it by
          22px as a page scrolls, and re-measuring every frame would re-render every page. */}
      <ClipViewport
        style={styles.viewport}
        onLayout={(e) => {
          const next = Math.floor(e.nativeEvent.layout.height);
          setH((prev) => (prev > 0 && Math.abs(next - prev) < 40 ? prev : next));
        }}
      >
        <Animated.ScrollView
          ref={ref}
          horizontal
          // The gutter needs explicit intervals: `pagingEnabled` alone snaps on the viewport
          // width, which puts each page flush against its neighbour. Native ignores paging when
          // snapToInterval is present; web still uses it for its CSS scroll snap.
          snapToInterval={step > 0 ? step : undefined}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          animatedProps={pagerProps}
          onScroll={onScroll}
          scrollEventThrottle={16}
        >
          {tabs.map((t, i) => {
              // Active page and its neighbour paint immediately; the rest mount once the
              // screen is idle, so a tap to any tab glides over an already-built page.
              // Before the rail is measured, only the open page draws, at the window's size.
              const near = w > 0 && h > 0 ? warm || Math.abs(i - active) <= 1 : i === active;
              // The slot itself never changes, so a long jump cannot reset the scroll offset.
              // Resetting it to 0 is what flashed the tab being left.
              return (
                <View key={t.key} style={{ width: drawW, height: drawH, marginRight: i < tabs.length - 1 ? PAGE_GAP : 0 }}>
                  {near && (
                    <PageVisibility index={i} activeSV={activeSV}>
                      <PageSlot index={i} active={i === active} focusTick={focusTick} width={drawW} height={drawH} scrollY={scrollY} activeSV={activeSV} verticalBusy={verticalBusy} bottomPad={bottomPad} onDragStart={onDragStart} scrollRef={scrollRefs[i]}>
                        {renderPage}
                      </PageSlot>
                    </PageVisibility>
                  )}
                </View>
              );
            })}
        </Animated.ScrollView>
      </ClipViewport>
    </View>
  );
});

function commitGlideTarget(glideTo: SharedValue<number>, i: number) {
  glideTo.value = i;
}

/** One page. `replay` stays 0: pager pages hold their finished charts instead of replaying
 *  them on every return. */
function PageSlot({
  index,
  active,
  focusTick,
  width,
  height,
  scrollY,
  activeSV,
  verticalBusy,
  bottomPad,
  onDragStart,
  scrollRef,
  children,
}: {
  index: number;
  active: boolean;
  focusTick?: number;
  width: number;
  height: number;
  scrollY: SharedValue<number>;
  activeSV: SharedValue<number>;
  verticalBusy: SharedValue<number>;
  bottomPad: number;
  onDragStart?: () => void;
  scrollRef?: React.Ref<Animated.ScrollView>;
  children: (index: number, active: boolean, replay: number) => React.ReactNode;
}) {
  const replay = 0;
  return (
    <PagerPage
      index={index}
      width={width}
      height={height}
      scrollY={scrollY}
      activeSV={activeSV}
      verticalBusy={verticalBusy}
      bottomPad={bottomPad}
      onDragStart={onDragStart}
      scrollRef={scrollRef}
    >
      <PageHeightCtx.Provider value={height}>
        <PagerPageCtx.Provider value={true}>{children(index, active, replay)}</PagerPageCtx.Provider>
      </PageHeightCtx.Provider>
    </PagerPage>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, marginTop: 4 },
  rail: { flexDirection: "row", padding: PAD, borderRadius: 22, marginTop: 8, marginBottom: 8 },
  pill: { position: "absolute", top: PAD, bottom: PAD, left: 0, borderRadius: 18, borderWidth: 1, shadowColor: "#000", shadowRadius: 5, shadowOffset: { width: 0, height: 3 } },
  tabIcon: { },
  cell: { flex: 1, height: 38, alignItems: "center", justifyContent: "center", zIndex: 1, flexDirection: "row", gap: 4, paddingHorizontal: 6 },
  label: { ...TYPE.tabLabel, fontSize: 13 },
  viewport: { flex: 1 },
  pageScroll: { flex: 1 },
});
