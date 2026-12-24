import assert from "node:assert";
import { readEmailChange, type EmailChangeInput } from "../../src/lib/email-change";

const check = (input: Partial<EmailChangeInput>, expected: string) =>
  assert.equal(readEmailChange({ knownEmail: null, pendingEmail: null, email: null, emailVerified: false, ...input }), expected);

// Nothing requested, nothing moved.
check({ knownEmail: "a@noeur.dev", email: "a@noeur.dev", emailVerified: true }, "unchanged");

// The ordinary flow: a link was sent to B, B is now the account address.
check(
  { knownEmail: "a@noeur.dev", pendingEmail: "b@noeur.dev", email: "b@noeur.dev", emailVerified: true },
  "verified",
);
// Firebase reports the new address even if the verified flag lags behind.
check(
  { knownEmail: "a@noeur.dev", pendingEmail: "b@noeur.dev", email: "b@noeur.dev", emailVerified: false },
  "verified",
);
// Case differences are not a different address.
check(
  { knownEmail: "a@noeur.dev", pendingEmail: "B@Noeur.dev", email: "b@noeur.dev", emailVerified: true },
  "verified",
);

// Sent, not used yet: the account still holds the old address.
check(
  { knownEmail: "a@noeur.dev", pendingEmail: "b@noeur.dev", email: "a@noeur.dev", emailVerified: true },
  "pending",
);

// The link was opened on another device, so this one has no request on record.
check({ knownEmail: "a@noeur.dev", email: "b@noeur.dev", emailVerified: true }, "verified");
// An older link was used after a newer request was sent: trust the account address.
check(
  { knownEmail: "a@noeur.dev", pendingEmail: "c@noeur.dev", email: "b@noeur.dev", emailVerified: true },
  "verified",
);

// An address moved but is not verified: not a completed change.
check({ knownEmail: "a@noeur.dev", email: "b@noeur.dev", emailVerified: false }, "unchanged");
// …and a request still waiting outranks the unverified move.
check(
  { knownEmail: "a@noeur.dev", pendingEmail: "b@noeur.dev", email: "a@noeur.dev", emailVerified: false },
  "pending",
);

// First run on this device: no baseline, so only an exact pending match counts.
check({ pendingEmail: "b@noeur.dev", email: "b@noeur.dev", emailVerified: true }, "verified");
check({ email: "b@noeur.dev", emailVerified: true }, "unchanged");

// Signed out (no address at all) must never read as a change.
check({ knownEmail: "a@noeur.dev", pendingEmail: "b@noeur.dev", email: null, emailVerified: true }, "pending");

console.log("email change ok");
