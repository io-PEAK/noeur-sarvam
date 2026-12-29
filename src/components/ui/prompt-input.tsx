import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  AppState,
  findNodeHandle,
  Keyboard,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  StyleSheet,
  TextInputContentSizeChangeEventData,
  View,
} from "react-native";
import { AnimatedText, Text, TextInput, type TextInputRef } from "@/components/ui/app-text";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeOut,
  interpolate,
  interpolateColor,
  Keyframe,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { Mic, Plus, Square, X, type LucideIcon } from "lucide-react-native";
import {
  requireOptionalNativeModule,
} from "expo-modules-core";
import type { AudioRecorder } from "expo-audio";
import Svg, { Path } from "react-native-svg";
import { useAuth } from "@/auth/AuthContext";
import { useReduceMotion } from "@/components/ui/ai-status";
import { GlassFace } from "@/components/ui/liquid-glass";
import { MenuItem, MenuPanel } from "@/components/ui/menu-panel";
import { closeOnDeviceTranslator } from "@/lib/on-device-translate";
import {
  DEFAULT_VOICE_LANGUAGE,
  localesForLanguage,
  translateToEnglish,
  translates,
} from "@/lib/voice-languages";
import { useAppTheme } from "@/theme/theme-context";

/** Type-only import of the speech module; the runtime import loads on first use. */
type SpeechRecognitionModule = typeof import("expo-speech-recognition");

/** Hinglish dictation locales, most preferred first. A session starts with en-IN and falls back
 *  down the list when the platform reports that a locale has no model. Any other language uses
 *  its own locale, listed in `src/lib/voice-languages.ts`. */
const EN_VOICE_LOCALES = ["en-IN", "hi-IN", "en-US"];

/** The Google app's recognition service is the one Gboard speaks through. The system default is
 *  whatever `voice_recognition_service` names, which on some builds is a stripped Google TTS
 *  service that reports no languages and disconnects on the first utterance. */
const GOOGLE_VOICE_SERVICE = "com.google.android.googlequicksearchbox";

/** Android 14 added the language-detection and switching extras; older services reject the keys
 *  outright, so they are only sent from API 34. */
const LANGUAGE_SWITCH_MIN_API = 34;

/** Dev-only trace. Mic failures live behind a native bridge, so each stage names itself in Metro
 *  and logcat; production builds drop the calls entirely. */
function voiceLog(...args: unknown[]) {
  if (__DEV__) console.warn("[voice]", ...args);
}

/** Three-bar voice glyph: short, tall, short, matching the filled send circle it sits in. */
function VoiceBars({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M7 8.5v7" stroke={color} strokeWidth={3.1} strokeLinecap="round" />
      <Path d="M12 4.5v15" stroke={color} strokeWidth={3.1} strokeLinecap="round" />
      <Path d="M17 7v10" stroke={color} strokeWidth={3.1} strokeLinecap="round" />
    </Svg>
  );
}

export type VoicePhase = "idle" | "listening" | "thinking" | "speaking";

const VOICE_COPY: Record<VoicePhase, { title: string; hint: string }> = {
  idle: { title: "Voice", hint: "Speak after the greeting" },
  listening: { title: "Listening", hint: "Tap the orb when you’re done, or pause briefly" },
  thinking: { title: "Thinking", hint: "Finding your answer" },
  speaking: { title: "Speaking", hint: "Talk over me to interrupt" },
};

const WAVE_BARS = [
  { h: 9, dur: 520, f: 0.7 },
  { h: 18, dur: 440, f: 1 },
  { h: 12, dur: 580, f: 0.85 },
  { h: 21, dur: 480, f: 1.1 },
];

/** One bar of the voice waveform; the mic level drives it while listening, a loop while speaking. */
function WaveBar({
  height,
  duration,
  delay,
  active,
  color,
  level,
  factor,
}: {
  height: number;
  duration: number;
  delay: number;
  active: boolean;
  color: string;
  level?: SharedValue<number>;
  factor: number;
}) {
  const scale = useSharedValue(0.4);
  useEffect(() => {
    if (!active) {
      scale.value = withTiming(0.4, { duration: 180 });
      return;
    }
    scale.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration, easing: Easing.inOut(Easing.quad) }),
          withTiming(0.35, { duration, easing: Easing.inOut(Easing.quad) }),
        ),
        -1,
        false,
      ),
    );
  }, [active, delay, duration, scale]);
  const style = useAnimatedStyle(() => {
    const driven = Math.min(1.15, 0.35 + (level?.value ?? 0) * factor);
    return { transform: [{ scaleY: active ? scale.value : driven }] };
  });
  return (
    <Animated.View
      style={[styles.waveBar, { height, backgroundColor: color, opacity: active || level ? 1 : 0.45 }, style]}
    />
  );
}

const VOICE_TITLE_BREATHE_MS = 2600;

/** One line of status copy; alive states breathe like the chat agent without a sliding slit. */
function VoiceStatusLine({
  label,
  hint,
  live,
  hintColor,
}: {
  label: string;
  hint: string;
  live: boolean;
  hintColor: string;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const breathe = useSharedValue(0);
  const [dots, setDots] = useState(0);

  useEffect(() => {
    if (!live || reduce) {
      const settle = setTimeout(() => setDots(0), 0);
      breathe.value = 0;
      return () => clearTimeout(settle);
    }
    breathe.value = withRepeat(
      withTiming(1, { duration: VOICE_TITLE_BREATHE_MS, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    const tick = setInterval(() => setDots((d) => (d + 1) % 4), 450);
    return () => {
      clearInterval(tick);
      cancelAnimation(breathe);
    };
  }, [breathe, live, reduce]);

  const titleStyle = useAnimatedStyle(() => ({
    color: live && !reduce
      ? interpolateColor(breathe.value, [0, 1], [c.textTertiary, c.text])
      : c.text,
  }));

  const dotSuffix = live && !reduce ? ".".repeat(dots) : "";

  return (
    <View style={styles.voiceCopy} accessibilityLiveRegion="polite" accessibilityLabel={label}>
      <View style={styles.voiceTitleRow}>
        <AnimatedText style={[styles.voiceTitleStatic, titleStyle]}>{label}</AnimatedText>
        {dotSuffix ? (
          <Text style={[styles.voiceTitleStatic, styles.voiceDots, { color: c.textTertiary }]}>
            {dotSuffix}
          </Text>
        ) : null}
      </View>
      {hint ? (
        <Text style={[styles.voiceHint, { color: hintColor }]} numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** Four bars shown at the start of the voice bar. */
function VoiceWave({ active, color, level }: { active: boolean; color: string; level?: SharedValue<number> }) {
  const reduce = useReduceMotion();
  return (
    <View style={styles.wave}>
      {WAVE_BARS.map((bar, i) => (
        <WaveBar
          key={i}
          height={bar.h}
          duration={bar.dur}
          delay={i * 70}
          active={active && !reduce}
          color={color}
          level={reduce ? undefined : level}
          factor={bar.f}
        />
      ))}
    </View>
  );
}

/** Return-key arrow: bends down on the right and points left, centred in its view box. */
function ReturnArrow({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M17.25 17.75v-4.5a3.5 3.5 0 0 0-3.5-3.5H6.75"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M10.25 6.25 6.75 9.75l3.5 3.5" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/**
 * Chat composer. The input grows to a maximum height, then scrolls. Enter sends and Shift+Enter
 * inserts a newline; the send button becomes stop while a reply streams. Dictation writes
 * recogniser output into the input, falling back to a disk recording when none is available.
 */

export interface PromptAction {
  value: string;
  label: string;
  /** Menu icon. */
  icon: LucideIcon;
  /** Icon tint used to distinguish actions. */
  iconColor?: string;
  /** Dims the row and drops its press for this action alone (e.g. attachment cap reached). */
  disabled?: boolean;
}

export interface PromptInputProps {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  loading?: boolean;
  disabled?: boolean;
  placeholder?: string;
  /** Actions shown behind the + button. The button is hidden when this is empty. */
  actions?: PromptAction[];
  onAction?: (value: string) => void;
  /** Attachment selected in the composer; allows sending without text. */
  hasAttachment?: boolean;
  /** Preview rendered above the input; the caller handles removal. */
  attachment?: React.ReactNode;
  /** Hides the mic when no AI worker is configured. */
  showVoice?: boolean;
  /** Dictation language chosen in the chat header. Each mic session snapshots it. */
  voiceLanguage?: string;
  accentColor?: string;
  inputRef?: React.RefObject<TextInputRef | null>;
  /** Uploads recorded audio and resolves with its transcript, or null if the request failed. */
  onVoiceTranscript?: (uri: string) => Promise<string | null>;
  onVoiceError?: (message: string) => void;
  /** Opens the hands-free voice conversation; shown in place of send while the prompt is empty. */
  onVoiceMode?: () => void;
  /** Voice conversation is live: the empty-prompt button closes it instead of opening it. */
  voiceActive?: boolean;
  onVoiceClose?: () => void;
  /** Current voice loop stage, shown in the voice bar after the prompt morphs into it. */
  voicePhase?: VoicePhase;
  /** Live mic level 0–1 while listening; drives the voice-bar bars. */
  voiceLevel?: SharedValue<number>;
}

const LINE_HEIGHT = 20;
const MIN_ROWS = 2;
const MAX_ROWS = 6;
const MIN_H = MIN_ROWS * LINE_HEIGHT + 8;
const MAX_H = MAX_ROWS * LINE_HEIGHT + 8;

/** The + trigger's turn between closed and open; shared by the menu effect and its resets. */
const SPIN_SPRING = { damping: 18, stiffness: 320, mass: 0.6 };

/** A theme hex with the alpha a glow or sweep stop needs; ring is a solid hex in every palette. */
function withAlpha(hex: string, alpha: number): string {
  const raw = hex.replace("#", "");
  const full = raw.length === 3 ? raw.split("").map((ch) => ch + ch).join("") : raw;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function PromptInput({
  value,
  onChange,
  onSubmit,
  onStop,
  loading = false,
  disabled = false,
  placeholder,
  actions = [],
  onAction,
  hasAttachment = false,
  attachment,
  showVoice = true,
  voiceLanguage = DEFAULT_VOICE_LANGUAGE,
  accentColor,
  inputRef,
  onVoiceTranscript,
  onVoiceError,
  onVoiceMode,
  voiceActive = false,
  onVoiceClose,
  voicePhase = "idle",
  voiceLevel,
}: PromptInputProps) {
  const { colors: c } = useAppTheme();
  const utilityIconColor = c.mode === "dark" ? c.text : c.textSecondary;
  const reduce = useReduceMotion();
  const [height, setHeight] = useState(MIN_H);
  const [menu, setMenu] = useState(false);
  // Written the moment the menu is opened or closed, not after a render. The photo picker can
  // switch activities before React commits and re-registers the AppState listener; the ref lets
  // that listener read the truth instead of the closure it was created with.
  const menuOpen = useRef(false);
  // Rotates the trigger 45° while the action menu is open; reduce-motion drops the spring.
  const spin = useSharedValue(0);
  useEffect(() => {
    const target = menu ? 45 : 0;
    if (reduce) {
      spin.value = target;
      return;
    }
    spin.value = withSpring(target, SPIN_SPRING);
    if (menu) return;
    // The picker's activity can freeze the UI-thread spring before it reaches 0. JS timers pause
    // with the app and fire on return, so this pins the closed trigger back to + even then.
    const settle = setTimeout(() => {
      if (menuOpen.current) return;
      // Cancel first: a spring frozen by the picker keeps writing its old frame otherwise.
      cancelAnimation(spin);
      spin.value = 0;
    }, 450);
    return () => clearTimeout(settle);
  }, [menu, reduce, spin]);
  // Re-sync after backgrounding: a spring interrupted by the photo picker would otherwise leave
  // the trigger mid-rotation. Assign directly: an animation may not run while the app is still
  // becoming active, and this is the state that must not be wrong.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      cancelAnimation(spin);
      spin.value = menuOpen.current ? 45 : 0;
    });
    return () => sub.remove();
  }, [spin]);
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  const inner = useRef<TextInputRef | null>(null);
  const recorder = useRef<AudioRecorder | null>(null);
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const { getIdToken } = useAuth();
  const canSend = (value.trim().length > 0 || hasAttachment) && !disabled && !loading;
  const showVoiceClose = voiceActive && !loading && !canSend && !!onVoiceClose;
  const showVoiceOpen = !voiceActive && !loading && !canSend && !!onVoiceMode;

  /** Active capture mode: platform speech recognition ("stt") or a recording for the worker
   *  ("record"). */
  const voiceMode = useRef<"stt" | "record" | null>(null);
  /** Blocks a second press while the recogniser or recorder is still starting. */
  const voiceStarting = useRef(false);
  const stt = useRef<SpeechRecognitionModule["ExpoSpeechRecognitionModule"] | null>(null);
  const sttSubs = useRef<{ remove: () => void }[]>([]);
  /** Composer contents when the mic started, finalised segments, and whether audio was heard.
   *  A segment keeps what was heard (`src`) and what the composer shows (`out`); only the
   *  phrase whose English arrives is replaced. */
  const voiceBase = useRef("");
  const voiceSegments = useRef<{ src: string; out: string }[]>([]);
  /** The recogniser's live partial. Kept so a phrase's English can swap in without wiping the
   *  next phrase that is already being spoken on screen. */
  const voicePartial = useRef("");
  /** Phrase translations still in flight; stopping waits briefly for them, then keeps the
   *  source text rather than cutting the user off. */
  const voicePending = useRef(0);
  const voiceHeard = useRef(false);
  /** Last text written by this component while dictating, used to detect outside edits and
   *  re-baseline. */
  const voiceWritten = useRef("");

  /** Dispatches through a ref so a listener created before the latest render uses the current
   *  startStt. */
  const startSttRef = useRef<((lang: string, attempt: number) => Promise<"on" | "denied" | "unavailable">) | null>(null);
  /** Language of this mic session and its recognition locales. The chip only changes between
   *  sessions; a running recogniser keeps the language it opened with. */
  const voiceLanguageRef = useRef(voiceLanguage);
  const voiceLocales = useRef<string[]>(EN_VOICE_LOCALES);
  /** Current position in `voiceLocales`. Advances once per locale when the platform reports that
   *  it has no model for the language. */
  const voiceLocaleAttempt = useRef(0);
  /** Whether this mic session asked Android to switch languages mid-speech, like Gboard. A
   *  service that rejects the extras is retried without them instead of failing the session. */
  const voiceSwitch = useRef(true);
  /** Recognition service package for this app run. `undefined` means "not probed", `null` means
   *  the Google service is not installed and the platform default is the only option. */
  const voiceService = useRef<string | null | undefined>(undefined);
  /** Increments on every recogniser start. Events an older start queued are ignored, so a
   *  locale switch's teardown cannot end the session that replaced it. */
  const voiceSession = useRef(0);
  /** Audio file written for the current mic session and whether the user has already stopped it. */
  const voiceAudioUri = useRef<string | null>(null);
  const voiceFinalizing = useRef(false);
  const voiceFinalizeStarted = useRef(false);
  const voiceFinalizeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Locale retry waiting for the failed session's `end`, so its teardown cannot close the
   *  session that replaces it. */
  const voiceRestart = useRef<{ lang: string; attempt: number } | null>(null);
  /** Set when the composer is edited outside dictation; the mic then stops overwriting it. */
  const voiceUserEdited = useRef(false);

  /** Native callbacks run between renders, so they read the latest props from a ref. */
  const liveProps = useRef({ value, onChange, onVoiceError, onVoiceTranscript });
  useEffect(() => {
    liveProps.current = { value, onChange, onVoiceError, onVoiceTranscript };
    if (voiceMode.current !== null && value !== voiceWritten.current) {
      // The text changed outside dictation (typing or send). Re-baseline from it and let the
      // edit win over any transcript still in flight.
      voiceUserEdited.current = true;
      voiceBase.current = value;
      voiceSegments.current = [];
      voicePartial.current = "";
      voicePending.current = 0;
      voiceWritten.current = value;
    }
  });

  const clearSttSubs = () => {
    sttSubs.current.forEach((sub) => sub.remove());
    sttSubs.current = [];
  };

  const clearFinalizeTimer = () => {
    if (voiceFinalizeTimer.current) {
      clearTimeout(voiceFinalizeTimer.current);
      voiceFinalizeTimer.current = null;
    }
  };

  /** Mic audio is cache: every path that ends a session deletes its file. */
  const discardVoiceAudio = (uri: string | null) => {
    if (!uri) return;
    void import("expo-file-system")
      .then((fs) => new fs.File(uri).delete())
      .catch(() => {});
  };

  const endVoiceSession = () => {
    // Any event still queued belongs to the session that is closing now.
    voiceSession.current += 1;
    voiceMode.current = null;
    voiceFinalizing.current = false;
    voiceFinalizeStarted.current = false;
    voiceRestart.current = null;
    voiceSegments.current = [];
    voicePartial.current = "";
    voicePending.current = 0;
    clearSttSubs();
    clearFinalizeTimer();
    // A model pass clears the uri before awaiting, so a uri still here was never uploaded.
    discardVoiceAudio(voiceAudioUri.current);
    voiceAudioUri.current = null;
    setVoiceRecording(false);
    setVoiceProcessing(false);
    // The session is over; give the loaded language model's memory back. It reloads from disk
    // the next time the mic opens.
    closeOnDeviceTranslator();
  };

  /** Restarts only after the failed session's `end`, or its teardown can close the new session.
   *  A timer covers a service that never sends one. */
  const scheduleVoiceRestart = (lang: string, attempt: number) => {
    const restart = { lang, attempt };
    voiceRestart.current = restart;
    clearFinalizeTimer();
    voiceFinalizeTimer.current = setTimeout(() => {
      if (voiceRestart.current !== restart) return;
      voiceRestart.current = null;
      voiceLog("restart without end", lang);
      void startSttRef.current?.(lang, attempt);
    }, 400);
  };

  /** Advances to the next locale after the platform says it has no model for this one. */
  const advanceVoiceLocale = () => {
    if (voiceHeard.current || voiceMode.current !== "stt") return;
    const next = voiceLocaleAttempt.current + 1;
    if (next >= voiceLocales.current.length) return;
    voiceLocaleAttempt.current = next;
    voiceLog("locale ->", voiceLocales.current[next]);
    scheduleVoiceRestart(voiceLocales.current[next], next);
  };

  /** Prepares the recogniser and picks its Android service. Starts on the first preferred locale
   *  without probing: a missing model reports language-not-supported, which advances down the
   *  list. A locale probe binds the service first and adds seconds to the first tap. */
  const resolveVoiceStart = async (): Promise<void> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Speech = require("expo-speech-recognition") as SpeechRecognitionModule;
      stt.current = Speech.ExpoSpeechRecognitionModule;
      if (voiceService.current === undefined) {
        try {
          const services = stt.current.getSpeechRecognitionServices();
          voiceService.current = services.includes(GOOGLE_VOICE_SERVICE) ? GOOGLE_VOICE_SERVICE : null;
        } catch {
          voiceService.current = null;
        }
        voiceLog("service", voiceService.current ?? "platform default");
      }
    } catch {
      /* the recorder fallback reports the reason */
    }
  };

  /** English for one phrase, bounded so a bad network can never hold the stop button. */
  const translateWithTimeout = (text: string, ms: number) =>
    Promise.race<string | null>([
      translateToEnglish(text, voiceLanguageRef.current, getIdToken),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
    ]);

  /** Translates one finalised phrase and swaps only that phrase, in place. Earlier sentences and
   *  the live partial are never rewritten, and a late answer from a closed session is dropped. */
  const translateSegment = (index: number, source: string) => {
    const code = voiceLanguageRef.current;
    if (!translates(code)) return;
    const session = voiceSession.current;
    voicePending.current += 1;
    void translateToEnglish(source, code, getIdToken)
      .then((english) => {
        if (!english || voiceSession.current !== session || voiceUserEdited.current) return;
        const segment = voiceSegments.current[index];
        if (!segment || segment.src !== source) return;
        segment.out = english;
        // Only the finalised phrase changes; the partial for the next phrase stays on screen.
        stitch(voicePartial.current);
        voiceLog("translated", code);
      })
      .catch(() => undefined)
      .finally(() => {
        voicePending.current = Math.max(0, voicePending.current - 1);
      });
  };

  /** Stop waits briefly for the last phrase's English, then keeps what is already on screen. */
  const waitForTranslations = async (ms: number) => {
    const until = Date.now() + ms;
    while (voicePending.current > 0 && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  };

  /** Composer text while dictating: existing text, finalised segments, then the current partial. */
  const stitch = (partial: string) => {
    voicePartial.current = partial;
    const finals = voiceSegments.current.map((segment) => segment.out).join(" ").trim();
    const written = [voiceBase.current, finals, partial.trim()].filter(Boolean).join(" ");
    voiceWritten.current = written;
    liveProps.current.onChange(written);
  };

  /** A transcript containing only punctuation or symbols is treated as silence, not speech. */
  const hasWords = (text: string) => /[\p{L}\p{N}]/u.test(text);

  /** Whisper can hallucinate words when given silence, so the clip's amplitude is checked before
   *  upload. An unreadable file is treated as audible; dropping real speech is worse. */
  const voiceWasAudible = async (uri: string): Promise<boolean> => {
    try {
      const fs = await import("expo-file-system");
      const bytes = await new fs.File(uri).bytes();
      // Only the canonical 44-byte RIFF/PCM header written by this recorder is trusted.
      const ascii = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
      if (ascii(0) !== "RIFF" || ascii(8) !== "WAVE" || ascii(36) !== "data") return true;
      let peak = 0;
      // Canonical 44-byte RIFF header followed by little-endian 16-bit samples.
      for (let i = 44; i + 1 < bytes.length; i += 2) {
        const sample = ((bytes[i] | (bytes[i + 1] << 8)) << 16) >> 16;
        const level = sample < 0 ? -sample : sample;
        if (level > peak) peak = level;
      }
      // Roughly 2% of full scale: below room tone, above a quiet voice.
      return peak > 600;
    } catch {
      return true;
    }
  };

  /** Puts the composer back the way it was before the mic started, unless the user has typed
   *  since then. */
  const restoreVoiceBase = (base: string) => {
    if (voiceUserEdited.current) return;
    voiceWritten.current = base;
    liveProps.current.onChange(base);
  };

  /** Closes dictation and keeps the live transcript exactly as shown. The worker is asked only
   *  when the platform recogniser produced no words at all, so stopping never rewrites text the
   *  user is already reading. */
  const finishDictation = async () => {
    if (voiceFinalizeStarted.current) return;
    voiceFinalizeStarted.current = true;
    clearFinalizeTimer();
    const uri = voiceAudioUri.current;
    voiceAudioUri.current = null;
    const base = voiceBase.current;
    // Words the recogniser wrote are proof the user spoke, and they are the text on screen. They
    // outrank a second engine's opinion and a file that captured silence.
    const heardLive = () => voiceHeard.current || liveProps.current.value.trim() !== base;
    try {
      // The composer already holds the answer; end the session without a second transcription.
      if (heardLive() || voiceUserEdited.current) return;
      if (uri && liveProps.current.onVoiceTranscript) {
        if (!(await voiceWasAudible(uri))) {
          restoreVoiceBase(base);
          liveProps.current.onVoiceError?.("I couldn’t hear that. Try again.");
          return;
        }
        const spoken = await liveProps.current.onVoiceTranscript(uri);
        voiceLog("model transcript", spoken === null ? "null" : `${spoken.length} chars`);
        // null means the model did not respond; the composer is already back to its base text.
        if (spoken === null || voiceUserEdited.current) return;
        const text = spoken.trim();
        if (hasWords(text)) {
          // The worker transcribes in the spoken language. Turn it into English before it lands;
          // if no engine answers, the source text is still valid input for the meal model.
          const english = await translateWithTimeout(text, 3000);
          if (voiceUserEdited.current) return;
          const next = [base, english || text].filter(Boolean).join(" ");
          voiceWritten.current = next;
          liveProps.current.onChange(next);
          return;
        }
      }
      // Nothing heard live and nothing that transcribed to words: there was no speech.
      restoreVoiceBase(base);
      liveProps.current.onVoiceError?.("I couldn’t hear that. Try again.");
    } catch {
      // The live transcript, if any, is already in the composer; nothing to replace.
    } finally {
      // The last phrase's English may still be in flight. A short wait lets it land; after that
      // the source text stays, because a slow model must never hold the stop button.
      await waitForTranslations(1000);
      discardVoiceAudio(uri);
      endVoiceSession();
    }
  };

  /** Records to disk for transcription by the worker. Returns "on", "denied", or "unavailable"
   *  (no native recorder, or the microphone could not be opened). */
  const startRecorder = async (): Promise<"on" | "denied" | "unavailable"> => {
    voiceMode.current = "record";
    // A recognizer left running from an earlier session would hold the microphone; its events
    // must not reach the recorder session either.
    voiceSession.current += 1;
    clearSttSubs();
    try {
      stt.current?.abort();
    } catch {
      /* no session was running */
    }
    try {
      const nativeAudioReady = Platform.OS === "web" || !!requireOptionalNativeModule("ExpoAudio");
      if (!nativeAudioReady) {
        voiceMode.current = null;
        return "unavailable";
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Audio = require("expo-audio") as typeof import("expo-audio");
      const permission = await Audio.AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        voiceMode.current = null;
        return "denied";
      }
      await Audio.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      const nextRecorder = new Audio.AudioModule.AudioRecorder(Audio.RecordingPresets.HIGH_QUALITY);
      await nextRecorder.prepareToRecordAsync();
      nextRecorder.record();
      recorder.current = nextRecorder;
      setVoiceRecording(true);
      voiceLog("recorder listening");
      return "on";
    } catch (error) {
      voiceMode.current = null;
      voiceLog("recorder start failed", error);
      return "unavailable";
    }
  };

  /** Live dictation through the platform recogniser. Returns "on", "denied", or "unavailable". */
  const startStt = async (lang = "en-IN", attempt = 0): Promise<"on" | "denied" | "unavailable"> => {
    voiceLocaleAttempt.current = attempt;
    if (!requireOptionalNativeModule("ExpoSpeechRecognition")) {
      voiceLog("speech module missing");
      return "unavailable";
    }
    let Speech: SpeechRecognitionModule;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      Speech = require("expo-speech-recognition") as SpeechRecognitionModule;
    } catch (error) {
      voiceLog("speech import failed", error);
      return "unavailable";
    }
    stt.current = Speech.ExpoSpeechRecognitionModule;
    try {
      const permission = await stt.current.requestPermissionsAsync();
      if (!permission.granted) {
        voiceLog("speech permission denied");
        return "denied";
      }
    } catch (error) {
      voiceLog("speech permission check failed", error);
      return "unavailable";
    }
    // Claim a new session before starting so a previous locale's teardown `end` is ignored.
    // `start()` destroys the old recogniser itself; its synthetic error/end pair can otherwise
    // close the new session.
    clearSttSubs();
    const session = ++voiceSession.current;
    const own = () => voiceSession.current === session;
    /** Set by the platform's `start` event (onReadyForSpeech). The recogniser this start
     *  replaces emits its teardown after `start()` returns, so only a session that reached
     *  `start` owns its `end` and audio file. */
    let began = false;
    // Each locale step starts a new session; audio from the previous attempt is discarded.
    discardVoiceAudio(voiceAudioUri.current);
    voiceAudioUri.current = null;
    voiceFinalizing.current = false;
    voiceFinalizeStarted.current = false;
    sttSubs.current = [
      stt.current.addListener("start", () => {
        if (!own()) return;
        began = true;
      }),
      stt.current.addListener("result", (event) => {
        if (!own()) return;
        const text = event.results[0]?.transcript?.trim();
        if (!text) return;
        voiceHeard.current = true;
        if (event.isFinal) {
          // Continuous recognition is segmented: a final closes the current sentence and the
          // next partial starts a new one. The source shows immediately; its English swaps in
          // when the on-device model answers, usually before the next phrase starts.
          const index = voiceSegments.current.push({ src: text, out: text }) - 1;
          stitch("");
          translateSegment(index, text);
        } else {
          stitch(text);
        }
      }),
      stt.current.addListener("languagedetection", (event) => {
        if (!own()) return;
        voiceLog("language detected", event.detectedLanguage, event.confidence);
      }),
      stt.current.addListener("audioend", (event) => {
        if (!own()) return;
        // The replaced recogniser writes its file during teardown; that audio belongs to the old
        // session. A session finalising after an error has no `start`, so it is exempt.
        if (!began && !voiceFinalizing.current) return;
        if (!event.uri) return;
        voiceAudioUri.current = event.uri;
        // The file lands before the platform's final result. Finalisation waits for `end` (or the
        // stop timer) so the last segment is not cut off.
      }),
      stt.current.addListener("error", (event) => {
        if (!own()) return;
        voiceLog("stt error", event.error, event.message);
        // Stopping can surface a service or network error; the persisted audio is still
        // transcribed, so the stop path owns the session.
        if (voiceFinalizing.current) return;
        // Teardown of the recogniser this start replaced; the `end` after it is ignored too.
        if (event.error === "aborted") return;
        // A service that rejects the switching extras fails the session with this code. Retry
        // the same language without them before moving down the locale list.
        if (!voiceHeard.current && event.error === "language-not-supported" && voiceSwitch.current) {
          voiceSwitch.current = false;
          voiceLog("language switch rejected; retrying", voiceLocales.current[voiceLocaleAttempt.current]);
          scheduleVoiceRestart(voiceLocales.current[voiceLocaleAttempt.current], voiceLocaleAttempt.current);
          return;
        }
        // Only a definitive language verdict is worth a restart. A quiet room also raises
        // no-speech, and hopping locales there would cut off a user who is still thinking.
        if (
          !voiceHeard.current &&
          voiceLocaleAttempt.current < voiceLocales.current.length - 1 &&
          event.error === "language-not-supported"
        ) {
          advanceVoiceLocale();
          return;
        }
        if (event.error === "not-allowed") {
          clearSttSubs();
          endVoiceSession();
          liveProps.current.onVoiceError?.("Microphone access is needed for voice input.");
          return;
        }
        if (!voiceHeard.current && (event.error === "no-speech" || event.error === "speech-timeout")) {
          clearSttSubs();
          endVoiceSession();
          liveProps.current.onVoiceError?.("I couldn’t hear that. Try again.");
          return;
        }
        if (!voiceHeard.current) {
          // The service failed (network, unbound), but the recogniser has been writing the
          // microphone to disk the whole time. The teardown that follows this error emits that
          // file and then `end`; transcribe the clip through the worker rather than asking the
          // user to repeat themselves.
          voiceFinalizing.current = true;
          setVoiceProcessing(true);
          clearFinalizeTimer();
          voiceFinalizeTimer.current = setTimeout(() => void finishDictation(), 2500);
          voiceLog("error; keeping captured audio");
          return;
        }
        // Text was already inserted; keep it and close the session.
        clearSttSubs();
        endVoiceSession();
      }),
      stt.current.addListener("end", () => {
        if (!own()) return;
        // A locale retry waits for this end so the failed session is fully torn down before the
        // replacement starts.
        const restart = voiceRestart.current;
        if (restart) {
          voiceRestart.current = null;
          clearFinalizeTimer();
          voiceLog("stt end; restarting", restart.lang);
          void startSttRef.current?.(restart.lang, restart.attempt);
          return;
        }
        // The replaced recogniser's teardown ends here before this session is ready. A stop or
        // an error sets finalizing and proves this session owns the end.
        if (!began && !voiceFinalizing.current) {
          voiceLog("stt end ignored (replaced session)");
          return;
        }
        voiceLog("stt end", { finalizing: voiceFinalizing.current, audio: !!voiceAudioUri.current });
        if (voiceMode.current !== "stt") return;
        if (voiceFinalizing.current) {
          // The stop path owns the session now; close once the persisted file has landed.
          if (voiceAudioUri.current) void finishDictation();
          return;
        }
        endVoiceSession();
      }),
    ];
    try {
      // Partial results stream as the user speaks, so words land live. Android 14 can also follow
      // the speaker between the chosen language and English mid-sentence instead of forcing one
      // locale's model; English keeps the Hinglish pair.
      const canSwitch = voiceSwitch.current && Platform.OS === "android" && Number(Platform.Version) >= LANGUAGE_SWITCH_MIN_API;
      const switchLocales = lang.startsWith("en") ? ["en-IN", "hi-IN"] : Array.from(new Set([lang, "en-IN"]));
      stt.current.start({
        lang,
        interimResults: true,
        continuous: true,
        addsPunctuation: false,
        contextualStrings: ["roti", "katori", "dal", "paneer", "poha", "idli", "dosa", "paratha"],
        androidRecognitionServicePackage: voiceService.current ?? undefined,
        ...(canSwitch
          ? {
              androidIntentOptions: {
                EXTRA_ENABLE_LANGUAGE_DETECTION: true,
                EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES: switchLocales,
                EXTRA_ENABLE_LANGUAGE_SWITCH: "quick_response" as const,
                EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES: switchLocales,
              },
            }
          : {}),
        // Keep this session's audio: if the service never hears a word, the recording is
        // transcribed by the worker instead of asking the user to repeat themselves.
        recordingOptions: { persist: true, outputFileName: `dictation-${Date.now()}.wav` },
      });
      voiceMode.current = "stt";
      setVoiceRecording(true);
      voiceLog("stt listening", lang, voiceService.current ?? "default", canSwitch ? "switch" : "single");
      return "on";
    } catch (error) {
      voiceLog("stt start failed", error);
      clearSttSubs();
      return "unavailable";
    }
  };

  /** The locale fallback listener can outlive a render, so it calls the latest startStt through
   *  a ref. */
  useEffect(() => {
    startSttRef.current = startStt;
  });

  const toggleVoice = async () => {
    if (disabled || loading || voiceProcessing) return;
    if (voiceRecording) {
      setVoiceProcessing(true);
      if (voiceMode.current === "stt") {
        // Keep the live transcript. Stopping only asks the recogniser to finalise the last
        // segment; the worker is used only if the recogniser never heard a word.
        voiceFinalizing.current = true;
        voiceRestart.current = null;
        stt.current?.stop();
        // Platforms that never emit `end`, or fail on stop, must not leave the composer in
        // "processing"; finalise with whatever was heard.
        clearFinalizeTimer();
        voiceFinalizeTimer.current = setTimeout(() => void finishDictation(), 2500);
        return;
      }
      const activeRecorder = recorder.current;
      try {
        if (!activeRecorder) return;
        await activeRecorder.stop();
        recorder.current = null;
        setVoiceRecording(false);
        const uri = activeRecorder.uri;
        if (!uri || !liveProps.current.onVoiceTranscript) return;
        const spoken = await liveProps.current.onVoiceTranscript(uri);
        // null means the worker call failed; that path has already said why.
        if (spoken === null) return;
        const text = spoken.trim();
        if (!text || !hasWords(text)) {
          if (!voiceUserEdited.current) {
            liveProps.current.onVoiceError?.("I couldn’t hear that. Try again.");
          }
          return;
        }
        if (voiceUserEdited.current) return;
        const english = await translateWithTimeout(text, 3000);
        if (voiceUserEdited.current) return;
        const next = [voiceBase.current, english || text].filter(Boolean).join(" ");
        voiceWritten.current = next;
        liveProps.current.onChange(next);
      } catch {
        liveProps.current.onVoiceError?.("Voice input could not be processed. Try again.");
        setVoiceRecording(false);
      } finally {
        voiceMode.current = null;
        // The clip has been uploaded; the cache file is only ever needed once.
        discardVoiceAudio(activeRecorder?.uri ?? null);
        setVoiceProcessing(false);
      }
      return;
    }
    if (voiceStarting.current) return;
    voiceStarting.current = true;
    voiceLog("start", {
      speech: !!requireOptionalNativeModule("ExpoSpeechRecognition"),
      audio: Platform.OS === "web" || !!requireOptionalNativeModule("ExpoAudio"),
    });
    // Starting takes a permission check and a service bind: show the spinner instead of a mic
    // that looks unresponsive, and keep a second press from opening a second session.
    setVoiceProcessing(true);
    // Snapshot the header's choice: a change made mid-session applies to the next mic press.
    voiceLanguageRef.current = voiceLanguage;
    voiceBase.current = value.trim();
    voiceSegments.current = [];
    voicePartial.current = "";
    voicePending.current = 0;
    voiceHeard.current = false;
    voiceWritten.current = value;
    voiceAudioUri.current = null;
    voiceFinalizing.current = false;
    voiceFinalizeStarted.current = false;
    voiceUserEdited.current = false;
    voiceSwitch.current = true;
    voiceRestart.current = null;
    try {
      // Live dictation first: partial results type the words as they are spoken, the way the
      // keyboard's voice key does. The recorder is the fallback when no recogniser is present.
      await resolveVoiceStart();
      voiceLocales.current = localesForLanguage(voiceLanguageRef.current);
      voiceLocaleAttempt.current = 0;
      const sttResult = await startStt(voiceLocales.current[0], 0);
      if (sttResult === "on") return;
      if (sttResult === "denied") {
        liveProps.current.onVoiceError?.("Microphone access is needed for voice input.");
        return;
      }
      if (liveProps.current.onVoiceTranscript) {
        const recorded = await startRecorder();
        if (recorded === "on") return;
        if (recorded === "denied") {
          liveProps.current.onVoiceError?.("Microphone access is needed for voice input.");
          return;
        }
      }
      liveProps.current.onVoiceError?.("Could not start the microphone. Check your permission and try again.");
    } finally {
      voiceStarting.current = false;
      setVoiceProcessing(false);
    }
  };

  useEffect(
    () => () => {
      clearFinalizeTimer();
      sttSubs.current.forEach((sub) => sub.remove());
      stt.current?.abort();
      const activeRecorder = recorder.current;
      if (activeRecorder?.isRecording) {
        void activeRecorder
          .stop()
          .then(() => discardVoiceAudio(activeRecorder.uri))
          .catch(() => {});
      }
      // An upload is still reading the file; only discard audio no finalisation owns.
      if (!voiceFinalizing.current) discardVoiceAudio(voiceAudioUri.current);
      // The chat is closing; return the loaded model's memory. It reloads from disk next time.
      closeOnDeviceTranslator();
    },
    [],
  );

  const grow = useCallback((h: number) => {
    setHeight(Math.min(Math.max(h, MIN_H), MAX_H));
  }, []);

  // A cleared composer returns to its resting height. Sending empties the value from the parent,
  // and Android does not re-fire the content-size event for that, so reset it here.
  const boxH = value.length === 0 ? MIN_H : height;

  // Voice mode converts the composer into a 72pt pill, matching the 54pt voice row inside it.
  const morph = useSharedValue(voiceActive ? 1 : 0);
  useEffect(() => {
    if (reduce) {
      morph.value = voiceActive ? 1 : 0;
      return;
    }
    morph.value = withTiming(voiceActive ? 1 : 0, { duration: 300, easing: Easing.out(Easing.cubic) });
  }, [morph, reduce, voiceActive]);
  const voiceBorder = withAlpha(c.separator, c.glass ? 0.55 : 1);
  const glassVoiceFill = "transparent";
  const morphStyle = useAnimatedStyle(() => ({
    borderRadius: interpolate(morph.value, [0, 1], [24, 36]),
    borderWidth: interpolate(morph.value, [0, 1], [StyleSheet.hairlineWidth, 0]),
    backgroundColor: interpolateColor(
      morph.value,
      [0, 1],
      [c.chatComposer, c.glass ? glassVoiceFill : c.chatComposer],
    ),
    borderColor: interpolateColor(morph.value, [0, 1], [c.separator, voiceBorder]),
    paddingHorizontal: interpolate(morph.value, [0, 1], [14, 16]),
    paddingTop: interpolate(morph.value, [0, 1], [10, 9]),
    paddingBottom: interpolate(morph.value, [0, 1], [8, 9]),
  }));
  const voiceShadowStyle = useAnimatedStyle(() => {
    if (c.glass) return { boxShadow: "0 0 0 rgba(0,0,0,0)" };
    const alpha = interpolate(morph.value, [0, 1], [0, c.mode === "light" ? 0.1 : 0.35]);
    const rgb = c.mode === "light" ? "49, 91, 218" : "0, 0, 0";
    return { boxShadow: `0 12px 30px rgba(${rgb}, ${alpha.toFixed(3)})` };
  });
  const busy = useSharedValue(0);
  const iconStyle = useAnimatedStyle(() => ({ opacity: busy.value ? 1 : 0.7 }));
  useEffect(() => {
    busy.value = loading ? 1 : 0;
  }, [loading, busy]);

  // Glow and sweep respond to composer state: active while there is text or a reply in flight,
  // with a single sweep on each new edit.
  const active = (value.trim().length > 0 || loading) && !voiceActive;
  const glow = useSharedValue(0);
  const sweep = useSharedValue(0);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    glow.value = reduce
      ? active
        ? 1
        : 0
      : withTiming(active ? 1 : 0, { duration: 400, easing: Easing.out(Easing.cubic) });
    if (active && !reduce) {
      sweep.value = 0;
      sweep.value = withTiming(1, { duration: 800, easing: Easing.out(Easing.quad) });
    } else {
      sweep.value = 0;
    }
  }, [active, reduce, glow, sweep, voiceActive]);
  // Entering voice mode drops the keyboard; the effect above already fades glow and sweep.
  useEffect(() => {
    if (!voiceActive) return;
    Keyboard.dismiss();
    inner.current?.blur();
  }, [voiceActive]);
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -box.w + sweep.value * 2 * box.w }],
  }));

  // Opening moves focus into the panel; closing returns it to the + trigger.
  const plusRef = useRef<View>(null);
  const menuRef = useRef<View>(null);
  const closeMenu = () => {
    menuOpen.current = false;
    setMenu(false);
    requestAnimationFrame(() => {
      const node = findNodeHandle(plusRef.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    });
  };
  const openMenu = () => {
    menuOpen.current = true;
    setMenu(true);
    requestAnimationFrame(() => {
      const node = findNodeHandle(menuRef.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    });
  };

  const accent = accentColor ?? c.accent;
  /** The send circle is only rendered when there is something to send or a reply to stop. */
  const sendReady = loading || canSend;
  // The halo uses the theme's ring colour so the composer blooms in the screen's own hue;
  // a few stacked soft rings build the lift.
  const glowA = `0px 0px 0px 1px ${withAlpha(c.ring, 0.06)}, 0px 0px 8px ${withAlpha(c.ring, 0.07)}, 0px 0px 14px ${withAlpha(c.ring, 0.06)}`;
  const glowB = `0px 0px 20px ${withAlpha(c.ring, 0.07)}, 0px 0px 30px ${withAlpha(c.ring, 0.05)}, 0px 0px 42px ${withAlpha(c.ring, 0.035)}`;
  // The one-off shimmer on the first keystroke: a pale band of the same ring hue.
  const sweepColors: [string, string, string] = [
    withAlpha(c.ring, 0),
    withAlpha(c.ring, c.mode === "dark" ? 0.08 : 0.20),
    withAlpha(c.ring, 0),
  ];

  const attachmentMenu = menu ? (
    <Animated.View
      entering={
        reduce
          ? undefined
          : new Keyframe({
              0: {
                opacity: 0,
                transform: [{ translateY: 8 }, { scale: 0.94 }],
              },
              100: {
                opacity: 1,
                transform: [{ translateY: 0 }, { scale: 1 }],
                easing: Easing.out(Easing.cubic),
              },
            }).duration(190)
      }
      exiting={
        reduce
          ? undefined
          : new Keyframe({
              0: {
                opacity: 1,
                transform: [{ translateY: 0 }, { scale: 1 }],
              },
              100: {
                opacity: 0,
                transform: [{ translateY: 5 }, { scale: 0.97 }],
                easing: Easing.in(Easing.quad),
              },
            }).duration(120)
      }
      style={[styles.menuLayer, { transformOrigin: "left bottom" }]}
    >
      <MenuPanel
        innerRef={menuRef}
        onEscape={closeMenu}
        accessibilityLabel="Attachment options"
      >
        {actions.map((a) => (
          <MenuItem
            key={a.value}
            icon={a.icon}
            iconColor={a.iconColor}
            label={a.label}
            disabled={disabled || !!a.disabled}
            onPress={() => {
              closeMenu();
              onAction?.(a.value);
            }}
          />
        ))}
      </MenuPanel>
    </Animated.View>
  ) : null;

  return (
    <View
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setBox((b) => (b.w === width && b.h === height ? b : { w: width, h: height }));
      }}
      style={styles.host}
    >
      {/* The active treatment is muted in dark mode. */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.glowLayer, glowStyle, { boxShadow: glowA }]}
      />
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.glowLayer, glowStyle, { boxShadow: glowB }]}
      />
      <Animated.View
        layout={reduce ? undefined : LinearTransition.duration(300).easing(Easing.out(Easing.cubic))}
        style={[styles.wrap, { borderColor: c.separator }, morphStyle, voiceShadowStyle]}
      >
        {c.glass && voiceActive ? <GlassFace kind="pill" radius={999} /> : null}
        {/* Light sweep used in dark mode instead of the saturated gradient. */}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.sweepClip]}>
          <Animated.View style={[styles.sweepBand, { width: box.w }, sweepStyle]}>
            <LinearGradient
              colors={sweepColors}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </View>
        {menu && (
          // Closes the menu on outside press; the panel renders above this layer.
          <Pressable
            style={[StyleSheet.absoluteFill, styles.menuBackdrop]}
            onPress={closeMenu}
            accessibilityRole="button"
            accessibilityLabel="Close attachment menu"
          />
        )}
        {voiceActive ? (
          <View style={styles.voiceBar}>
            <VoiceWave
              active={voicePhase === "speaking" || voicePhase === "listening"}
              color={withAlpha(c.accentBlue, 0.88)}
              level={voiceLevel}
            />
            <VoiceStatusLine
              label={VOICE_COPY[voicePhase].title}
              hint={VOICE_COPY[voicePhase].hint}
              live={voicePhase !== "idle"}
              hintColor={c.textTertiary}
            />
            <GlassButton
              onPress={() => onVoiceClose?.()}
              accessibilityRole="button"
              accessibilityLabel="Close voice conversation"
              style={[styles.voiceClose, { backgroundColor: c.accentBlue }]}
            >
              <X size={18} color={c.onAccentBlue} strokeWidth={2.4} />
            </GlassButton>
          </View>
        ) : (
          <View style={styles.promptBody}>
        {attachment}
        <TextInput
          ref={(r) => {
            inner.current = r;
            if (inputRef) inputRef.current = r;
          }}
          value={value}
          onChangeText={onChange}
          editable={!disabled}
          placeholder={voiceRecording ? "Listening…" : placeholder}
          placeholderTextColor={c.textTertiary}
          cursorColor={c.accent}
          selectionColor={c.ringSoft}
          accessibilityLabel="Message Noeur"
          multiline
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="send"
          submitBehavior="submit"
          blurOnSubmit={false}
          onSubmitEditing={() => canSend && onSubmit()}
          onContentSizeChange={(e: NativeSyntheticEvent<TextInputContentSizeChangeEventData>) =>
            grow(e.nativeEvent.contentSize.height)
          }
          style={[styles.input, { height: boxH, color: c.text }]}
        />

        <View style={styles.row}>
          {actions.length ? (
            <Pressable
              ref={plusRef}
              onPress={() => (menu ? closeMenu() : openMenu())}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel="Add attachment"
              accessibilityState={{ expanded: menu }}
              style={styles.round}
            >
              <Animated.View style={spinStyle}>
                <Plus size={17} color={utilityIconColor} />
              </Animated.View>
            </Pressable>
          ) : null}

          {showVoice ? (
            <Pressable
              onPress={toggleVoice}
              disabled={disabled || loading || voiceProcessing}
              accessibilityRole="button"
              accessibilityLabel={voiceRecording ? "Stop voice input" : voiceProcessing ? "Processing voice" : "Start voice input"}
              accessibilityState={{ busy: voiceProcessing }}
              style={[
                styles.voice,
                {
                  backgroundColor: voiceRecording ? c.backgroundElement : "transparent",
                  opacity: disabled || loading ? 0.4 : 1,
                },
              ]}
            >
              {voiceProcessing ? (
                <ActivityIndicator size="small" color={utilityIconColor} />
              ) : voiceRecording ? (
                <Square size={13} color={c.red} fill={c.red} />
              ) : (
                <Mic size={17} color={utilityIconColor} />
              )}
            </Pressable>
          ) : null}

          <GlassButton
            onPress={() => {
              if (loading) {
                onStop?.();
              } else if (canSend) {
                onSubmit();
              } else if (showVoiceClose) {
                onVoiceClose?.();
              } else if (showVoiceOpen) {
                menuOpen.current = false;
                setMenu(false);
                Keyboard.dismiss();
                inner.current?.blur();
                onVoiceMode?.();
              }
            }}
            disabled={loading ? !onStop : canSend ? false : !(showVoiceClose || showVoiceOpen) || disabled}
            accessibilityRole="button"
            accessibilityLabel={
              loading ? "Stop generating" : canSend ? "Send" : showVoiceClose ? "Close voice conversation" : "Voice conversation"
            }
            style={[
              styles.send,
              {
                backgroundColor: sendReady || showVoiceClose || showVoiceOpen ? accent : "transparent",
                opacity: sendReady || showVoiceClose || showVoiceOpen ? 1 : 0.55,
              },
            ]}
          >
            <Animated.View style={iconStyle}>
              {/* Keyed so the send, stop, close, and voice glyphs cross-fade instead of cutting. */}
              <Animated.View
                key={loading ? "stop" : canSend ? "send" : showVoiceClose ? "close" : "voice"}
                entering={reduce ? undefined : FadeIn.duration(140)}
                exiting={reduce ? undefined : FadeOut.duration(90)}
              >
                {loading ? (
                  <Square size={13} color={c.onAccentBlue} fill={c.onAccentBlue} />
                ) : canSend ? (
                  <ReturnArrow size={17} color={c.onAccentBlue} />
                ) : showVoiceClose ? (
                  <X size={16} color={c.onAccentBlue} strokeWidth={2.4} />
                ) : showVoiceOpen ? (
                  <VoiceBars size={17} color={c.onAccentBlue} />
                ) : (
                  <ReturnArrow size={17} color={c.textSecondary} />
                )}
              </Animated.View>
            </Animated.View>
          </GlassButton>
        </View>
          </View>
        )}
      </Animated.View>
      {attachmentMenu}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { overflow: "visible" },
  wrap: {
    borderRadius: 24,
    gap: 6,
  },
  // Same radius as the composer so the glow, clip and pill share one silhouette.
  glowLayer: {
    borderRadius: 24,
  },
  sweepClip: {
    borderRadius: 24,
    overflow: "hidden",
    opacity: 0.3,
  },
  sweepBand: { position: "absolute", top: 0, bottom: 0, left: 0 },
  promptBody: { gap: 6 },
  voiceBar: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 2,
    paddingVertical: 2,
  },
  wave: { width: 25, height: 24, flexDirection: "row", alignItems: "center", gap: 3 },
  waveBar: { width: 3.5, borderRadius: 2 },
  voiceCopy: { flex: 1, gap: 2 },
  voiceTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    height: 20,
    gap: 0,
  },
  voiceTitleStatic: {
    fontSize: 15,
    fontWeight: "600",
    lineHeight: 20,
    letterSpacing: -0.1,
    includeFontPadding: false,
  },
  voiceDots: { fontWeight: "500", letterSpacing: 1, width: 18 },
  voiceHint: { fontSize: 12, fontWeight: "500", lineHeight: 16, letterSpacing: 0.05 },
  voiceClose: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    fontSize: 15,
    lineHeight: LINE_HEIGHT,
    paddingTop: 2,
    paddingBottom: 2,
    textAlignVertical: "top",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36 },
  round: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  voice: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  menuBackdrop: { zIndex: 10 },
  menuLayer: {
    position: "absolute",
    bottom: 58,
    left: 14,
    minWidth: 200,
    zIndex: 20,
  },
  send: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: "auto",
  },
});
