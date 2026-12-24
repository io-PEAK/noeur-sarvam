import assert from "node:assert";
import {
  initialOverlayPhase,
  overlayClosing,
  overlayMounted,
  overlayReducer,
} from "../../src/lib/overlay-lifecycle";

// One exit lifecycle for sheets, dialogs, and chat: mount on open, stay mounted through the
// exit, unmount only when the exit animation reports done. Reopening mid-exit cancels the close.

const visible = (v: boolean) => ({ type: "visible" as const, visible: v });
const opened = { type: "opened" as const };
const exited = { type: "exited" as const };

assert.equal(initialOverlayPhase(true), "open");
assert.equal(initialOverlayPhase(false), "closed");

// Open mounts; closing keeps mounted; exited unmounts.
{
  let phase = initialOverlayPhase(false);
  phase = overlayReducer(phase, visible(true));
  assert.equal(phase, "open");
  assert.equal(overlayMounted(phase, true), true);
  phase = overlayReducer(phase, visible(false));
  assert.equal(phase, "closing");
  assert.equal(overlayMounted(phase, false), true, "still mounted through the exit");
  assert.equal(overlayClosing(phase, false), true);
  phase = overlayReducer(phase, exited);
  assert.equal(phase, "closed");
  assert.equal(overlayMounted(phase, false), false);
}

// Mounting is instant on the visible flip, before the phase catches up.
{
  assert.equal(overlayMounted("closed", true), true, "visible mounts immediately");
  assert.equal(overlayClosing("open", false), true, "dropping visible starts closing immediately");
  assert.equal(overlayClosing("open", true), false);
}

// Reopening mid-exit cancels the close.
{
  let phase = overlayReducer("open", visible(false));
  assert.equal(phase, "closing");
  phase = overlayReducer(phase, visible(true));
  assert.equal(phase, "open");
  assert.equal(overlayClosing(phase, true), false);
}

// The layout latch opens a closed overlay but never cancels an exit in flight.
{
  assert.equal(overlayReducer("closed", opened), "open");
  assert.equal(overlayReducer("open", opened), "open");
  assert.equal(overlayReducer("closing", opened), "closing", "layout during exit must not cancel it");
}

// Closing from closed or closing is a no-op; exited always lands closed.
{
  assert.equal(overlayReducer("closed", visible(false)), "closed");
  assert.equal(overlayReducer("closing", visible(false)), "closing");
  assert.equal(overlayReducer("closing", exited), "closed");
  assert.equal(overlayReducer("closed", exited), "closed");
}

// A full sequence: open, close, reopen, close, exit.
{
  let phase = initialOverlayPhase(false);
  for (const e of [visible(true), visible(false), visible(true), visible(false), exited]) {
    phase = overlayReducer(phase, e);
  }
  assert.equal(phase, "closed");
}

console.log("overlay lifecycle ok");
