/**
 * Opens the feedback card and posts feedback or a support note to the account worker.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ACCOUNT_WORKER_BASE } from "@/auth/account-worker";
import { LOCAL_KEYS } from "@/data/local-data";
import {
  feedbackUsageIsEligible,
  recordFeedbackUsageDay,
} from "@/data/feedback-usage";

export const FEEDBACK_TOPICS = ["Logging", "AI", "Photos", "Plans", "Portions", "Design"] as const;
export const SUPPORT_TOPICS = ["Bug", "Missing food", "Account", "Billing"] as const;

const TIMEOUT_MS = 20_000;

const sheetListeners = new Set<(open: boolean) => void>();
const dismissListeners = new Set<() => void>();
const usageListeners = new Set<(eligible: boolean) => void>();

export function openFeedback(): void {
  void AsyncStorage.setItem(LOCAL_KEYS.feedbackPrompt, "1");
  for (const listener of dismissListeners) listener();
  for (const listener of sheetListeners) listener(true);
}

export function subscribeFeedback(listener: (open: boolean) => void): () => void {
  sheetListeners.add(listener);
  return () => {
    sheetListeners.delete(listener);
  };
}

export function subscribePromptDismiss(listener: () => void): () => void {
  dismissListeners.add(listener);
  return () => {
    dismissListeners.delete(listener);
  };
}

export function subscribeFeedbackUsage(listener: (eligible: boolean) => void): () => void {
  usageListeners.add(listener);
  return () => {
    usageListeners.delete(listener);
  };
}

function localDayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export async function feedbackPromptEligible(): Promise<boolean> {
  if ((await AsyncStorage.getItem(LOCAL_KEYS.feedbackPrompt)) === "1") return false;
  const raw = await AsyncStorage.getItem(LOCAL_KEYS.feedbackUsage);
  return feedbackUsageIsEligible(raw);
}

export async function recordFeedbackUsage(): Promise<void> {
  if ((await AsyncStorage.getItem(LOCAL_KEYS.feedbackPrompt)) === "1") return;
  const raw = await AsyncStorage.getItem(LOCAL_KEYS.feedbackUsage);
  const next = recordFeedbackUsageDay(raw, localDayKey());
  await AsyncStorage.setItem(LOCAL_KEYS.feedbackUsage, next.value);
  for (const listener of usageListeners) listener(next.eligible);
}

async function postWorker(
  path: string,
  body: Record<string, unknown>,
  token?: string | null,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${ACCOUNT_WORKER_BASE}/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    const aborted = (e as Error)?.name === "AbortError";
    throw new Error(
      aborted
        ? "That took too long. Check your connection and try again."
        : "No connection. Check your internet and try again.",
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(data?.message ?? "Couldn’t send that. Try again.");
  }
}

export async function sendFeedback(input: {
  stars: number;
  chips: string[];
  note: string;
  from?: string | null;
}): Promise<void> {
  await postWorker("feedback", {
    stars: input.stars,
    chips: input.chips,
    note: input.note,
    from: input.from ?? "",
  });
}

export async function sendSupport(input: {
  topic: string;
  note: string;
  from?: string | null;
  diagnostics?: { version: string; os: string; model: string } | null;
}): Promise<void> {
  await postWorker("support", {
    topic: input.topic,
    note: input.note,
    from: input.from ?? "",
    diagnostics: input.diagnostics ?? null,
  });
}

/** Sends a help-article vote for the signed-in account; without a token it stays local. */
export async function sendHelpfulVote(
  articleId: string,
  vote: "up" | "down",
  token: string | null,
): Promise<void> {
  if (!token) return;
  await postWorker("helpful", { articleId, vote }, token);
}

export interface HelpfulVoteCount {
  articleId: string;
  up: number;
  down: number;
}

export interface HelpfulVoter {
  uid: string;
  email: string;
  votes: { articleId: string; vote: "up" | "down" }[];
}

export interface HelpfulVoteReport {
  votes: HelpfulVoteCount[];
  people: number;
  total: number;
  voters: HelpfulVoter[];
}

/** Reads the vote report for an admin account. */
export async function fetchHelpfulVotes(token: string | null): Promise<HelpfulVoteReport> {
  if (!token) throw new Error("Sign in again.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${ACCOUNT_WORKER_BASE}/admin/helpful`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
  } catch (e) {
    const aborted = (e as Error)?.name === "AbortError";
    throw new Error(
      aborted
        ? "That took too long. Check your connection and try again."
        : "No connection. Check your internet and try again.",
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(data?.message ?? "Couldn’t load the votes. Try again.");
  }
  return (await res.json()) as HelpfulVoteReport;
}
