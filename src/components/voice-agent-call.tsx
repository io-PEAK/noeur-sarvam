import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing,
  runOnJS,
  SlideInDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { PhoneOff } from "lucide-react-native";
import { Text } from "@/components/ui/app-text";
import { GeneratingOrb, VOICE_AGENT_ORB_COLORS, type GeneratingOrbState } from "@/components/ui/generating-orb";
import { ConnectingDots } from "@/components/ui/connecting-dots";
import { GlassButton } from "@/components/ui/glass-button";
import { useReduceMotion } from "@/components/ui/ai-status";
import { startNoeurVoiceAgent, type VoiceAgentSession } from "@/lib/voice-agent";
import { useAppTheme } from "@/theme/theme-context";
import type { AudioPlayer } from "expo-audio";

const CALL_START_SOUND = require("../../assets/sounds/call-start.mp3");
const CALL_END_SOUND = require("../../assets/sounds/call-end.mp3");
/** Calling / connected status reads green; errors stay muted. */
const CALLING_GREEN = "#4ADE80";

interface TranscriptLine {
  role: "user" | "bot";
  content: string;
}

const orbStateFor = (state: string): GeneratingOrbState => {
  if (state === "listening") return "listening";
  if (state === "speaking") return "speaking";
  if (state === "connected") return "thinking";
  if (state === "error") return "idle";
  return "thinking";
};

const labelFor = (state: string, error: string | null, hasSpoken: boolean): string => {
  if (error) return error;
  if (state === "speaking") return "Speaking…";
  if (state === "listening") return hasSpoken ? "Listening…" : "Connecting…";
  if (state === "connected") return hasSpoken ? "Connected" : "Connecting…";
  return "Connecting…";
};

/** Full-screen live Voice Agents call layered over the assistant; stopping always releases the mic. */
export function VoiceAgentCall(props: {
  getToken: () => Promise<string | null>;
  userId: string;
  languageCode: string;
  contextSummary: string;
  /** Extra agent variables (operating_mode, editor_context, user_context, user_name). */
  variables?: Record<string, string>;
  onClose: () => void;
}) {
  const { colors: c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const winH = useWindowDimensions().height;
  const [state, setState] = useState("connecting");
  const [hasSpoken, setHasSpoken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const sessionRef = useRef<VoiceAgentSession | null>(null);
  const closedRef = useRef(false);
  const exit = useSharedValue(1);

  const exitStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - exit.value) * winH }],
  }));

  const stop = useCallback(async () => {
    const session = sessionRef.current;
    sessionRef.current = null;
    await session?.stop();
  }, []);

  // Calling chime as the call screen opens; released with the screen.
  useEffect(() => {
    let player: AudioPlayer | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const { createAudioPlayer } = await import("expo-audio");
        if (cancelled) return;
        player = createAudioPlayer(CALL_START_SOUND);
        player.play();
      } catch {
        /* silent: the call still works without the chime */
      }
    })();
    return () => {
      cancelled = true;
      player?.release();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const session = await startNoeurVoiceAgent({
        getToken: props.getToken,
        userId: props.userId,
        languageCode: props.languageCode,
        contextSummary: props.contextSummary,
        variables: props.variables,
        onState: (next) => {
          if (cancelled) return;
          setState(next);
          if (next === "speaking") setHasSpoken(true);
          else if (next === "connecting" || next === "idle") setHasSpoken(false);
        },
        onTranscript: (role, content) => {
          if (cancelled) return;
          setLines((prev) => [...prev.slice(-5), { role, content }]);
        },
        onError: (message) => {
          if (!cancelled) setError(message);
        },
      });
      if (cancelled) {
        await session?.stop();
        return;
      }
      sessionRef.current = session;
      if (session) setState((v) => (v === "connecting" ? "connected" : v));
    })();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") void stop();
    });
    return () => {
      cancelled = true;
      subscription.remove();
      void stop();
    };
    // Session starts once per mount; caller identity and language are mount-time values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playEndSound = async () => {
    try {
      const { createAudioPlayer } = await import("expo-audio");
      const player = createAudioPlayer(CALL_END_SOUND);
      player.play();
      setTimeout(() => player.release(), 1200);
    } catch {
      /* silent: the call still ends without the chime */
    }
  };

  const endCall = () => {
    if (closedRef.current) return;
    closedRef.current = true;
    void playEndSound();
    void stop();
    if (reduce) {
      props.onClose();
      return;
    }
    exit.value = withTiming(0, { duration: 320, easing: Easing.inOut(Easing.quad) }, (finished) => {
      if (finished) runOnJS(props.onClose)();
    });
  };

  return (
    <Animated.View style={[styles.root, exitStyle]}>
      <Animated.View
        entering={reduce ? undefined : SlideInDown.duration(360)}
        style={[styles.fill, { backgroundColor: c.background }]}
      >
        <View
          style={[
            styles.inner,
            {
              paddingTop: insets.top + 24,
              paddingBottom: Math.max(insets.bottom, 16) + 32,
            },
          ]}
        >
          <Text style={[styles.title, { color: c.text }]}>Noeur Assistant</Text>
          {!error && labelFor(state, error, hasSpoken) === "Connecting…" ? (
            <ConnectingDots label="Connecting" style={[styles.status, { color: CALLING_GREEN }]} />
          ) : (
            <Text style={[styles.status, { color: error ? c.red : CALLING_GREEN }]}>
              {labelFor(state, error, hasSpoken)}
            </Text>
          )}
          <Pressable
            style={styles.orbWrap}
            disabled={state !== "speaking"}
            onPress={() => sessionRef.current?.interrupt()}
            accessibilityRole="button"
            accessibilityLabel="Stop the assistant and listen"
          >
            <GeneratingOrb size={216} state={orbStateFor(state)} colors={VOICE_AGENT_ORB_COLORS} />
          </Pressable>
          <View style={styles.transcript}>
            {lines.map((line, i) => (
              <Text
                key={`${i}-${line.role}`}
                style={[
                  styles.line,
                  { color: line.role === "user" ? c.text : c.textSecondary, textAlign: line.role === "user" ? "right" : "left" },
                ]}
              >
                {line.content}
              </Text>
            ))}
          </View>
          <GlassButton
            tone="danger"
            onPress={endCall}
            accessibilityRole="button"
            accessibilityLabel="End live call"
            style={({ pressed }) => [styles.end, { backgroundColor: c.danger, opacity: pressed ? 0.85 : 1 }]}
          >
            <PhoneOff size={22} color={c.onDanger} />
          </GlassButton>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 40 },
  fill: { flex: 1 },
  inner: { flex: 1, alignItems: "center", paddingHorizontal: 24 },
  title: { fontSize: 20, fontWeight: "600", letterSpacing: -0.3 },
  status: { fontSize: 14, fontWeight: "500", marginTop: 8, textAlign: "center" },
  orbWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  transcript: { width: "100%", maxHeight: 120, gap: 8, marginBottom: 20 },
  line: { fontSize: 14.5, fontWeight: "500", lineHeight: 20 },
  end: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center" },
});
