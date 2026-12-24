import { GlassButton } from "@/components/ui/glass-button";
import React, { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { AnimatedText, Text, TextInput } from "@/components/ui/app-text";
import { Star } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  FadeIn,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/auth/AuthContext";
import { CloseButton } from "@/components/ui/close-button";
import { GlassFace } from "@/components/ui/liquid-glass";
import { GlowCloud } from "@/components/ui/glow-cloud";
import { PickSurface } from "@/components/ui/pick-surface";
import { usePortal, useBackClose } from "@/components/ui/overlay-host";
import { useToast } from "@/components/ui/toast-provider";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useOverlayLifecycle } from "@/components/ui/use-overlay-lifecycle";
import { FEEDBACK_TOPICS, sendFeedback, subscribeFeedback } from "@/lib/feedback";
import { haptics } from "@/lib/haptics";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/typography";

const FILL = ["#F6C445", "#7ED06A", "#3CBF73"] as const;
const OPEN_MS = 380;

/**
 * Rating card from the home bubble and Settings; Send mails the note.
 */
export function FeedbackSheet() {
  const [open, setOpen] = useState(false);
  const { mounted, closing, opened, exited } = useOverlayLifecycle(open);

  useEffect(() => subscribeFeedback(setOpen), []);

  usePortal(
    mounted ? (
      <Card
        closing={closing}
        onClose={() => setOpen(false)}
        onOpened={opened}
        onExited={exited}
      />
    ) : null,
  );
  return null;
}

function Card({
  closing,
  onClose,
  onOpened,
  onExited,
}: {
  closing: boolean;
  onClose: () => void;
  onOpened: () => void;
  onExited: () => void;
}) {
  const { colors: c } = useAppTheme();
  const { user } = useAuth();
  const toast = useToast();
  const reduce = useReducedMotion();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardHeight();
  const { height: winH } = useWindowDimensions();
  const [stars, setStars] = useState(0);
  const [chips, setChips] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [natural, setNatural] = useState(0);
  const presence = useSharedValue(0);
  const fill = useSharedValue(0);
  const grow = useSharedValue(0);
  const extra = useSharedValue(0);

  useBackClose(onClose, !closing);

  useEffect(() => {
    onOpened();
  }, [onOpened]);

  useEffect(() => {
    if (!closing) {
      presence.value = reduce
        ? 1
        : withTiming(1, { duration: 340, easing: Easing.out(Easing.cubic) });
      return;
    }
    if (reduce) {
      presence.value = 0;
      onExited();
      return;
    }
    presence.value = withTiming(0, { duration: 280, easing: Easing.inOut(Easing.cubic) }, (done) => {
      if (done) runOnJS(onExited)();
    });
  }, [closing, onExited, presence, reduce]);

  useEffect(() => {
    const easing = Easing.inOut(Easing.cubic);
    fill.value = withTiming(stars / 5, { duration: OPEN_MS, easing });
    extra.value = natural > 80 ? natural : stars > 0 ? 320 : 0;
    grow.value = withTiming(stars > 0 ? 1 : 0, { duration: OPEN_MS, easing });
  }, [extra, fill, grow, natural, stars]);

  const scrimStyle = useAnimatedStyle(() => ({ opacity: presence.value }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: presence.value,
    transform: [
      { translateY: (1 - presence.value) * 18 },
      { scale: 0.94 + presence.value * 0.06 },
    ],
  }));
  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));
  const extraStyle = useAnimatedStyle(() => ({
    height: extra.value * grow.value,
    opacity: grow.value,
    overflow: "hidden",
  }));
  const cancelStyle = useAnimatedStyle(() => ({
    height: (1 - grow.value) * 56,
    opacity: 1 - grow.value,
    overflow: "hidden",
  }));

  const liked = stars >= 4;
  const question = liked ? "What did you like?" : "What can we fix?";

  const toggle = (topic: string) => {
    haptics.light();
    setChips((prev) =>
      prev.includes(topic) ? prev.filter((item) => item !== topic) : [...prev, topic],
    );
  };

  const send = async () => {
    if (sending || stars < 1) return;
    setSending(true);
    setError(null);
    try {
      await sendFeedback({
        stars,
        chips,
        note: note.trim(),
        from: user?.email,
      });
      haptics.light();
      toast.success({ title: "Sent", body: "Thanks. We read every note." });
      onClose();
    } catch (e) {
      setSending(false);
      setError(e instanceof Error ? e.message : "Couldn’t send that. Try again.");
    }
  };

  const maxH = Math.max(180, winH - kb - insets.top - 28);

  return (
    <View
      style={[styles.overlay, { paddingBottom: kb, paddingTop: insets.top }]}
      accessibilityViewIsModal
      pointerEvents={closing ? "none" : "auto"}
    >
      <Animated.View style={[StyleSheet.absoluteFill, scrimStyle]}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={onClose}
        />
      </Animated.View>
      <Animated.View style={[styles.shadow, cardStyle, { maxHeight: maxH }]}>
        <View style={[styles.card, { backgroundColor: c.sheetFill, maxHeight: maxH }]}>
          {c.glass ? <GlassFace kind="panel" radius={28} /> : null}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            bounces={false}
            showsVerticalScrollIndicator={false}
            style={styles.cardScroll}
            contentContainerStyle={styles.cardBody}
          >
        <GlowCloud size={44} />
        <Text style={[styles.title, { color: c.text }]}>How is Noeur?</Text>
        <View style={[styles.track, { backgroundColor: c.track }]}>
          <Animated.View style={[styles.fill, fillStyle]}>
            <LinearGradient
              colors={FILL}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          <View style={styles.starRow}>
            {[0, 1, 2, 3, 4].map((index) => {
              const on = index < stars;
              return (
                <Pressable
                  key={index}
                  onPress={() => {
                    haptics.light();
                    setStars(index + 1);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${index + 1} star${index === 0 ? "" : "s"}`}
                  hitSlop={6}
                  style={styles.starHit}
                >
                  <Star
                    size={22}
                    color={on ? "#FFFFFF" : c.textTertiary}
                    fill={on ? "#FFFFFF" : "transparent"}
                    strokeWidth={on ? 0 : 1.7}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>

        <Animated.View
          style={[styles.extraClip, extraStyle]}
          pointerEvents={stars > 0 ? "auto" : "none"}
        >
          <View
            style={styles.extra}
            onLayout={(e) => {
              const next = Math.round(e.nativeEvent.layout.height);
              setNatural((prev) => (next > prev + 1 ? next : prev));
            }}
          >
            <AnimatedText
              key={question}
              entering={reduce ? undefined : FadeIn.duration(220)}
              style={[styles.ask, { color: c.text }]}
            >
              {question}
            </AnimatedText>
            <View style={styles.chips}>
              {FEEDBACK_TOPICS.map((topic) => {
                const on = chips.includes(topic);
                return (
                  <PickSurface
                    key={topic}
                    selected={on}
                    onPress={() => toggle(topic)}
                    accessibilityLabel={topic}
                    style={styles.chip}
                    idleColor={c.background}
                    checkSize={20}
                    checkTop={-5}
                    checkRight={-6}
                  >
                    <Text style={[styles.chipText, { color: on ? c.onAccent : c.text }]}>
                      {topic}
                    </Text>
                  </PickSurface>
                );
              })}
            </View>
            <View style={[styles.inputSurface, { backgroundColor: c.track }]}>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Write a note"
                placeholderTextColor={c.textTertiary}
                multiline
                maxLength={800}
                style={[styles.input, { color: c.text, backgroundColor: "transparent" }]}
              />
            </View>
            {error ? <Text style={[styles.error, { color: c.red }]}>{error}</Text> : null}
            <GlassButton
              onPress={() => void send()}
              disabled={sending}
              accessibilityRole="button"
              accessibilityLabel="Send feedback"
              style={({ pressed }) => [
                styles.send,
                {
                  backgroundColor: c.accent,
                  opacity: sending ? 0.6 : pressed ? 0.86 : 1,
                },
              ]}
            >
              <Text style={[styles.sendText, { color: c.onAccentBlue }]}>
                {sending ? "Sending" : "Send"}
              </Text>
            </GlassButton>
          </View>
        </Animated.View>

        <Animated.View style={[styles.cancelClip, cancelStyle]} pointerEvents={stars > 0 ? "none" : "auto"}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            style={styles.cancel}
          >
            <Text style={[styles.cancelText, { color: c.textSecondary }]}>Cancel</Text>
          </Pressable>
        </Animated.View>
          </ScrollView>
        <CloseButton
          onPress={() => {
            if (sending) return;
            haptics.light();
            onClose();
          }}
          disabled={sending}
          label="Close feedback"
          style={styles.close}
        />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  shadow: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 400,
    borderRadius: 28,
    boxShadow: "0 18px 40px rgba(18, 21, 27, 0.18)",
  },
  card: { borderRadius: 28, overflow: "hidden" },
  cardScroll: { maxHeight: "100%" },
  close: { position: "absolute", top: 14, right: 14, zIndex: 2 },
  cardBody: { alignItems: "center", paddingTop: 22, paddingBottom: 8, paddingHorizontal: 18 },
  title: {
    marginTop: 8,
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  track: {
    marginTop: 16,
    alignSelf: "stretch",
    height: 52,
    borderRadius: 26,
    justifyContent: "center",
    overflow: "hidden",
  },
  fill: { position: "absolute", left: 0, top: 0, bottom: 0 },
  starRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
  },
  starHit: { width: 36, height: 44, alignItems: "center", justifyContent: "center" },
  extraClip: { alignSelf: "stretch" },
  extra: { position: "absolute", top: 0, left: 0, right: 0, paddingTop: 16 },
  cancelClip: { alignSelf: "stretch" },
  ask: { ...TYPE.sectionTitle, textAlign: "center" },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
    marginTop: 12,
  },
  chip: {
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: { fontSize: 13, fontWeight: "500" },
  inputSurface: {
    marginTop: 14,
    borderRadius: 16,
    overflow: "hidden",
  },
  input: {
    minHeight: 84,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 15,
    fontWeight: "400",
    textAlignVertical: "top",
  },
  error: { marginTop: 8, fontSize: 13, fontWeight: "500", textAlign: "center" },
  send: {
    marginTop: 14,
    marginBottom: 14,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  sendText: { ...TYPE.sectionTitle },
  cancel: {
    alignSelf: "stretch",
    height: 56,
    paddingTop: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: { fontSize: 15, fontWeight: "600" },
});
