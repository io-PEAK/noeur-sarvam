import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  runOnJS,
  SlideInDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, ChevronLeft, Pause, PhoneCall, Play, SkipForward, Timer } from "lucide-react-native";
import { Text } from "@/components/ui/app-text";
import { GlassButton } from "@/components/ui/glass-button";
import { ExerciseImage } from "@/components/ui/exercise-image";
import { PageWash } from "@/components/ui/screen";
import { GuidedAudioButton } from "@/components/ui/guided-audio-button";
import { VoiceAgentCall } from "@/components/voice-agent-call";
import { useBackClose, usePortal } from "@/components/ui/overlay-host";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAuth } from "@/auth/AuthContext";
import { useNutrition } from "@/data/nutrition-context";
import { voiceUserContext } from "@/lib/voice-agent";
import { speakText } from "@/lib/ai";
import { haptics } from "@/lib/haptics";
import { DEFAULT_VOICE_LANGUAGE, VOICE_LANGUAGE_KEY } from "@/lib/voice-languages";
import { textHash } from "@/lib/workout-items";
import {
  buildCoachSteps,
  coachCue,
  formatClock,
  formatRest,
  isTimedReps,
  parseCoachExercises,
  sameCursor,
  stepKey,
  timedSetSeconds,
  type CoachCursor,
  type CoachItem,
  type CoachStep,
} from "@/lib/workout-coach";
import { useAppTheme } from "@/theme/theme-context";
import type { AudioPlayer } from "expo-audio";

interface WorkoutCoachPageProps {
  title: string;
  items: readonly CoachItem[];
  onToggle?: (id: string) => void;
  onClose: () => void;
  closing?: boolean;
  onOpened?: () => void;
  onExited?: () => void;
}

/** Full-screen coach that walks the day's workout set by set, with spoken cues and a rest timer. */
export function WorkoutCoachPage({ title, items, onToggle, onClose, closing, onOpened, onExited }: WorkoutCoachPageProps) {
  const { colors: c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const winH = useWindowDimensions().height;
  const exit = useSharedValue(1);
  useEffect(() => {
    if (!closing) {
      cancelAnimation(exit);
      exit.value = 1;
      return;
    }
    if (reduce) {
      exit.value = 0;
      onExited?.();
      return;
    }
    const done = onExited ?? (() => undefined);
    exit.value = withTiming(0, { duration: 320, easing: Easing.inOut(Easing.quad) }, (finished) => {
      if (finished) runOnJS(done)();
    });
  }, [closing, exit, onExited, reduce]);
  const exitStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - exit.value) * winH }],
  }));
  const shell = (children: React.ReactNode) => (
    <Animated.View style={[styles.root, exitStyle]}>
      <Animated.View
        entering={reduce ? undefined : SlideInDown.duration(360)}
        onLayout={() => onOpened?.()}
        style={[styles.fill, { backgroundColor: c.background }]}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
  const { getIdToken, user } = useAuth();
  const { profile } = useNutrition();
  const [language, setLanguage] = useState(DEFAULT_VOICE_LANGUAGE);
  const exercises = useMemo(() => parseCoachExercises(items), [items]);
  const steps = useMemo(() => buildCoachSteps(exercises), [exercises]);
  const [cursor, setCursor] = useState<CoachCursor>(() => stepKey(steps[0] ?? { kind: "done" }, exercises));
  const [paused, setPaused] = useState(false);
  const [restLeft, setRestLeft] = useState(0);
  const [setElapsed, setSetElapsed] = useState(0);
  const [setLeft, setSetLeft] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const playerRef = useRef<AudioPlayer | null>(null);
  const cacheRef = useRef(new Map<string, string>());
  const restLeftRef = useRef(0);
  const setLeftRef = useRef(0);
  const lastSpokenRef = useRef("");

  useBackClose(onClose);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(VOICE_LANGUAGE_KEY)
      .then((saved) => {
        if (alive && saved) setLanguage(saved);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const found = steps.findIndex((s) => sameCursor(stepKey(s, exercises), cursor));
  const index = found >= 0 ? found : 0;
  const step: CoachStep = useMemo(() => steps[index] ?? { kind: "done" }, [index, steps]);
  const exercise = step.kind === "done" ? null : exercises[step.exerciseIndex] ?? null;
  const restSeconds = step.kind === "rest" ? step.restSeconds : 0;
  const setTarget = step.kind === "set" ? timedSetSeconds(exercise?.reps ?? "") : null;
  const stepId = step.kind === "done" ? "done" : `${step.kind}:${exercise?.id ?? ""}:${step.set}`;
  const cue = useMemo(() => coachCue(step, exercises, steps, index), [exercises, index, step, steps]);

  const pending = exercises.filter((e) => !e.done);
  const exerciseNumber = exercise ? pending.findIndex((e) => e.id === exercise.id) + 1 : 0;
  const nextExercise = exercise
    ? pending.slice(pending.findIndex((e) => e.id === exercise.id) + 1)[0] ?? null
    : null;
  const totalSets = exercises.reduce((n, e) => n + e.sets, 0);
  const currentDone = step.kind === "set" ? step.set - 1 : step.kind === "rest" ? step.set : 0;
  const doneSets = exercises.filter((e) => e.done).reduce((n, e) => n + e.sets, 0) + currentDone;
  const progress = totalSets > 0 ? Math.max(0, Math.min(1, doneSets / totalSets)) : 0;

  const advance = useCallback(() => {
    const next = steps[index + 1];
    setCursor(next ? stepKey(next, exercises) : { kind: "done" });
  }, [exercises, index, steps]);

  const skipExercise = useCallback(() => {
    if (!exercise) return;
    haptics.select();
    const next = steps.slice(index + 1).find((s) => s.kind !== "done" && exercises[s.exerciseIndex]?.id !== exercise.id);
    setCursor(next ? stepKey(next, exercises) : { kind: "done" });
  }, [exercise, exercises, index, steps]);

  const completeSet = useCallback(() => {
    if (!exercise || step.kind !== "set") return;
    haptics.light();
    if (step.set >= exercise.sets) onToggle?.(exercise.id);
    advance();
  }, [advance, exercise, onToggle, step]);

  const stopSpeech = useCallback(() => {
    const player = playerRef.current;
    playerRef.current = null;
    player?.release();
    setSpeaking(false);
  }, []);

  const speak = useCallback(
    async (text: string) => {
      stopSpeech();
      try {
        let uri = cacheRef.current.get(text);
        if (!uri) {
          const audio = await speakText(text, getIdToken, language === "ur" ? "en" : language);
          const { File, Paths } = await import("expo-file-system");
          const file = new File(Paths.cache, `noeur-coach-${textHash(text)}.mp3`);
          file.create({ overwrite: true });
          file.write(audio, { encoding: "base64" });
          uri = file.uri;
          cacheRef.current.set(text, uri);
        }
        const { createAudioPlayer } = await import("expo-audio");
        const player = createAudioPlayer(uri);
        playerRef.current = player;
        setSpeaking(true);
        player.addListener("playbackStatusUpdate", (status) => {
          if (!status.didJustFinish) return;
          if (playerRef.current === player) {
            playerRef.current = null;
            setSpeaking(false);
          }
          player.release();
        });
        player.play();
      } catch {
        setSpeaking(false);
      }
    },
    [getIdToken, language, stopSpeech],
  );

  useEffect(() => () => stopSpeech(), [stopSpeech]);

  // Speak each step once; pausing silences the coach without repeating the cue on resume.
  useEffect(() => {
    if (paused || !cue || lastSpokenRef.current === stepId) return;
    lastSpokenRef.current = stepId;
    const t = setTimeout(() => void speak(cue), 0);
    return () => clearTimeout(t);
  }, [cue, paused, speak, stepId]);

  // Rest countdown: reset when the rest step changes, tick while unpaused, advance at zero.
  useEffect(() => {
    if (restSeconds <= 0) return;
    restLeftRef.current = restSeconds;
    const t = setTimeout(() => setRestLeft(restSeconds), 0);
    return () => clearTimeout(t);
  }, [restSeconds, stepId]);

  useEffect(() => {
    if (restSeconds <= 0 || paused) return;
    const id = setInterval(() => {
      restLeftRef.current = Math.max(0, restLeftRef.current - 1);
      setRestLeft(restLeftRef.current);
      if (restLeftRef.current <= 0) {
        clearInterval(id);
        advance();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [advance, paused, restSeconds, stepId]);

  // Set clock: each set starts fresh — a countdown for timed holds, elapsed time for reps.
  useEffect(() => {
    if (step.kind !== "set") return;
    setLeftRef.current = setTarget ?? 0;
    const t = setTimeout(() => {
      setSetElapsed(0);
      setSetLeft(setTarget ?? 0);
    }, 0);
    return () => clearTimeout(t);
  }, [setTarget, step.kind, stepId]);

  useEffect(() => {
    if (step.kind !== "set" || paused) return;
    const id = setInterval(() => {
      if (setTarget != null) {
        setLeftRef.current = Math.max(0, setLeftRef.current - 1);
        setSetLeft(setLeftRef.current);
        if (setLeftRef.current <= 0) {
          clearInterval(id);
          completeSet();
        }
        return;
      }
      setSetElapsed((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [completeSet, paused, setTarget, step.kind, stepId]);

  const coachContext = useMemo(() => {
    const lines = exercises.map((e) => `${e.name} ${e.sets} × ${e.reps || "—"} (${e.done ? "done" : "not done"})`);
    return `The user is doing today's workout: ${lines.join("; ")}. You are their live workout coach: answer questions about the exercises, form, reps, rest and encouragement. Keep replies short and spoken. For logging or editing the plan, tell them to use the workout editor.`;
  }, [exercises]);

  usePortal(
    liveOpen ? (
      <VoiceAgentCall
        getToken={getIdToken}
        userId={user?.uid ?? ""}
        languageCode={language}
        contextSummary={coachContext}
        variables={{
          operating_mode: "general_assistant",
          editor_context: coachContext,
          user_context: voiceUserContext(profile),
          user_name: user?.displayName ?? "",
        }}
        onClose={() => setLiveOpen(false)}
      />
    ) : null,
  );

  const subtitle = title.trim() && title.trim().toLowerCase() !== "workout" ? title.trim() : "";
  const header = (
    <View style={styles.header}>
      <GlassButton
        tone="clear"
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close workout coach"
        hitSlop={10}
        style={({ pressed }) => [styles.back, { backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement }]}
      >
        <ChevronLeft size={20} color={c.text} />
      </GlassButton>
      <View style={{ flex: 1 }}>
        <Text style={[styles.headerTitle, { color: c.text }]}>Workout Coach</Text>
        {subtitle ? (
          <Text numberOfLines={1} style={[styles.headerSub, { color: c.textSecondary }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );

  if (step.kind === "done" || !exercise) {
    return shell(
      <>
        <PageWash />
        <View style={[styles.inner, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          {header}
          <View style={styles.doneWrap}>
            <View style={[styles.doneIcon, { backgroundColor: c.accentSoft }]}>
              <Check size={34} color={c.green} strokeWidth={2.6} />
            </View>
            <Text style={[styles.doneTitle, { color: c.text }]}>Workout complete</Text>
            <Text style={[styles.doneSub, { color: c.textSecondary }]}>Nice work — you showed up today.</Text>
          </View>
          <GlassButton
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Done with workout"
            style={styles.primary}
          >
            <Text style={[styles.primaryText, { color: c.onAccentBlue }]}>Done</Text>
          </GlassButton>
        </View>
      </>,
    );
  }

  const restProgress = restSeconds > 0 ? Math.max(0, Math.min(1, restLeft / restSeconds)) : 0;
  const setProgress = setTarget != null && setTarget > 0 ? Math.max(0, Math.min(1, setLeft / setTarget)) : 0;
  const currentSet = step.kind === "set" ? step.set : step.set + 1;
  const timed = isTimedReps(exercise.reps);

  return shell(
    <>
      <PageWash />
      <View style={[styles.inner, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
        {header}

        <View style={[styles.progressTrack, { backgroundColor: c.track }]}>
          <View style={[styles.progressFill, { backgroundColor: c.accent, width: `${progress * 100}%` }]} />
        </View>

        <View style={styles.topRow}>
          <Text style={[styles.kicker, { color: c.textTertiary }]}>
            Exercise {exerciseNumber} of {pending.length}
          </Text>
        </View>

        <Animated.View
          key={exercise.id}
          entering={reduce ? undefined : FadeIn.duration(220)}
          style={styles.exerciseHead}
        >
          <ExerciseImage name={exercise.name} size={44} />
          <View style={styles.exerciseCopy}>
            <Text style={[styles.name, { color: c.text }]}>{exercise.name}</Text>
            <Text style={[styles.details, { color: c.textSecondary }]}>
              {exercise.reps ? `${exercise.sets} × ${exercise.reps}` : exercise.text}
            </Text>
          </View>
        </Animated.View>

        <View style={[styles.heroCard, { backgroundColor: c.backgroundElement, borderColor: c.separator }]}>
          <Animated.View
            key={stepId}
            entering={reduce ? undefined : FadeInDown.duration(260).easing(Easing.out(Easing.cubic))}
            style={styles.heroContent}
          >
            {step.kind === "rest" ? (
              <>
                <View style={styles.heroTop}>
                  <Text style={[styles.heroLabel, { color: c.textSecondary }]}>Rest</Text>
                </View>
                <View style={styles.heroMid}>
                  <Text style={[styles.restTime, { color: c.text }]}>{formatRest(restLeft)}</Text>
                  <View style={[styles.restTrack, { backgroundColor: c.track }]}>
                    <View style={[styles.restFill, { backgroundColor: c.accent, width: `${restProgress * 100}%` }]} />
                  </View>
                </View>
                <View style={styles.heroBottom}>
                  <Text style={[styles.heroNext, { color: c.textTertiary }]}>
                    {step.set === 0
                      ? `Next up: ${exercise.name}`
                      : nextExercise
                        ? `Next up: ${nextExercise.name}`
                        : "Last exercise — finish strong."}
                  </Text>
                </View>
              </>
            ) : (
              <>
                <View style={styles.heroTop}>
                  <Text style={[styles.heroLabel, { color: c.textSecondary }]}>
                    Set {step.set} of {exercise.sets}
                  </Text>
                  <Text style={[styles.setReps, { color: c.text }]}>{exercise.reps || "Go when ready"}</Text>
                  {exercise.reps ? (
                    <Text style={[styles.heroUnit, { color: c.textTertiary }]}>{timed ? "seconds" : "reps"}</Text>
                  ) : null}
                </View>
                <View style={styles.heroMid}>
                  <View style={[styles.setTimerPill, { backgroundColor: c.backgroundSelected }]}>
                    <Timer size={15} color={c.textSecondary} />
                    <Text style={[styles.setTimerText, { color: c.text }]}>
                      {formatClock(setTarget != null ? setLeft : setElapsed)}
                    </Text>
                    <Text style={[styles.setTimerLabel, { color: c.textSecondary }]}>
                      {setTarget != null ? "left" : "elapsed"}
                    </Text>
                  </View>
                  {setTarget != null ? (
                    <View style={[styles.setTimerTrack, { backgroundColor: c.track }]}>
                      <View style={[styles.setTimerFill, { backgroundColor: c.accent, width: `${setProgress * 100}%` }]} />
                    </View>
                  ) : null}
                </View>
                <View style={styles.heroBottom}>
                  <View style={styles.dots}>
                    {Array.from({ length: exercise.sets }).map((_, i) => (
                      <View key={i} style={[styles.dot, { backgroundColor: i < currentSet ? c.accent : c.track }]} />
                    ))}
                  </View>
                  <Text style={[styles.heroNext, { color: c.textTertiary }]}>
                    {nextExercise ? `Next up: ${nextExercise.name}` : "Last exercise — finish strong."}
                  </Text>
                </View>
              </>
            )}
          </Animated.View>
        </View>

        <View style={styles.controls}>
          <GlassButton
            tone="clear"
            onPress={() => {
              haptics.select();
              setPaused((p) => !p);
            }}
            accessibilityRole="button"
            accessibilityLabel={paused ? "Resume workout coach" : "Pause workout coach"}
            accessibilityState={{ selected: paused }}
            style={({ pressed }) => [styles.ctl, { backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement }]}
          >
            {paused ? <Play size={17} color={c.text} /> : <Pause size={17} color={c.text} />}
            <Text style={[styles.ctlText, { color: c.text }]}>{paused ? "Resume" : "Pause"}</Text>
          </GlassButton>
          {step.kind === "set" ? (
            <GlassButton
              onPress={completeSet}
              accessibilityRole="button"
              accessibilityLabel={step.set >= exercise.sets ? `Done with ${exercise.name}` : `Done with set ${step.set}`}
              style={[styles.primary, styles.grow]}
            >
              <Text style={[styles.primaryText, { color: c.onAccentBlue }]}>
                {step.set >= exercise.sets ? "Done exercise" : "Done set"}
              </Text>
            </GlassButton>
          ) : (
            <GlassButton
              onPress={advance}
              accessibilityRole="button"
              accessibilityLabel="Skip rest"
              style={[styles.primary, styles.grow]}
            >
              <Text style={[styles.primaryText, { color: c.onAccentBlue }]}>Skip rest</Text>
            </GlassButton>
          )}
        </View>

        <View style={styles.secondary}>
          <Pressable
            onPress={skipExercise}
            accessibilityRole="button"
            accessibilityLabel={`Skip ${exercise.name}`}
            style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
          >
            <SkipForward size={16} color={c.textSecondary} />
            <Text style={[styles.linkText, { color: c.textSecondary }]}>Skip exercise</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              haptics.light();
              setLiveOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Talk to coach live"
            style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
          >
            <PhoneCall size={16} color={c.textSecondary} />
            <Text style={[styles.linkText, { color: c.textSecondary }]}>Talk to coach</Text>
          </Pressable>
        </View>

        <View style={styles.audioRow}>
          <GuidedAudioButton label={exercise.name} />
          <Text style={[styles.linkText, { color: c.textTertiary }]}>Guided audio</Text>
          {speaking ? <Text style={[styles.speaking, { color: c.textTertiary }]}>Reading aloud…</Text> : null}
        </View>
      </View>
    </>,
  );
}

const styles = StyleSheet.create({
  root: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 40 },
  fill: { flex: 1 },
  inner: { flex: 1, paddingHorizontal: 20 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 20, fontWeight: "700", letterSpacing: -0.3 },
  headerSub: { fontSize: 13, fontWeight: "500", marginTop: 2 },
  progressTrack: { height: 4, borderRadius: 2, overflow: "hidden", marginBottom: 24 },
  progressFill: { height: "100%", borderRadius: 2 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  kicker: { fontSize: 13, fontWeight: "700", letterSpacing: 0.1 },
  dots: { flexDirection: "row", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  exerciseHead: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 12 },
  exerciseCopy: { flex: 1, minWidth: 0 },
  name: { fontSize: 32, fontWeight: "700", letterSpacing: -0.9, lineHeight: 38 },
  details: { fontSize: 16, fontWeight: "600", letterSpacing: -0.2, marginTop: 4 },
  heroCard: { flex: 1, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, marginTop: 20, marginBottom: 16, paddingHorizontal: 20, paddingVertical: 24 },
  heroContent: { flex: 1, width: "100%", alignItems: "center", justifyContent: "center", gap: 36 },
  heroTop: { alignItems: "center", gap: 6 },
  heroMid: { alignSelf: "stretch", alignItems: "center", gap: 12 },
  heroBottom: { alignItems: "center", gap: 14 },
  heroLabel: { fontSize: 14, fontWeight: "700", letterSpacing: 0.1 },
  heroUnit: { fontSize: 14, fontWeight: "600" },
  heroNext: { fontSize: 14, fontWeight: "600" },
  restTime: { fontSize: 64, fontWeight: "700", letterSpacing: -2, fontVariant: ["tabular-nums"], lineHeight: 70 },
  restTrack: { height: 6, borderRadius: 3, width: "100%", overflow: "hidden" },
  restFill: { height: "100%", borderRadius: 3 },
  setReps: { fontSize: 56, fontWeight: "700", letterSpacing: -2, lineHeight: 62 },
  setTimerPill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999 },
  setTimerText: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
  setTimerLabel: { fontSize: 13, fontWeight: "600" },
  setTimerTrack: { height: 6, borderRadius: 3, width: "70%", overflow: "hidden" },
  setTimerFill: { height: "100%", borderRadius: 3 },
  controls: { flexDirection: "row", gap: 10, marginTop: 20 },
  ctl: { height: 56, borderRadius: 28, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  ctlText: { fontSize: 16, fontWeight: "700" },
  primary: { height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  grow: { flex: 1 },
  primaryText: { fontSize: 17, fontWeight: "700" },
  secondary: { flexDirection: "row", justifyContent: "space-between", marginTop: 12 },
  link: { flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 10 },
  linkText: { fontSize: 14.5, fontWeight: "600" },
  audioRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,0.08)" },
  speaking: { fontSize: 12.5, fontWeight: "600", marginLeft: "auto" },
  doneWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  doneIcon: { width: 84, height: 84, borderRadius: 42, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  doneTitle: { fontSize: 28, fontWeight: "700", letterSpacing: -0.6 },
  doneSub: { fontSize: 16, fontWeight: "500", textAlign: "center" },
});
