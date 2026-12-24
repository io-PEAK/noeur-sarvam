import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { useAppTheme } from "@/theme/theme-context";

/**
 * Small pill under a sheet's title: the goal an entry is logged against, or the last entry.
 * Uses `trackStrong` so its fill follows the theme. No hairline, so it never reads as a body tile.
 */
export function SheetBadge({ children }: { children: React.ReactNode }) {
  const { colors: c } = useAppTheme();
  return (
    <View style={[styles.pill, { backgroundColor: c.trackStrong }]}>
      <Text numberOfLines={1} style={[styles.text, { color: c.text }]}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    height: 26,
    borderRadius: 13,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  text: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2, fontVariant: ["tabular-nums"] },
});
