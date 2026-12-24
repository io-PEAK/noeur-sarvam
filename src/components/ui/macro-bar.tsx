import { MacroBar as StandardMacroBar } from "./macro-bar.standard";
import React from "react";
import { MetricSheen } from "./liquid-glass";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { useAppTheme } from "@/theme/theme-context";

interface MacroBarProps {
  protein?: number;
  carbs?: number;
  fat?: number;
  /** Dot + name + grams under the bar, so the colours mean something. */
  legend?: boolean;
  /** Centre the legend under the bar instead of letting it hug the left. */
  center?: boolean;
}

/**
 * Protein / carbs / fat split as a proportional bar, with the legend under it. The bar does the
 * comparing, so the labels only name the parts.
 */
function GlassMacroBar({ protein, carbs, fat, legend, center }: MacroBarProps) {
  const { colors: c } = useAppTheme();
  const p = protein ?? 0;
  const cb = carbs ?? 0;
  const f = fat ?? 0;
  const total = p + cb + f;
  if (total <= 0) return null;
  return (
    <View style={styles.wrap}>
      <View style={[styles.bar, { backgroundColor: c.track }]}>
        {p > 0 ? <View style={[styles.seg, { flex: p, backgroundColor: c.macroProtein }]} /> : null}
        {cb > 0 ? <View style={[styles.seg, { flex: cb, backgroundColor: c.macroCarbs }]} /> : null}
        {f > 0 ? <View style={[styles.seg, { flex: f, backgroundColor: c.macroFat }]} /> : null}
        {p + cb + f > 0 && <MetricSheen />}
      </View>
      {legend ? (
        <View style={[styles.legend, center ? styles.legendCenter : null]}>
          {p > 0 ? (
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: c.macroProtein }]}><MetricSheen /></View>
              <Text style={[styles.legendText, { color: c.textSecondary }]}>Protein {Math.round(p)}g</Text>
            </View>
          ) : null}
          {cb > 0 ? (
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: c.macroCarbs }]}><MetricSheen /></View>
              <Text style={[styles.legendText, { color: c.textSecondary }]}>Carbs {Math.round(cb)}g</Text>
            </View>
          ) : null}
          {f > 0 ? (
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: c.macroFat }]}><MetricSheen /></View>
              <Text style={[styles.legendText, { color: c.textSecondary }]}>Fat {Math.round(f)}g</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  bar: { height: 8, borderRadius: 4, overflow: "hidden", flexDirection: "row", gap: 2 },
  seg: { height: "100%" },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  legendCenter: { justifyContent: "center" },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { overflow: "hidden", width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 12, fontWeight: "400" },
});

export function MacroBar(props: React.ComponentProps<typeof GlassMacroBar>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassMacroBar {...props} /> : <StandardMacroBar {...props} />;
}
