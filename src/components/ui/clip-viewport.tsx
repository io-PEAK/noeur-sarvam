import React from "react";
import { StyleSheet, View, useWindowDimensions, type ViewProps } from "react-native";

/** The top corners every scrolling page and menu is cut with, under its header. Matches the
 *  smallest first-card corner, so the curve lands on the cards. */
export const PAGE_RADIUS = 24;

/** Inset that keeps the clip on the cards, not the window: 20pt gutters on a phone, and the old
 *  560pt content column at 520 on a wide window. */
export function useClipInset() {
  const { width } = useWindowDimensions();
  return Math.max(20, (width - 520) / 2);
}

/**
 * Clips scrolling content under the header with the shared top curve. Pass the layout's flex style
 * (none is added), and `marginHorizontal={useClipInset()}` when cards are inset from the window.
 */
export function ClipViewport({ style, ...rest }: ViewProps) {
  return <View {...rest} style={[styles.clip, style]} />;
}

const styles = StyleSheet.create({
  clip: {
    overflow: "hidden",
    borderTopLeftRadius: PAGE_RADIUS,
    borderTopRightRadius: PAGE_RADIUS,
  },
});
