import React from "react";
import { Pressable, StyleSheet } from "react-native";
import { ChevronLeft } from "lucide-react-native";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";
import { haptics } from "@/lib/haptics";
import { useAppTheme } from "@/theme/theme-context";

interface BackButtonProps {
  onPress: () => void;
  /** Overrides the default "Back" accessibility label. */
  label?: string;
  disabled?: boolean;
  /** Circle at rest. Defaults to the quiet element fill, which matches the day-page back button. */
  tint?: string;
  /** Circle while pressed. */
  tintStrong?: string;
  /** Chevron color. Defaults to the theme text. */
  ink?: string;
  /** Diameter. Defaults to the shared header-button size. */
  size?: number;
}

/** The shared back button: tinted circle, chevron and press squash, used by every page and header. */
export function BackButton({
  onPress,
  label = "Back",
  disabled = false,
  tint,
  tintStrong,
  ink,
  size = HEADER_BUTTON_SIZE,
}: BackButtonProps) {
  const { colors: c } = useAppTheme();
  const rest = tint ?? c.backgroundElement;
  const strong = tintStrong ?? c.backgroundSelected;
  return (
    <Pressable
      onPress={() => {
        haptics.light();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={10}
      style={({ pressed }) => [
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: pressed ? strong : rest,
          transform: [{ scale: pressed ? 0.92 : 1 }],
        },
      ]}
    >
      <ChevronLeft size={size / 2} color={ink ?? c.text} strokeWidth={2.6} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: "center",
    justifyContent: "center",
  },
});
