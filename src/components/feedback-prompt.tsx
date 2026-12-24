import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Svg, { Path } from "react-native-svg";
import { ArrowUpRight, Heart, Star } from "lucide-react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { usePathname } from "expo-router";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";
import {
  feedbackPromptEligible,
  openFeedback,
  subscribeFeedbackUsage,
  subscribePromptDismiss,
} from "@/lib/feedback";

/** Anchored on the home cloud so the tail stays on it while that cloud bobs. */
export function FeedbackPrompt() {
  const { colors: c } = useAppTheme();
  const path = usePathname();
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState<"hidden" | "in" | "out">("hidden");
  const dismissed = useRef(false);
  const v = useSharedValue(0);
  const gen = useRef(0);

  useEffect(() => {
    let live = true;
    const showIfEligible = (eligible: boolean) => {
      if (live && eligible && !dismissed.current) setPhase("in");
    };
    const checkEligibility = () => {
      feedbackPromptEligible().then(showIfEligible).catch((error) => {
        console.error("Could not check feedback prompt eligibility", error);
      });
    };
    checkEligibility();
    const unsubscribeUsage = subscribeFeedbackUsage(showIfEligible);
    const unsubscribe = subscribePromptDismiss(() => {
      dismissed.current = true;
      setPhase((current) => (current === "hidden" ? current : "out"));
    });
    return () => {
      live = false;
      unsubscribeUsage();
      unsubscribe();
    };
  }, []);

  const onHome = path === "/";

  useEffect(() => {
    const id = ++gen.current;
    if (phase === "hidden") return;
    if (phase === "in" && onHome) {
      v.value = reduce
        ? 1
        : withDelay(680, withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) }));
      return;
    }
    v.value = withTiming(
      0,
      { duration: reduce ? 0 : 380, easing: Easing.inOut(Easing.cubic) },
      (done) => {
        if (done && gen.current === id && phase === "out") runOnJS(setPhase)("hidden");
      },
    );
  }, [onHome, phase, reduce, v]);

  const motion = useAnimatedStyle(() => ({
    opacity: v.value,
    transform: [
      { translateX: (1 - v.value) * 18 },
      { translateY: (1 - v.value) * 14 },
      { scale: 0.86 + v.value * 0.14 },
    ],
  }));

  if (phase === "hidden") return null;

  return (
    <Animated.View
      pointerEvents={phase === "in" && onHome ? "auto" : "none"}
      style={[styles.anchor, motion]}
    >
      <Pressable
        onPress={() => {
          haptics.light();
          openFeedback();
        }}
        accessibilityRole="button"
        accessibilityLabel="How’s the app? Share feedback"
        style={({ pressed }) => [
          styles.bubble,
          {
            backgroundColor: c.backgroundSelected,
            borderColor: c.separator,
            transform: [{ scale: pressed ? 0.98 : 1 }],
          },
        ]}
      >
        <Marks />
        <View style={styles.copy}>
          <Text style={[styles.title, { color: c.text }]}>How’s the app?</Text>
          <View style={styles.subRow}>
            <Text style={[styles.sub, { color: c.textSecondary }]}>Share feedback</Text>
            <ArrowUpRight size={14} color={c.textSecondary} strokeWidth={2.2} />
          </View>
        </View>
      </Pressable>
      <BubbleTail color={c.backgroundSelected} />
    </Animated.View>
  );
}

function BubbleTail({ color }: { color: string }) {
  return (
    <Svg width={16} height={15} viewBox="0 0 16 15" style={styles.tail}>
      <Path
        d="M0 0c5 0 7 3 9 6 2 3 3 4 5 4 1 0 1 2 0 3-1 2-3 2-5 1C5 12 2 7 0 0Z"
        fill={color}
      />
    </Svg>
  );
}

function Marks() {
  return (
    <View style={styles.marks}>
      <View style={styles.chat}>
        <View style={styles.dot} />
        <View style={styles.dot} />
        <View style={styles.dot} />
      </View>
      <View style={styles.star}>
        <Star size={11} color="#FFFFFF" fill="#FFFFFF" strokeWidth={0} />
      </View>
      <View style={styles.heart}>
        <Heart size={14} color="#F0567A" fill="#F0567A" strokeWidth={0} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: "absolute",
    right: 54,
    bottom: 44,
    width: 198,
    zIndex: 5,
  },
  bubble: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingLeft: 12,
    paddingRight: 14,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: "0 10px 24px rgba(18, 21, 27, 0.12)",
  },
  copy: { flex: 1, gap: 1 },
  title: { fontSize: 16, fontWeight: "700", letterSpacing: -0.3 },
  subRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  sub: { fontSize: 13.5, fontWeight: "500" },
  tail: {
    position: "absolute",
    right: -11,
    bottom: -4,
  },
  marks: { width: 42, height: 40 },
  chat: {
    position: "absolute",
    left: 0,
    top: 6,
    width: 28,
    height: 20,
    borderRadius: 8,
    backgroundColor: "#4AA3F5",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  dot: { width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: "#FFFFFF" },
  star: {
    position: "absolute",
    left: 18,
    top: 0,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#F6C445",
    alignItems: "center",
    justifyContent: "center",
  },
  heart: { position: "absolute", left: 2, top: 24 },
});
