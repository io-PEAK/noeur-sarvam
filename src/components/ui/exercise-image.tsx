import { FrostedIconTile } from "./frosted-icon-tile";
import React, { createElement } from "react";
import { View } from "react-native";
import { Dumbbell } from "lucide-react-native";
import { exerciseIcon } from "@/data/exercise-icon-assets";
import { useAppTheme } from "@/theme/theme-context";

export function ExerciseImage({ name, size, tileColor }: { name: string; size: 36 | 44; tileColor?: string }) {
  const { colors, isLight } = useAppTheme();
  const icon = exerciseIcon(name);
  const art = Math.round(size * 0.84);
  const illustration = icon ? createElement(icon, { width: art, height: art }) : (
    <Dumbbell size={Math.round(size * 0.55)} color="#192537" />
  );
  const radius = size === 36 ? 11 : 12;
  if (colors.glass) {
    return <FrostedIconTile size={size} radius={radius}>{illustration}</FrostedIconTile>;
  }
  return (
    <View
      accessible={false}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: tileColor ?? (isLight ? colors.backgroundSelected : "#EFF2F6"),
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      {illustration}
    </View>
  );
}
