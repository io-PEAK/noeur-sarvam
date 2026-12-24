import { useSyncExternalStore } from "react";
import { Keyboard, Platform } from "react-native";

/**
 * Track the keyboard's height once at module scope. A component that mounts while the keyboard
 * is already up must start from the real height, not from 0 until a show event that never comes.
 */
let current = 0;
const listeners = new Set<() => void>();

function set(height: number) {
  if (height === current) return;
  current = height;
  for (const l of listeners) l();
}

const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
Keyboard.addListener(showEvt, (e) => set(Math.max(0, e.endCoordinates?.height ?? 0)));
Keyboard.addListener(hideEvt, () => set(0));

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

const getHeight = () => current;
const getServerHeight = () => 0;

/**
 * Current keyboard height in px (0 when hidden).
 *
 * Android is edge-to-edge, so the window no longer resizes for the keyboard and
 * KeyboardAvoidingView leaves stray padding after it closes. Listening to show/hide events
 * directly gives a value that always returns to 0.
 */
export function useKeyboardHeight(): number {
  return useSyncExternalStore(subscribe, getHeight, getServerHeight);
}

type BlurrableInput = { blur?: () => void };
let focusedInput: BlurrableInput | null = null;

/** Tracks the active input so dismissal still reaches native after RN's focus ref goes stale. */
export function trackFocusedInput(input: BlurrableInput | null): void {
  focusedInput = input;
}

export function releaseFocusedInput(input: BlurrableInput | null): void {
  if (input && focusedInput === input) focusedInput = null;
}

/** Drop the keyboard and clear the tracked height at once. */
export function dismissKeyboard(): void {
  const input = focusedInput;
  focusedInput = null;
  if (input) {
    try {
      input.blur?.();
    } catch {
      // The view is already gone.
    }
  }
  Keyboard.dismiss();
  set(0);
}
