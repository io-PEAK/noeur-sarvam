import type { GestureResponderEvent } from "react-native";

/**
 * Local coordinates of a press: touch events carry `locationX/Y`, react-native-web clicks only
 * `offsetX/Y`. Returns null when neither is usable, so callers bail instead of computing with NaN.
 */
export function pressPoint(e: GestureResponderEvent): { x: number; y: number } | null {
  const n = e.nativeEvent as GestureResponderEvent["nativeEvent"] & { offsetX?: number; offsetY?: number };
  const x = Number.isFinite(n.locationX) ? n.locationX : n.offsetX;
  const y = Number.isFinite(n.locationY) ? n.locationY : n.offsetY;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}
