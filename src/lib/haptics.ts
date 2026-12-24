import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

/**
 * Fire-and-forget haptics. Silent on web and where the engine is missing (simulators, some
 * Android devices); feedback is never worth a crash.
 *
 * Everyday taps respect the Settings switch (`setHapticsEnabled`); app updates and account-level
 * events use `systemHaptics`, which stays on either way.
 */
let enabled = true;

/** The Settings switch. One module-level flag, so the 200-odd call sites need no wiring. */
export function setHapticsEnabled(on: boolean) {
  enabled = on;
}

function run(fn: () => Promise<void>, force = false) {
  if (Platform.OS === "web") return;
  if (!enabled && !force) return;
  try {
    fn().catch(() => {});
  } catch {
    // Haptics unavailable — stay silent.
  }
}

export const haptics = {
  select: () => run(() => Haptics.selectionAsync()),
  light: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  medium: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  success: () =>
    run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
};

/**
 * Feedback that belongs to the app rather than a tap: updates downloading or ready, and
 * account-level changes (password, email, sign-in methods, deletion). It ignores the haptics
 * switch; those moments are rare and worth feeling.
 */
export const systemHaptics = {
  select: () => run(() => Haptics.selectionAsync(), true),
  light: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), true),
  medium: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium), true),
  success: () =>
    run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), true),
};
