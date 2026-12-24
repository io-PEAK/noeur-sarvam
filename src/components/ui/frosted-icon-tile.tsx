import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useAppTheme } from "@/theme/theme-context";

interface Props {
  size: number;
  radius: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

export function FrostedIconTile({ size, radius, style, children }: Props) {
  const { isLight } = useAppTheme();
  return (
    <View
      accessible={false}
      style={[
        styles.tile,
        style,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: isLight ? "#D8E5F5A8" : "#B6C9E4B8",
          boxShadow: isLight ? "0 2px 4px #304A731C" : "0 2px 4px #00000030",
        },
      ]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={isLight
          ? ["#FFFFFFED", "#F7FBFFA8", "#B7CEE721", "#FFFFFF8C"]
          : ["#F6FAFFD6", "#DFECFF85", "#B4C9E638", "#ECF5FFA6"]}
        locations={[0, 0.27, 0.76, 1]}
        start={{ x: 0.3, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={[StyleSheet.absoluteFill, {
          borderRadius: radius,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: isLight ? "#FFFFFFE6" : "#F4F9FF88",
          borderTopColor: "#FFFFFFEE",
        }]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
