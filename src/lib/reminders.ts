import { Platform } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import type { SchedulableTriggerInputTypes } from "expo-notifications";
import {
  DEFAULT_REMINDERS,
  type ReminderSettings,
} from "@/data/profile";

const CHANNEL_ID = "meal-reminders-v2";

const REMINDER_COPY = {
  morning: {
    title: "Make room for breakfast",
    body: "Log your morning meal while it is fresh.",
  },
  afternoon: {
    title: "Time for lunch",
    body: "Take a moment to log your meal.",
  },
  snack: {
    title: "A moment for your snack",
    body: "Log your planned snack while it is fresh.",
  },
  evening: {
    title: "Dinner check in",
    body: "Log dinner and see where you landed.",
  },
} as const;

const TIME_FALLBACKS = { morning: "09:00", afternoon: "13:00", snack: "16:00", evening: "19:00" };

function timeParts(value: string | undefined, fallback: string): { hour: number; minute: number } {
  const [hour, minute] = (value ?? fallback).split(":").map(Number);
  return {
    hour: Number.isFinite(hour) ? hour : Number(fallback.slice(0, 2)),
    minute: Number.isFinite(minute) ? minute : 0,
  };
}

type NotificationsModule = typeof import("expo-notifications");

let handlerConfigured = false;

function supportsNativeNotifications(): boolean {
  return (
    Constants.appOwnership !== "expo" &&
    (Constants.executionEnvironment === ExecutionEnvironment.Bare ||
      Constants.executionEnvironment === ExecutionEnvironment.Standalone)
  );
}

async function loadNotifications(): Promise<NotificationsModule | null> {
  if (!supportsNativeNotifications()) return null;
  try {
    // Probe first: importing expo-notifications on a build without the native module throws from
    // its own eager require, which surfaces as an uncaught error even inside this try.
    const { requireOptionalNativeModule } = await import("expo-modules-core");
    if (!requireOptionalNativeModule("ExpoPushTokenManager")) return null;
    return await import("expo-notifications");
  } catch (error) {
    if (__DEV__) {
      console.warn(
        "[reminders] Notifications are unavailable in this runtime. Use a development build to enable them.",
        error,
      );
    }
    return null;
  }
}

/** Shared schedule lock. Layout config reruns on every fresh Firestore snapshot, and settings can
 *  be saved while the app runs, so without a lock two cancel-then-schedule runs interleave and
 *  stack duplicate reminders. One queue, and identical settings skip the work. */
let appliedSignal: string | null = null;
let runs: Promise<void> = Promise.resolve();

export function configureReminders(settings?: ReminderSettings): Promise<void> {
  const next = settings ?? DEFAULT_REMINDERS;
  const signal = JSON.stringify(next);
  if (signal === appliedSignal) return runs;
  runs = runs.then(() => {
    if (signal === appliedSignal) return;
    appliedSignal = signal;
    return apply(next);
  });
  return runs;
}

/**
 * Remove every pending and delivered reminder from this device.
 *
 * A daily reminder is an OS-level trigger, not a server push, so it keeps firing after the app
 * loses its account. Sign-out and account deletion must call this. The applied signal is cleared
 * too, so the next sign-in schedules that account's reminders instead of skipping them.
 */
export function cancelReminders(): Promise<void> {
  appliedSignal = null;
  runs = runs.then(async () => {
    if (Platform.OS === "web") return;
    const Notifications = await loadNotifications();
    if (!Notifications) return;
    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
      await Notifications.dismissAllNotificationsAsync();
    } catch (error) {
      if (__DEV__) console.warn("[reminders] Could not cancel reminders.", error);
    }
  });
  return runs;
}

async function apply(next: ReminderSettings): Promise<void> {
  if (Platform.OS === "web") return;

  const Notifications = await loadNotifications();
  if (!Notifications) return;

  try {
    if (!handlerConfigured) {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      handlerConfigured = true;
    }

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: "Meal reminders",
        description: "A single reminder ping at the meals you picked.",
        importance: 5,
        // No sound named here on purpose: a channel with no sound of its own takes the
        // phone's own default notification sound. Naming "default" resolves to the same
        // sound, but expo-notifications then hunts for a file called "default" in the
        // app's resources and logs an error when it finds none.
        vibrationPattern: [0, 180],
        lightColor: "#111111",
      });
    }

    await Notifications.cancelAllScheduledNotificationsAsync();
    if (!next.enabled) return;

    const permission = await Notifications.getPermissionsAsync();
    let granted = permission.granted;
    if (!granted && permission.canAskAgain) {
      granted = (await Notifications.requestPermissionsAsync()).granted;
    }
    if (!granted) return;

    for (const slot of ["morning", "afternoon", "snack", "evening"] as const) {
      if (!next[slot]) continue;
      const copy = REMINDER_COPY[slot];
      const { hour, minute } = timeParts(next[`${slot}Time`], TIME_FALLBACKS[slot]);
      await Notifications.scheduleNotificationAsync({
        // A stable identifier per slot: any later run with the same slot replaces the
        // pending notification instead of adding a second one beside it.
        identifier: `noeur/meal/${slot}`,
        content: {
          title: copy.title,
          body: copy.body,
          // iOS plays the sound from the content; on Android the channel owns it, and naming
          // a sound here only earns a "not found" warning.
          sound: Platform.OS === "ios" ? "default" : undefined,
          data: { type: "meal-reminder", slot },
          ...(Platform.OS === "android" ? { channelId: CHANNEL_ID } : {}),
        },
        trigger: {
          type: "daily" as SchedulableTriggerInputTypes.DAILY,
          hour,
          minute,
        },
      });
    }
  } catch (error) {
    if (__DEV__) console.warn("[reminders] Could not configure reminders.", error);
  }
}
