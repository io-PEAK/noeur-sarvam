import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import { ArrowUpRight } from "lucide-react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/typography";
import { useReduceMotion } from "@/components/ui/ai-status";
import { Spinner } from "@/components/ui/spinner";
import {
  FREE_CHATS_PER_DAY,
  clearQuotaReset,
  formatQuotaLeft,
  formatQuotaShort,
  quotaElapsedFraction,
} from "@/data/quota-store";

export interface QuotaNoticeProps {
  /** Epoch ms when the daily chat allowance returns. */
  resetAt: number;
  uid: string | null;
  /** Unlocks the composer once the exit animation finishes. */
  onExpired: () => void;
  /** Opens the upgrade path; the pill spins until it resolves. */
  onUpgrade: () => void | Promise<void>;
}

const CAPSULE_H = 46;
const CAPSULE_GAP = 8;
const OPEN_MS = 220;
const FADE_MS = 160;
const LIFT = 6;

/** Upgrade pill stays compiled but hidden until payments exist. */
const SHOW_UPGRADE = false;

/** Shared-value writes live in module scope: the compiler lint forbids mutating hook-owned values. */
function setPressed(press: SharedValue<number>, to: number, reduce: boolean) {
  "worklet";
  press.value = reduce
    ? to
    : withTiming(to, {
        duration: to > 0 ? 110 : 170,
        easing: to > 0 ? Easing.out(Easing.cubic) : Easing.out(Easing.quad),
      });
}

/** Shared-value writes live in module scope: the compiler lint forbids mutating hook-owned values. */
function setCapsule(
  height: SharedValue<number>,
  opacity: SharedValue<number>,
  lift: SharedValue<number>,
  to: number,
  visible: boolean,
  reduce: boolean,
) {
  "worklet";
  if (reduce) {
    height.value = to;
    opacity.value = visible ? 1 : 0;
    lift.value = 0;
    return;
  }
  height.value = withTiming(to, {
    duration: OPEN_MS,
    easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
  });
  opacity.value = withTiming(visible ? 1 : 0, {
    duration: FADE_MS,
    easing: visible ? Easing.out(Easing.quad) : Easing.in(Easing.quad),
  });
  lift.value = withTiming(visible ? 0 : LIFT, {
    duration: OPEN_MS,
    easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
  });
}

/** Compact composer capsule with a live countdown to the daily chat reset. */
export function QuotaNotice({ resetAt, uid, onExpired, onUpgrade }: QuotaNoticeProps) {
  const { colors: c, isLight } = useAppTheme();
  const reduce = useReduceMotion();
  const { width } = useWindowDimensions();
  const [now, setNow] = useState(() => Date.now());
  const [openH, setOpenH] = useState(CAPSULE_H + CAPSULE_GAP);
  const [busy, setBusy] = useState(false);

  const height = useSharedValue(reduce ? CAPSULE_H + CAPSULE_GAP : 0);
  const opacity = useSharedValue(reduce ? 1 : 0);
  const lift = useSharedValue(0);
  const press = useSharedValue(0);
  const closing = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const surface = c.backgroundElement;
  const rim = c.separator;
  const ring = isLight ? "#E4573F" : "#FF8C7B";
  const dot = isLight ? "rgba(18, 21, 27, 0.38)" : "rgba(244, 242, 238, 0.38)";
  const track = isLight
      ? "rgba(228, 87, 63, 0.14)"
      : "rgba(255, 140, 123, 0.16)";
  const pill = isLight
      ? {
          fill: "#FFFFFF",
          ink: "#12151B",
          rim: "rgba(18, 21, 27, 0.08)",
          shadow: "rgba(18, 21, 27, 0.10)",
          shade: "rgba(18, 21, 27, 0.06)",
        }
      : {
          fill: "#38383F",
          ink: "#F4F2EE",
          rim: "rgba(255, 255, 255, 0.14)",
          shadow: "rgba(0, 0, 0, 0.40)",
          shade: "rgba(0, 0, 0, 0.18)",
        };

  const clip = useAnimatedStyle(() => ({
    height: height.value,
    opacity: opacity.value,
    transform: [{ translateY: lift.value }],
  }));

  const pressStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: 1 - press.value * 0.05 },
      { translateY: press.value * 1.2 },
    ],
  }));

  const shadeStyle = useAnimatedStyle(() => ({ opacity: press.value }));

  useEffect(() => {
    setCapsule(height, opacity, lift, openH, true, reduce);
  }, [openH, reduce, height, opacity, lift]);

  useEffect(() => {
    setPressed(press, busy ? 1 : 0, reduce);
  }, [busy, reduce, press]);

  useEffect(() => {
    const tick = () => {
      const at = Date.now();
      if (at >= resetAt) {
        if (closing.current) return;
        closing.current = true;
        void clearQuotaReset(uid);
        if (reduce) {
          onExpired();
          return;
        }
        setCapsule(height, opacity, lift, 0, false, reduce);
        closeTimer.current = setTimeout(onExpired, OPEN_MS + 20);
        return;
      }
      setNow(at);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [resetAt, uid, onExpired, reduce, height, opacity, lift]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  const handleUpgrade = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onUpgrade();
    } catch {
      /* the pill returns to its label */
    } finally {
      setBusy(false);
    }
  }, [busy, onUpgrade]);

  const left = Math.max(0, resetAt - now);
  const elapsed = quotaElapsedFraction(left);
  const barPct = `${(elapsed * 100).toFixed(2)}%` as `${number}%`;
  const allowance = `${FREE_CHATS_PER_DAY}/${FREE_CHATS_PER_DAY}`;
  const usage =
    width >= 410
      ? `${allowance} free chats`
      : width >= 385
        ? `${allowance} chats`
        : allowance;

  return (
    <Animated.View style={[styles.clip, clip]}>
      <View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0) setOpenH(h + CAPSULE_GAP);
        }}
        style={[styles.capsule, { backgroundColor: surface, borderColor: rim }]}
      >
        <View style={[styles.ring, { borderColor: ring }]} />
        {SHOW_UPGRADE ? (
          <>
            <View
              style={styles.status}
              accessible
              accessibilityRole="alert"
              accessibilityLabel={`${FREE_CHATS_PER_DAY} of ${FREE_CHATS_PER_DAY} free chats used. Resets in ${formatQuotaLeft(left)}.`}
            >
              <Text numberOfLines={1} style={[styles.usage, { color: c.text }]}>
                {usage}
              </Text>
              <View style={[styles.dot, { backgroundColor: dot }]} />
              <Text numberOfLines={1} style={[styles.time, { color: c.textSecondary }]}>
                {`${formatQuotaShort(left)} left`}
              </Text>
            </View>
            <View
              style={[
                styles.divider,
                { backgroundColor: c.separator },
              ]}
            />
            <Animated.View style={[styles.upgradeWrap, pressStyle]}>
              <Pressable
                onPress={() => void handleUpgrade()}
                disabled={busy}
                hitSlop={{ top: 7, bottom: 7, left: 4, right: 4 }}
                accessibilityRole="button"
                accessibilityLabel="Upgrade"
                accessibilityState={{ disabled: busy, busy }}
                style={[
                  styles.upgrade,
                  {
                    backgroundColor: pill.fill,
                    borderColor: pill.rim,
                    shadowColor: pill.shadow,
                  },
                  busy && styles.upgradePressed,
                ]}
              >
                <Animated.View
                  pointerEvents="none"
                  style={[styles.shade, { backgroundColor: pill.shade }, shadeStyle]}
                />
                <Text
                  style={[
                    styles.upgradeText,
                    { color: pill.ink, opacity: busy ? 0 : 1 },
                  ]}
                >
                  Upgrade
                </Text>
                <ArrowUpRight
                  size={14}
                  color={pill.ink}
                  strokeWidth={2.4}
                  style={busy ? styles.hidden : undefined}
                />
                {busy && (
                  <View style={styles.busy} pointerEvents="none">
                    <Spinner size="sm" color={pill.ink} />
                  </View>
                )}
              </Pressable>
            </Animated.View>
          </>
        ) : (
          <View
            style={styles.timerRow}
            accessible
            accessibilityRole="alert"
            accessibilityLabel={`${FREE_CHATS_PER_DAY} of ${FREE_CHATS_PER_DAY} free chats used. Resets in ${formatQuotaLeft(left)}.`}
          >
            <Text numberOfLines={1} style={[styles.usage, { color: c.text }]}>
              {usage}
            </Text>
            <View style={styles.timer}>
              <View style={[styles.timerTrack, { backgroundColor: track }]} />
              <View style={[styles.timerFill, { backgroundColor: ring, width: barPct }]} />
              <View style={[styles.timerKnob, { backgroundColor: ring, left: barPct }]} />
            </View>
            <Text numberOfLines={1} style={[styles.time, { color: c.textSecondary }]}>
              {`${formatQuotaShort(left)} left`}
            </Text>
          </View>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden", justifyContent: "flex-end" },
  capsule: {
    height: CAPSULE_H,
    marginBottom: CAPSULE_GAP,
    paddingHorizontal: 12,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexShrink: 0,
  },
  ring: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    flexShrink: 0,
  },
  status: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  timerRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  timer: { flex: 1, height: 16, marginHorizontal: 2, justifyContent: "center" },
  timerTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 6,
    height: 4,
    borderRadius: 2,
  },
  timerFill: { position: "absolute", left: 0, top: 6, height: 4, borderRadius: 2 },
  timerKnob: {
    position: "absolute",
    top: 3.8,
    width: 8.4,
    height: 8.4,
    borderRadius: 4.2,
    marginLeft: -4.2,
  },
  usage: { fontSize: 13.5, lineHeight: 18, fontWeight: "700", letterSpacing: -0.1 },
  dot: { width: 3, height: 3, borderRadius: 1.5, flexShrink: 0 },
  time: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "500",
    letterSpacing: -0.1,
    fontVariant: ["tabular-nums"],
  },
  divider: { width: 1, height: 18, marginHorizontal: 2, flexShrink: 0 },
  upgradeWrap: { flexShrink: 0 },
  upgrade: {
    height: 32,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    flexShrink: 0,
    shadowOpacity: 1,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  upgradePressed: { shadowOpacity: 0, elevation: 0 },
  shade: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 999,
  },
  upgradeText: { ...TYPE.label, letterSpacing: -0.1 },
  hidden: { opacity: 0 },
  busy: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});
