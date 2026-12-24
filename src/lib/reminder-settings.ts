import type { ReminderSettings } from "@/data/profile";

/** The four meal reminders, in the order they fire through the day. */
export type ReminderSlot = "morning" | "afternoon" | "snack" | "evening";

const SLOTS: ReminderSlot[] = ["morning", "afternoon", "snack", "evening"];

/** The master switch only summarises the four meals, never a fifth state: saved "off" clears all,
 *  and "on" with nothing ticked is off. */
export function normalizeReminders(saved: ReminderSettings): ReminderSettings {
  if (!saved.enabled) {
    return { ...saved, enabled: false, morning: false, afternoon: false, snack: false, evening: false };
  }
  return { ...saved, enabled: SLOTS.some((slot) => saved[slot]) };
}

/** Tick or untick one meal; the master follows whether anything is left on. */
export function toggleReminder(current: ReminderSettings, slot: ReminderSlot): ReminderSettings {
  const next = { ...current, [slot]: !current[slot] };
  return { ...next, enabled: SLOTS.some((key) => next[key]) };
}

/** All four on or all four off, with the master saying the same. */
export function setEveryReminder(current: ReminderSettings, on: boolean): ReminderSettings {
  return {
    ...current,
    enabled: on,
    morning: on,
    afternoon: on,
    snack: on,
    evening: on,
  };
}
