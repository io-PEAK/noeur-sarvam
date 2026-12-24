/** Mount states of an overlay: gone, presented, or on its way out but still mounted. */
export type OverlayPhase = "closed" | "open" | "closing";

export type OverlayEvent =
  | { type: "visible"; visible: boolean }
  | { type: "opened" }
  | { type: "exited" };

/** The phase a freshly mounted shell starts in, matching its first visible value. */
export function initialOverlayPhase(visible: boolean): OverlayPhase {
  return visible ? "open" : "closed";
}

/** One lifecycle step; reopening mid-exit cancels the close, layout never does. */
export function overlayReducer(phase: OverlayPhase, event: OverlayEvent): OverlayPhase {
  switch (event.type) {
    case "visible":
      if (event.visible) return "open";
      return phase === "open" ? "closing" : phase;
    case "opened":
      return phase === "closed" ? "open" : phase;
    case "exited":
      return "closed";
  }
}

/** Mounted while visible or exiting, so a close press never cuts the exit animation short. */
export function overlayMounted(phase: OverlayPhase, visible: boolean): boolean {
  return visible || phase !== "closed";
}

/** Closing while hidden but not yet exited, which is when exit animations and touch locks run. */
export function overlayClosing(phase: OverlayPhase, visible: boolean): boolean {
  return !visible && phase !== "closed";
}
