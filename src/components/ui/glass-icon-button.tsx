import React from "react";
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { GlassFace } from "@/components/ui/liquid-glass";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";
import { useAppTheme } from "@/theme/theme-context";

type Props = Omit<PressableProps, "style" | "children"> & {
  children: React.ReactNode;
  size?: number;
  tint?: string;
  tintStrong?: string;
  style?: StyleProp<ViewStyle>;
  /** Width follows children instead of a square. */
  hug?: boolean;
};

export function GlassIconButton({
  children, size = HEADER_BUTTON_SIZE, tint, tintStrong, style, disabled, hug, ...props
}: Props) {
  const { colors: c } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={10}
      disabled={disabled}
      {...props}
      style={({ pressed, hovered }) => [
        styles.circle,
        { height: size, borderRadius: size / 2, ...(hug ? null : { width: size }) },
        style,
        {
          backgroundColor: pressed || hovered ? tintStrong ?? c.backgroundSelected : tint ?? c.iconGlass,
          boxShadow: c.pillShadow,
          transform: [{ scale: pressed ? 0.92 : 1 }],
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <GlassFace kind="pill" radius={size / 2} />
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: "center", justifyContent: "center" },
});
