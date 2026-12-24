import { NumberStepper as StandardNumberStepper } from "./number-stepper.standard";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Text, TextInput } from "@/components/ui/app-text";
import { Minus, Plus } from "lucide-react-native";
import type { ThemeColors } from "@/constants/theme";
import { useAppTheme } from "@/theme/theme-context";

/** Plain decimals everywhere: 0.5 → "0.5", 1.5 → "1.5", never a mixed "½" / "2.5" pair. */
function format(n: number): string {
  return String(n);
}

/**
 * A number that can be stepped or typed. Free input covers amounts past the old three-chip rows;
 * the buttons handle the common steps.
 */
function GlassNumberStepper({
  label,
  value,
  onChange,
  step = 0.5,
  min = 0,
  max = 99,
  c: themeColors,
  style,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  /** How much one press moves the number. */
  step?: number;
  min?: number;
  max?: number;
  c: ThemeColors;
  /** Spacing overrides when the stepper sits inside another card. */
  style?: StyleProp<ViewStyle>;
}) {
  const { colors: c } = useAppTheme();
  const [text, setText] = useState(format(value));
  const [focused, setFocused] = useState(false);

  const clamp = (n: number) => Math.min(Math.max(n, min), max);

  const commit = (raw: string) => {
    const n = parseFloat(raw.replace(",", "."));
    if (!Number.isFinite(n)) {
      setText(format(value));
      return;
    }
    const next = clamp(n);
    setText(format(next));
    onChange(next);
  };

  const bump = (delta: number) => {
    const next = clamp(Math.round((value + delta) * 100) / 100);
    setText(format(next));
    onChange(next);
  };

  return (
    <View style={[styles.block, style]}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
      <View style={styles.row}>
        <GlassButton tone="clear"
          onPress={() => bump(-step)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`One ${step < 1 ? "half step" : "step"} less`}
          style={({ pressed }) => [
            styles.step,
            { backgroundColor: c.backgroundElement, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Minus size={16} color={c.text} strokeWidth={2.6} />
        </GlassButton>

        <TextInput
          value={text}
          onChangeText={(t) => {
            setText(t);
            const n = parseFloat(t.replace(",", "."));
            if (Number.isFinite(n)) onChange(clamp(n));
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            commit(text);
          }}
          keyboardType="decimal-pad"
          selectTextOnFocus
          accessibilityLabel={label}
          style={[
            styles.value,
            {
              color: c.text,
              backgroundColor: c.surface,
              borderColor: focused ? c.accent : c.separator,
            },
          ]}
        />

        <GlassButton tone="clear"
          onPress={() => bump(step)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`One ${step < 1 ? "half step" : "step"} more`}
          style={({ pressed }) => [
            styles.step,
            { backgroundColor: c.backgroundElement, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Plus size={16} color={c.text} strokeWidth={2.6} />
        </GlassButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: 20 },
  label: { fontSize: 13.5, fontWeight: "700", letterSpacing: -0.1, marginBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  step: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  value: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    textAlign: "center",
    fontSize: 18,
    fontWeight: "700",
    paddingVertical: 0,
  },
});

export function NumberStepper(props: React.ComponentProps<typeof GlassNumberStepper>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassNumberStepper {...props} /> : <StandardNumberStepper {...props} />;
}
