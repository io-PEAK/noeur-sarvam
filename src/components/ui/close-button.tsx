import { CloseButton as StandardCloseButton } from "./close-button.standard";
import { GlassIconButton } from "@/components/ui/glass-icon-button";
import React from "react";
import type { StyleProp, ViewStyle } from "react-native";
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
function GlassCloseButton({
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
  const sheetSize = size >= 38;
  const glyph = sheetSize ? HEADER_ICON_SIZE : 17;
  const stroke = sheetSize ? 2.6 : 2.4;

  return (
    <GlassIconButton
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      tint={tint}
      tintStrong={tintStrong}
      size={size}
      style={style}
    >
      <X size={glyph} color={ink ?? c.text} strokeWidth={stroke} />
    </GlassIconButton>
  );
}

export function CloseButton(props: React.ComponentProps<typeof GlassCloseButton>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassCloseButton {...props} /> : <StandardCloseButton {...props} />;
}
