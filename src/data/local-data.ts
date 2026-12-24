import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Device-local storage for plan, ticks, sleep, chat and onboarding.
 * Keys are centralized so account deletion clears all local data; otherwise the next sign-in
 * inherits the previous account's plan.
 */
export const LOCAL_KEYS = {
  plan: "noeur.plan.v1",
  ticks: "noeur.plan.ticks.v1",
  /** Which account the local plan belongs to, so another account never inherits it. */
  planOwner: "noeur.plan.owner.v1",
  sleep: "noeur.sleep.v1",
  /** On-device step-sensor snapshots: last raw count and per-day totals. */
  steps: "noeur.steps.v1",
  /** Meals the person saved to repeat in one tap. Wiped with the rest of the account's device data. */
  favouriteMeals: "noeur.favourite.meals.v1",
  chat: "noeur.chat.v1",
  /** When the assistant's daily allowance resets; a per-account suffix is appended. */
  quota: "noeur.assistant.quota.v1",
  onboardingDraft: "noeur.onboarding.draft.v1",
  /** The one-time "swipe the card" hint. It belongs to a person, not to a device. */
  nudge: "noeur.plan.nudge.v1",
  /** Set once the home prompt is opened, so it does not return on the next launch. */
  feedbackPrompt: "noeur.feedback.prompt.v1",
  /** Distinct local dates when the app was actively used. */
  feedbackUsage: "noeur.feedback.usage.v1",
  /** The person's own help-article votes; the pills stay lit across visits. */
  helpVotes: "noeur.help.votes.v1",
} as const;

/**
 * Clear all device-local data for the current account.
 * Best effort; a failed wipe must never block account deletion.
 */
export async function clearLocalUserData(): Promise<void> {
  try {
    // Chat and quota keys carry an account suffix; remove them by prefix.
    const all = await AsyncStorage.getAllKeys();
    const perUser = all.filter(
      (k) => k.startsWith(LOCAL_KEYS.chat) || k.startsWith(LOCAL_KEYS.quota),
    );
    await AsyncStorage.multiRemove([...Object.values(LOCAL_KEYS), ...perUser]);
  } catch {
    // The cloud wipe and the account deletion are what matter; this is the remainder.
  }
}
