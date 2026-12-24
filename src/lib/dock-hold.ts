/** Refcounted dock hold: the tab dock stays hidden while any holder is active. */
const listeners = new Set<() => void>();
let held = 0;

function emit() {
  for (const listener of listeners) listener();
}

/** Hold the dock; the returned release is idempotent. */
export function acquireDockHold(): () => void {
  held += 1;
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    held = Math.max(0, held - 1);
    emit();
  };
}

export function subscribeDockHold(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dockHoldCount(): number {
  return held;
}

export function isDockHeld(): boolean {
  return held > 0;
}
