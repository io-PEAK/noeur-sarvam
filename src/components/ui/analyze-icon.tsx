import React from "react";
import { StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useAppTheme } from "@/theme/theme-context";

export function AnalyzeIcon({ children }: { children: React.ReactNode }) {
  const { isLight, colors } = useAppTheme();
  if (!colors.glass) return <>{children}</>;
  return (
    <LinearGradient
      colors={isLight ? ["#FFFFFFDD", "#E1E8F47A", "#BBC7DB52"] : ["#FFFFFF29", "#FFFFFF13", "#FFFFFF0B"]}
      style={{
        width: 32, height: 32, flexShrink: 0, borderRadius: 16, alignItems: "center", justifyContent: "center",
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: isLight ? "#384A6417" : "#FFFFFF12",
        borderTopColor: isLight ? "#FFFFFFF2" : "#FFFFFF38",
      }}
    >
      {children}
    </LinearGradient>
  );
}

