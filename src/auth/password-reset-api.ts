/**
 * Signed-out password reset over HTTPS. The three routes live in a Cloudflare Worker (worker-reset/)
 * instead of Cloud Functions: Auth Admin needs no paid tier once it runs outside Firebase, and
 * React Native Firebase's Functions module would mean a native dependency for three small calls.
 */
import { ACCOUNT_WORKER_BASE } from "@/auth/account-worker";

const TIMEOUT_MS = 20_000;

function endpoint(name: string): string {
  return `${ACCOUNT_WORKER_BASE}/${name}`;
}

export class PasswordResetError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PasswordResetError";
    this.code = code;
  }
}

type ErrorBody = { error?: string; message?: string };

async function call<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(endpoint(name), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    const aborted = (e as Error)?.name === "AbortError";
    throw new PasswordResetError(
      aborted ? "timeout" : "network",
      aborted
        ? "That took too long. Check your connection and try again."
        : "No connection. Check your internet and try again.",
    );
  } finally {
    clearTimeout(timer);
  }

  const data = (await res.json().catch(() => null)) as (T & ErrorBody) | null;
  if (!res.ok || !data) {
    throw new PasswordResetError(
      data?.error ?? "failed",
      data?.message ?? "Couldn’t reach the server. Try again.",
    );
  }
  return data;
}

export async function requestPasswordResetOtp(email: string): Promise<void> {
  await call<{ ok: true }>("requestPasswordResetOtp", { email });
}

export async function verifyPasswordResetOtp(email: string, code: string): Promise<string> {
  const data = await call<{ resetToken: string }>("verifyPasswordResetOtp", { email, code });
  return data.resetToken;
}

export async function setPasswordWithResetToken(
  resetToken: string,
  password: string
): Promise<void> {
  await call<{ ok: true }>("setPasswordWithResetToken", { resetToken, password });
}
