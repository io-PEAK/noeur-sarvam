import { GlassFace } from "@/components/ui/card";
import { WorkoutSide as StandardWorkoutSide } from "./edit-workout.standard";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/components/ui/app-text";
import { BedDouble, Bookmark, Dumbbell, Pencil, Plus, Search, Trash2, X } from "lucide-react-native";
import Animated, { FadeIn, LinearTransition, SlideInLeft, SlideOutLeft } from "react-native-reanimated";
import { ExerciseImage } from "@/components/ui/exercise-image";
import { DictateMicButton } from "@/components/ui/dictate-mic-button";
import { PlanLens } from "@/components/ui/liquid-glass";
import { Toggle } from "@/components/ui/toggle";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { newId, type PlanDay, type PlanExercise, type PlanWorkout } from "@/data/plan";
import { searchExercises } from "@/data/exercise-library";
import { workoutItems, groupLabel, exerciseLabel, splitSetsReps, setsRepsDetails } from "@/lib/workout-items";
import { haptics } from "@/lib/haptics";
import type { DayHandle } from "@/lib/week-draft";
import { dismissKeyboard } from "@/hooks/use-keyboard-height";
import { TYPE } from "@/constants/typography";
import { POPOVER_SHADOW, Radius } from "@/constants/theme";

interface WorkoutSideProps {
  day: PlanDay;
  dayIndex: number;
  handle: DayHandle;
  onUndo: (message: string, action?: () => void) => void;
  /** Voice editor: prefill the exercise search or briefly highlight an exercise. */
  voiceExerciseQuery?: { text: string; nonce: number } | null;
  voiceHighlight?: { day: number; text: string; nonce: number } | null;
  onExerciseResultsChange?: (names: string[]) => void;
}

function formatExerciseDetails(details: string) {
  return details.replace(/\s*[x×]\s*/gi, " × ").replace(/(\d)-(?=\d)/g, "$1–");
}


interface ExerciseDraft {
  id: string;
  name: string;
  sets: string;
  reps: string;
  /** Details outside the sets × reps shape, kept when the fields are left empty. */
  extra: string;
}

/** The Workout side: the current session as an editable list, or a rest day. */
function GlassWorkoutSide({ day, dayIndex, handle, onUndo, voiceExerciseQuery, voiceHighlight, onExerciseResultsChange }: WorkoutSideProps) {
  const { colors: c } = useAppTheme();
  const light = c.mode === "light";
  const lightGlass = c.glass && light;
  const glassPanel = lightGlass && { borderRadius: Radius.group, borderColor: "transparent" };
  const editorSurface = lightGlass ? c.background : c.surfaceElevated;
  const addFill = c.accent;
  const addInk = c.onAccentBlue;
  const workout = day.workout;
  const exercises = workout?.exercises ?? workoutItems(workout, dayIndex);
  const [editing, setEditing] = useState<ExerciseDraft | null>(null);
  const [focusedField, setFocusedField] = useState<"name" | "sets" | "reps" | null>(null);
  const [newExercise, setNewExercise] = useState("");
  const lastVoiceQueryNonce = useRef(0);
  useEffect(() => {
    if (!voiceExerciseQuery || voiceExerciseQuery.nonce === lastVoiceQueryNonce.current) return;
    lastVoiceQueryNonce.current = voiceExerciseQuery.nonce;
    setNewExercise(voiceExerciseQuery.text);
  }, [voiceExerciseQuery]);
  const [editingTitle, setEditingTitle] = useState(false);
  const reduce = useReduceMotion();
  // Row restored by Undo slides in from the left; cleared once it has landed.
  const [restoredId, setRestoredId] = useState<string | null>(null);
  const exerciseQuery = newExercise.trim();
  const exerciseResults = useMemo(
    () => (exerciseQuery.length >= 2 ? searchExercises(exerciseQuery, 24) : []),
    [exerciseQuery],
  );

  // Keep the voice agent's view of the displayed results in sync with manual typing too.
  useEffect(() => {
    onExerciseResultsChange?.(exerciseResults.map((e) => e.name));
  }, [exerciseResults, onExerciseResultsChange]);

  const [glowId, setGlowId] = useState<{ id: string; nonce: number } | null>(null);
  useEffect(() => {
    if (!voiceHighlight) return;
    const needle = voiceHighlight.text.toLowerCase();
    const hit = exercises.find((e) => e.text.toLowerCase() === needle || e.text.toLowerCase().includes(needle) || exerciseLabel(e.text).name.toLowerCase().includes(needle));
    if (!hit) return;
    const show = setTimeout(() => setGlowId({ id: hit.id, nonce: voiceHighlight.nonce }), 0);
    const hide = setTimeout(() => setGlowId((g) => (g?.nonce === voiceHighlight.nonce ? null : g)), 1800);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [voiceHighlight]); // eslint-disable-line react-hooks/exhaustive-deps

  const dictateNames = useMemo(() => exercises.map((e) => exerciseLabel(e.text).name), [exercises]);

  const setWorkout = (next: PlanWorkout | undefined) => handle.update((d) => ({ ...d, workout: next }));

  // Legacy plans can hold the exercise list in the title ("Push-ups, Rows, Plank"); the editable
  // list is the source of truth, so drop that title on open. Also backfill exercises with the ids
  // the Home card uses (so ticks survive an edit) and fall back to the shared group as the title.
  useEffect(() => {
    if (!workout) return;
    const group = workout.exercises?.length ? workout.exercises[0]?.group : undefined;
    const title = workout.title?.trim();
    if (!title && group) {
      setWorkout({ ...workout, title: group, exercises: workout.exercises });
    } else if (workout?.title?.includes(",")) {
      setWorkout({ ...workout, title: "", exercises: exercises.map((e) => ({ id: e.id, text: e.text, ...(e.group ? { group: e.group } : {}) })) });
    } else if (!workout?.exercises?.length && exercises.length > 0) {
      setWorkout({ ...(workout ?? { title: "" }), exercises: exercises.map((e) => ({ id: e.id, text: e.text, ...(e.group ? { group: e.group } : {}) })) });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!restoredId) return;
    const t = setTimeout(() => setRestoredId(null), 300);
    return () => clearTimeout(t);
  }, [restoredId]);

  const updateExercise = (id: string, text: string) => {
    setWorkout({
      ...workout!,
      exercises: (workout?.exercises ?? exercises).map((e) => (e.id === id ? { ...e, text } : e)),
    });
  };

  const startEditing = (e: PlanExercise) => {
    const { name, details } = exerciseLabel(e.text);
    const parsed = splitSetsReps(details);
    setEditing({ id: e.id, name, sets: parsed.sets, reps: parsed.reps, extra: parsed.matched ? "" : details });
    setFocusedField("name");
  };

  const saveEditing = () => {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return;
    const details = setsRepsDetails(editing.sets, editing.reps) || editing.extra;
    updateExercise(editing.id, details ? `${name}: ${details}` : name);
    dismissKeyboard();
    setEditing(null);
    setFocusedField(null);
    haptics.light();
  };

  const removeExercise = (id: string) => {
    const before = workout?.exercises ?? exercises;
    const removed = before.find((e) => e.id === id);
    const removedAt = removed ? before.indexOf(removed) : -1;
    const remaining = before.filter((e) => e.id !== id);
    setWorkout(workout ? { ...workout, exercises: remaining } : undefined);
    if (removed) {
      haptics.light();
      onUndo(`Deleted ${removed.text}`, () => {
        setRestoredId(removed.id);
        handle.update((d) => {
          const w = d.workout;
          if (!w || (w.exercises ?? []).some((e) => e.id === removed.id)) return d;
          const next = [...(w.exercises ?? [])];
          next.splice(Math.min(removedAt, next.length), 0, removed);
          return { ...d, workout: { ...w, exercises: next } };
        });
      });
    }
  };

  const addExerciseText = (text: string) => {
    const t = text.trim();
    if (!t) return;
    const ex: PlanExercise = {
      id: newId(),
      text: t,
      ...(workout?.title?.trim() ? { group: workout.title.trim() } : {}),
    };
    setWorkout({ ...(workout ?? { title: "" }), exercises: [...(workout?.exercises ?? exercises), ex] });
    setNewExercise("");
    const { name, details } = exerciseLabel(t);
    const parsed = splitSetsReps(details);
    setEditing({ id: ex.id, name, sets: parsed.sets, reps: parsed.reps, extra: parsed.matched ? "" : details });
    setFocusedField("name");
    haptics.light();
  };

  const addExercise = () => addExerciseText(newExercise);

  const toggleRest = (rest: boolean) => {
    haptics.select();
    dismissKeyboard();
    if (rest) {
      if (workout) handle.parkWorkout(workout);
      setWorkout(undefined);
    } else {
      setWorkout(handle.takeParkedWorkout() ?? { title: "", exercises: [] });
    }
  };

  // Group the exercises under their headings, in order.
  const groups: { name: string | null; items: PlanExercise[] }[] = [];
  for (const e of exercises) {
    const name = e.group ?? null;
    const last = groups[groups.length - 1];
    if (last && last.name === name) last.items.push(e);
    else groups.push({ name, items: [e] });
  }

  return (
    <View style={styles.wrap}>
      <Animated.View
        key={workout ? "workout" : "rest"}
        entering={FadeIn.duration(200)}
        style={[styles.content, !workout && styles.restContent]}
      >
        {workout ? (
          <>
            {/* Editable title. */}
            <View style={[styles.titleRow, { backgroundColor: lightGlass ? c.surface : editorSurface, borderColor: c.hairline }, glassPanel]}>
              {lightGlass && <GlassFace radius={Radius.group} />}
              <View style={[styles.planMark, { backgroundColor: c.backgroundElement }]}>
                <PlanLens />
                <Dumbbell size={17} color={c.textSecondary} />
              </View>
              <Animated.View
                key={editingTitle ? "edit" : "view"}
                entering={FadeIn.duration(160)}
                style={styles.titleContent}
              >
                {editingTitle ? (
                  <TextInput
                    value={workout.title}
                    onChangeText={(v) => {
                      const exs = workout?.exercises ?? exercises;
                      const groups = new Set(exs.map((e) => e.group).filter(Boolean));
                      const updateGroup = groups.size <= 1;
                      setWorkout({
                        ...workout,
                        title: v,
                        exercises: exs.map((e) => (updateGroup ? { ...e, group: v.trim() || undefined } : e)),
                      });
                    }}
                    onBlur={() => {
                      dismissKeyboard();
                      setEditingTitle(false);
                    }}
                    onSubmitEditing={() => {
                      dismissKeyboard();
                      setEditingTitle(false);
                    }}
                    autoFocus
                    placeholder="Workout title"
                    placeholderTextColor={c.textTertiary}
                    accessibilityLabel="Workout title"
                    style={[styles.titleInput, { color: c.text, borderColor: c.accent, backgroundColor: c.surface }]}
                  />
                ) : (
                  <Pressable
                    onPress={() => setEditingTitle(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Edit workout title"
                  >
                    <Text
                      style={[
                        styles.titleText,
                        { color: workout.title ? c.text : c.textTertiary },
                      ]}
                    >
                      {workout.title || "Workout title"}
                    </Text>
                  </Pressable>
                )}
              </Animated.View>
              {editingTitle ? (
                <View style={styles.editTitle}>
                  <GlassButton
                    onPress={() => {
                      dismissKeyboard();
                      setEditingTitle(false);
                    }}
                    focusable={false}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel title editing"
                    hitSlop={8}
                    style={({ pressed }) => [styles.searchClear, { opacity: pressed ? 0.75 : 1 }]}
                  >
                    <X size={10} color={c.onAccentBlue} strokeWidth={2.7} />
                  </GlassButton>
                </View>
              ) : (
                <Pressable
                  onPress={() => setEditingTitle(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Edit workout title"
                  hitSlop={8}
                  style={({ pressed }) => [styles.editTitle, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <PlanLens />
                  <Pencil size={15} color={c.textSecondary} />
                </Pressable>
              )}
            </View>
  
            {/* Add an exercise. */}
            <View>
              <View style={styles.addRow}>
                <View
                  style={[styles.addInputWrap, lightGlass
                    ? { borderColor: c.separator, backgroundColor: editorSurface }
                    : { borderColor: c.hairline, backgroundColor: c.backgroundSelected }]}
                >
                  <Search size={19} color={c.textSecondary} />
                  <TextInput
                    value={newExercise}
                    onChangeText={setNewExercise}
                    onSubmitEditing={() => {
                      if (exerciseResults.length) addExerciseText(exerciseResults[0].name);
                      else addExercise();
                    }}
                    placeholder="Search"
                    placeholderTextColor={c.textSecondary}
                    accessibilityLabel="Search or add an exercise"
                    returnKeyType="done"
                    style={[styles.addInput, { color: c.text }]}
                  />
                  <DictateMicButton
                    contextNames={dictateNames}
                    accessibilityLabel="Dictate an exercise"
                    onText={(text) => setNewExercise(text)}
                  />
                  {newExercise ? (
                    <GlassButton
                      onPress={() => setNewExercise("")}
                      accessibilityRole="button"
                      accessibilityLabel="Clear exercise search"
                      hitSlop={10}
                      style={({ pressed }) => [
                        styles.searchClear,
                        { backgroundColor: c.accent, opacity: pressed ? 0.75 : 1 },
                      ]}
                    >
                      <X size={10} color={c.onAccentBlue} strokeWidth={2.7} />
                    </GlassButton>
                  ) : null}
                </View>
                <GlassButton
                  onPress={addExercise}
                  accessibilityRole="button"
                  accessibilityLabel="Add custom exercise"
                  style={[styles.addBtn, { backgroundColor: addFill }]}
                >
                  <Plus size={18} color={addInk} strokeWidth={3} />
                  <Text style={[styles.addText, { color: addInk }]}>Add</Text>
                </GlassButton>
              </View>
              {exerciseQuery.length >= 2 ? (
                <View
                  style={[
                    styles.suggestions,
                    {
                      backgroundColor: editorSurface,
                      borderColor: c.separator,
                      boxShadow: POPOVER_SHADOW,
                    },
                  ]}
                >
                  <ScrollView
                    keyboardShouldPersistTaps="handled"
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                    style={styles.suggestionsList}
                  >
                    {exerciseResults.length ? (
                      <>
                        <View style={styles.suggestionsHeader}>
                          <Text style={[styles.suggestionsHeading, { color: c.textSecondary }]}>Results</Text>
                        </View>
                        {exerciseResults.map((exercise, index) => (
                          <View key={exercise.name}>
                            {index > 0 ? (
                              <View
                                style={[
                                  styles.suggestionDivider,
                                  { backgroundColor: c.separator },
                                ]}
                              />
                            ) : null}
                            <Pressable
                              onPress={() => addExerciseText(exercise.name)}
                              accessibilityRole="button"
                              accessibilityLabel={`Add ${exercise.name}`}
                              style={({ pressed }) => [styles.suggestionRow, pressed && styles.suggestionPressed]}
                            >
                              <ExerciseImage name={exercise.name} size={36} />
                              <View style={styles.suggestionCopy}>
                                <Text numberOfLines={1} style={[styles.suggestionName, { color: c.text }]}>
                                  {exercise.name}
                                </Text>
                                <Text numberOfLines={1} style={[styles.suggestionCategory, { color: c.textSecondary }]}>
                                  {exercise.category}
                                </Text>
                              </View>
                              <View
                                style={[
                                  styles.suggestionAdd,
                                  { backgroundColor: c.backgroundElement },
                                ]}
                              >
                                <Plus size={16} color={c.textSecondary} strokeWidth={2.4} />
                              </View>
                            </Pressable>
                          </View>
                        ))}
                      </>
                    ) : (
                      <Pressable
                        onPress={() => addExerciseText(exerciseQuery)}
                        accessibilityRole="button"
                        accessibilityLabel={`Add custom exercise ${exerciseQuery}`}
                        style={({ pressed }) => [styles.customSuggestion, pressed && styles.suggestionPressed]}
                      >
                        <View
                          style={[
                            styles.customSuggestionIcon,
                            { backgroundColor: c.accentSoft },
                          ]}
                        >
                          <Plus size={17} color={c.textSecondary} strokeWidth={2.4} />
                        </View>
                        <View style={styles.suggestionCopy}>
                          <Text numberOfLines={1} style={[styles.suggestionName, { color: c.text }]}>
                            Add “{exerciseQuery}”
                          </Text>
                          <Text style={[styles.suggestionCategory, { color: c.textSecondary }]}>Your own exercise</Text>
                        </View>
                      </Pressable>
                    )}
                  </ScrollView>
                </View>
              ) : null}
            </View>
  
            {/* The current workout, grouped under its headings. */}
            {exercises.length > 0 ? (
              <View style={[styles.groups, { backgroundColor: lightGlass ? c.surface : editorSurface, borderColor: c.separator }, glassPanel]}>
                {lightGlass && <GlassFace radius={Radius.group} />}
                {groups.map((g, gi) => (
                  <View key={gi}>
                    {g.name && groupLabel(g.name) !== groupLabel(workout.title) ? (
                      <View style={[styles.groupHead, { backgroundColor: c.blueSoft }]}>
                        <Dumbbell size={13} color={c.blue} />
                        <Text style={[styles.groupText, { color: c.blue }]}>{groupLabel(g.name)}</Text>
                      </View>
                    ) : null}
                    {g.items.map((e) => {
                      const { name, details } = exerciseLabel(e.text);
                      const active = editing && editing.id === e.id;
                      return (
                        <Animated.View
                          key={e.id}
                          layout={reduce ? undefined : LinearTransition.duration(240)}
                          entering={!reduce && restoredId === e.id ? SlideInLeft.duration(260) : undefined}
                          exiting={reduce ? undefined : SlideOutLeft.duration(240)}
                          style={[
                            styles.exRow,
                            { borderColor: c.separator },
                            glowId?.id === e.id && { backgroundColor: c.accentSoft, borderRadius: 14 },
                          ]}
                        >
                          {active ? (
                            <>
                              <View style={styles.exTop}>
                                <ExerciseImage name={editing.name} size={44} />
                                <TextInput
                                  value={editing.name}
                                  onChangeText={(v) => setEditing({ ...editing, name: v })}
                                  onFocus={() => setFocusedField("name")}
                                  onBlur={() => setFocusedField(null)}
                                  autoFocus
                                  placeholder="Exercise name"
                                  placeholderTextColor={c.textTertiary}
                                  accessibilityLabel="Exercise name"
                                  style={[
                                    styles.exInput,
                                    {
                                      color: c.text,
                                      borderColor: focusedField === "name" ? c.accent : c.separator,
                                      backgroundColor: c.surface,
                                    },
                                  ]}
                                />
                                <GlassButton
                                  onPress={saveEditing}
                                  disabled={!editing.name.trim()}
                                  accessibilityRole="button"
                                  accessibilityLabel="Save exercise"
                                  accessibilityState={{ disabled: !editing.name.trim() }}
                                  style={[
                                    styles.exSave,
                                    { backgroundColor: editing.name.trim() ? c.accent : c.backgroundElement },
                                  ]}
                                >
                                  <Bookmark
                                    size={17}
                                    color={editing.name.trim() ? c.onAccentBlue : c.textTertiary}
                                    strokeWidth={2.4}
                                  />
                                </GlassButton>
                              </View>
                              <View style={styles.exFields}>
                                <TextInput
                                  value={editing.sets}
                                  onChangeText={(v) => setEditing({ ...editing, sets: v })}
                                  onFocus={() => setFocusedField("sets")}
                                  onBlur={() => setFocusedField(null)}
                                  placeholder="Sets"
                                  placeholderTextColor={c.textTertiary}
                                  keyboardType="numeric"
                                  maxLength={4}
                                  accessibilityLabel="Sets"
                                  style={[
                                    styles.exField,
                                    {
                                      color: c.text,
                                      borderColor: focusedField === "sets" ? c.accent : c.separator,
                                      borderWidth: focusedField === "sets" ? 1 : StyleSheet.hairlineWidth,
                                      backgroundColor: c.background,
                                    },
                                  ]}
                                />
                                <TextInput
                                  value={editing.reps}
                                  onChangeText={(v) => setEditing({ ...editing, reps: v })}
                                  onFocus={() => setFocusedField("reps")}
                                  onBlur={() => setFocusedField(null)}
                                  onSubmitEditing={saveEditing}
                                  placeholder="Reps"
                                  placeholderTextColor={c.textTertiary}
                                  keyboardType="numbers-and-punctuation"
                                  maxLength={12}
                                  returnKeyType="done"
                                  accessibilityLabel="Reps"
                                  style={[
                                    styles.exField,
                                    {
                                      color: c.text,
                                      borderColor: focusedField === "reps" ? c.accent : c.separator,
                                      borderWidth: focusedField === "reps" ? 1 : StyleSheet.hairlineWidth,
                                      backgroundColor: c.background,
                                    },
                                  ]}
                                />
                              </View>
                            </>
                          ) : (
                            <View style={styles.exTop}>
                              <ExerciseImage name={name} size={44} />
                              <Pressable
                                onPress={() => startEditing(e)}
                                accessibilityRole="button"
                                accessibilityLabel={`Edit ${e.text}`}
                                style={styles.exTap}
                              >
                                <Text numberOfLines={1} style={[styles.exText, { color: c.text }]}>{name}</Text>
                                {details ? (
                                  <Text numberOfLines={1} style={[styles.exDetails, { color: c.textSecondary }]}>
                                    {formatExerciseDetails(details)}
                                  </Text>
                                ) : null}
                              </Pressable>
                              <Pressable
                                onPress={() => removeExercise(e.id)}
                                accessibilityRole="button"
                                accessibilityLabel={`Delete ${e.text}`}
                                hitSlop={10}
                                style={styles.del}
                              >
                                {({ pressed }) => (
                                  <Trash2 size={18} color={pressed ? c.red : c.textTertiary} />
                                )}
                              </Pressable>
                            </View>
                          )}
                        </Animated.View>
                      );
                    })}
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.empty}>
                <View style={[styles.emptyIcon, { backgroundColor: c.accentSoft }]}>
                  <Dumbbell size={20} color={c.textSecondary} />
                </View>
                <Text style={[styles.emptyText, { color: c.textSecondary }]}>No exercises yet</Text>
              </View>
            )}
  
          </>
        ) : (
          <View style={styles.restEmpty}>
            <View style={[styles.restIcon, { backgroundColor: c.accentSoft }]}>
              <Dumbbell size={32} color={c.textSecondary} />
            </View>
            <Text style={[styles.restTitle, { color: c.text }]}>Rest Day</Text>
          </View>
        )}
      </Animated.View>

      {/* Rest toggle stays mounted so its knob animates both ways. */}
      <Animated.View
        layout={LinearTransition.duration(220)}
        style={[styles.restRow, { backgroundColor: light ? "#F0EDFC" : "#302C42", borderColor: light ? "#DCD6F2" : "#48415F" }, glassPanel]}
      >
        {lightGlass && <GlassFace radius={Radius.group} />}
        <View style={[styles.planMark, { backgroundColor: c.backgroundElement }]}>
          <PlanLens />
          <BedDouble size={17} color={c.textSecondary} />
        </View>
        <View style={styles.restText}>
          <Text style={[styles.restLabel, { color: c.text }]}>Make this a rest day</Text>
          <Text style={[styles.restHint, { color: c.textSecondary }]}>Turn on to skip training on this day.</Text>
        </View>
        <Toggle value={!workout} onChange={toggleRest} accessibilityLabel="Make this a rest day" />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, gap: 16 },
  content: { gap: 16 },
  restContent: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 72, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth },
  planMark: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  editTitle: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  titleContent: { flexShrink: 1, flex: 1 },
  titleText: { fontSize: 20, fontWeight: "700", letterSpacing: -0.4 },
  titleInput: { fontSize: 20, fontWeight: "700", letterSpacing: -0.4, borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, minHeight: 48 },
  restRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth },
  restText: { flex: 1, gap: 2 },
  restLabel: { fontSize: 16, fontWeight: "600" },
  restHint: { fontSize: 13, fontWeight: "500" },
  fields: { gap: 10, marginTop: 16 },
  groups: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderTopWidth: 0, overflow: "hidden", marginTop: 4 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 8 },
  groupText: { fontSize: 12, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase" },
  exRow: { paddingHorizontal: 14, paddingVertical: 12, minHeight: 78, borderBottomWidth: StyleSheet.hairlineWidth },
  exTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  exTap: { flex: 1, minHeight: 52, justifyContent: "center", gap: 2 },
  exText: { fontSize: 16, fontWeight: "600" },
  exDetails: { fontSize: 14, fontWeight: "500" },
  exInput: { ...TYPE.field, flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 0, textAlignVertical: "center" },
  exSave: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  exFields: { flexDirection: "row", gap: 8, marginTop: 12 },
  exField: { flex: 1, height: 42, fontSize: 14, fontWeight: "600", borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 0, textAlignVertical: "center" },
  del: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  addRow: { flexDirection: "row", gap: 10, marginTop: -4 },
  addInputWrap: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, paddingLeft: 14, paddingRight: 10, minHeight: 52 },
  addInput: { ...TYPE.field, flex: 1, minHeight: 48 },
  searchClear: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  addBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 18, borderRadius: 24, height: 52 },
  addText: { fontSize: 15, fontWeight: "700" },
  suggestions: { marginTop: 8, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  suggestionsList: { maxHeight: 260, flexGrow: 0 },
  suggestionsHeader: { paddingHorizontal: 14, paddingTop: 11, paddingBottom: 3 },
  suggestionsHeading: { fontSize: 12, fontWeight: "600", letterSpacing: -0.1 },
  suggestionRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  customSuggestion: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  suggestionPressed: { opacity: 0.65 },
  suggestionCopy: { flex: 1, minWidth: 0, gap: 1 },
  suggestionName: { fontSize: 15, fontWeight: "400", letterSpacing: -0.1 },
  suggestionCategory: { fontSize: 12.5, fontWeight: "400" },
  suggestionDivider: { height: StyleSheet.hairlineWidth, marginLeft: 60, marginRight: 12 },
  suggestionAdd: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  customSuggestionIcon: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  empty: { alignItems: "center", gap: 12, paddingVertical: 32 },
  restEmpty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20 },
  restIcon: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  restTitle: { fontSize: 20, fontWeight: "700", letterSpacing: -0.3 },
  emptyIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  emptyText: { ...TYPE.action },
});

export function WorkoutSide(props: React.ComponentProps<typeof GlassWorkoutSide>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassWorkoutSide {...props} /> : <StandardWorkoutSide {...props} />;
}
