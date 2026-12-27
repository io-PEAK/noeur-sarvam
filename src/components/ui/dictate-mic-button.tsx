import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Mic, Square } from "lucide-react-native";
import { useAuth } from "@/auth/AuthContext";
import { dictateVoice } from "@/lib/ai";
import { buildDictateContext } from "@/lib/dictate-context";
import { VOICE_CONVERSATION_OPTIONS } from "@/lib/voice-recording";
import { VOICE_LANGUAGE_KEY } from "@/lib/voice-languages";
import { useAppTheme } from "@/theme/theme-context";
import type { AudioRecorder } from "expo-audio";

/**
 * Compact Dictate mic for editor search fields: tap to record, tap again for clean
 * editable text (fillers and corrections removed). Falls back to Saaras in the worker.
 */
export function DictateMicButton(props: {
  onText: (text: string) => void;
  contextNames?: readonly string[];
  accessibilityLabel?: string;
}) {
  const { colors: c } = useAppTheme();
  const { getIdToken } = useAuth();
  const [state, setState] = useState<"idle" | "recording" | "busy">("idle");
  const recorderRef = useRef<AudioRecorder | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const recorder = recorderRef.current;
      recorderRef.current = null;
      recorder?.stop().catch(() => undefined);
    };
  }, []);

  const start = async () => {
    try {
      const { AudioModule } = await import("expo-audio");
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) return;
      const recorder = new AudioModule.AudioRecorder(VOICE_CONVERSATION_OPTIONS);
      await recorder.prepareToRecordAsync(VOICE_CONVERSATION_OPTIONS);
      recorderRef.current = recorder;
      recorder.record();
      if (mounted.current) setState("recording");
    } catch {
      if (mounted.current) setState("idle");
    }
  };

  const stopAndDictate = async () => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (!recorder) return;
    setState("busy");
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error("no audio");
      const code = (await AsyncStorage.getItem(VOICE_LANGUAGE_KEY).catch(() => null)) ?? undefined;
      const context = buildDictateContext({ plannedFoods: props.contextNames });
      const { text } = await dictateVoice(uri, getIdToken, code, context || undefined);
      if (text && mounted.current) props.onText(text);
    } catch {
      /* silent failure: typing still works, and the field keeps its manual path */
    } finally {
      if (mounted.current) setState("idle");
    }
  };

  const toggle = () => {
    if (state === "idle") void start();
    else if (state === "recording") void stopAndDictate();
  };

  return (
    <Pressable
      onPress={toggle}
      disabled={state === "busy"}
      accessibilityRole="button"
      accessibilityLabel={
        state === "recording"
          ? "Stop dictation"
          : state === "busy"
            ? "Dictating"
            : (props.accessibilityLabel ?? "Dictate with your voice")
      }
      accessibilityState={{ busy: state === "busy", selected: state === "recording" }}
      hitSlop={8}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor:
            state === "recording" ? c.redSoft : pressed ? c.backgroundSelected : c.backgroundElement,
          opacity: state === "busy" ? 0.55 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {state === "recording" ? (
        <Square size={13} color={c.red} fill={c.red} />
      ) : (
        <Mic size={16} color={c.textSecondary} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
});
