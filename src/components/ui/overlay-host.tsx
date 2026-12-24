import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import { dismissKeyboard } from "@/hooks/use-keyboard-height";
import { setOverlayCount } from "@/components/ui/overlay-visibility";

/**
 * In-app overlay layer.
 *
 * Sheets, chat and scanner render in the app root view, not RN <Modal>s: on Android a Modal opens
 * in a separate dialog window that can differ in size, putting sheets past the bottom edge or
 * under the status bar.
 */
interface Entry {
  id: string;
  node: React.ReactNode;
  /** The overlay is a page the toast belongs on (the chat), not a sheet the toast must yield to. */
  toastsAbove?: boolean;
}
interface HostApi {
  set: (id: string, node: React.ReactNode | null, toastsAbove?: boolean) => void;
}

const HostContext = createContext<HostApi | null>(null);

export function OverlayProvider({ children }: { children: React.ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);

  // The toast layer sits above this host and hides while any overlay is visible; the count is
  // published for that check. The chat is the only overlay toasts stay interactive over (its
  // receipts must be tappable), so it is not counted.
  const blocking = entries.filter((e) => !e.toastsAbove).length;
  useEffect(() => {
    setOverlayCount(blocking);
  }, [blocking]);
  useEffect(() => () => setOverlayCount(0), []);

  const set = useCallback((id: string, node: React.ReactNode | null, toastsAbove?: boolean) => {
    setEntries((prev) => {
      const i = prev.findIndex((e) => e.id === id);
      if (node === null) return i < 0 ? prev : prev.filter((e) => e.id !== id);
      if (i < 0) return [...prev, { id, node, toastsAbove }];
      const next = prev.slice();
      next[i] = { id, node, toastsAbove };
      return next;
    });
  }, []);

  const api = useMemo<HostApi>(() => ({ set }), [set]);

  return (
    <HostContext.Provider value={api}>
      <View style={styles.root}>
        {children}
        {/* Later entries paint on top, so a sheet opened from the chat sits above it. The layer
            also outranks the tab dock (zIndex 2 in app-tabs), which is above pages during fast
            switches but below the chat and every sheet. */}
        <View style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="box-none">
          {entries.map((e) => (
            <React.Fragment key={e.id}>{e.node}</React.Fragment>
          ))}
        </View>
      </View>
    </HostContext.Provider>
  );
}

/** Shows `node` on the overlay layer while it is non-null. Pass null to hide. */
export function usePortal(node: React.ReactNode | null, options?: { toastsAbove?: boolean }): void {
  const toastsAbove = options?.toastsAbove;
  const host = useContext(HostContext);
  const id = useId();
  const hadNode = useRef(false);
  // Layout effect: the overlay updates before paint, so controlled inputs inside it never lag a frame.
  useLayoutEffect(() => {
    // Dismiss the keyboard before unmounting the overlay. Once the focused input is gone,
    // Android may not report the hide, leaving the tab dock hidden behind the IME.
    if (node === null && hadNode.current) {
      hadNode.current = false;
      dismissKeyboard();
    } else if (node !== null) {
      // Drop the keyboard the page underneath was using, or it stays up under the sheet until
      // the next tap.
      if (!hadNode.current) dismissKeyboard();
      hadNode.current = true;
    }
    host?.set(id, node, toastsAbove);
  });
  useLayoutEffect(
    () => () => {
      host?.set(id, null);
      dismissKeyboard();
    },
    [host, id]
  );
}

/** Android back button closes the topmost overlay. Handlers registered later run first. */
export function useBackClose(onClose: () => void, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose, enabled]);
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  layer: { zIndex: 40 },
});
