import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "@/components/ui/app-text";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Defs, RadialGradient, Stop } from "react-native-svg";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing,
  FadeIn,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Check, RotateCw } from "lucide-react-native";
import { BrandMark } from "@/components/brand-mark";
import { SERIF_ITALIC } from "@/auth/auth-tokens";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";

interface UpdateProgressProps {
  /** 0–1, straight from expo-updates' downloadProgress event. */
  progress: number;
  /** Shown under the wordmark, e.g. "1.1.0". */
  version?: string | null;
  /** The bytes are in; the only thing left is the restart. */
  ready: boolean;
  onRestart: () => void;
  /** Keep using the app; the update applies next launch. */
  onLater?: () => void;
}

/** Light and dark palettes matching the app theme for the one-off update takeover. */
function palette(isLight: boolean) {
  if (!isLight) {
    return {
      ground: "#0B0B0D",
      wash: ["#141418", "#0E0E11", "#0B0B0D"] as [string, string, string],
      glowA: "#26252D",
      glowB: "#1B1B20",
      glowC: "#2A2733",
      ink: "#F4F2EE",
      versionBg: "rgba(244, 242, 238, 0.08)",
      versionInk: "rgba(244, 242, 238, 0.68)",
      sheet: "#17171A",
      sheetInk: "#F4F2EE",
      sheetSub: "rgba(244, 242, 238, 0.52)",
      track: "rgba(255, 255, 255, 0.14)",
      bar: "#AABBF5",
      badge: "#AABBF5",
      badgeInk: "#171A22",
      button: "#F4F2EE",
      buttonInk: "#1B1923",
    };
  }
  return {
    ground: "#E8EEFA",
    wash: ["#FCFCFF", "#EEF2FC", "#F1F4FD"] as [string, string, string],
    glowA: "#E6EDFB",
    glowB: "#FFFFFF",
    glowC: "#D5E0F7",
    ink: "#111318",
    versionBg: "rgba(160, 178, 216, 0.28)",
    versionInk: "#4D5770",
    sheet: "#14161D",
    sheetInk: "#FFFFFF",
    sheetSub: "#8F94A5",
    track: "#2B2F3B",
    bar: "#AABBF5",
    badge: "#AABBF5",
    badgeInk: "#171A22",
    button: "#F7F7F8",
    buttonInk: "#111318",
  };
}

type Palette = ReturnType<typeof palette>;

function loop(value: SharedValue<number>, duration: number) {
  value.value = withRepeat(
    withTiming(1, { duration, easing: Easing.inOut(Easing.quad) }),
    -1,
    true,
  );
}

/** Three oversized radial washes drifting against a slow base gradient. */
function MovingWash({ p }: { p: Palette }) {
  const reduce = useReducedMotion();
  const { height } = useWindowDimensions();
  const a = useSharedValue(0);
  const b = useSharedValue(0);
  const c = useSharedValue(0);

  useEffect(() => {
    if (reduce) return;
    loop(a, 15000);
    loop(b, 19000);
    loop(c, 17000);
    return () => {
      cancelAnimation(a);
      cancelAnimation(b);
      cancelAnimation(c);
    };
  }, [a, b, c, reduce]);

  const aStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(a.value, [0, 1], [0, 70]) },
      { translateY: interpolate(a.value, [0, 1], [0, 55]) },
      { scale: interpolate(a.value, [0, 1], [1, 1.15]) },
    ],
    opacity: interpolate(a.value, [0, 1], [0.7, 0.45]),
  }));
  const bStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(b.value, [0, 1], [0, -85]) },
      { translateY: interpolate(b.value, [0, 1], [0, 60]) },
      { scale: interpolate(b.value, [0, 1], [1.08, 0.95]) },
    ],
    opacity: interpolate(b.value, [0, 1], [0.55, 0.85]),
  }));
  const cStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(c.value, [0, 1], [0, 90]) },
      { translateY: interpolate(c.value, [0, 1], [0, -70]) },
      { scale: interpolate(c.value, [0, 1], [1, 1.18]) },
    ],
    opacity: interpolate(c.value, [0, 1], [0.6, 0.4]),
  }));

  const canvas = Math.max(height, 720);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient
        colors={p.wash}
        locations={[0, 0.55, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View style={[styles.blob, { width: 580, height: 580, top: -190, left: -190 }, aStyle]}>
        <Blob id="update-glow-a" color={p.glowA} />
      </Animated.View>
      <Animated.View
        style={[styles.blob, { width: 660, height: 660, top: canvas * 0.17, right: -260 }, bStyle]}
      >
        <Blob id="update-glow-b" color={p.glowB} />
      </Animated.View>
      <Animated.View
        style={[styles.blob, { width: 620, height: 620, bottom: -260, left: -120 }, cStyle]}
      >
        <Blob id="update-glow-c" color={p.glowC} />
      </Animated.View>
    </View>
  );
}

/** Light-blue check disc; pops in with a slight overshoot when the download completes. */
function ReadyBadge({ color, ink }: { color: string; ink: string }) {
  const reduce = useReducedMotion();
  const pop = useSharedValue(reduce ? 1 : 0);

  useEffect(() => {
    if (reduce) return;
    pop.value = withSpring(1, { damping: 11, stiffness: 190, mass: 0.8 });
  }, [pop, reduce]);

  const popStyle = useAnimatedStyle(() => {
    const v = pop.value;
    return {
      opacity: Math.min(1, Math.max(0, v * 1.6)),
      transform: [
        { scale: 0.35 + v * 0.65 },
        { rotate: `${-24 + v * 24}deg` },
      ],
    };
  });

  return (
    <Animated.View style={[styles.badge, { backgroundColor: color }, popStyle]}>
      <Check size={18} color={ink} strokeWidth={3} />
    </Animated.View>
  );
}

function Blob({ id, color }: { id: string; color: string }) {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100">
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={0.95} />
          <Stop offset="0.55" stopColor={color} stopOpacity={0.42} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx="50" cy="50" r="50" fill={`url(#${id})`} />
    </Svg>
  );
}

/** Collapsed height the charcoal sheet starts from before it rises into place. */
const SHEET_COLLAPSED = 72;

/**
 * Full-screen page shown while an OTA update downloads and restarts into the new build.
 */
export function UpdateProgress({ progress, version, ready, onRestart, onLater }: UpdateProgressProps) {
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const { isLight } = useAppTheme();
  const p = palette(isLight);
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  const open = useSharedValue(reduce ? 1 : 0);
  const [sheetH, setSheetH] = useState(0);

  const onSheetLayout = (h: number) => {
    if (h <= 0) return;
    const first = sheetH === 0;
    if (Math.abs(h - sheetH) > 0.5) setSheetH(h);
    if (first && !reduce) {
      open.value = withTiming(1, {
        duration: 620,
        easing: Easing.out(Easing.cubic),
      });
    }
  };

  const sheetStyle = useAnimatedStyle(() => {
    const collapsed = Math.max(sheetH - SHEET_COLLAPSED, 0);
    return {
      opacity: sheetH > 0 ? 1 : 0,
      transform: [
        { translateY: interpolate(open.value, [0, 1], [collapsed, 0]) },
      ],
    };
  }, [sheetH]);

  return (
    <View style={[styles.root, { backgroundColor: p.ground }]}>
      <MovingWash p={p} />

      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.brandBlock}>
          <Animated.View entering={FadeIn.duration(520)} style={styles.brand}>
            <BrandMark size={58} color={p.ink} duration={12000} />
            <Text style={[styles.wordmark, { color: p.ink }]}>noeur</Text>
            {version ? (
              <View style={[styles.versionPill, { backgroundColor: p.versionBg }]}>
                <Text style={[styles.versionText, { color: p.versionInk }]}>
                  Version {version}
                </Text>
              </View>
            ) : null}
          </Animated.View>
        </View>

        <Animated.View
          onLayout={(e) => onSheetLayout(e.nativeEvent.layout.height)}
          style={[styles.sheet, { backgroundColor: p.sheet }, sheetStyle]}
        >
          <View
            style={[
              styles.sheetBody,
              { paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
          >
          <View style={styles.sheetHead}>
            <Text style={[styles.title, { color: p.sheetInk }]}>
              {ready ? "Ready to restart" : "Updating"}
            </Text>
            {ready ? <ReadyBadge color={p.badge} ink={p.badgeInk} /> : null}
          </View>

          <View style={styles.metaRow}>
            <Text style={[styles.metaLabel, { color: p.sheetSub }]}>
              {ready ? "Downloaded" : "Downloading..."}
            </Text>
            <Text style={[styles.metaValue, { color: p.sheetInk }]}>{pct}%</Text>
          </View>

          <View
            style={[styles.track, { backgroundColor: p.track }]}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: pct }}
            accessibilityLabel="Update download progress"
          >
            <View style={[styles.fill, { width: `${pct}%`, backgroundColor: p.bar }]} />
          </View>

          {ready ? (
            <>
              <Pressable
                onPress={() => {
                  haptics.medium();
                  onRestart();
                }}
                accessibilityRole="button"
                accessibilityLabel="Restart Noeur to apply the update"
                style={({ pressed }) => [
                  styles.restart,
                  { backgroundColor: p.button, opacity: pressed ? 0.86 : 1 },
                ]}
              >
                <RotateCw size={18} color={p.buttonInk} strokeWidth={2.6} />
                <Text style={[styles.restartText, { color: p.buttonInk }]}>
                  Restart Noeur
                </Text>
              </Pressable>
              {onLater ? (
                <View style={styles.laterRow}>
                  <Text style={[styles.note, { color: p.sheetSub }]}>
                    Applies next launch.
                  </Text>
                  <Pressable
                    onPress={() => {
                      haptics.light();
                      onLater();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Apply the update later"
                    hitSlop={10}
                    style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}
                  >
                    <Text style={[styles.laterText, { color: p.sheetInk }]}>Later</Text>
                  </Pressable>
                </View>
              ) : (
                <Text style={[styles.note, { color: p.sheetSub }]}>
                  It will apply the next time you open Noeur.
                </Text>
              )}
            </>
          ) : (
            <Text style={[styles.note, { color: p.sheetSub }]}>
              Keep Noeur open. This only takes a moment.
            </Text>
          )}
          </View>
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  blob: { position: "absolute" },
  safe: { flex: 1 },
  brandBlock: { flex: 1, alignItems: "center", justifyContent: "center" },
  brand: { alignItems: "center" },
  wordmark: {
    fontFamily: SERIF_ITALIC,
    fontSize: 38,
    lineHeight: 44,
    marginTop: 0,
    letterSpacing: -0.5,
  },
  versionPill: {
    marginTop: 18,
    height: 32,
    paddingHorizontal: 15,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  versionText: { fontSize: 13, fontWeight: "500" },
  sheet: {
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    overflow: "hidden",
  },
  sheetBody: {
    paddingTop: 28,
    paddingHorizontal: 22,
  },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
  title: {
    flexShrink: 1,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "800",
    letterSpacing: -0.6,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 26,
    marginBottom: 10,
  },
  metaLabel: { fontSize: 15, fontWeight: "500" },
  metaValue: { fontSize: 15, fontWeight: "700" },
  track: { height: 9, borderRadius: 999, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999 },
  restart: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    height: 56,
    borderRadius: 28,
    marginTop: 22,
  },
  restartText: { fontSize: 16, fontWeight: "700" },
  laterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
  },
  note: { fontSize: 12.5, fontWeight: "400", lineHeight: 17, marginTop: 14 },
  laterText: { fontSize: 13, fontWeight: "600" },
});
