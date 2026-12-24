import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

/** Rounded clipping surface; its hairline ring is drawn above the clip. */
export function RingedCard({
  radius,
  color,
  style,
  containerStyle,
  children,
}: {
  /** Corner radius shared by the surface and its ring. */
  radius: number;
  /** Hairline colour. */
  color: string;
  /** Surface fill and padding; the component owns the radius and clip. */
  style?: StyleProp<ViewStyle>;
  /** Outer margins. */
  containerStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return (
    <View style={containerStyle}>
      <View style={[style, { borderRadius: radius, overflow: "hidden" }]}>{children}</View>
      <View
        pointerEvents="none"
        style={[styles.ring, { borderRadius: radius, borderColor: color }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ring: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
