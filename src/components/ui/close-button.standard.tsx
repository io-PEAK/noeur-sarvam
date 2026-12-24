import React, { useState } from "react";
import {
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { X } from "lucide-react-native";
import { HEADER_ICON_SIZE } from "@/constants/theme";
import { useAppTheme } from "@/theme/theme-context";

interface CloseButtonProps {
  onPress: () => void;
  /** Spoken label, e.g. "Close Delete account?". */
  label: string;
  /** The circle at rest. Defaults to the theme's quiet element fill. */
  tint?: string;
  /** The circle under a pointer or a press. Defaults to the theme's selected fill. */
  tintStrong?: string;
  /** The glyph. Defaults to the theme's text. */
  ink?: string;
  /** Diameter. Defaults to 34 for dialogs; sheets and page headers pass the shared header size. */
  size?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Shared close X: quiet circle, darkens on hover and compresses on press. Dialogs and toasts keep
 *  the smaller mark; sheets and page headers pass the header-button size. */
export function CloseButton({
  onPress,
  label,
  tint,
  tintStrong,
  ink,
  size = 34,
  disabled = false,
  style,
}: CloseButtonProps) {
  const { colors: c } = useAppTheme();
  const [hovered, setHovered] = useState(false);
  // In light the element fill already reads against white cards. In dark the card and
  // the element fill are one step apart, so the circle needs its own quiet wash.
  const rest = tint ?? (c.mode === "dark" ? "rgba(255, 255, 255, 0.08)" : c.backgroundElement);
  const strong = tintStrong ?? (c.mode === "dark" ? "rgba(255, 255, 255, 0.18)" : c.backgroundSelected);
  const sheetSize = size >= 38;
  const glyph = sheetSize ? HEADER_ICON_SIZE : 17;
  const stroke = sheetSize ? 2.6 : 2.4;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={10}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.base,
        { width: size, height: size, borderRadius: size / 2 },
        style,
        {
          backgroundColor: pressed || hovered ? strong : rest,
          transform: [{ scale: pressed ? 0.92 : 1 }],
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <X size={glyph} color={ink ?? c.text} strokeWidth={stroke} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: "center", justifyContent: "center" },
});
