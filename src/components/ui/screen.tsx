import React, { useCallback, useMemo, useRef } from "react";
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Defs, RadialGradient, Stop } from "react-native-svg";
import { useAppTheme } from "@/theme/theme-context";
import { TAB_BAR_CLEARANCE } from "@/constants/theme";
import { ClipViewport, useClipInset } from "@/components/ui/clip-viewport";

type ScrollSubscriber = () => void;

interface TooltipGroup {
  /** Charts subscribe while a tooltip is open. */
  subscribe: (cb: ScrollSubscriber) => () => void;
  /** Close every open tooltip. Scrolling does this, and so does opening another tip. */
  announce: () => void;
}

const TooltipGroupContext = React.createContext<TooltipGroup | null>(null);

/** Subscribe to page-level tooltip dismissal, or announce one. */
export function useTooltipGroup() {
  return React.useContext(TooltipGroupContext);
}

/** The dismissal bus a screen hosts for its charts. A screen that owns its scrolling (the
 *  Analyze pager) creates one to announce page changes itself and passes it via `group`. */
export function useTooltipHost() {
  const subs = useRef<Set<ScrollSubscriber>>(new Set());
  const subscribe = useCallback((cb: ScrollSubscriber) => {
    subs.current.add(cb);
    return () => {
      subs.current.delete(cb);
    };
  }, []);
  const announce = useCallback(() => {
    subs.current.forEach((cb) => cb());
  }, []);
  return useMemo(() => ({ subscribe, announce }), [subscribe, announce]);
}

interface ScreenProps {
  children: React.ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  /** The tooltip bus to host. Omit to let Screen own one. */
  group?: TooltipGroup;
  /** Override the top gradient. Pass false to
   *  leave the page flat. Light pages use a longer neutral wash. */
  wash?: readonly [string, string, ...string[]] | false;
  washHeight?: number;
  /** Decoration drawn between the wash and the page.
   *  Clipped to the wash and never receives touches. */
  washOverlay?: React.ReactNode;
  /** false renders a static full-height content box instead of the page scroll view, for
   *  screens that own their scrolling (the Analyze pager). */
  scroll?: boolean;
  /** Fires at the start of any touch inside the page, before it reaches a control and without
   *  taking it. A page-level menu (a held diary row showing Edit/Remove) closes on the next
   *  interaction anywhere in the app. */
  onPageTouch?: () => void;
}

/** Soft white radial glow centred near the top of the page. Dark glass stays even — no spotlight. */
export function TopGlow() {
  const { colors: c } = useAppTheme();
  if (c.mode === "dark") return null;
  const opacity = 0.32;
  return (
    <View pointerEvents="none" style={styles.topGlowWrap}>
      <Svg width={360} height={360} viewBox="0 0 360 360">
        <Defs>
          <RadialGradient id="pageGlow" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity={opacity} />
            <Stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx="180" cy="180" r="180" fill="url(#pageGlow)" />
      </Svg>
    </View>
  );
}

/** Page wash for screens with custom scrolling. */
export function PageWash() {
  const { colors: c } = useAppTheme();
  if (!c.glass) return null;
  return (
    <>
      <LinearGradient pointerEvents="none" colors={[c.heroFrom, c.heroTo]} style={StyleSheet.absoluteFill} />
      <TopGlow />
    </>
  );
}

/**
 * Shared page chrome: background, top wash, safe-area handling, a scroll view, and clearance for
 * the floating tab bar. Content is capped and centered so wide web windows don't stretch cards.
 */
export function Screen({ children, contentStyle, group: host, wash, washHeight, washOverlay, scroll = true, onPageTouch }: ScreenProps) {
  const { colors: c } = useAppTheme();
  const ownGroup = useTooltipHost();
  const group = host ?? ownGroup;
  const announce = group.announce;
  const washColors =
    wash === false
      ? null
      : wash ?? (c.glass ? ([c.heroFrom, c.heroTo] as const) : c.mode === "light" ? null : ([c.wash, c.background] as const));
  const overlay = washOverlay ?? (c.glass ? <TopGlow /> : undefined);
  const height = washHeight ?? (c.glass ? "100%" as const : undefined);
  const ground = c.background;
  const clipInset = useClipInset();
  return (
    <View style={[styles.root, { backgroundColor: ground }]}>
      {washColors && (
        <LinearGradient colors={washColors} style={[styles.wash, height ? { height } : null]} pointerEvents="none" />
      )}
      {washColors && overlay && (
        <View
          style={[styles.wash, styles.washOverlay, height ? { height } : null]}
          pointerEvents="none"
        >
          {overlay}
        </View>
      )}
      <SafeAreaView
        style={styles.flex}
        edges={["top", "left", "right"]}
        // Capture phase runs before any control; returning false leaves the touch alone, so the
        // page learns an interaction started and the control still gets its tap.
        onStartShouldSetResponderCapture={
          onPageTouch
            ? () => {
                onPageTouch();
                return false;
              }
            : undefined
        }
      >
        <TooltipGroupContext.Provider value={group}>
          {scroll ? (
            <ClipViewport style={[styles.flex, { marginHorizontal: clipInset }]}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                onScroll={announce}
                scrollEventThrottle={16}
                contentContainerStyle={[styles.scroll, contentStyle]}
              >
                {children}
                <View style={{ height: TAB_BAR_CLEARANCE }} />
              </ScrollView>
            </ClipViewport>
          ) : (
            <View style={[styles.fixed, contentStyle]}>{children}</View>
          )}
        </TooltipGroupContext.Provider>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  wash: { position: "absolute", top: 0, left: 0, right: 0, height: 440 },
  washOverlay: { overflow: "hidden" },
  scroll: { paddingTop: 10, width: "100%" },
  fixed: { flex: 1, paddingHorizontal: 20, paddingTop: 10, width: "100%", maxWidth: 560, alignSelf: "center" },
  topGlowWrap: { position: "absolute", top: -170, left: "50%", marginLeft: -180 },
});
