import AsyncStorage from "@react-native-async-storage/async-storage";
import { LOCAL_KEYS } from "@/data/local-data";

/** Per-account reset time; the inline notice survives a restart. */
const keyFor = (uid: string | null) => (uid ? `${LOCAL_KEYS.quota}.${uid}` : LOCAL_KEYS.quota);

export async function loadQuotaReset(uid: string | null): Promise<number | null> {
  try {
    const at = Number(await AsyncStorage.getItem(keyFor(uid)));
    if (Number.isFinite(at) && at > Date.now()) return at;
    if (at) await AsyncStorage.removeItem(keyFor(uid));
    return null;
  } catch {
    return null;
  }
}

export async function saveQuotaReset(uid: string | null, at: number): Promise<void> {
  try {
    await AsyncStorage.setItem(keyFor(uid), String(at));
  } catch {
    /* the notice still counts down for this session */
  }
}

export async function clearQuotaReset(uid: string | null): Promise<void> {
  try {
    await AsyncStorage.removeItem(keyFor(uid));
  } catch {
    /* the timer already cleared the notice in memory */
  }
}

/** Seconds until the worker's daily meter resets, for a 429 without retryAfter. */
export const secondsToUtcMidnight = (now = Date.now()) =>
  Math.ceil((Math.floor(now / 86_400_000) * 86_400_000 + 86_400_000 - now) / 1000);

/** Elapsed share of the daily window, clamped to 0–1. */
export function quotaElapsedFraction(leftMs: number, dayMs = 86_400_000): number {
  return Math.min(1, Math.max(0, 1 - leftMs / dayMs));
}

/** Countdown copy: `3h 12m 05s`, or `12m 05s` under an hour. */
export function formatQuotaLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m ${s}s` : `${m}m ${s}s`;
}

/** Capsule countdown copy: `3h 12m`, `12m`, or `<1m`. */
export function formatQuotaShort(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes <= 0) return "<1m";
  const h = Math.floor(minutes / 60);
  const m = String(minutes % 60).padStart(2, "0");
  return h > 0 ? `${h}h ${m}m` : `${minutes}m`;
}

/** Mirror of the worker's `DAY_LIMIT_ASSISTANT`; the notice only appears once that day is spent. */
export const FREE_CHATS_PER_DAY = 30;
