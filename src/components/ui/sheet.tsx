import { Sheet as StandardSheet } from "./sheet.standard";
import { GlassFace } from "@/components/ui/liquid-glass";
import React, { useEffect } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "@/components/ui/app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  FadeIn,
  SlideInDown,
  cancelAnimation,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useAppTheme } from "@/theme/theme-context";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useOverlayLifecycle } from "@/components/ui/use-overlay-lifecycle";
import { useSwipeDown } from "@/hooks/use-swipe-down";
import { haptics } from "@/lib/haptics";
import { CloseButton } from "@/components/ui/close-button";
import { PAGE_RADIUS } from "@/components/ui/clip-viewport";
import { useBackClose, usePortal } from "@/components/ui/overlay-host";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";

interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Optional pill rendered under the title block, e.g. a goal or day label. */
  badge?: React.ReactNode;
  children: React.ReactNode;
  /** Cap the panel height (fraction of the usable screen) for long, scrolling content. */
  maxHeight?: `${number}%`;
  /** Pinned under the content, outside any scroll area — keep Save buttons here so they never get cut off. */
  footer?: React.ReactNode;
  /** Replaces the title block, e.g. for a profile header. The close button stays. */
  header?: React.ReactNode;
  /** Override the panel fill. Defaults to the tint that lets white pills and tiles pop. */
  surface?: string;
  /** Stand the body's scroll down while something inside owns the gesture, e.g. a wheel drag. */
  scrollEnabled?: boolean;
  /** Change to remount the body and reset its scroll offset. */
  scrollKey?: string | number;
  /** Fires once the panel has finished its exit, for callers that keep content until then. */
  onClosed?: () => void;
}

/**
 * Bottom sheet shell shared by every modal. Children unmount while hidden, so state inside
 * resets on each open. The panel caps its height to the available space and scrolls its body.
 */
function GlassSheet(props: SheetProps) {
  const { mounted, closing, opened, exited } = useOverlayLifecycle(props.visible, {
    onClosed: props.onClosed,
  });

  usePortal(
    mounted ? (
      <SheetView
        {...props}
        closing={closing}
        onOpened={opened}
        onExited={exited}
      />
    ) : null,
  );
  return null;
}

function SheetView({
  onClose,
  title,
  subtitle,
  badge,
  children,
  maxHeight,
  footer,
  header,
  surface,
  scrollEnabled = true,
  scrollKey,
  closing,
  onOpened,
  onExited,
}: SheetProps & { closing: boolean; onOpened: () => void; onExited: () => void }) {
  useBackClose(onClose);
  const { colors: c, isLight } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const kb = useKeyboardHeight();
  const reduce = useReducedMotion();

  // Round the body only while it is scrolled; otherwise the top-left curve clips the first row.
  const bodyScrollY = useSharedValue(0);
  const onBodyScroll = useAnimatedScrollHandler((e) => {
    bodyScrollY.value = e.contentOffset.y;
  });
  const bodyClipStyle = useAnimatedStyle(() => {
    const radius = bodyScrollY.value > 0.5 ? PAGE_RADIUS : 0;
    return {
      borderTopLeftRadius: radius,
      borderTopRightRadius: radius,
    };
  });

  const close = () => {
    haptics.light();
    onClose();
  };

  // Drag down from the top edge to dismiss; the body keeps its own scroll.
  const { pan, dragStyle, onDragLayout, reset } = useSwipeDown(close);

  // One progress value drives the exit: the scrim fades while the panel settles. Reopening
  // mid-exit snaps back without a flicker.
  const exit = useSharedValue(1);
  useEffect(() => {
    if (!closing) {
      cancelAnimation(exit);
      exit.value = 1;
      reset();
      return;
    }
    if (reduce) {
      exit.value = 0;
      onExited();
      return;
    }
    exit.value = withTiming(0, { duration: 220, easing: Easing.in(Easing.cubic) }, (finished) => {
      if (finished) runOnJS(onExited)();
    });
  }, [closing, exit, onExited, reduce, reset]);

  const scrimExit = useAnimatedStyle(() => ({ opacity: exit.value }));
  const panelExit = useAnimatedStyle(() => ({
    opacity: exit.value,
    transform: [{ translateY: (1 - exit.value) * 28 }],
  }));

  // Room above the keyboard (or the bottom edge) and below the status bar.
  const free = winH - kb - insets.top - 12;
  const frac = maxHeight ? parseFloat(maxHeight) / 100 : 0.92;
  const cap = Math.max(240, Math.min(free, winH * frac));
  const bottomPad = kb > 0 ? 12 : Math.max(insets.bottom, 12) + 8;

  return (
    <>
      <View
        style={[styles.overlay, { paddingBottom: kb }]}
        accessibilityViewIsModal
        pointerEvents={closing ? "none" : "auto"}
      >
        <Animated.View
          entering={FadeIn.duration(220)}
          style={[StyleSheet.absoluteFill, scrimExit]}
        >
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            onPress={close}
          />
        </Animated.View>

        <Animated.View style={[styles.wrap, dragStyle]}>
          <Animated.View style={panelExit}>
            <Animated.View
              entering={SlideInDown.duration(360)}
              onLayout={(e) => {
                onDragLayout(e);
                onOpened();
              }}
              style={[
                styles.sheet,
                {
                  backgroundColor: surface ?? c.sheetFill,
                  paddingBottom: bottomPad,
                  maxHeight: cap,
                },
              ]}
            >
              <GlassFace kind="sheet" radius={32} />
              {/* The drag owns the handle and title. The close circle sits beside it, so it
                  presses immediately like the page back button. */}
              <View style={styles.grab}>
                <GestureDetector gesture={pan}>
                  <View>
                    <View style={[styles.handle, { backgroundColor: c.trackStrong }]} />
                    <View style={styles.header}>
                      <View style={styles.headerText}>
                        {header ?? (
                          <>
                            <Text
                              style={[styles.title, { color: c.text }]}
                              accessibilityRole="header"
                            >
                              {title}
                            </Text>
                            {!!subtitle && (
                              <Text style={[styles.sub, { color: c.textSecondary }]}>
                                {subtitle}
                              </Text>
                            )}
                            {!!badge && <View style={styles.badgeRow}>{badge}</View>}
                          </>
                        )}
                      </View>
                      <View style={styles.closeSpacer} />
                    </View>
                  </View>
                </GestureDetector>
                {/* Same gray as the page back button. The sheet is darker than the page, so the
                    back button's own fill would read as a white chip here. */}
                <CloseButton
                  onPress={close}
                  label={`Close ${title}`}
                  size={HEADER_BUTTON_SIZE}
                  tint={isLight ? c.background : c.backgroundSelected}
                  tintStrong={isLight ? c.trackStrong : c.surface}
                  style={styles.close}
                />
              </View>

              {/* The body scrolls inside the cap. Once it moves, it is cut under the header with
                  the page's 24pt curve, so a chip scrolling up loses a rounded corner, not a slice. */}
              <Animated.View style={[styles.bodyClip, bodyClipStyle]}>
                <Animated.ScrollView
                  key={scrollKey}
                  style={styles.body}
                  contentContainerStyle={styles.bodyContent}
                  onScroll={onBodyScroll}
                  scrollEventThrottle={16}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  bounces={false}
                  scrollEnabled={scrollEnabled}
                >
                  {children}
                </Animated.ScrollView>
              </Animated.View>
              {footer ? <View style={styles.footer}>{footer}</View> : null}
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, justifyContent: "flex-end" },
  /** Carries the drag offset; the panel inside it keeps the slide-in entrance. */
  wrap: { width: "100%" },
  sheet: {
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 20,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    overflow: "hidden",
  },
  grab: { marginHorizontal: -20, paddingHorizontal: 20, paddingTop: 10 },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: 14,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 16,
  },
  closeSpacer: { width: HEADER_BUTTON_SIZE, height: HEADER_BUTTON_SIZE },
  close: { position: "absolute", top: 28, right: 20 },
  headerText: { flex: 1, paddingRight: 12 },
  title: { fontSize: 22, fontWeight: "600", letterSpacing: -0.44 },
  sub: { fontSize: 13, fontWeight: "400", marginTop: 3 },
  /** Left-aligned badge row under the title block. */
  badgeRow: { marginTop: 9, alignItems: "flex-start" },
  /** Negative top and right insets leave room for a pick badge; body padding keeps the cards put. */
  bodyClip: { flexGrow: 0, flexShrink: 1, overflow: "hidden", marginTop: -8, marginRight: -10 },
  body: { flexGrow: 0, flexShrink: 1, width: "100%", paddingRight: 10 },
  bodyContent: { paddingTop: 8 },
  footer: { paddingTop: 12 },
});

export function Sheet(props: React.ComponentProps<typeof GlassSheet>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassSheet {...props} /> : <StandardSheet {...props} />;
}
