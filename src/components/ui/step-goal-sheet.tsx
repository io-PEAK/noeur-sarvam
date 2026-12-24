import React, { useMemo, useState } from "react";
import { Keyboard, Platform, Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/components/ui/app-text";
import { GlassButton } from "@/components/ui/glass-button";
import { Sheet } from "@/components/ui/sheet";
import { WheelPicker } from "@/components/ui/wheel-picker";
import { useAppTheme } from "@/theme/theme-context";
import { STEPS_GOAL, STEPS_GOAL_MIN, STEPS_GOAL_MAX, formatSteps, normalizeStepsGoal } from "@/lib/walk-energy";

const stops = Array.from(
  { length: 1 + (STEPS_GOAL_MAX - STEPS_GOAL_MIN) / 500 },
  (_, i) => STEPS_GOAL_MIN + i * 500,
);

type Props = {
  value: number | null;
  onPick: (goal: number | null) => void;
  onClose: () => void;
};

export function StepGoalSheet({ value, onPick, onClose }: Props) {
  const { colors: c } = useAppTheme();
  const [visible, setVisible] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [exact, setExact] = useState(false);
  const [goal, setGoal] = useState(value ?? STEPS_GOAL);
  const [input, setInput] = useState(String(goal));
  const [custom, setCustom] = useState(value);
  const options = useMemo(() => {
    const values = custom != null && !stops.includes(custom)
      ? [...stops, custom].sort((a, b) => a - b)
      : stops;
    return values.map(formatSteps);
  }, [custom]);
  const draft = exact ? normalizeStepsGoal(Number(input)) : goal;
  const disabled = dragging || draft == null;
  const close = () => {
    Keyboard.dismiss();
    setVisible(false);
  };
  const commit = (next: number | null) => {
    onPick(next);
    close();
  };

  return (
    <Sheet
      visible={visible}
      onClose={close}
      onClosed={onClose}
      title="Daily step goal"
      surface={c.sheet}
      scrollEnabled={!dragging}
      footer={
        <GlassButton
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => { if (draft != null) commit(draft); }}
          style={[styles.done, exact && Platform.OS === "android" && { marginBottom: 24 }, { backgroundColor: c.accent, opacity: disabled ? 0.45 : 1 }]}
        >
          <Text style={[styles.doneText, { color: c.glass ? c.onAccentBlue : c.onAccent }]}>Done</Text>
        </GlassButton>
      }
    >
      <View style={styles.body}>
        {exact ? (
          <>
            <TextInput
              autoFocus
              selectTextOnFocus
              accessibilityLabel="Steps per day"
              keyboardType="number-pad"
              value={input}
              onChangeText={(text) => setInput(text.replace(/[^0-9]/g, "").slice(0, 5))}
              style={[styles.input, { backgroundColor: c.backgroundSelected, color: c.text }]}
            />
            <Text style={{ color: draft == null ? c.red : c.textSecondary }}>
              {formatSteps(STEPS_GOAL_MIN)} to {formatSteps(STEPS_GOAL_MAX)} steps
            </Text>
          </>
        ) : (
          <View style={styles.wheel}>
            <View pointerEvents="none" style={[styles.band, { backgroundColor: c.backgroundSelected }]} />
            <WheelPicker
              label="Steps per day"
              options={options}
              value={formatSteps(goal)}
              onChange={(label) => setGoal(Number(label.replace(/,/g, "")))}
              onDragChange={setDragging}
              wrap={false}
              width={132}
              band={null}
              surface={c.glass && c.mode === "dark" ? "#00000000" : c.sheet}
            />
            <View pointerEvents="none" style={styles.unit}>
              <Text style={[styles.unitText, { color: c.text }]}>steps</Text>
            </View>
          </View>
        )}
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={dragging}
            hitSlop={5}
            style={({ pressed }) => [
              styles.modeButton,
              { backgroundColor: c.backgroundSelected, borderColor: c.separator, opacity: pressed ? 0.65 : 1 },
            ]}
            onPress={() => {
              if (exact) {
                Keyboard.dismiss();
                if (draft != null) {
                  setCustom(draft);
                  setGoal(draft);
                }
              } else {
                setInput(String(goal));
              }
              setExact(!exact);
            }}
          >
            <Text style={[styles.action, { color: c.text }]}>{exact ? "Use wheel" : "Enter exact goal"}</Text>
          </Pressable>
          {value != null && (
            <Pressable accessibilityRole="button" style={styles.link} onPress={() => commit(null)}>
              <Text style={[styles.action, { color: c.textSecondary }]}>Turn off</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: "center", gap: 12, paddingVertical: 8 },
  input: { width: 196, height: 56, borderRadius: 28, textAlign: "center", fontSize: 24, fontWeight: "600" },
  wheel: { width: 232, alignItems: "center", justifyContent: "center" },
  band: { position: "absolute", width: "100%", height: 44, borderRadius: 22 },
  unit: { position: "absolute", right: 10, width: 62, alignItems: "center" },
  unitText: { fontSize: 17, fontWeight: "500" },
  modeButton: { minHeight: 34, paddingHorizontal: 16, justifyContent: "center", borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  actions: { alignItems: "center", flexDirection: "row", gap: 24, flexWrap: "wrap", justifyContent: "center" },
  link: { minHeight: 44, justifyContent: "center" },
  action: { fontSize: 14, fontWeight: "600" },
  done: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  doneText: { fontSize: 17, fontWeight: "600" },
});
