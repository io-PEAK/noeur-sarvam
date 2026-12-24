import { useCallback } from "react";
import { Gesture } from "react-native-gesture-handler";
import type { LayoutChangeEvent } from "react-native";
import {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * Swipe a bottom-anchored surface away by its top edge.
 *
 * The surface follows the finger 1:1 while the drag starts on the grab zone (a sheet's handle and
 * title row, the chat's top bar). Past a third of the surface, or on a downward flick, it slides
 * out; an early release springs back. Upward drags are clamped at the resting position.
 *
 * The body keeps its own scroll; only the grab zone carries the gesture.
 */
export function useSwipeDown(onClose: () => void, fallbackHeight = 420) {
  const dragY = useSharedValue(0);
  const surfaceH = useSharedValue(0);

  const pan = Gesture.Pan()
    .activeOffsetY([-8, 8])
    .onUpdate((e) => {
      "worklet";
      dragY.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      "worklet";
      const height = surfaceH.value || fallbackHeight;
      if (dragY.value > Math.min(140, height * 0.3) || e.velocityY > 900) {
        dragY.value = withTiming(
          height,
          { duration: 220, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) runOnJS(onClose)();
          },
        );
      } else {
        dragY.value = withSpring(0, { damping: 26, stiffness: 300, mass: 0.9 });
      }
    });

  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.value }] }));

  /** Attach to the surface's own view so the close animation knows how far out to travel. */
  const onDragLayout = (e: LayoutChangeEvent) => {
    surfaceH.value = e.nativeEvent.layout.height;
  };

  /** Put the surface back at rest, e.g. when a sheet reopens before its exit has finished. */
  const reset = useCallback(() => {
    cancelAnimation(dragY);
    dragY.set(0);
  }, [dragY]);

  return { pan, dragStyle, onDragLayout, reset };
}
