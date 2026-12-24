import { BackButton as StandardBackButton } from "./back-button.standard";
import { GlassIconButton } from "@/components/ui/glass-icon-button";
import React from "react";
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
function GlassBackButton({
  onPress,
  label = "Back",
  disabled = false,
  tint,
  tintStrong,
  ink,
  size = HEADER_BUTTON_SIZE,
}: BackButtonProps) {
  const { colors: c } = useAppTheme();
  return (
    <GlassIconButton
      onPress={() => {
        haptics.light();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      tint={tint}
      tintStrong={tintStrong}
      size={size}
    >
      <ChevronLeft size={size / 2} color={ink ?? c.text} strokeWidth={2.6} />
    </GlassIconButton>
  );
}

export function BackButton(props: React.ComponentProps<typeof GlassBackButton>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassBackButton {...props} /> : <StandardBackButton {...props} />;
}
