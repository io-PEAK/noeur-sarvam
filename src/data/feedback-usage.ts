export const FEEDBACK_PROMPT_USAGE_DAYS = 7;

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function isDayKey(value: unknown): value is string {
  return typeof value === "string" && DAY_KEY.test(value);
}

function getUsageDays(raw: string | null): string[] {
  const parsed: unknown = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every(isDayKey)) {
    throw new Error("Invalid stored feedback usage days");
  }
  return [...new Set(parsed)].sort().slice(-FEEDBACK_PROMPT_USAGE_DAYS);
}

export function recordFeedbackUsageDay(
  raw: string | null,
  day: string,
): { value: string; eligible: boolean } {
  if (!DAY_KEY.test(day)) throw new Error("Invalid feedback usage day");
  const days = [...new Set([...getUsageDays(raw), day])]
    .sort()
    .slice(-FEEDBACK_PROMPT_USAGE_DAYS);
  return {
    value: JSON.stringify(days),
    eligible: days.length >= FEEDBACK_PROMPT_USAGE_DAYS,
  };
}

export function feedbackUsageIsEligible(raw: string | null): boolean {
  return getUsageDays(raw).length >= FEEDBACK_PROMPT_USAGE_DAYS;
}
