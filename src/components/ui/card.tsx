import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { GlassFace } from "@/components/ui/liquid-glass";
import { useAppTheme } from "@/theme/theme-context";
import { Radius } from "@/constants/theme";

export { GlassFace };

type CardVariant = "plain" | "tint" | "ink";

interface CardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Light Glass cards share the Settings surface. */
  variant?: CardVariant;
  /** Standard cards can use a category tint. */
  tint?: string;
  /** Corner radius; grouped containers use 30. */
  radius?: number;
  padded?: boolean;
}

/** Dimensional tinted surface: top sheen, inner highlight, hairline edge. */
export function Card({ children, style, variant = "plain", radius, tint, padded = true }: CardProps) {
  const { colors: c } = useAppTheme();
  const grouped = c.glass && c.mode === "light" && variant !== "ink";
  const ink = variant === "ink";
  const corners = radius ?? (c.glass ? Radius.group : 26);
  const tinted = !c.glass && variant === "tint";
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: grouped ? c.surface : ink ? c.inkCard : tinted ? tint ?? c.tintNeutral : c.glass ? c.surfaceElevated : c.surface,
          borderRadius: corners,
          borderWidth: ink || tinted ? 0 : StyleSheet.hairlineWidth,
          borderColor: grouped ? "transparent" : c.hairline,
          boxShadow: c.glass ? undefined : c.cardShadow,
        },
        padded && { padding: c.glass ? 20 : 18 },
        style,
      ]}
    >
      {!ink && <GlassFace radius={corners} />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.group },
});
