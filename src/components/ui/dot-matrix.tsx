import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";

export interface DotColumn {
  /** How many of `rows` dots are lit, bottom-up. 0 = nothing logged. */
  level: number;
  color: string;
}

interface DotMatrixProps {
  columns: DotColumn[];
  /** One short label per column (e.g. day letters), drawn under the dots. */
  labels?: string[];
  /** Colours for the label row. */
  labelColor?: string;
  activeLabelColor?: string;
  /** Index of the column to emphasise (today). */
  activeIndex?: number;
  rows?: number;
  dot?: number;
  gap?: number;
  ghost: string;
}

/** Tiny dot-grid chart: one column per day, lit from the bottom. */
export function DotMatrix({ columns, labels, labelColor, activeLabelColor, activeIndex, rows = 5, dot = 7, gap = 6, ghost }: DotMatrixProps) {
  return (
    <View style={[styles.row, { gap }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {columns.map((col, ci) => (
        <View key={ci} style={{ gap, alignItems: "center" }}>
          {Array.from({ length: rows }, (_, ri) => {
            // ri = 0 is the top dot; light the bottom `level` dots.
            const lit = rows - ri <= col.level;
            return (
              <View
                key={ri}
                style={{
                  width: dot,
                  height: dot,
                  borderRadius: dot / 2,
                  backgroundColor: lit ? col.color : ghost,
                }}
              />
            );
          })}
          {labels?.[ci] ? (
            <Text
              style={{
                fontSize: 10,
                lineHeight: 12,
                fontWeight: ci === activeIndex ? "600" : "500",
                color: ci === activeIndex ? activeLabelColor : labelColor,
                marginTop: 2,
              }}
            >
              {labels[ci]}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-end" },
});
