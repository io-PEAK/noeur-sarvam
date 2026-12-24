import { useSyncExternalStore } from "react";

/** What the tab dock shows in place of the four tabs while a selection is running. */
export interface DockSelection {
  count: number;
  /** Every picked entry is already under the star, so Save reads Saved. */
  saved: boolean;
  onMove: () => void;
  onSave: () => void;
  onRemove: () => void;
  onCancel: () => void;
}

let current: DockSelection | null = null;
const listeners = new Set<() => void>();

/** Publishes the active selection's actions to the dock, or null to bring the tabs back. */
export function setDockSelection(next: DockSelection | null) {
  current = next;
  for (const listener of listeners) listener();
}

export function useDockSelection(): DockSelection | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => null,
  );
}
