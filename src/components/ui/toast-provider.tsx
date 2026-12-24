import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Check, Info } from "lucide-react-native";
import { Toast, useToastInk } from "@/components/ui/toast";
import { useOverlayOpen } from "@/components/ui/overlay-visibility";
import { haptics } from "@/lib/haptics";

export interface ToastOptions {
  title: string;
  body?: string;
  /** The leading glyph. Defaults to a quiet info mark in the current ink. */
  icon?: React.ReactNode;
  /** How long the card stays after it is shown, in ms. */
  duration?: number;
  /** Which edge the card belongs to. Defaults to the top edge. */
  placement?: "top" | "bottom";
  /**
   * Notifications sharing a key update the card on screen instead of stacking another: the copy
   * changes in place and the clock restarts. Defaults to the title.
   */
  key?: string;
  /** Each draft undo has its own lifetime even when two rows have the same name. */
  undoGroup?: symbol;
  /** Stay visible while a sheet is open. Every other toast still waits behind the sheet. */
  overOverlay?: boolean;
  /** Tapping the card (not its close chip) runs this, then the card leaves. */
  onPress?: () => void;
  /**
   * A one-tap trailing action, e.g. "Undo" after a removal. Tapping it runs the handler and lets
   * the card leave.
   */
  action?: { label: string; onPress: () => void };
}

interface ToastItem extends ToastOptions {
  id: string;
  /** The resolved key this card merges on. */
  mergeKey: string | symbol;
  /** Bumped whenever the card is updated, so its clock and exit start over. */
  revision: number;
  /** The card is sliding away; it keeps its slot until `onDone` removes it. */
  leaving?: boolean;
  /** The slot the card held when its exit began, so the cards behind move up under it. */
  leavingDepth?: number;
  /** The expanded slot the card held when its exit began. */
  leavingOffset?: number;
  height?: number;
}

interface ToastApi {
  /** Put a toast in front; the cards already on screen tuck in behind it. */
  show: (options: ToastOptions) => string;
  /** A confirmation with the current skin's green check. */
  success: (options: Omit<ToastOptions, "icon">) => string;
  /** Remove one by id, or the front card when called with no id. */
  dismiss: (id?: string) => void;
  dismissGroup: (group: symbol) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** Extra undo cards wait offscreen without starting their timers. */
const MAX_TOASTS = 4;

/** The gap between cards when the stack opens into a list. */
const LIST_GAP = 10;

/** Height assumed for a card whose measurement has not landed yet. */
const ESTIMATED_HEIGHT = 64;

/**
 * The app's toast layer. Mount once above the navigator; screens call `toast.show(...)` or
 * `toast.success(...)` without carrying their own queue or timers.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [queue, setToasts] = useState<ToastItem[]>([]);
  const toasts = queue.slice(0, MAX_TOASTS);
  const showActions = toasts.some((item) => item.undoGroup);
  const undoId = useRef(0);
  const [expanded, setExpanded] = useState(false);
  const { info, success: successInk } = useToastInk();
  // One id per merge key for the provider's life, so a held id always dismisses the latest copy
  // and a merged card keeps its component mounted.
  const idsByKey = useRef(new Map<string, string>());
  // Sheets and chat live above this layer, so a receipt stays behind an open sheet rather than
  // floating over a menu opened after it was seen.
  const overlayOpen = useOverlayOpen();
  const liveCount = toasts.filter((toast) => !toast.leaving).length;
  // The list is only worth opening while there is more than one card to read.
  const isExpanded = expanded && liveCount > 1 && !overlayOpen;

  const dismissGroup = useCallback((group: symbol) => {
    setToasts((prev) => prev.filter((item) => item.undoGroup !== group));
  }, []);

  const dismiss = useCallback((id?: string) => {
    setToasts((prev) => (id ? prev.filter((toast) => toast.id !== id) : prev.slice(1)));
  }, []);

  /** Freeze the card's slot at exit so the cards behind can take it while it slides away. */
  const markLeaving = useCallback(
    (id: string) => {
      setToasts((prev) => {
        const index = prev.findIndex((toast) => toast.id === id);
        if (index < 0 || prev[index].leaving) return prev;
        const leavingDepth = prev.slice(0, index).filter((toast) => !toast.leaving).length;
        const placement = prev[index].placement ?? "top";
        let leavingOffset = 0;
        for (let i = 0; i < index; i++) {
          const item = prev[i];
          if (item.leaving || (item.placement ?? "top") !== placement) continue;
          leavingOffset += (item.height ?? ESTIMATED_HEIGHT) + LIST_GAP;
        }
        const next = prev.slice();
        next[index] = { ...prev[index], leaving: true, leavingDepth, leavingOffset };
        return next;
      });
    },
    [],
  );

  const show = useCallback((options: ToastOptions) => {
    const mergeKey = options.undoGroup ? Symbol() : options.key ?? options.title;
    const known = typeof mergeKey === "string" ? idsByKey.current.get(mergeKey) : undefined;
    const id = options.undoGroup
      ? `undo-${++undoId.current}`
      : known ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (!known && typeof mergeKey === "string") idsByKey.current.set(mergeKey, id);
    setExpanded(false);
    setToasts((prev) => {
      const existing = prev.find((toast) => toast.mergeKey === mergeKey);
      const item = { ...options, id, mergeKey, height: existing?.height, revision: existing ? existing.revision + 1 : 0 };
      const next = [item, ...prev.filter((toast) => toast !== existing)];
      return next.filter((toast, index) => index < MAX_TOASTS || toast.undoGroup);
    });
    return id;
  }, []);

  /** Receipt for a write: same card, one green check. */
  const success = useCallback(
    (options: Omit<ToastOptions, "icon">) =>
      show({
        ...options,
        icon: <Check size={15} color={successInk} strokeWidth={2.8} />,
      }),
    [show, successInk],
  );

  const expand = useCallback(() => {
    setExpanded(true);
    haptics.light();
  }, []);

  const collapse = useCallback(() => {
    setExpanded(false);
    haptics.select();
  }, []);

  const measure = useCallback((id: string, height: number) => {
    setToasts((prev) => {
      const index = prev.findIndex((toast) => toast.id === id);
      if (index < 0 || prev[index].height === height) return prev;
      const next = prev.slice();
      next[index] = { ...prev[index], height };
      return next;
    });
  }, []);

  const api = useMemo<ToastApi>(() => ({ show, success, dismiss, dismissGroup }), [show, success, dismiss, dismissGroup]);

  // A card sits at the number of live cards ahead of it, so a card ahead leaving lets the ones
  // behind move up one slot at once and the later removal moves nothing.
  const depthAt = (toast: ToastItem, index: number) =>
    toast.leaving ? (toast.leavingDepth ?? 0) : toasts.slice(0, index).filter((t) => !t.leaving).length;

  // Open, the cards pack away from their own edge by measured height; a leaving card keeps the
  // slot it had so the rest close the gap as it slides out.
  const cursors: Record<"top" | "bottom", number> = { top: 0, bottom: 0 };
  const extents: Record<"top" | "bottom", number> = { top: 0, bottom: 0 };
  const rows = toasts.map((toast, index) => {
    const depth = depthAt(toast, index);
    const placement = toast.placement ?? "top";
    const height = toast.height ?? ESTIMATED_HEIGHT;
    let offset: number | undefined;
    if (isExpanded || showActions) {
      if (toast.leaving) {
        offset = toast.leavingOffset ?? cursors[placement];
      } else {
        offset = cursors[placement];
        cursors[placement] += height + LIST_GAP;
      }
      extents[placement] = Math.max(extents[placement], offset + height);
    }
    return { toast, depth, placement, offset };
  });
  const containerFor = (placement: "top" | "bottom") =>
    isExpanded || showActions ? Math.max(extents[placement], 120) : 120;

  return (
    <ToastContext.Provider value={api}>
      <View style={styles.host}>
        {children}
        {isExpanded ? (
          // Any tap outside the open cards folds the list back and resumes every clock.
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={collapse}
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        ) : null}
        {rows.map(({ toast, depth, placement, offset }) => (
          <Toast
            key={toast.id}
            title={toast.title}
            body={toast.body}
            icon={toast.icon ?? <Info size={15} color={info} strokeWidth={2.1} />}
            depth={depth}
            offset={offset}
            expanded={isExpanded}
            stacked={!showActions && liveCount > 1}
            containerHeight={containerFor(placement)}
            onExpand={expand}
            onCollapse={collapse}
            onHeight={(height) => measure(toast.id, height)}
            interactive={(showActions || toast === toasts[0]) && !toast.leaving}
            topmost={toast.leaving && (depth === 0 || isExpanded)}
            onLeaveStart={() => markLeaving(toast.id)}
            placement={toast.placement}
            duration={toast.duration}
            revision={toast.revision}
            onPress={toast.onPress}
            action={toast.action}
            hidden={overlayOpen && !toast.overOverlay}
            onDone={() => dismiss(toast.id)}
          />
        ))}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const value = useContext(ToastContext);
  if (!value) throw new Error("useToast must be used within <ToastProvider>");
  return value;
}

export function usePlanUndo() {
  const { show, dismissGroup } = useToast();
  const [group] = useState(() => Symbol("plan draft"));
  const snapshot = useRef(false);
  const clear = useCallback(() => {
    snapshot.current = false;
    dismissGroup(group);
  }, [dismissGroup, group]);
  useEffect(() => clear, [clear]);

  const onUndo = useCallback((title: string, action?: () => void, replacesDraft = false) => {
    // Restoring a whole draft would overwrite subsequent individual edits.
    if (snapshot.current || replacesDraft) clear();
    snapshot.current = replacesDraft;
    show({
      title,
      undoGroup: group,
      duration: 4500,
      action: action ? { label: "Undo", onPress: action } : undefined,
    });
  }, [clear, group, show]);
  return { onUndo, clear };
}

const styles = StyleSheet.create({
  host: { flex: 1 },
});
