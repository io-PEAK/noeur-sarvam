import assert from "node:assert";
import {
  normalizeReminders,
  setEveryReminder,
  toggleReminder,
} from "../../src/lib/reminder-settings";
import type { ReminderSettings } from "../../src/data/profile";

const base: ReminderSettings = {
  enabled: true,
  morning: true,
  afternoon: true,
  snack: true,
  evening: true,
  morningTime: "09:00",
  afternoonTime: "13:00",
  snackTime: "16:00",
  eveningTime: "19:00",
};

const allOff: ReminderSettings = {
  ...base,
  enabled: false,
  morning: false,
  afternoon: false,
  snack: false,
  evening: false,
};

// A legacy "off" may still carry ticked meals underneath. Loading it clears them, so the
// master and the rows can never disagree.
assert.deepEqual(normalizeReminders({ ...base, enabled: false }), allOff);

// A legacy "on" with no meals ticked normalizes to off.
assert.deepEqual(normalizeReminders({ ...base, morning: false, afternoon: false, snack: false, evening: false }), allOff);

// Master off, tap Breakfast: only Breakfast comes on and the master follows.
const breakfastOnly = toggleReminder(allOff, "morning");
assert.deepEqual(breakfastOnly, { ...base, enabled: true, afternoon: false, snack: false, evening: false });

// Tapping another meal adds it.
const breakfastLunch = toggleReminder(breakfastOnly, "afternoon");
assert.equal(breakfastLunch.enabled, true);
assert.equal(breakfastLunch.morning, true);
assert.equal(breakfastLunch.afternoon, true);

// Turning off the last enabled meal turns the master off too.
assert.deepEqual(toggleReminder(breakfastOnly, "morning"), allOff);
assert.deepEqual(toggleReminder({ ...allOff, enabled: true, evening: true }, "evening"), allOff);

// Enabling the master turns every meal on; it does not restore a previous partial selection.
const allOn = setEveryReminder(breakfastOnly, true);
assert.deepEqual(allOn, base);
assert.deepEqual(setEveryReminder(allOff, true), base);

// Disabling the master turns every meal off.
assert.deepEqual(setEveryReminder(breakfastLunch, false), allOff);

// Times are never touched by a toggle.
assert.equal(breakfastOnly.morningTime, "09:00");
assert.equal(setEveryReminder(breakfastOnly, true).eveningTime, "19:00");

console.log("reminder settings ok");
