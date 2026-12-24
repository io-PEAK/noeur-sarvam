import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { PickSurface } from "@/components/ui/pick-surface";
import type { ThemeColors } from "@/constants/theme";

import { TYPE } from "@/constants/typography";
/**
 * Row of pills where one is picked, for short choice lists like the portion sheet's measures and
 * the food filter. Selection visuals come from PickSurface.
 */
export function SelectChips<T extends string | number>({
  values,
  selected,
  onPick,
  text,
  a11y,
  c,
  style,
}: {
  values: readonly T[];
  selected: T;
  onPick: (v: T) => void;
  text: (v: T) => string;
  a11y: (v: T) => string;
  c: ThemeColors;
  style?: object;
}) {
  return (
    <View style={[styles.chips, style]}>
      {values.map((v) => {
        const on = selected === v;
        return (
          <PickSurface
            key={String(v)}
            selected={on}
            onPress={() => onPick(v)}
            accessibilityLabel={a11y(v)}
            idleColor={c.backgroundElement}
            style={styles.chip}
          >
            <Text style={[styles.chipText, { color: on ? c.onAccent : c.textSecondary }]}>
              {text(v)}
            </Text>
          </PickSurface>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1 },
  chipText: { ...TYPE.label },
});
