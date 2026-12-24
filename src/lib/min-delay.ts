/** Resolves with the promise's own result, but never faster than `ms` so a spinner stays visible
 *  even when the real work finishes in one frame. */
export function withMinDelay<T>(work: Promise<T>, ms = 600): Promise<T> {
  return Promise.all([work, new Promise<void>((r) => setTimeout(r, ms))]).then(
    ([result]) => result,
  );
}
