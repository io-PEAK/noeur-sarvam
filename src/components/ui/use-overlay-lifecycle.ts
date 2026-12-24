import { useCallback, useEffect, useReducer, useRef } from "react";
import { dismissKeyboard } from "@/hooks/use-keyboard-height";
import {
  initialOverlayPhase,
  overlayClosing,
  overlayMounted,
  overlayReducer,
} from "@/lib/overlay-lifecycle";

/**
 * The one exit lifecycle: mounted through the exit, keyboard dismissed as it starts,
 * `onClosed` fired once the exit animation reports done. Presentations keep only their motion.
 */
export function useOverlayLifecycle(
  visible: boolean,
  options?: { onClosed?: () => void; dismissKeyboardOnClose?: boolean },
) {
  const [phase, dispatch] = useReducer(overlayReducer, visible, initialOverlayPhase);
  const onClosedRef = useRef(options?.onClosed);
  const wasVisible = useRef(visible);

  useEffect(() => {
    onClosedRef.current = options?.onClosed;
  }, [options?.onClosed]);

  const dismissOnClose = options?.dismissKeyboardOnClose !== false;
  useEffect(() => {
    if (dismissOnClose && wasVisible.current && !visible) dismissKeyboard();
    wasVisible.current = visible;
    dispatch({ type: "visible", visible });
  }, [visible, dismissOnClose]);

  const opened = useCallback(() => dispatch({ type: "opened" }), []);
  const exited = useCallback(() => {
    dispatch({ type: "exited" });
    onClosedRef.current?.();
  }, []);

  return {
    phase,
    mounted: overlayMounted(phase, visible),
    closing: overlayClosing(phase, visible),
    opened,
    exited,
  };
}
