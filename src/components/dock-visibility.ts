import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useFocusEffect, useIsFocused, usePathname } from "expo-router";
import { makeMutable } from "react-native-reanimated";
import { dismissKeyboard } from "@/hooks/use-keyboard-height";
import { acquireDockHold, isDockHeld, subscribeDockHold } from "@/lib/dock-hold";

/**
 * Full-page routes (edit a day, paste a plan) hide the tab dock while focused.
 *
 * Watching the URL is not enough: leaving those screens pops a stack inside the Plans tab and that
 * pop does not always update the URL. Focus changes reliably, including on a back swipe.
 */
export function useDockHeld(): boolean {
  return useSyncExternalStore(subscribeDockHold, isDockHeld, () => false);
}

const HIDDEN_ROUTES = ["/settings", "/history", "/saved", "/support", "/admin-votes"];

/** 0 on a tab page; 1 when Settings (or History/Saved/Support) has faded in over the dock. */
export const overlayCover = makeMutable(0);

export function useRouteHidesDock(): boolean {
  const path = usePathname();
  return HIDDEN_ROUTES.includes(path);
}

/** Call from a full-page screen. The dock returns when this screen blurs or unmounts. */
export function useHideDock(): void {
  useFocusEffect(
    useCallback(() => {
      const release = acquireDockHold();
      return () => {
        // Dismiss before the focused field unmounts with the page.
        dismissKeyboard();
        release();
      };
    }, []),
  );
}

/** Hold the dock while active and focused; releases on blur or deactivation. */
export function useHoldDockWhile(active: boolean): void {
  const focused = useIsFocused();
  useEffect(() => {
    if (!active || !focused) return;
    return acquireDockHold();
  }, [active, focused]);
}
