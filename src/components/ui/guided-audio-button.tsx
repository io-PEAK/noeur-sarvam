import React, { useEffect, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pause, Play } from "lucide-react-native";
import { GlassButton } from "@/components/ui/glass-button";
import { VOICE_LANGUAGE_KEY } from "@/lib/voice-languages";
import { GUIDED_AUDIO } from "@/data/guided-audio-manifest";
import { guidedAudioSourceFor } from "@/lib/guided-audio";
import { useAppTheme } from "@/theme/theme-context";
import type { AudioPlayer } from "expo-audio";

type Player = AudioPlayer;

/** Plays the bundled Content Studio guided session in the user's voice language, when one exists. */
export function GuidedAudioButton(props: { label?: string }) {
  const { colors: c } = useAppTheme();
  const [source, setSource] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const playerRef = useRef<Player | null>(null);

  useEffect(() => {
    let cancelled = false;
    void AsyncStorage.getItem(VOICE_LANGUAGE_KEY)
      .then((code) => {
        if (!cancelled) setSource(guidedAudioSourceFor(code, GUIDED_AUDIO));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      const player = playerRef.current;
      playerRef.current = null;
      player?.release();
    };
  }, []);

  if (source === null) return null;

  const toggle = async () => {
    try {
      if (!playerRef.current) {
        setBusy(true);
        const { createAudioPlayer } = await import("expo-audio");
        const player = createAudioPlayer(source);
        playerRef.current = player;
        player.addListener("playbackStatusUpdate", (status) => {
          if (!status.didJustFinish) return;
          setPlaying(false);
          // A finished player won't play again; drop it so the next press starts a fresh one.
          if (playerRef.current === player) playerRef.current = null;
          player.release();
        });
        setBusy(false);
      }
      const player = playerRef.current;
      if (!player) return;
      if (playing) {
        player.pause();
        setPlaying(false);
      } else {
        player.play();
        setPlaying(true);
      }
    } catch {
      setBusy(false);
      setPlaying(false);
    }
  };

  return (
    <GlassButton
      tone="clear"
      onPress={() => void toggle()}
      accessibilityRole="button"
      accessibilityLabel={
        playing
          ? `Pause guided audio${props.label ? ` for ${props.label}` : ""}`
          : `Play guided workout audio${props.label ? ` for ${props.label}` : ""}`
      }
      accessibilityState={{ busy, selected: playing }}
      hitSlop={10}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement, opacity: busy ? 0.6 : pressed ? 0.85 : 1 },
      ]}
    >
      {playing ? <Pause size={15} color={c.textSecondary} /> : <Play size={15} color={c.textSecondary} />}
    </GlassButton>
  );
}

const styles = StyleSheet.create({
  btn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", marginRight: 8 },
});
