import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { BrandMark } from "@/components/brand-mark";
import { SERIF_ITALIC } from "@/auth/auth-tokens";

/** How long the mark holds before the screen dissolves into the app. */
const HOLD_MS = 1500;
const REDUCED_HOLD_MS = 700;
const EXIT_MS = 420;

/**
 * Black brand moment between Setting up and Home: the loop mark and wordmark, then a
 * plain fade. Deliberately minimal; Home's own rise follows.
 */
export function BrandScreen({ onDone }: { onDone: () => void }) {
  const reduce = useReducedMotion();
  const fade = useSharedValue(1);

  useEffect(() => {
    const t = setTimeout(() => {
      fade.value = withTiming(0, { duration: EXIT_MS }, (done) => {
        if (done) runOnJS(onDone)();
      });
    }, reduce ? REDUCED_HOLD_MS : HOLD_MS);
    return () => clearTimeout(t);
  }, [fade, onDone, reduce]);

  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  return (
    <Animated.View style={[styles.root, fadeStyle]}>
      <View style={styles.center}>
        <BrandMark size={86} color="#FFFFFF" duration={9000} />
        <Text style={styles.brand} accessibilityLabel="noeur">
          noeur
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0B0C10" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  brand: {
    fontFamily: SERIF_ITALIC,
    fontSize: 46,
    lineHeight: 54,
    color: "#FFFFFF",
    marginTop: 14,
  },
});
