import { ACCOUNT_WORKER_BASE } from "@/auth/account-worker";

/**
 * Sends the one-time verification email for a just-created account (Google or email/password).
 * The Worker enforces account age and a once-only lock, so retries cannot send a second copy.
 * Failures are silent: the account is already usable.
 */
const TIMEOUT_MS = 20_000;

export async function requestSignupVerification(idToken: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    await fetch(`${ACCOUNT_WORKER_BASE}/requestSignupVerification`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: "{}",
      signal: controller.signal,
    });
  } catch {
    // Best effort. The person can still use the account they just created.
  } finally {
    clearTimeout(timer);
  }
}
