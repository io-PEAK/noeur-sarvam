import { GlassFace } from "@/components/ui/liquid-glass";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useAppTheme } from "@/theme/theme-context";

export interface ToggleProps {
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}

/** The track: 1px border plus 3px padding on every side, and the thumb travels inside that frame. */
const BORDER = 1;
const TRACK_W = 46;
const TRACK_H = 29;
const PAD = 3;
const THUMB = 20;
const TRAVEL = TRACK_W - (PAD + BORDER) * 2 - THUMB;
/** Critically damped: the thumb lands on its end without overshooting the state it reports. */
const glide = { damping: 32, stiffness: 380, mass: 1 };

/**
 * The reminder switch: the thumb travels to its new side on one spring while the track and
 * thumb colours ease behind it. An outside change (the master toggle) stretches the thumb on
 * arrival; a tap skips that, since the travel is its own feedback. Snaps under reduce motion.
 */
export function Toggle({ value, onChange, disabled, accessibilityLabel }: ToggleProps) {
  const { colors: c } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  const x = useSharedValue(value ? TRAVEL : 0);
  const scaleX = useSharedValue(1);
  // A tap's own travel is feedback enough, so its release should not add a stretch on top.
  const releasedAt = useRef(-Infinity);
  const shown = useRef(value);

  useEffect(() => {
    x.value = reduceMotion ? (value ? TRAVEL : 0) : withSpring(value ? TRAVEL : 0, glide);
    if (shown.current === value || reduceMotion) return;
    shown.current = value;
    const fromPress = performance.now() - releasedAt.current < 250;
    if (fromPress) return;
    scaleX.value = withSequence(
      withTiming(1.16, { duration: 130, easing: Easing.out(Easing.ease) }),
      withTiming(1, { duration: 210, easing: Easing.inOut(Easing.ease) }),
    );
  }, [value, reduceMotion, x, scaleX]);

  const shell = useAnimatedStyle(
    () => ({
      backgroundColor: withTiming(value ? c.accentBlue : c.trackStrong, { duration: 240, easing: Easing.out(Easing.cubic) }),
      borderColor: withTiming(value ? c.accentBlue : c.trackStrong, { duration: 240, easing: Easing.out(Easing.cubic) }),
      transform: [{ scale: withTiming(pressed && !disabled ? 0.96 : 1, { duration: 120, easing: Easing.out(Easing.cubic) }) }],
    }),
    [value, pressed, disabled, c],
  );
  const ink = useAnimatedStyle(
    () => ({
      backgroundColor: withTiming(value ? c.onAccentBlue : c.glass ? "#FFFFFF" : c.surface, { duration: 240, easing: Easing.out(Easing.cubic) }),
    }),
    [value, c],
  );
  const thumb = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { scaleX: scaleX.value }],
  }));

  return (
    <Pressable
      onPressIn={() => {
        if (!disabled) setPressed(true);
      }}
      onPressOut={() => {
        releasedAt.current = performance.now();
        setPressed(false);
      }}
      onPress={() => {
        if (!disabled) onChange(!value);
      }}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      disabled={disabled}
    >
      <Animated.View style={[styles.track, shell]}>
        <GlassFace kind="ink" radius={TRACK_H / 2 - BORDER} />
        <Animated.View style={[styles.thumb, thumb, styles.thumbLift, ink]} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: TRACK_H / 2,
    borderWidth: BORDER,
    padding: PAD,
    overflow: "hidden",
  },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
  },
  // A soft shadow lifts the thumb off the track, so the off state reads as a real control.
  thumbLift: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
});

export default Toggle;
