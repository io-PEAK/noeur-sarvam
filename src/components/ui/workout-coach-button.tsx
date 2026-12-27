import React, { useState } from "react";
import { StyleSheet } from "react-native";
import { Play } from "lucide-react-native";
import { GlassButton } from "@/components/ui/glass-button";
import { usePortal } from "@/components/ui/overlay-host";
import { useOverlayLifecycle } from "@/components/ui/use-overlay-lifecycle";
import { WorkoutCoachPage } from "@/components/workout-coach-page";
import { haptics } from "@/lib/haptics";
import type { CoachItem } from "@/lib/workout-coach";
import { useAppTheme } from "@/theme/theme-context";

/** The workout card's play button: opens the full-screen coach for the day's exercises. */
export function WorkoutCoachButton(props: {
  title: string;
  items: readonly CoachItem[];
  onToggle?: (id: string) => void;
}) {
  const { colors: c } = useAppTheme();
  const [open, setOpen] = useState(false);
  const { mounted, closing, opened, exited } = useOverlayLifecycle(open);
  usePortal(
    mounted ? (
      <WorkoutCoachPage
        title={props.title}
        items={props.items}
        onToggle={props.onToggle}
        closing={closing}
        onOpened={opened}
        onExited={exited}
        onClose={() => setOpen(false)}
      />
    ) : null,
  );
  return (
    <GlassButton
      tone="clear"
      onPress={() => {
        haptics.light();
        setOpen(true);
      }}
      accessibilityRole="button"
      accessibilityLabel={`Open workout coach for ${props.title}`}
      hitSlop={10}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement },
      ]}
    >
      <Play size={15} color={c.textSecondary} />
    </GlassButton>
  );
}

const styles = StyleSheet.create({
  btn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", marginRight: 8 },
});
