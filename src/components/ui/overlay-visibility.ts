import { useSyncExternalStore } from "react";

/**
 * Number of in-app overlays (sheets, chat, scanner) currently mounted.
 *
 * The toast layer sits above the navigator but below the overlay portal. This lets it step aside
 * while an overlay is open, then restore when the last one closes if its time has not run out.
 */
let count = 0;
const listeners = new Set<() => void>();

export function setOverlayCount(next: number): void {
  if (next === count) return;
  count = next;
  listeners.forEach((listener) => listener());
}

export function getOverlayCount(): number {
  return count;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Subscribe to overlay count changes. The toast layer uses this through the hook below;
 *  pages use it to end a menu when any sheet, the chat or the scanner opens. */
export function subscribeOverlays(listener: () => void): () => void {
  return subscribe(listener);
}

export function useOverlayOpen(): boolean {
  return useSyncExternalStore(subscribe, getOverlayCount, getOverlayCount) > 0;
}
