import assert from "node:assert";
import {
  accountHasPassword,
  readSignInMethods,
  signInMethodSummary,
  type ProviderLike,
} from "../../src/lib/sign-in-methods";

const google = (email: string | null): ProviderLike => ({ providerId: "google.com", email });
const password = (email: string | null): ProviderLike => ({ providerId: "password", email });

// Google-only: one readable method, using the Google address.
assert.deepEqual(readSignInMethods([google("a@gmail.com")], "a@gmail.com"), [
  { id: "google.com", email: "a@gmail.com" },
]);

// Password-only: the account email wins over a stale provider row.
assert.deepEqual(readSignInMethods([password("old@noeur.dev")], "new@noeur.dev"), [
  { id: "password", email: "new@noeur.dev" },
]);

// Both: Google keeps its own address when the account email is a different one.
assert.deepEqual(
  readSignInMethods(
    [google("a@gmail.com"), password("a@gmail.com")],
    "new@noeur.dev",
  ),
  [
    { id: "google.com", email: "a@gmail.com" },
    { id: "password", email: "new@noeur.dev" },
  ],
);

// Firebase can expose duplicate google.com rows after an email change. They collapse,
// and a row with an address beats a blank one regardless of order.
assert.deepEqual(
  readSignInMethods([google(null), google("a@gmail.com"), google("b@gmail.com")], "b@gmail.com"),
  [{ id: "google.com", email: "a@gmail.com" }],
);
assert.deepEqual(
  readSignInMethods([google("a@gmail.com"), google(null)], "a@gmail.com"),
  [{ id: "google.com", email: "a@gmail.com" }],
);

// Unknown providers are not sign-in methods in this app.
assert.deepEqual(readSignInMethods([{ providerId: "phone", email: null }], null), []);

// Summary stays short enough for the Settings row.
assert.equal(signInMethodSummary([]), "None");
assert.equal(signInMethodSummary([{ id: "google.com", email: "a@gmail.com" }]), "Google");
assert.equal(signInMethodSummary([{ id: "password", email: "a@noeur.dev" }]), "Email & password");
assert.equal(
  signInMethodSummary([
    { id: "google.com", email: "a@gmail.com" },
    { id: "password", email: "a@noeur.dev" },
  ]),
  "2 methods",
);

// Only a password account may be asked to confirm deletion with a password.
assert.equal(accountHasPassword(["google.com"]), false);
assert.equal(accountHasPassword([]), false);
assert.equal(accountHasPassword(["password"]), true);
assert.equal(accountHasPassword(["google.com", "password"]), true);

console.log("sign-in methods ok");
