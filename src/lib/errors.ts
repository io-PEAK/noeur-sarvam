const NETWORK_FAILURE =
  /network request failed|network ?error|fetch failed|failed to fetch|unknownhost|unable to resolve host|no address associated|econn(refused|reset|aborted)|enotfound|enetunreach|socket|timed out|timeout|offline|airplane mode|no internet|connection (refused|reset|closed|lost)|\bdns\b/i;
const SERVICE_FAILURE =
  /firebase|firestore|auth\/|grpc|native module|not implemented|missing web client|identity token|operation-not-allowed|permission-denied|missing or insufficient permissions|deadline-exceeded|resource-exhausted|service unavailable|internal error|unexpected response|invalid response|status code|http \d{3}|unauthenticated|failed precondition|invalid argument/i;
const RUNTIME_FAILURE =
  /exception|java\.|kotlin\.|typeerror|referenceerror|syntaxerror|rangeerror|urlerror|json|unexpected token|stack trace|cannot read propert|undefined is not (an object|a function)|null is not an object|is not a function|is not iterable|out of memory|segmentation fault|fatal error/i;
const BARE_CODE = /^[A-Z][A-Z0-9_ ]{2,}$/;

/** Copy starts with a capital, stays short, and avoids the punctuation system errors carry. */
function looksLikeCopy(raw: string): boolean {
  return (
    /^[A-Z]/.test(raw) &&
    raw.length <= 240 &&
    !/[:/\\_[\]{}()@<>\n]/.test(raw) &&
    raw.trim().split(/\s+/).length >= 2
  );
}

/** User-facing copy for a caught failure: app-written messages pass through; transport errors,
 *  runtime exception text and bare codes become a sentence. */
export function friendlyErrorMessage(
  error: unknown,
  fallback: string,
  networkMessage = "No connection. Check your internet and try again.",
): string {
  const raw = error instanceof Error ? error.message.trim() : "";
  if (!raw) return fallback;
  if (NETWORK_FAILURE.test(raw)) return networkMessage;
  if (SERVICE_FAILURE.test(raw) || RUNTIME_FAILURE.test(raw) || BARE_CODE.test(raw)) {
    return fallback;
  }
  return looksLikeCopy(raw) ? raw : fallback;
}
