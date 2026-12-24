import { GlassFace } from "@/components/ui/liquid-glass";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AppState,
  Image,
  InteractionManager,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import {
  Tabs,
  TabList,
  TabTrigger,
  defaultTabsSlotRender,
  useTabSlot,
  type TabTriggerSlotProps,
} from "expo-router/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeInUp,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import {
  ArrowLeftRight,
  CalendarDays,
  ChartNoAxesColumn,
  Plus,
  Star,
  Trash2,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react-native";
import { usePathname, useRouter, type Href } from "expo-router";
import { overlayCover, useDockHeld, useRouteHidesDock } from "@/components/dock-visibility";
import { useDockSelection, type DockSelection } from "@/components/dock-selection";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/typography";
import { QuickLogSheet } from "@/components/quick-log-sheet";
import { WeightSheet } from "@/components/weight-sheet";
import { WaterSheet } from "@/components/water-sheet";
import { ChatModal } from "@/components/chat-modal";
import { FeedbackPrompt } from "@/components/feedback-prompt";
import { FeedbackSheet } from "@/components/feedback-sheet";
import { GlowCloud, type GlowCloudHandle } from "@/components/ui/glow-cloud";
import { UpdateReadyChip } from "@/components/ui/update-ready-chip";
import { useUpdates } from "@/updates/update-context";
import { haptics } from "@/lib/haptics";
import { recordFeedbackUsage } from "@/lib/feedback";
import { ScreenOpacityCtx } from "@/components/ui/page-visible";
import { dismissKeyboard } from "@/hooks/use-keyboard-height";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

interface TabDef {
  name: "home" | "analyze" | "food" | "plans";
  href: "/" | "/analyze" | "/food" | "/plans";
  label: string;
  hint: string;
  Icon?: LucideIcon;
  /** Solid brand glyph that replaces the lucide outline. */
  png?: number;
}

const TABS: TabDef[] = [
  {
    name: "home",
    href: "/",
    label: "Home",
    hint: "Go to today’s overview",
    png: require("@/assets/images/tabIcons/home.png"),
  },
  {
    name: "analyze",
    href: "/analyze",
    label: "Analyze",
    hint: "See nutrition trends",
    Icon: ChartNoAxesColumn,
  },
  {
    name: "food",
    href: "/food",
    label: "Food",
    hint: "Browse and log meals",
    Icon: UtensilsCrossed,
  },
  {
    name: "plans",
    href: "/plans",
    label: "Plans",
    hint: "See the weekly plan",
    Icon: CalendarDays,
  },
];

const BAR_H = 54;
const PLUS = 50;
const GAP = 10;
const MAX_W = 520;
const SIDE = 16;
const EXPANSION = 1.9;
const GLIDE = { duration: 180, easing: Easing.out(Easing.cubic) };
const LEAD = { duration: 225, easing: Easing.bezier(0.22, 0.7, 0.25, 1) };
const FOLLOW = { duration: 395, easing: Easing.bezier(0.54, 0, 0.23, 1) };
const SHIFT = { duration: 310, easing: Easing.bezier(0.38, 0, 0.22, 1) };
const SNAP = { stiffness: 420, damping: 35, mass: 0.85 };
const LAST_TAB = TABS.length - 1;

type DockMotion = {
  start: SharedValue<number>;
  end: SharedValue<number>;
  weights: SharedValue<number[]>;
  unit: number;
  lift: SharedValue<number>;
  panning: SharedValue<number>;
  originAt: SharedValue<number>;
  originX: SharedValue<number>;
  hoverAt: SharedValue<number>;
  tabSpan: number;
  panningRef: React.MutableRefObject<boolean>;
  reduced: boolean;
  selecting: boolean;
  beginPan: (index: number) => void;
  hoverTab: (index: number) => void;
  commitTab: (index: number) => void;
};
function tabWeights(index: number) {
  "worklet";
  return [
    Number(index === 0),
    Number(index === 1),
    Number(index === 2),
    Number(index === 3),
  ];
}

/** Blend of neighbouring tab weights so the rail morphs under a sliding pill. */
function weightsAt(at: number) {
  "worklet";
  const i = Math.min(LAST_TAB, Math.max(0, Math.floor(at)));
  const f = Math.max(0, Math.min(1, at - i));
  if (at >= LAST_TAB) return [0, 0, 0, 1];
  return [
    i === 0 ? 1 - f : 0,
    i === 0 ? f : i === 1 ? 1 - f : 0,
    i === 1 ? f : i === 2 ? 1 - f : 0,
    i === 2 ? f : 0,
  ];
}

/** The tab the finger is on, before the navigator finishes opening it.
 *  Kept outside React so the pill moves without re-rendering screens. */
let pendingTab: string | null = null;
const pendingListeners = new Set<() => void>();

function setPendingTab(name: string | null) {
  if (pendingTab === name) return;
  pendingTab = name;
  pendingListeners.forEach((listener) => listener());
}

function usePendingTab() {
  return useSyncExternalStore(
    (listener) => {
      pendingListeners.add(listener);
      return () => pendingListeners.delete(listener);
    },
    () => pendingTab,
    () => null,
  );
}

/**
 * A tap that lands before the previous navigation commits can be a no-op. Re-assert the
 * latest tap once the path settles. Own subscriber, so a pending change does not re-render
 * the tab tree.
 */
function TabReconcile() {
  const path = usePathname();
  const router = useRouter();
  const pending = usePendingTab();

  useEffect(() => {
    if (!pending) return;
    const target = TABS.find((t) => t.name === pending)?.href;
    if (!target) return;
    if (path === target) {
      const settle = setTimeout(() => {
        if (pendingTab === pending) setPendingTab(null);
      }, 200);
      return () => clearTimeout(settle);
    }
    const retry = setTimeout(() => {
      if (pendingTab !== pending || path === target) return;
      // Only re-assert a tab switch over another tab. If the user opened a sub-page in
      // the meantime, its own navigation is the newer intent and must win.
      if (!TABS.some((t) => t.href === path)) return;
      router.navigate(target);
    }, 220);
    // Never leave the pill promising a page the router refused to open.
    const giveUp = setTimeout(() => {
      if (pendingTab === pending && path !== target) setPendingTab(null);
    }, 1500);
    return () => {
      clearTimeout(retry);
      clearTimeout(giveUp);
    };
  }, [pending, path, router]);

  return null;
}

type PressState = { pressed: boolean; hovered?: boolean };

/**
 * Tab transition: a dissolve between the leaving and arriving pages. The outgoing page stays
 * painted until covered; an arriving page above it fades in, one below lets it fade out.
 *
 * Layer order follows the fixed route order and never changes after mount: reordering siblings
 * on focus detached the Plans tab's native Stack for a few frames. The first page after boot
 * starts opaque, since there is nothing to fade from.
 */
const CROSS = { duration: 240, easing: Easing.out(Easing.cubic) };
/** How long a page keeps drawing under the incoming one after it loses focus. */
const CROSS_HOLD = 300;
/** Full pages that cover the dock; they fade in over it instead of sliding the bar away first. */
const OVERLAY_TABS = new Set(["settings", "history", "saved", "support", "admin-votes"]);

/**
 * Dissolve state for one focus change.
 *
 * - `instant`: first page of a fresh navigator, nothing to fade from.
 * - `in`: arriving above the outgoing page, fades in.
 * - `fill`: arriving below, already covered; snaps visible while the outgoing fades out.
 * - `out`: leaving page above the incoming one, fades out.
 * - `hold`: leaving page below, stays painted until covered.
 */
type CrossMode = "instant" | "in" | "fill" | "out" | "hold";

function CrossScreen({
  isFocused,
  mode,
  overlay,
  ground,
  children,
}: {
  isFocused: boolean;
  mode: CrossMode;
  overlay: boolean;
  ground: string;
  children: React.ReactNode;
}) {
  const opacity = useSharedValue(mode === "instant" || mode === "fill" ? 1 : 0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeFrame = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);

  useLayoutEffect(() => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
    if (fadeFrame.current != null) {
      cancelAnimationFrame(fadeFrame.current);
      fadeFrame.current = null;
    }
    // `mode` comes from the render where focus changed; re-renders mid-fade would recompute it,
    // so it is deliberately not a dependency.
    const next = mode;
    if (next === "hold") {
      // Stay painted until the incoming page covers the frame. The timer clears on focus (a fast
      // return keeps the page) and on unmount.
      hideTimer.current = setTimeout(() => {
        hideTimer.current = null;
        cancelAnimation(opacity);
        opacity.value = 0;
      }, CROSS_HOLD);
      return () => {
        if (hideTimer.current) {
          clearTimeout(hideTimer.current);
          hideTimer.current = null;
        }
      };
    }
    cancelAnimation(opacity);
    if (next === "out") {
      // A never-shown page stays at 0, because fading a new view toward 0 can still paint one full-opacity frame.
      opacity.value = opacity.value === 0 ? 0 : withTiming(0, CROSS);
      return;
    }
    if (next === "in") {
      // Stay transparent this frame so a cold screen cannot cover Home before its page has painted.
      opacity.value = 0;
      fadeFrame.current = requestAnimationFrame(() => {
        fadeFrame.current = null;
        // Cover the dock on the same tick as the page fade so the bar does not slide off Home first.
        if (overlay && overlayCover.value < 1) overlayCover.value = withTiming(1, CROSS);
        else if (!overlay) overlayCover.value = withTiming(0, CROSS);
        opacity.value = withTiming(1, CROSS);
      });
      return () => {
        if (fadeFrame.current != null) {
          cancelAnimationFrame(fadeFrame.current);
          fadeFrame.current = null;
        }
      };
    }
    // `instant` and `fill`: the page must already be fully painted on this frame.
    opacity.value = 1;
    if (overlay) overlayCover.value = 1;
    else overlayCover.value = withTiming(0, CROSS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused, opacity]);

  // Opacity, not focus, says whether a page is on screen: an outgoing page paints through the
  // hold and drops to 0 only once covered.
  const screenOpacity = opacity;
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      pointerEvents={isFocused ? "auto" : "none"}
      accessibilityElementsHidden={!isFocused}
      importantForAccessibility={isFocused ? "yes" : "no-hide-descendants"}
      style={[styles.crossScreen, { backgroundColor: ground }, style]}
    >
      <ScreenOpacityCtx.Provider value={screenOpacity}>{children}</ScreenOpacityCtx.Provider>
    </Animated.View>
  );
}

/** `useTabSlot` must run inside the Tabs context, hence the component wrapper. */
function CrossfadeSlot() {
  const { colors: c } = useAppTheme();
  /**
   * Route focused at the last focus change and its index in the fixed route order. Read when a
   * page takes focus to pick `in` or `fill`; committed only on focus changes so a running fade is
   * not restarted.
   */
  const lastFocused = useRef<string | null>(null);
  const lastIndex = useRef<number | null>(null);
  /** The route that owns the current pass; committed above after it paints. */
  const focusedNow = useRef<string | null>(null);
  const focusedIndexNow = useRef(0);
  // Build Analyze under Home so its first open fades in a page that already exists.
  const [warmAnalyze, setWarmAnalyze] = useState(false);
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => setWarmAnalyze(true));
    return () => task.cancel();
  }, []);
  const ground = c.background;

  /** Mirrors the default slot renderer's lazy/unmount rules; swaps the native Screen for the crossfade layer. */
  const render = useCallback<typeof defaultTabsSlotRender>(
    (descriptor, { index, isFocused, loaded }) => {
      const { lazy = true, unmountOnBlur } = descriptor.options;
      if (unmountOnBlur && !isFocused) return null;
      if (
        lazy &&
        !loaded &&
        !isFocused &&
        !(warmAnalyze && descriptor.route.name === "analyze")
      ) {
        return null;
      }
      if (isFocused) {
        focusedNow.current = descriptor.route.key;
        focusedIndexNow.current = index;
      }
      // The incoming route's index in the fixed route order, shared with `index`.
      const incomingIndex = descriptor.navigation.getState()?.index ?? index;
      let mode: CrossMode;
      if (isFocused) {
        if (lastFocused.current === null) {
          mode = "instant";
        } else if (lastIndex.current !== null && lastIndex.current > index) {
          mode = "fill";
        } else {
          mode = "in";
        }
      } else {
        mode = index > incomingIndex ? "out" : "hold";
      }
      return (
        <CrossScreen
          key={descriptor.route.key}
          isFocused={isFocused}
          mode={mode}
          overlay={OVERLAY_TABS.has(descriptor.route.name)}
          ground={ground}
        >
          {descriptor.render()}
        </CrossScreen>
      );
    },
    [ground, warmAnalyze],
  );

  // Commit the focused route and index only after every page has read the previous ones. A layout
  // effect runs before the next navigation, so two quick taps still compare against the right page.
  useLayoutEffect(() => {
    if (focusedNow.current && focusedNow.current !== lastFocused.current) {
      lastFocused.current = focusedNow.current;
      lastIndex.current = focusedIndexNow.current;
    }
  });

  // Plain-view container for the screens layer, painted opaque with the theme background so no
  // frame can expose the raw window as a white flicker.
  return useTabSlot({
    detachInactiveScreens: false,
    style: {
      flex: 1,
      backgroundColor: c.background,
    },
    renderFn: render,
  });
}

/**
 * Floating dock: four tabs where the active one expands into a capsule with its label, plus a
 * detached + that opens Quick log.
 *
 * `<TabList asChild>` forwards to exactly one child, and expo-router only reads `<TabTrigger>`s
 * among that child's direct children. The container holds triggers directly; the pill background
 * and + button are ignored non-trigger siblings.
 */
export default function AppTabs() {
  const { colors: c } = useAppTheme();
  const { chipMode, progressVisible, openAvailable, restart, dismissChip } =
    useUpdates();
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const [sheet, setSheet] = useState<"quick" | "weight" | "water" | null>(null);
  const [keyboardUp, setKeyboardUp] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  /** Whole meal opens the chat and goes straight to the camera. */
  const [chatCamera, setChatCamera] = useState(false);
  const cloudRef = useRef<GlowCloudHandle>(null);
  const path = usePathname();
  const router = useRouter();
  const dockHeld = useDockHeld();
  const reduceMotion = useReducedMotion();
  const squeeze = useSharedValue(0);
  const lensStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: 1 + squeeze.value * 0.045 }, { scaleY: 1 - squeeze.value * 0.09 }],
  }));
  const cloudBob = useSharedValue(0);
  /** Set while the Food tab's selection is running: the tabs swap for its three actions. */
  const selection = useDockSelection();
  const selecting = selection != null;
  /** 0 → 1 turns the + into an × by the time selection mode is on. */
  const plusMorph = useSharedValue(selecting ? 1 : 0);
  useLayoutEffect(() => {
    plusMorph.value = withTiming(selecting ? 1 : 0, {
      duration: reduceMotion ? 0 : 240,
      easing: Easing.out(Easing.cubic),
    });
  }, [selecting, plusMorph, reduceMotion]);
  const plusIconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${plusMorph.value * 45}deg` }],
  }));
  /** Keeps rendering the actions through their sink-out so the exit stays inside the pill. */
  const [shownSelection, setShownSelection] = useState<DockSelection | null>(selection);
  if (selection && selection !== shownSelection) setShownSelection(selection);
  /** 0 → 1 lifts the selection actions out of the pill's bottom edge; no fade. */
  const selectionRise = useSharedValue(selecting ? 1 : 0);
  useLayoutEffect(() => {
    selectionRise.value = withTiming(selecting ? 1 : 0, {
      duration: reduceMotion ? 0 : selecting ? 300 : 260,
      easing: selecting ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic),
    }, (finished) => {
      if (finished && !selecting) runOnJS(setShownSelection)(null);
    });
  }, [selecting, selectionRise, reduceMotion]);
  const selectionRiseStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - selectionRise.value) * BAR_H }],
  }));

  useEffect(() => {
    const record = () => {
      void recordFeedbackUsage().catch((error) => {
        console.error("Could not record feedback prompt usage", error);
      });
    };
    record();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") record();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => () => {
    overlayCover.value = 0;
  }, []);

  // Route changes can unmount the focused input before native reports a hide.
  useLayoutEffect(() => {
    dismissKeyboard();
  }, [path]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const show = Keyboard.addListener("keyboardDidShow", () =>
      setKeyboardUp(true),
    );
    const hide = Keyboard.addListener("keyboardDidHide", () =>
      setKeyboardUp(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // Navigation can dismiss the keyboard without keyboardDidHide, so re-read on route changes with
  // a delayed re-check for a closing IME. A full page releasing the dock clears it immediately, or
  // a stuck flag leaves the dock off screen.
  const keyboardUpNow = keyboardUp && (Platform.OS === "web" || Keyboard.isVisible());
  useEffect(() => {
    if (dockHeld) return;
    // Deferred one tick: the lint rule forbids a synchronous setState in an effect, and the
    // release still clears before the dock can animate back in.
    const t = setTimeout(() => setKeyboardUp(false), 0);
    return () => clearTimeout(t);
  }, [dockHeld]);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const t = setTimeout(() => {
      if (!Keyboard.isVisible()) setKeyboardUp(false);
    }, 250);
    return () => clearTimeout(t);
  }, [path, dockHeld]);

  // Prompt and cloud share this bob so the bubble stays on the cloud.
  useEffect(() => {
    if (path !== "/" || reduceMotion) {
      cancelAnimation(cloudBob);
      cloudBob.value = 0;
      return;
    }
    cloudBob.value = withRepeat(
      withTiming(-3.5, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [path, reduceMotion, cloudBob]);
  const cloudBobStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: cloudBob.value }],
  }));

  const width = Math.min(screenW - SIDE * 2, MAX_W);
  const left = (screenW - width) / 2;
  // Two independently timed edges, in collapsed-tab units. Keep the rail aligned
  // with the flex row through rotation and interrupted transitions.
  const initial = Math.max(0, TABS.findIndex(t => t.href === path));
  const start = useSharedValue(initial);
  const end = useSharedValue(initial);
  const weights = useSharedValue(tabWeights(initial));
  const lift = useSharedValue(0);
  const panning = useSharedValue(0);
  const originAt = useSharedValue(initial);
  const originX = useSharedValue(0);
  const hoverAt = useSharedValue(initial);
  const panningRef = useRef(false);
  const unit = (width - PLUS - GAP - 12 - 4 * TABS.length) / (TABS.length + EXPANSION);
  const tabSpan = Math.max(width - PLUS - GAP - 12, 1);
  const beginPan = useCallback((index: number) => {
    panningRef.current = true;
    const name = TABS[index]?.name;
    if (name) setPendingTab(name);
  }, []);
  const hoverTab = useCallback((index: number) => {
    const name = TABS[index]?.name;
    if (!name) return;
    setPendingTab(name);
    haptics.select();
  }, []);
  const commitTab = useCallback((index: number) => {
    const tab = TABS[index];
    if (tab) {
      setPendingTab(tab.name);
      if (path !== tab.href) router.navigate(tab.href);
    }
    requestAnimationFrame(() => {
      panningRef.current = false;
      panning.set(0);
    });
  }, [path, router, panning]);
  const motion: DockMotion = useMemo(() => ({
    start,
    end,
    weights,
    unit,
    lift,
    panning,
    originAt,
    originX,
    hoverAt,
    tabSpan,
    panningRef,
    reduced: !!reduceMotion,
    selecting,
    beginPan,
    hoverTab,
    commitTab,
  }), [
    start,
    end,
    weights,
    unit,
    lift,
    panning,
    originAt,
    originX,
    hoverAt,
    tabSpan,
    reduceMotion,
    selecting,
    beginPan,
    hoverTab,
    commitTab,
  ]);
  const bottom = Math.max(insets.bottom, 8) + 8;

  // Keyboard and stack pages still slide the dock; Settings-class pages fade it with the overlay.
  const routeHidden = useRouteHidesDock();
  const dockHidden = keyboardUpNow || dockHeld || progressVisible;

  // One style object on purpose: the TabList slot forwards it to the container
  // and (on web) rejects array styles in dev.
  const dockStyle = useAnimatedStyle(() => {
    const cover = overlayCover.value;
    const slideAway = dockHidden && cover === 0;
    return {
      position: "absolute",
      left,
      width,
      bottom,
      height: BAR_H,
      // Above the crossfading pages (z 1/2), so the dock is never buried by a page.
      zIndex: 20,
      flexDirection: "row",
      alignItems: "center",
      paddingLeft: 6,
      paddingRight: PLUS + GAP + 6,
      opacity: dockHidden ? withTiming(0, { duration: 180 }) : 1 - cover,
      transform: [
        {
          translateY: withTiming(slideAway ? 90 : 0, {
            duration: 240,
          }),
        },
      ],
    };
  });

  return (
    <Tabs>
      <TabReconcile />
      {/* The crossfading slot: the next page fades in over the one it replaces, so no frame
          ever exposes the bare background. Stacked pushes inside a tab still ride their
          stack's own slide. */}
      <CrossfadeSlot />

      <TabList asChild>
        <Animated.View
          style={dockStyle}
          pointerEvents={dockHidden || routeHidden ? "none" : "auto"}
        >
          <Animated.View
            entering={FadeInUp.duration(320)}
            pointerEvents="none"
            style={[
              styles.pill,
              {
                right: PLUS + GAP,
                backgroundColor: c.glass ? c.tabBar : c.mode === "light" ? c.glassFill : c.tabBar,
                boxShadow: c.glass ? c.floatShadow : c.shadow,
                borderColor: c.tabBarBorder,
                borderWidth: c.glass ? 0 : StyleSheet.hairlineWidth,
              },
            ]}
          >
            <GlassFace kind="dock" radius={BAR_H / 2} />
          </Animated.View>

          <DockPill motion={motion} selectionRise={selectionRise} glass={c.glass} />
          {shownSelection ? (
            <View pointerEvents="box-none" style={styles.dockActionsClip}>
              <Animated.View
                pointerEvents={selecting ? "auto" : "none"}
                style={[styles.dockActions, selectionRiseStyle]}
                accessibilityLabel={`${shownSelection.count} selected. Move, save or remove.`}
              >
                <DockAction
                  label="Move"
                  a11yLabel={`Move ${shownSelection.count} selected ${shownSelection.count === 1 ? "entry" : "entries"} to another day`}
                  icon={<ArrowLeftRight size={19} color={c.text} strokeWidth={2.2} />}
                  ink={c.text}
                  disabled={shownSelection.count === 0}
                  onPress={shownSelection.onMove}
                />
                <View style={[styles.dockActionDivider, { backgroundColor: c.separator }]} />
                <DockAction
                  label={shownSelection.saved ? "Saved" : "Save"}
                  a11yLabel={
                    shownSelection.saved
                      ? `Unsave ${shownSelection.count} selected ${shownSelection.count === 1 ? "entry" : "entries"} from saved meals`
                      : `Save ${shownSelection.count} selected ${shownSelection.count === 1 ? "entry" : "entries"} to saved meals`
                  }
                  icon={
                    <Star
                      size={19}
                      color={c.macroFatInk}
                      fill={shownSelection.saved ? c.macroFatInk : "none"}
                      strokeWidth={2.2}
                    />
                  }
                  ink={c.macroFatInk}
                  disabled={shownSelection.count === 0}
                  onPress={shownSelection.onSave}
                />
                <View style={[styles.dockActionDivider, { backgroundColor: c.separator }]} />
                <DockAction
                  label="Remove"
                  a11yLabel={`Remove ${shownSelection.count} selected ${shownSelection.count === 1 ? "entry" : "entries"} from this day`}
                  icon={<Trash2 size={18} color={c.red} strokeWidth={2.2} />}
                  ink={c.red}
                  disabled={shownSelection.count === 0}
                  onPress={shownSelection.onRemove}
                />
              </Animated.View>
            </View>
          ) : null}

          {TABS.map((t, i) => (
            <TabTrigger key={t.name} name={t.name} href={t.href} asChild>
              <TabBtn tab={t} index={i} motion={motion} enterDelay={i * 30} selectionRise={selectionRise} />
            </TabTrigger>
          ))}

          {/* Settings, History and Saved are real routes but never dock tabs: bare triggers
              keep them in the navigator. */}
          <TabTrigger name="settings" href="/settings" />
          <TabTrigger name="history" href="/history" />
          <TabTrigger name="saved" href="/saved" />
          <TabTrigger name="support" href="/support" />
          <TabTrigger name="admin-votes" href="/admin-votes" />
          {/* Registers the catch-all screen without a visible tab. */}
          <TabTrigger name="missing" href={"/404" as Href} />

          <Animated.View
            entering={FadeIn.delay(60).duration(320)}
            style={styles.plusWrap}
          >
            {/* On the home tab the cloud rides above the + as a door into the chat. */}
            {path === "/" && (
              <Animated.View
                entering={FadeIn.delay(120).duration(320)}
                style={[styles.mascot, cloudBobStyle]}
              >
                <Pressable
                  onPressIn={() => cloudRef.current?.react()}
                  onPress={() => {
                    haptics.light();
                    setChatCamera(false);
                    setChatOpen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Ask Noeur"
                  accessibilityHint="Open the chat assistant"
                  hitSlop={8}
                  style={styles.mascotHit}
                >
                  <GlowCloud ref={cloudRef} size={62} wind />
                </Pressable>
                <FeedbackPrompt />
              </Animated.View>
            )}
            <Animated.View style={lensStyle}>
              <Pressable
                onPressIn={() => {
                  if (c.glass && !reduceMotion) squeeze.value = withTiming(1, { duration: 95 });
                }}
                onPressOut={() => {
                  squeeze.value = reduceMotion ? 0 : withSpring(0, { damping: 16, stiffness: 360 });
                }}
                onPress={() => {
                  if (selection) {
                    haptics.light();
                    selection.onCancel();
                    return;
                  }
                  haptics.medium();
                  setSheet("quick");
                }}
                accessibilityRole="button"
                accessibilityLabel={selection ? "Cancel selection" : "Quick log"}
                accessibilityHint={
                  selection ? "Leave selection mode" : "Log a meal, water, weight or scan a barcode"
                }
                hitSlop={8}
                style={({ pressed, hovered }: PressState) => [
                  styles.plus,
                  {
                    backgroundColor: c.accentBlue,
                    boxShadow: c.floatShadow,
                    transform: [{ scale: c.glass ? (hovered && !reduceMotion ? 1.04 : 1) : pressed ? 0.92 : hovered ? 1.05 : 1 }],
                  },
                  Platform.OS === "web" && styles.pointer,
                ]}
              >
                <GlassFace kind="orb" radius={PLUS / 2} />
                <Animated.View style={plusIconStyle}>
                  <Plus size={22} color={c.onAccentBlue} strokeWidth={2.4} />
                </Animated.View>
              </Pressable>
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </TabList>

      {chipMode && !dockHidden && !routeHidden && !progressVisible ? (
        <UpdateReadyChip
          mode={chipMode}
          onPress={() => {
            if (chipMode === "ready") restart();
            else openAvailable();
          }}
          onDismiss={dismissChip}
          style={{
            position: "absolute",
            left,
            width,
            bottom: bottom + BAR_H + GAP,
            zIndex: 30,
          }}
        />
      ) : null}

      <QuickLogSheet
        visible={sheet === "quick"}
        onClose={() => setSheet(null)}
        onWeigh={() => setSheet("weight")}
        onWater={() => setSheet("water")}
        onWholeMeal={() => {
          setChatCamera(true);
          setChatOpen(true);
        }}
      />
      <WeightSheet
        visible={sheet === "weight"}
        onClose={() => setSheet(null)}
      />
      <WaterSheet
        visible={sheet === "water"}
        onClose={() => setSheet(null)}
      />
      <FeedbackSheet />
      <ChatModal
        visible={chatOpen}
        launchCamera={chatCamera}
        onClose={() => {
          setChatOpen(false);
          setChatCamera(false);
        }}
      />
    </Tabs>
  );
}

/** One segment of the dock's selection bar. Three share the pill, divided by hairlines. */
function DockAction({
  label,
  a11yLabel,
  icon,
  ink,
  disabled,
  onPress,
}: {
  label: string;
  a11yLabel: string;
  icon: React.ReactNode;
  ink: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors: c } = useAppTheme();
  const [held, setHeld] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setHeld(true)}
      onPressOut={() => setHeld(false)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={a11yLabel}
      style={[styles.dockAction, { opacity: disabled ? 0.4 : 1 }]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.dockActionTint,
          { backgroundColor: c.accentSoft, opacity: held && !disabled ? 1 : 0 },
        ]}
      />
      {icon}
      <Text style={[styles.dockActionLabel, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

function DockPill({
  motion,
  selectionRise,
  glass,
}: {
  motion: DockMotion;
  selectionRise: SharedValue<number>;
  glass: boolean;
}) {
  const { colors: c } = useAppTheme();
  const { start, end, unit, lift } = motion;
  const style = useAnimatedStyle(() => {
    const visible = interpolate(selectionRise.value, [0.05, 0.5], [1, 0], Extrapolation.CLAMP);
    const stretch = Math.max(0, end.value - start.value);
    const hold = lift.value;
    return {
      left: 8 + start.value * (unit + 4),
      width: unit * (1 + EXPANSION) + stretch * (unit + 4),
      opacity: visible,
      transform: [
        { translateY: (1 - visible) * 10 },
        { scaleX: 1 + hold * 0.08 },
        { scaleY: 1 + Math.min(stretch, 1) * 0.055 + hold * 0.16 },
      ],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[
      styles.capsule, { backgroundColor: c.accent, boxShadow: c.pillShadow }, style,
    ]}>
      {glass ? <GlassFace kind="ink" radius={(BAR_H - 12) / 2} /> : null}
    </Animated.View>
  );
}

type BtnProps = TabTriggerSlotProps & {
  tab: TabDef;
  index: number;
  motion: DockMotion;
  enterDelay: number;
  selectionRise?: SharedValue<number>;
};

function TabBtn({
  tab,
  index,
  motion,
  enterDelay,
  selectionRise,
  isFocused,
  onPress,
  onPressIn,
  onLongPress,
  ...rest
}: BtnProps) {
  const { colors: c } = useAppTheme();
  const pending = usePendingTab();
  // Follow the finger first: focus arrives only after the destination renders, which made the
  // pill lag.
  const focused = pending != null ? pending === tab.name : !!isFocused;
  const { label, hint, Icon, png } = tab;
  const armed = useRef(false);
  /** Selection mode swaps the tabs for the Food actions, so the tabs fade out of the pill. */
  const selecting = useDockSelection() != null;
  /** Tabs hand off with the actions: gone while they rise, fading in as they sink. */
  const swapStyle = useAnimatedStyle(() => {
    const r = selectionRise ? selectionRise.value : selecting ? 1 : 0;
    const tabO = interpolate(r, [0.05, 0.5], [1, 0], Extrapolation.CLAMP);
    return {
      opacity: tabO,
      transform: [{ scale: 0.97 + tabO * 0.03 }, { translateY: (1 - tabO) * 10 }],
    };
  });

  const { start, end, weights, unit, panningRef } = motion;
  const glass = c.glass;
  const iconColor = c.textSecondary;
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    if (!focused || panningRef.current) return;
    // Keep hidden edges aligned for a theme change without animating them.
    const snap = reduced || !glass;
    // Start from the live edges so a second tap can redirect the stretch.
    start.set(snap ? index : withTiming(index, index < start.get() ? LEAD : FOLLOW));
    end.set(snap ? index : withTiming(index, index > end.get() ? LEAD : FOLLOW));
    weights.set(reduced ? tabWeights(index) : withTiming(tabWeights(index), glass ? SHIFT : GLIDE));
  }, [focused, glass, index, reduced, start, end, weights, panningRef]);

  // Grab the live capsule and slide it; taps still go through until the pan wins.
  const pan = useMemo(() => {
    const {
      start: from,
      end: to,
      weights: w,
      originAt,
      originX,
      hoverAt,
      lift,
      panning,
      tabSpan,
      reduced: reduce,
      selecting: swapping,
      beginPan,
      hoverTab,
      commitTab,
    } = motion;
    const span = Math.max(tabSpan, 1);
    return Gesture.Pan()
      .enabled(span > 1 && !swapping)
      .activeOffsetX([-6, 6])
      .failOffsetY([-14, 14])
      .maxPointers(1)
      .onStart((e) => {
        const at = (from.value + to.value) / 2;
        panning.set(1);
        originAt.set(at);
        originX.set(e.absoluteX);
        hoverAt.set(Math.round(at));
        cancelAnimation(from);
        cancelAnimation(to);
        cancelAnimation(w);
        from.set(at);
        to.set(at);
        if (!reduce) lift.set(withTiming(1, { duration: 90 }));
        runOnJS(beginPan)(Math.max(0, Math.min(LAST_TAB, Math.round(at))));
      })
      .onUpdate((e) => {
        const next = Math.max(
          0,
          Math.min(LAST_TAB, originAt.value + ((e.absoluteX - originX.value) / span) * LAST_TAB),
        );
        from.set(next);
        to.set(next);
        w.set(weightsAt(next));
        const nearest = Math.round(next);
        if (nearest !== hoverAt.value) {
          hoverAt.set(nearest);
          runOnJS(hoverTab)(nearest);
        }
      })
      .onEnd((_, success) => {
        const current = (from.value + to.value) / 2;
        const next = Math.max(
          0,
          Math.min(LAST_TAB, Math.round(success ? current : originAt.value)),
        );
        if (reduce) {
          from.set(next);
          to.set(next);
          w.set(weightsAt(next));
          lift.set(0);
        } else {
          from.set(withSpring(next, SNAP));
          to.set(withSpring(next, SNAP));
          w.set(withTiming(weightsAt(next), SHIFT));
          lift.set(withTiming(0, { duration: 180 }));
        }
        runOnJS(commitTab)(next);
      });
  }, [motion]);

  const cellStyle = useAnimatedStyle(() => ({ flexGrow: 1 + weights.value[index] * EXPANSION }));
  const labelStyle = useAnimatedStyle(() => {
    const p = weights.value[index];
    const reveal = interpolate(p, glass ? [0.52, 1] : [0.55, 0.95], [0, 1], Extrapolation.CLAMP);
    return {
      maxWidth: p * 64,
      marginLeft: p * 8,
      opacity: reveal,
      transform: [{ scale: glass ? 0.8 + reveal * 0.2 : 1 }],
    };
  });
  // Maintain contrast even for icons the capsule passes over on a long jump.
  const inkStyle = useAnimatedStyle(() => {
    let before = 0;
    for (let i = 0; i < index; i++) before += weights.value[i];
    const p = weights.value[index];
    const center = index * (unit + 4) + unit * (0.5 + EXPANSION * (before + p / 2)) - p * 28;
    const inset = Math.min(center - start.value * (unit + 4),
      end.value * (unit + 4) + unit * (1 + EXPANSION) - center);
    return { opacity: interpolate(inset, [-8, 8], [0, 1], Extrapolation.CLAMP) };
  });

  const handlePress: BtnProps["onPress"] = (e) => {
    if (!focused) haptics.select();
    onPress?.(e);
  };

  return (
    <Animated.View
      entering={FadeIn.delay(enterDelay).duration(320)}
      pointerEvents={selecting ? "none" : "auto"}
      accessibilityElementsHidden={selecting}
      importantForAccessibility={selecting ? "no-hide-descendants" : "auto"}
      style={[styles.cell, cellStyle, swapStyle]}
    >
      <GestureDetector gesture={pan}>
        <Pressable
          {...rest}
          onPressIn={(e) => {
            onPressIn?.(e);
            armed.current = true;
            setPendingTab(tab.name);
          }}
          onPress={(e) => {
            armed.current = false;
            if (panningRef.current) return;
            setPendingTab(tab.name);
            handlePress(e);
          }}
          onPressOut={() => {
            if (!armed.current) return;
            requestAnimationFrame(() => {
              if (!armed.current) return;
              armed.current = false;
              if (!panningRef.current) setPendingTab(null);
            });
          }}
          onLongPress={onLongPress}
          accessibilityRole="tab"
          accessibilityState={{ selected: focused }}
          accessibilityLabel={label}
          accessibilityHint={hint}
          hitSlop={{ top: 8, bottom: 8 }}
          style={({ pressed, hovered }: PressState) => [
            styles.hit,
            // The active capsule must not grey out under the finger: the press already switched
            // the tab.
            { opacity: pressed && !focused ? 0.7 : hovered && !focused ? 0.8 : 1 },
            Platform.OS === "web" && styles.pointer,
          ]}
        >
          <View style={styles.above}>
            {png ? <Image source={png} style={[styles.tabIcon, { tintColor: iconColor }]} />
              : Icon && <Icon size={20} color={iconColor} strokeWidth={1.9} />}
            <Animated.View style={[StyleSheet.absoluteFill, inkStyle]}>
              {png ? <Image source={png} style={[styles.tabIcon, { tintColor: c.onAccent }]} />
                : Icon && <Icon size={20} color={c.onAccent} strokeWidth={2.4} />}
            </Animated.View>
          </View>
          <Animated.View style={[styles.labelClip, styles.above, labelStyle]}>
            <Text numberOfLines={1} style={[styles.label, { color: c.onAccent }]}>
              {label}
            </Text>
          </Animated.View>
        </Pressable>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  crossScreen: {
    // Each screen layers absolutely so the incoming page can dissolve in over the outgoing
    // one. The dock is lifted above both with its own z-index.
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  pill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    right: PLUS + GAP,
    borderRadius: BAR_H / 2,
  },
  /** Clips the selection actions to the pill's curve so they rise out of its bottom edge. */
  dockActionsClip: {
    position: "absolute",
    left: 0,
    right: PLUS + GAP,
    top: 0,
    bottom: 0,
    zIndex: 3,
    borderRadius: BAR_H / 2,
    overflow: "hidden",
  },
  /** The selection's three actions, slid up into the pill from below. */
  dockActions: {
    flex: 1,
    flexDirection: "row",
    alignItems: "stretch",
    padding: 4,
  },
  dockAction: {
    flex: 1,
    borderRadius: (BAR_H - 8) / 2,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  dockActionTint: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: (BAR_H - 8) / 2,
  },
  dockActionDivider: { width: StyleSheet.hairlineWidth, height: 24, alignSelf: "center" },
  dockActionLabel: { fontSize: 12, fontWeight: "700", letterSpacing: 0 },
  tabIcon: {
    width: 21,
    height: 21,
  },
  cell: {
    flexBasis: 0,
    height: BAR_H - 12,
    marginHorizontal: 2,
  },
  hit: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: (BAR_H - 12) / 2,
    overflow: "hidden",
    paddingHorizontal: 16,
  },
  capsule: { position: "absolute", top: 6, height: BAR_H - 12, borderRadius: (BAR_H - 12) / 2 },
  labelClip: { overflow: "hidden" },
  above: { zIndex: 1 },
  label: TYPE.navLabel,
  plusWrap: {
    position: "absolute",
    right: 0,
    width: PLUS,
    height: PLUS,
    top: (BAR_H - PLUS) / 2,
  },
  plus: {
    width: PLUS,
    height: PLUS,
    borderRadius: PLUS / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  mascot: {
    position: "absolute",
    left: -4,
    right: -4,
    bottom: PLUS + 4,
    alignItems: "center",
    overflow: "visible",
  },
  mascotHit: { alignItems: "center", justifyContent: "center" },
  pointer: { cursor: "pointer" },
});
