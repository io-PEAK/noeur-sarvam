import React, { useEffect } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Check } from "lucide-react-native";
import { useAppTheme } from "@/theme/theme-context";
import { GlassFace } from "@/components/ui/liquid-glass";

/** The app's one "pick one" surface, used by every selectable pill and card. The fill, corner
 *  check and its motion live here, so every menu selects the same way. */
export function PickSurface({
  selected,
  disabled = false,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  containerStyle,
  style,
  /** The unfilled pill's tone; cards rest on surface white, pills on the element grey. */
  idleColor,
  checkSize = 19,
  checkTop = -6,
  checkRight = -6,
  children,
}: {
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** The Pressable that carries size and layout, e.g. flex: 1. */
  containerStyle?: StyleProp<ViewStyle>;
  /** The visible card or pill: radius, padding, height. */
  style?: StyleProp<ViewStyle>;
  idleColor?: string;
  checkSize?: number;
  checkTop?: number;
  checkRight?: number;
  children: React.ReactNode;
}) {
  const { colors: c } = useAppTheme();
  const idle = (idleColor ?? c.surface);
  // Selected face radius follows the caller's corner radius.
  const flat = StyleSheet.flatten(style);
  const faceRadius = typeof flat?.borderRadius === "number" ? flat.borderRadius : 16;
  const tick = useSharedValue(selected ? 1 : 0);

  useEffect(() => {
    // Only the check animates: a short fade with a slight scale confirms the pick without the
    // colour-morphing spring that made switching options restless.
    tick.value = withTiming(selected ? 1 : 0, {
      duration: selected ? 160 : 110,
      easing: Easing.out(Easing.quad),
    });
  }, [selected, tick]);

  const tickStyle = useAnimatedStyle(() => ({
    opacity: tick.value,
    transform: [{ scale: 0.92 + tick.value * 0.08 }],
  }));

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        containerStyle,
        styles.hit,
        { opacity: disabled ? 0.34 : pressed ? 0.82 : 1 },
      ]}
    >
      <View
        style={[
          style,
          {
            backgroundColor: selected ? c.accent : idle,
            borderColor: selected ? c.accent : c.separator,
          },
          selected && { boxShadow: c.shadow },
        ]}
      >
        {selected && c.glass ? <GlassFace kind="ink" radius={faceRadius} /> : null}
        {children}
      </View>
      {/* Stays mounted so the fade-out can finish; the card radius cannot clip it. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.check,
          {
            width: checkSize,
            height: checkSize,
            borderRadius: checkSize / 2,
            top: checkTop,
            right: checkRight,
            borderWidth: 2,
            borderColor: c.background,
            backgroundColor: c.text,
          },
          tickStyle,
        ]}
      >
        <Check size={Math.round(checkSize * 0.58)} color={c.background} strokeWidth={3.1} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hit: { overflow: "visible" },
  check: { position: "absolute", alignItems: "center", justifyContent: "center" },
});
