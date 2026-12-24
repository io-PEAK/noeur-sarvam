import React, { useId, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Svg, { Circle, Defs, G, LinearGradient, Line, Path, Stop } from "react-native-svg";
import { ChartTip, useDismissOnScroll } from "@/components/ui/chart-tip";
import { pressPoint } from "@/components/ui/press-point";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";

interface SparklineProps {
  /** Oldest first. Any length: 0 draws a placeholder baseline, 1 a single dot, 2+ a line. */
  values: number[];
  color: string;
  track: string;
  height?: number;
  /** Shown under the line when there are fewer than two points. */
  emptyHint?: string;
  hintColor?: string;
  /** Tap details, one per value. Enables the tap-to-inspect overlay — including the
      single-reading climb, where any tap opens that one weigh-in's details. */
  tips?: React.ReactNode[];
}

/** Tiny trend line with a soft fill. A lone or constant reading climbs from 0 kg so the line
 *  never floats mid-box. Drawn unclipped: a clip that grew upward stayed shut on Android and hid
 *  the chart. */
export function Sparkline({ values, color, track, height = 44, emptyHint, hintColor, tips }: SparklineProps) {
  const { colors: c } = useAppTheme();
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  // Instance-scoped id: two sparklines can mount at once, and url(#…) resolves document-wide.
  const gradId = `sparkFill-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const pad = 5;
  const n = values.length;
  // A flat series would draw a dead line mid-box; it climbs from the baseline like a lone reading.
  const flat = n >= 1 && Math.min(...values) === Math.max(...values);
  // Only a trail with a real range is fitted to the box; everything else climbs from the baseline.
  const fitted = n >= 2 && !flat;
  const solid = n >= 1;
  const series = fitted ? values : n >= 1 ? [0, values[n - 1]] : [0, 0];
  const m = series.length;
  const min = Math.min(...series);
  // A lone or constant reading rides a fixed 0–100 kg axis (widened above 100), so the peak
  // tracks the value; a plain 0→value scale would redraw the same diagonal at every weight.
  const max = fitted ? Math.max(...series) : n >= 1 ? Math.max(100, values[n - 1]) : 0;
  const span = max - min || 1;
  const x = (i: number) => pad + (i * (w - pad * 2)) / Math.max(m - 1, 1);
  const y = (v: number) => (max === min ? height / 2 : height - pad - ((v - min) / span) * (height - pad * 2));

  const interactive = w > 0 && !!tips && (fitted ? tips.length === m : tips[n - 1] != null);
  const selIdx = sel !== null && sel < m ? sel : null;
  useDismissOnScroll(selIdx !== null, () => setSel(null));
  const step = (w - pad * 2) / Math.max(m - 1, 1);
  // Map draw index to entry index: the baseline climb shifts everything by one, so the tip
  // reads the tapped weigh-in, not the synthetic baseline.
  const tipIdx = fitted ? selIdx : selIdx !== null ? n - 1 : null;

  let line = "";
  series.forEach((v, i) => {
    const px = x(i);
    const py = y(v);
    if (i === 0) line = `M ${px} ${py}`;
    else {
      const cx = (x(i - 1) + px) / 2;
      line += ` C ${cx} ${y(series[i - 1])}, ${cx} ${py}, ${px} ${py}`;
    }
  });
  const area = `${line} L ${x(m - 1)} ${height} L ${x(0)} ${height} Z`;
  const stroke = color;

  return (
    <View onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))} style={{ height: height + (n < 2 && emptyHint ? 18 : 0) }}>
      {w > 0 && (
        <View>
          <Svg width={w} height={height}>
            <Defs>
              <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={stroke} stopOpacity={0.28} />
                <Stop offset="1" stopColor={stroke} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <G>
              {solid && <Path d={area} fill={`url(#${gradId})`} />}
              {/* Two low-opacity strokes pushed under the line fake a soft blur. */}
              <Path d={line} transform="translate(0,4)" stroke={stroke} strokeOpacity={0.06} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <Path d={line} transform="translate(0,3)" stroke={stroke} strokeOpacity={0.12} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <Path d={line} stroke={stroke} strokeOpacity={solid ? 1 : 0.3} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              {n >= 1 && <Circle cx={x(m - 1)} cy={y(series[m - 1])} r={4.5} fill={color} />}
              {selIdx !== null && (
                <G>
                  <Line x1={x(selIdx)} y1={pad} x2={x(selIdx)} y2={height - pad} stroke={stroke} strokeOpacity={0.28} strokeWidth={1} strokeDasharray="3 4" />
                  <Circle cx={x(selIdx)} cy={y(series[selIdx])} r={4.5} fill={c.surface} stroke={stroke} strokeWidth={2.5} />
                </G>
              )}
            </G>
          </Svg>
          {interactive &&
            (fitted ? (
              <Pressable
                style={StyleSheet.absoluteFill}
                accessibilityRole="button"
                accessibilityLabel="Show trend details"
                onPress={(e) => {
                  const p = pressPoint(e);
                  if (!p) return;
                  const i = Math.min(Math.max(Math.round((p.x - pad) / (step || 1)), 0), m - 1);
                  haptics.select();
                  setSel((s) => (s === i ? null : i));
                }}
              />
            ) : (
              // One real reading: only its dot opens the tip, so the pointer sits exactly where
              // the finger landed instead of sliding over to the dot.
              <Pressable
                style={[styles.dotTap, { left: x(m - 1) - 24, top: y(series[m - 1]) - 24 }]}
                accessibilityRole="button"
                accessibilityLabel="Show reading details"
                onPress={() => {
                  haptics.select();
                  setSel((s) => (s === m - 1 ? null : m - 1));
                }}
              />
            ))}
          {selIdx !== null && tipIdx !== null && tips?.[tipIdx] != null && (
            // Slack 16 covers the card's 18px padding so an edge dot can still centre its tip.
            <ChartTip x={x(selIdx)} y={y(series[selIdx]) - 2} containerWidth={w} headroom={48} tint={stroke} slack={16}>
              {tips[tipIdx]}
            </ChartTip>
          )}
          {n < 2 && !!emptyHint && <Text style={[styles.hint, { color: hintColor ?? color }]}>{emptyHint}</Text>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 11.5, fontWeight: "600", marginTop: 4 },
  // 48pt touch target centred on the lone-reading dot.
  dotTap: { position: "absolute", width: 48, height: 48, borderRadius: 24 },
});
