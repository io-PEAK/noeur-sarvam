import type { UserProfile } from "@/data/profile";
import type { PlanIntent } from "@/data/plan-intent";

/** What the Setting up screen knows about meal reminders, as a small plain object the
 *  screen reads straight out of onboarding. `times` are the stored "HH:mm" values; they
 *  are formatted for the user's locale when the lines are built. */
export interface SetupReminders {
  enabled: boolean;
  count: number;
  times: string[];
}

/** Everything the Setting up screen needs to speak the truth about the run it follows.
 *  Carried out of onboarding in memory, because the plan intent leaves memory the moment
 *  Home consumes it. `plan` is what the plan step promised: paste or build still hands off
 *  to the Plans page, "later" leaves room, and "ready" says the plan is already in. */
export interface SetupSummary {
  goal: UserProfile["goal"];
  targetCalories: number;
  waterGoalMl: number;
  plan: PlanIntent | "later" | "ready";
  reminders: SetupReminders;
}

/** "2500" becomes "2.5 litres", "2000" becomes "2 litres", "1000" becomes "1 litre". */
export function litresLabel(ml: number, locale?: string): string {
  const litres = Math.round((ml / 1000) * 100) / 100;
  const label = litres.toLocaleString(locale, { maximumFractionDigits: 2 });
  return `${label} ${litres === 1 ? "litre" : "litres"}`;
}

/** Stored "09:00" times, formatted for the user's locale: twelve hour, lower case am/pm. */
export function timeLabels(times: readonly string[], locale?: string): string[] {
  const fmt = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hour12: true });
  return times.map((raw) => {
    const [hour, minute] = raw.split(":").map(Number);
    const d = new Date(2020, 0, 1, Number.isFinite(hour) ? hour : 9, Number.isFinite(minute) ? minute : 0);
    return fmt.format(d).toLowerCase();
  });
}

/** A list of times spoken the way the line reads it: "8:00 am and 1:30 pm". Three or
 *  more take commas, and the last pair takes "and". Commission and omission both stay
 *  honest: no time shows up here unless it is a reminder that will fire. */
function timesPhrase(times: readonly string[]): string {
  if (times.length === 0) return "";
  if (times.length === 1) return times[0];
  return `${times.slice(0, -1).join(", ")} and ${times[times.length - 1]}`;
}

/**
 * The Setting up screen's status lines, one per promise the app can keep on the spot. Pure so
 * tests pin exact wording. Never mentions anything the app does not do; the reminders line
 * appears only when reminders are on with times that will fire.
 */
export function setupLines(
  profile: Pick<UserProfile, "goal" | "targetCalories" | "waterGoalMl">,
  plan: { plan: PlanIntent | "later" | "ready" },
  reminders?: SetupReminders,
  locale?: string,
): string[] {
  const goalLine =
    profile.goal === "muscle"
      ? "Tuning things for building muscle"
      : profile.goal === "recomp"
        ? "Tuning things for staying lean and getting stronger"
        : "Tuning things for fat loss";
  const lines = [
    `Working out your ${profile.targetCalories.toLocaleString()} calorie target`,
    goalLine,
    `Setting your water goal to ${litresLabel(profile.waterGoalMl ?? 2000)}`,
  ];
  // The plan is mentioned only when the person brought one. Reading the plan someone pasted
  // is the app's work, and worth saying. A week they will build themselves is theirs, so
  // nothing about a plan is said at all.
  if (plan.plan === "paste") lines.push("Getting ready to read your meal plan");
  else if (plan.plan === "ready") lines.push("Your meal plan is in");
  if (reminders?.enabled && reminders.times.length > 0) {
    lines.push(`Setting up your reminders for ${timesPhrase(timeLabels(reminders.times, locale))}`);
  }
  lines.push("Getting your sleep and weight tiles ready", "All set");
  return lines;
}
