import { useEffect, useRef } from "react";
import { useOverlayLifecycle } from "@/components/ui/use-overlay-lifecycle";
import {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/** Same 25pt travel as FadeInDown and FadeOutDown. */
const RISE = 25;
/** Card timing, matching FadeInDown.duration(240). */
const CARD_MS = 240;
/** Scrim timing, matching FadeIn.duration(200). */
const SCRIM_MS = 200;

/** A finished close is the only animation that unmounts the dialog. */
function playDialog(
  card: SharedValue<number>,
  scrim: SharedValue<number>,
  token: SharedValue<number>,
  mine: number,
  open: boolean,
  onDone: () => void,
) {
  "worklet";
  const easing = Easing.inOut(Easing.quad);
  token.value = mine;
  card.value = withTiming(open ? 1 : 0, { duration: CARD_MS, easing }, (finished) => {
    if (finished && !open && token.value === mine) runOnJS(onDone)();
  });
  scrim.value = withTiming(open ? 1 : 0, { duration: SCRIM_MS, easing });
}

/** Reduce motion jumps to the end and leaves immediately. */
function snapDialog(
  card: SharedValue<number>,
  scrim: SharedValue<number>,
  token: SharedValue<number>,
  mine: number,
  open: boolean,
  onDone: () => void,
) {
  "worklet";
  cancelAnimation(card);
  cancelAnimation(scrim);
  token.value = mine;
  card.value = open ? 1 : 0;
  scrim.value = open ? 1 : 0;
  if (!open) runOnJS(onDone)();
}

/** Keeps a centered dialog mounted through the close, reversing the fade-up it opened with. */
export function useDialogMotion(open: boolean, onClosed?: () => void) {
  const reduce = useReducedMotion();
  const { mounted, closing, exited } = useOverlayLifecycle(open, {
    onClosed,
    dismissKeyboardOnClose: false,
  });
  const generation = useRef(0);
  const card = useSharedValue(0);
  const scrim = useSharedValue(0);
  const token = useSharedValue(0);

  useEffect(() => {
    if (!mounted) return;
    const mine = generation.current + 1;
    generation.current = mine;
    if (reduce) snapDialog(card, scrim, token, mine, !closing, exited);
    else playDialog(card, scrim, token, mine, !closing, exited);
  }, [mounted, closing, reduce, card, scrim, token, exited]);

  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: card.value,
    transform: [{ translateY: (1 - card.value) * RISE }],
  }));

  return { mounted, scrimStyle, cardStyle };
}
