import React, { useEffect } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, {
  Easing,
  FadeInUp,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { X } from "lucide-react-native";
import { useAppTheme } from "@/theme/theme-context";
import { useReduceMotion } from "@/components/ui/ai-status";
import { haptics, systemHaptics } from "@/lib/haptics";

interface UpdateReadyChipProps {
  /** "available" opens the notes; "ready" applies the downloaded update. */
  mode: "available" | "ready";
  onPress: () => void;
  /** Put the chip away for this session; the update still applies next launch. */
  onDismiss: () => void;
  /** The parent owns the dock geometry and passes the position in. */
  style?: StyleProp<ViewStyle>;
}

/**
 * The one piece of update UI shown while the app is in use: a small, dismissible pill above the
 * floating dock, not a modal or snackbar, so it never covers the chat or content. "Update
 * available" opens the notes; "Update ready" offers now or next launch.
 */
export function UpdateReadyChip({ mode, onPress, onDismiss, style }: UpdateReadyChipProps) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const pulse = useSharedValue(0);
  const ready = mode === "ready";
  const label = ready ? "Update ready" : "Update available";
  const action = ready ? "Restart" : "What’s new";

  useEffect(() => {
    if (reduce) {
      pulse.value = 0;
      return;
    }
    pulse.value = withRepeat(
      withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    );
  }, [pulse, reduce]);

  const halo = useAnimatedStyle(() => ({
    opacity: 0.14 + pulse.value * 0.18,
    transform: [{ scale: 1 + pulse.value * 0.7 }],
  }));

  return (
    <Animated.View
      entering={FadeInUp.springify(420).damping(19).stiffness(190)}
      exiting={FadeOut.duration(160)}
      style={[
        styles.wrap,
        {
          backgroundColor: c.surface,
          borderColor: c.tabBarBorder,
          boxShadow: c.shadow,
        },
        style,
      ]}
    >
      <Pressable
        onPress={() => {
          systemHaptics.light();
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={
          ready
            ? "Update ready. Restart to apply the update."
            : "Update available. See what’s new."
        }
        style={styles.main}
      >
        <View style={styles.dotWrap}>
          <Animated.View
            style={[styles.dotHalo, { backgroundColor: c.green }, halo]}
          />
          <View style={[styles.dot, { backgroundColor: c.green }]} />
        </View>
        <Text style={[styles.label, { color: c.text }]}>{label}</Text>
        <Text style={[styles.action, { color: c.accent }]}>{action}</Text>
      </Pressable>

      <Pressable
        onPress={() => {
          haptics.light();
          onDismiss();
        }}
        accessibilityRole="button"
        accessibilityLabel="Dismiss update notice"
        hitSlop={10}
        style={({ pressed }) => [styles.close, { opacity: pressed ? 0.6 : 1 }]}
      >
        <X size={14} color={c.textTertiary} strokeWidth={2.6} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: 48,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
  },
  main: {
    flex: 1,
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingLeft: 14,
  },
  dotWrap: { width: 12, height: 12, alignItems: "center", justifyContent: "center" },
  dotHalo: { position: "absolute", width: 12, height: 12, borderRadius: 6, opacity: 0.18 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  label: { flex: 1, fontSize: 13.5, fontWeight: "600", letterSpacing: -0.1 },
  action: { fontSize: 13.5, fontWeight: "700", letterSpacing: -0.1 },
  close: {
    height: "100%",
    paddingLeft: 16,
    paddingRight: 14,
    alignItems: "center",
    justifyContent: "center",
  },
});
