/**
 * What a fresh read of the Firebase user says about the account address.
 *
 * A change counts as complete when the awaited address is now the account address, or when the
 * address moved away from the last one this device saw and Firebase reports it verified. The
 * second covers links opened elsewhere, dismissed requests, and older links used after a newer one.
 */
export type EmailChangeInput = {
  /** The address this device last saw on the account, if one is recorded. */
  knownEmail: string | null;
  /** The address a confirmation link was sent to, if a request is on record. */
  pendingEmail: string | null;
  /** The address Firebase reports now. */
  email: string | null;
  emailVerified: boolean;
};

export type EmailChangeState = "verified" | "pending" | "unchanged";

const same = (a: string | null, b: string | null): boolean =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function readEmailChange(input: EmailChangeInput): EmailChangeState {
  const { knownEmail, pendingEmail, email, emailVerified } = input;

  // The link was used; the account now carries the awaited address.
  if (same(pendingEmail, email)) return "verified";

  // The address moved without a pending card, and the new one is confirmed.
  if (knownEmail && email && !same(knownEmail, email) && emailVerified) return "verified";

  if (pendingEmail) return "pending";
  return "unchanged";
}
