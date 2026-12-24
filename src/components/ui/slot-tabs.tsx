import { SlotTabs as StandardSlotTabs } from "./slot-tabs.standard";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { interpolateColor, runOnJS, useAnimatedStyle, useSharedValue, withTiming, withSequence, withSpring, type SharedValue } from "react-native-reanimated";
import { SLOTS, type Slot } from "@/data/slots";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/typography";
import { haptics } from "@/lib/haptics";
import { GlassFace } from "@/components/ui/liquid-glass";

/**
 * Segmented meal tabs shared by Home's Meals box and Analyze's meal card. One pill slides
 * between labels on a single index value.
 */

interface SlotTabsProps {
  value: Slot;
  onChange: (slot: Slot) => void;
  /** Pill colour; defaults to the surface token Home uses. */
  pillColor?: string;
  /** Track fill; defaults to the tab-bar well. */
  trackColor?: string;
  /** Light pill with dark label, matching the MacroSplit toggle. */
  lightPill?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Below this per-tab width the labels drop to 13px, so nothing ever truncates. */
const NARROW_CELL = 72;

const CELL_PCT = 100 / SLOTS.length;

const SNAP = { stiffness: 420, damping: 35, mass: 0.85 };

function MealLabel({ index, at, fontSize, lightPill }: {
  index: number;
  at: SharedValue<number>;
  fontSize: number;
  lightPill?: boolean;
}) {
  const { colors: c } = useAppTheme();
  const label = useAnimatedStyle(() => ({
    color: interpolateColor(Math.abs(at.value - index), [0, 0.55], [
      lightPill ? c.text : c.onAccent, c.textSecondary,
    ]),
  }));
  return <Animated.Text numberOfLines={1} style={[styles.label, { fontSize }, label]}>{SLOTS[index]}</Animated.Text>;
}

export function useSlotMotion(value: Slot, onChange: (slot: Slot) => void, inset: number) {
  const reduce = useReduceMotion();
  const [width, setWidth] = useState(0);
  const active = Math.max(0, SLOTS.indexOf(value));
  const at = useSharedValue(active);
  const lift = useSharedValue(0);
  const cell = Math.max((width - inset * 2) / SLOTS.length, 0);
  const last = SLOTS.length - 1;

  useEffect(() => {
    if (reduce) {
      at.value = active;
      lift.value = 0;
    } else if (at.value !== active) {
      lift.value = withSequence(withTiming(1, { duration: 90 }), withTiming(0, { duration: 225 }));
      at.value = withSpring(active, SNAP);
    }
  }, [active, reduce, at, lift]);

  const select = (index: number) => {
    if (index === active) return;
    haptics.select();
    onChange(SLOTS[index]);
  };
  const position = (x: number) => {
    "worklet";
    return Math.max(0, Math.min(last, (x - inset) / cell - 0.5));
  };
  const pan = Gesture.Pan()
    .enabled(cell > 0)
    .activeOffsetX([-5, 5])
    .failOffsetY([-8, 8])
    .onStart(() => {
      if (!reduce) lift.set(withTiming(1, { duration: 90 }));
    })
    .onUpdate(e => {
      at.set(position(e.x));
    })
    .onEnd((e, success) => {
      const next = success ? Math.round(position(e.x)) : active;
      at.set(reduce ? next : withSpring(next, SNAP));
      lift.set(reduce ? 0 : withTiming(0, { duration: 180 }));
      if (success) runOnJS(select)(next);
    });

  const pillStyle = useAnimatedStyle(() => ({
    left: `${at.value * CELL_PCT}%`,
    width: `${CELL_PCT}%`,
    transform: [{ scaleX: 1 + lift.value * 0.15 }, { scaleY: 1 + lift.value * 0.29 }],
    shadowOpacity: lift.value * 0.24,
  }));
  return { at, cell, setWidth, active, pan, select, pillStyle };
}

function GlassSlotTabs({ value, onChange, pillColor, trackColor, lightPill, style }: SlotTabsProps) {
  const { colors: c } = useAppTheme();
  const { at, cell, setWidth, active, pan, select, pillStyle } = useSlotMotion(value, onChange, 3);
  const fontSize = cell > 0 && cell < NARROW_CELL ? 13 : 13.5;

  return (
    <GestureDetector gesture={pan}>
      <View
        accessibilityRole="tablist"
        style={[styles.track, { backgroundColor: trackColor ?? c.tabBar, borderColor: c.tabBarBorder }, style]}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      >
        <View pointerEvents="none" style={styles.rail}>
          <Animated.View
            style={[
              styles.pill,
              { backgroundColor: pillColor ?? c.accent },
              lightPill && { boxShadow: c.pillShadow },
              pillStyle,
            ]}
          >
            {lightPill ? <GlassFace radius={19} /> : <GlassFace kind="ink" radius={19} />}
          </Animated.View>
        </View>
        {SLOTS.map((slot, i) => (
          <Pressable
            key={slot}
            onPress={() => select(i)}
            accessibilityRole="tab"
            accessibilityState={{ selected: i === active }}
            style={styles.item}
          >
            <MealLabel index={i} at={at} fontSize={fontSize} lightPill={lightPill} />
          </Pressable>
        ))}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    padding: 3,
    minHeight: 42,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rail: { position: "absolute", left: 3, right: 3, top: 3, bottom: 3 },
  pill: { shadowColor: "#000", shadowRadius: 5, shadowOffset: { width: 0, height: 3 }, position: "absolute", top: 0, bottom: 0, borderRadius: 19 },
  item: {
    flex: 1,
    minHeight: 36,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    zIndex: 1,
  },
  label: TYPE.tabLabel,
});
export function SlotTabs(props: React.ComponentProps<typeof GlassSlotTabs>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassSlotTabs {...props} /> : <StandardSlotTabs {...props} />;
}
