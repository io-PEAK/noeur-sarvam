import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, ChevronDown, Mic, MicOff, PhoneOff, X } from "lucide-react-native";
import { Text } from "@/components/ui/app-text";
import { GeneratingOrb, VOICE_AGENT_ORB_COLORS, type GeneratingOrbState } from "@/components/ui/generating-orb";
import { AgentLabelShimmer, useReduceMotion } from "@/components/ui/ai-status";
import { ConnectingDots } from "@/components/ui/connecting-dots";
import { GlassButton } from "@/components/ui/glass-button";
import { useAppTheme } from "@/theme/theme-context";
import type { VoiceBubble, VoiceStatusKind } from "@/lib/plan-editor-voice";

export interface EditorVoiceOrbProps {
  visible: boolean;
  expanded: boolean;
  active: boolean;
  agentState: string;
  /** True once the agent has spoken in this session; "listening" before that reads as connecting. */
  hasSpoken?: boolean;
  /** Recent agent outcomes, newest last, shown word by word in bubbles on the small orb. */
  bubbles?: VoiceBubble[];
  statusText: string | null;
  statusKind: VoiceStatusKind | null;
  transcript: string | null;
  error: string | null;
  muted: boolean;
  confirmation: { id: string; preview: string } | null;
  /** Collapsed orb offset from the screen bottom (footer-aligned so it never covers rows). */
  bottomOffset: number;
  /** Expanded panel offset; kept for callers, the overlay is full screen now. */
  expandedBottomOffset?: number;
  onExpand: () => void;
  onMinimize: () => void;
  onStart: () => void;
  onEnd: () => void;
  onInterrupt: () => void;
  onToggleMute: () => void;
  onDecideConfirmation: (approved: boolean) => void;
}

/** Calling / listening reads green; errors stay muted. */
const VOICE_GREEN = "#4ADE80";

/** Reveal one more caption word every this many ms, like live subtitles. */
const CAPTION_WORD_MS = 130;

/** Reveals words one at a time, like live subtitles. Remount (key) when the text changes. */
function StreamingWords({
  text,
  style,
  numberOfLines,
}: {
  text: string;
  style: StyleProp<TextStyle>;
  numberOfLines: number;
}) {
  const reduce = useReduceMotion();
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const [shown, setShown] = useState(reduce ? words.length : 0);

  useEffect(() => {
    if (reduce || shown >= words.length) return;
    const t = setTimeout(() => setShown((n) => n + 1), CAPTION_WORD_MS);
    return () => clearTimeout(t);
  }, [reduce, shown, words.length]);

  return (
    <Text numberOfLines={numberOfLines} style={style} accessibilityLabel={text}>
      {words.slice(0, Math.max(1, shown)).join(" ")}
    </Text>
  );
}

/** Shows the agent's words one at a time while it speaks. */
function StreamingCaption({ text }: { text: string }) {
  const { colors: c } = useAppTheme();
  return <StreamingWords text={text} style={[styles.caption, { color: c.textSecondary }]} numberOfLines={3} />;
}

const CALL_START_SOUND = require("../../assets/sounds/call-start.mp3");
const CALL_END_SOUND = require("../../assets/sounds/call-end.mp3");

/** One-shot chime for starting / ending a voice session, like the live call screen. */
async function playChime(sound: number) {
  try {
    const { createAudioPlayer } = await import("expo-audio");
    const player = createAudioPlayer(sound);
    player.play();
    setTimeout(() => player.release(), 1200);
  } catch {
    /* silent: the session still works without the chime */
  }
}

const orbState = (agentState: string, working: boolean): GeneratingOrbState => {
  if (working) return "thinking";
  if (agentState === "listening") return "listening";
  if (agentState === "speaking") return "speaking";
  if (agentState === "connected") return "thinking";
  return "idle";
};

const stateLabel = (
  agentState: string,
  statusText: string | null,
  statusKind: VoiceStatusKind | null,
  hasSpoken: boolean,
): string => {
  if (statusText) return statusText;
  if (statusKind === "working") return "Editing your plan…";
  if (agentState === "speaking") return "Speaking…";
  if (agentState === "listening") return hasSpoken ? "Listening…" : "Connecting…";
  if (agentState === "connected") return hasSpoken ? "Ask me to edit…" : "Connecting…";
  if (agentState === "connecting") return "Connecting…";
  return "Tap to talk";
};

/** The shared status row: shimmer while working, a check when done, a cross on error. */
function StatusLine(props: {
  text: string;
  kind: VoiceStatusKind | null;
  color: string;
  fontSize?: number;
  numberOfLines?: number;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const working = props.kind === "working";
  const connecting = props.text === "Connecting…";
  return (
    <View style={styles.statusRow}>
      {props.kind === "done" ? <Check size={12} color={c.green} /> : null}
      {connecting ? (
        <ConnectingDots
          label="Connecting"
          style={[styles.statusText, { color: props.color, fontSize: props.fontSize ?? 11.5 }]}
        />
      ) : working ? (
        <AgentLabelShimmer
          text={props.text}
          animate={!reduce}
          stable
          labelStyle={{ fontSize: props.fontSize ?? 11.5, fontWeight: "600", letterSpacing: -0.1, lineHeight: (props.fontSize ?? 11.5) + 4 }}
        />
      ) : (
        <Text
          numberOfLines={props.numberOfLines ?? 1}
          style={[styles.statusText, { color: props.color, fontSize: props.fontSize ?? 11.5 }]}
        >
          {props.text}
        </Text>
      )}
    </View>
  );
}

/** Confirmation for a destructive bulk action; shown in both the collapsed and expanded states. */
function ConfirmRow(props: {
  confirmation: { id: string; preview: string };
  onDecide: (approved: boolean) => void;
  compact?: boolean;
}) {
  const { colors: c } = useAppTheme();
  return (
    <View style={styles.confirmRow}>
      <Text numberOfLines={props.compact ? 2 : 3} style={[styles.confirmText, { color: c.textSecondary }]}>
        {props.confirmation.preview}
      </Text>
      <View style={styles.confirmButtons}>
        <Pressable
          onPress={() => props.onDecide(false)}
          accessibilityRole="button"
          accessibilityLabel="No, do not make this change"
          hitSlop={6}
          style={({ pressed }) => [styles.confirmBtn, { backgroundColor: c.background, opacity: pressed ? 0.7 : 1 }]}
        >
          <X size={14} color={c.text} />
        </Pressable>
        <Pressable
          onPress={() => props.onDecide(true)}
          accessibilityRole="button"
          accessibilityLabel="Allow this change"
          hitSlop={6}
          style={({ pressed }) => [styles.confirmBtn, { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 }]}
        >
          <Check size={14} color={c.onAccent} />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Editor voice assistant: a full-screen dimmed overlay with the orb centred while conversing.
 * On each edit it shrinks smoothly to a small footer orb (the status pill says what changed) so
 * the plan stays visible; tapping the orb expands it again. Session survives minimize.
 */
export function EditorVoiceOrb(props: EditorVoiceOrbProps) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const insets = useSafeAreaInsets();
  const open = useSharedValue(props.expanded ? 1 : 0);

  useEffect(() => {
    const next = props.expanded ? 1 : 0;
    open.value = reduce ? next : withTiming(next, { duration: 260, easing: Easing.out(Easing.cubic) });
  }, [open, props.expanded, reduce]);

  const wasActive = useRef(false);
  useEffect(() => {
    if (props.active === wasActive.current) return;
    wasActive.current = props.active;
    void playChime(props.active ? CALL_START_SOUND : CALL_END_SOUND);
  }, [props.active]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: open.value }));
  const overlayStyle = useAnimatedStyle(() => ({
    opacity: open.value,
    transform: [{ scale: 0.92 + 0.08 * open.value }],
  }));
  const collapsedStyle = useAnimatedStyle(() => ({
    opacity: 1 - open.value,
    transform: [{ scale: 0.84 + 0.16 * (1 - open.value) }],
  }));

  if (!props.visible) return null;

  const working = props.statusKind === "working" || props.agentState === "connecting";
  const entering = reduce ? undefined : FadeIn.duration(180);
  const exiting = reduce ? undefined : FadeOut.duration(140);
  const statusText = props.error ?? props.statusText;
  const statusKind: VoiceStatusKind | null = props.error ? "error" : props.statusKind;
  const label = statusText ?? stateLabel(props.agentState, props.statusText, props.statusKind, Boolean(props.hasSpoken));

  return (
    <View pointerEvents="box-none" style={styles.root}>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: c.background }, backdropStyle]}
      />

      <Animated.View
        pointerEvents={props.expanded ? "auto" : "none"}
        style={[
          styles.overlay,
          overlayStyle,
          { paddingTop: insets.top + 28, paddingBottom: Math.max(insets.bottom, 16) + 24 },
        ]}
      >
        <Text style={[styles.title, { color: c.text }]}>Noeur Assistant</Text>
        <View style={styles.statusWrap}>
          <StatusLine
            text={label}
            kind={statusKind}
            color={statusKind === "error" ? c.red : VOICE_GREEN}
            fontSize={14.5}
            numberOfLines={2}
          />
        </View>
        <View style={styles.orbWrap}>
          <Pressable
            onPress={props.active ? (props.agentState === "speaking" ? props.onInterrupt : undefined) : props.onStart}
            accessibilityRole="button"
            accessibilityLabel="Talk to Noeur"
            hitSlop={12}
            style={({ pressed }) => ({ opacity: pressed && !props.active ? 0.85 : 1 })}
          >
            <GeneratingOrb size={216} state={orbState(props.agentState, working)} colors={VOICE_AGENT_ORB_COLORS} />
          </Pressable>
          {props.transcript ? <StreamingCaption key={props.transcript} text={props.transcript} /> : null}
        </View>
        {props.confirmation ? (
          <View style={[styles.confirmCard, { backgroundColor: c.surfaceElevated, borderColor: c.separator }]}>
            <ConfirmRow confirmation={props.confirmation} onDecide={props.onDecideConfirmation} />
          </View>
        ) : null}
        <View style={styles.overlayControls}>
          <GlassButton
            tone="clear"
            onPress={props.onToggleMute}
            accessibilityRole="button"
            accessibilityLabel={props.muted ? "Unmute microphone" : "Mute microphone"}
            accessibilityState={{ selected: props.muted }}
            style={({ pressed }) => [styles.round, { backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement }]}
          >
            {props.muted ? <MicOff size={20} color={c.text} /> : <Mic size={20} color={c.text} />}
          </GlassButton>
          <GlassButton
            tone="clear"
            onPress={props.onMinimize}
            accessibilityRole="button"
            accessibilityLabel="Minimize Noeur Assistant"
            style={({ pressed }) => [styles.round, { backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement }]}
          >
            <ChevronDown size={20} color={c.text} />
          </GlassButton>
          <GlassButton
            tone="danger"
            onPress={props.onEnd}
            accessibilityRole="button"
            accessibilityLabel="End voice editing"
            style={({ pressed }) => [styles.round, { backgroundColor: c.danger, opacity: pressed ? 0.85 : 1 }]}
          >
            <PhoneOff size={20} color={c.onDanger} />
          </GlassButton>
        </View>
      </Animated.View>

      <Animated.View
        pointerEvents={props.expanded ? "none" : "auto"}
        style={[styles.collapsed, { bottom: props.bottomOffset }, collapsedStyle]}
      >
        {props.confirmation ? (
          <Animated.View
            entering={entering}
            exiting={exiting}
            style={[styles.pill, styles.confirmPill, { backgroundColor: c.surfaceElevated, borderColor: c.separator }]}
          >
            <ConfirmRow confirmation={props.confirmation} onDecide={props.onDecideConfirmation} compact />
          </Animated.View>
        ) : null}
        {props.agentState === "speaking" || !props.bubbles?.length
          ? null
          : props.bubbles.map((bubble, i, list) => (
              <Animated.View
                key={bubble.nonce}
                entering={entering}
                exiting={exiting}
                style={[
                  styles.bubble,
                  bubble.kind === "error"
                    ? { backgroundColor: c.redSoft, borderColor: c.red }
                    : { backgroundColor: c.surfaceElevated, borderColor: c.separator },
                ]}
              >
                <StreamingWords
                  key={`${bubble.nonce}-words`}
                  text={bubble.text}
                  style={[styles.bubbleText, { color: bubble.kind === "error" ? c.red : c.text }]}
                  numberOfLines={4}
                />
                {i === list.length - 1 ? (
                  <View
                    style={[
                      styles.bubbleTail,
                      {
                        backgroundColor: bubble.kind === "error" ? c.redSoft : c.surfaceElevated,
                        borderColor: bubble.kind === "error" ? c.red : c.separator,
                      },
                    ]}
                  />
                ) : null}
              </Animated.View>
            ))}
        {statusText ? (
          <Animated.View
            key={statusText}
            entering={entering}
            exiting={exiting}
            style={[
              styles.pill,
              statusKind === "error"
                ? { backgroundColor: c.redSoft, borderColor: c.red }
                : { backgroundColor: c.surfaceElevated, borderColor: c.separator },
            ]}
          >
            <StatusLine
              text={statusText}
              kind={statusKind}
              color={statusKind === "error" ? c.red : c.textSecondary}
              numberOfLines={2}
            />
          </Animated.View>
        ) : null}
        <Pressable
          onPress={props.active ? props.onExpand : props.onStart}
          accessibilityRole="button"
          accessibilityLabel={props.active ? "Open Noeur Assistant" : "Noeur Assistant"}
          accessibilityState={{ selected: props.active }}
          hitSlop={8}
          style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] }]}
        >
          <GeneratingOrb size={56} state={orbState(props.agentState, working)} colors={VOICE_AGENT_ORB_COLORS} />
          {props.active && !props.muted ? (
            <View style={[styles.micDot, { backgroundColor: c.red, borderColor: c.background }]} />
          ) : null}
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 30 },
  overlay: { flex: 1, alignItems: "center", paddingHorizontal: 24 },
  title: { fontSize: 20, fontWeight: "600", letterSpacing: -0.3 },
  statusWrap: { marginTop: 8, alignItems: "center" },
  orbWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  caption: { maxWidth: 320, marginTop: 32, fontSize: 16, fontWeight: "500", lineHeight: 22, textAlign: "center" },
  confirmCard: { width: "100%", borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 12, marginBottom: 14 },
  overlayControls: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 8 },
  round: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  collapsed: { position: "absolute", right: 20, alignItems: "flex-end", gap: 8 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 280,
    shadowColor: "#000000",
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  confirmPill: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 9, maxWidth: 260 },
  bubble: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: 236,
    shadowColor: "#000000",
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  bubbleText: { fontSize: 13.5, fontWeight: "500", lineHeight: 18 },
  bubbleTail: {
    position: "absolute",
    right: 22,
    bottom: -5,
    width: 10,
    height: 10,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    transform: [{ rotate: "45deg" }],
  },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 1 },
  statusText: { fontWeight: "600", letterSpacing: -0.1, flexShrink: 1 },
  micDot: { position: "absolute", top: 2, right: 2, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  confirmRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  confirmText: { flex: 1, fontSize: 12.5, fontWeight: "500", lineHeight: 17 },
  confirmButtons: { flexDirection: "row", gap: 6 },
  confirmBtn: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
});
