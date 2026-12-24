import assert from "node:assert";
import { friendlyErrorMessage } from "../../src/lib/errors";

const fallback = "Something went wrong. Try again.";
const offline = "No connection. Check your internet and try again.";

// Transport failures become the network sentence, not the platform's wording.
assert.equal(friendlyErrorMessage(new Error("fetch failed"), fallback), offline);
assert.equal(
  friendlyErrorMessage(
    new Error("java.net.UnknownHostException: Unable to resolve host \"search.openfoodfacts.org\""),
    fallback,
  ),
  offline,
);
assert.equal(
  friendlyErrorMessage(new Error("Unable to resolve host \"example.com\""), fallback, "Couldn't load foods."),
  "Couldn't load foods.",
);

// SDK, runtime, and bare-code text never reach the screen.
assert.equal(
  friendlyErrorMessage(new Error("Firebase: Error (auth/operation-not-allowed)."), fallback),
  fallback,
);
assert.equal(
  friendlyErrorMessage(new Error("TypeError: Cannot read property 'name' of undefined"), fallback),
  fallback,
);
assert.equal(friendlyErrorMessage(new Error("permission-denied"), fallback), fallback);
assert.equal(friendlyErrorMessage(new Error("UNAUTHENTICATED"), fallback), fallback);

// Copy the app wrote itself passes through.
assert.equal(
  friendlyErrorMessage(new Error("Wrong email or password. Try again."), fallback),
  "Wrong email or password. Try again.",
);
assert.equal(
  friendlyErrorMessage(new Error("Please sign in again."), fallback),
  "Please sign in again.",
);

// Non-Error values still return a readable message.
assert.equal(friendlyErrorMessage("nope", fallback), fallback);
assert.equal(friendlyErrorMessage(new Error(""), fallback), fallback);

console.log("errors: ok");
