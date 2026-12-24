import { ACCOUNT_WORKER_BASE } from "@/auth/account-worker";

/**
 * Signed-in email change over HTTPS to the same Worker as the reset. The app reauthenticates and
 * sends a fresh ID token; the Worker checks recent sign-in and mints a signed one-hour link via
 * Brevo. Opening the link's button moves the address in Firebase, which `reload()` observes.
 */
const TIMEOUT_MS = 20_000;

export class EmailChangeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "EmailChangeError";
    this.code = code;
  }
}

type ErrorBody = { error?: string; message?: string };

const COPY: Record<string, string> = {
  "reauth-required": "Confirm your password again.",
  "email-in-use":
    "An account with this email already exists. Sign in with it instead, or use a different email.",
  "same-email": "That’s already your email address.",
  "invalid-email": "That email address doesn’t look right.",
  "rate-limit": "Too many attempts. Try again in a while.",
  "email-failed": "Couldn’t send the verification email. Try again.",
  unauthorized: "Sign in again to change your email.",
};

export async function requestEmailChange(idToken: string, email: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${ACCOUNT_WORKER_BASE}/requestEmailChange`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ email }),
      signal: controller.signal,
    });
  } catch (e) {
    const aborted = (e as Error)?.name === "AbortError";
    throw new EmailChangeError(
      aborted ? "timeout" : "network",
      aborted
        ? "That took too long. Check your connection and try again."
        : "No connection. Check your internet and try again.",
    );
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as ErrorBody | null;
    const code = data?.error ?? "failed";
    throw new EmailChangeError(
      code,
      COPY[code] ?? data?.message ?? "Couldn’t send the verification email. Try again.",
    );
  }
}
