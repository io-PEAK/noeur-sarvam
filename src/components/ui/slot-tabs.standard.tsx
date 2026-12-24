import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { SLOTS, type Slot } from "@/data/slots";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/standard-typography";
import { haptics } from "@/lib/haptics";

/**
 * Segmented meal tabs shared by Home's Meals box and Analyze's meal card. One pill slides
 * between labels on a single index value.
 */

interface SlotTabsProps {
  value: Slot;
  onChange: (slot: Slot) => void;
  /** Pill colour; defaults to the surface token Home uses. */
  pillColor?: string;
  /** Track fill; defaults to the selected-surface token. */
  trackColor?: string;
  /** Light pill with dark label, matching the MacroSplit toggle. */
  lightPill?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Below this per-tab width the labels drop to 13px, so nothing ever truncates. */
const NARROW_CELL = 72;

const CELL_PCT = 100 / SLOTS.length;

export function SlotTabs({ value, onChange, pillColor, trackColor, style }: SlotTabsProps) {
  const { colors: c, isLight } = useAppTheme();
  const reduce = useReduceMotion();
  const [width, setWidth] = useState(0);
  // The active tab in cell units; the pill's geometry is a percentage of the rail, so a missed
  // layout event cannot leave it 0-wide until a remount.
  const at = useSharedValue(0);

  const indexOf = SLOTS.indexOf(value);
  // The day screen can pick a slot that isn't in the period's list; fall back to the first tab.
  const active = indexOf >= 0 ? indexOf : 0;

  useEffect(() => {
    at.value = reduce ? active : withTiming(active, { duration: 220, easing: Easing.out(Easing.cubic) });
  }, [active, reduce, at]);

  // The rail is the track inset by its padding, so one cell is exactly 1/SLOTS of it and the pill
  // lines up with the flex:1 tabs at any width.
  const pillStyle = useAnimatedStyle(() => ({
    left: `${at.value * CELL_PCT}%`,
    width: `${CELL_PCT}%`,
  }));

  // Read only to size the labels; the pill no longer depends on it.
  const cell = Math.max((width - 6) / SLOTS.length, 0);
  const fontSize = cell > 0 && cell < NARROW_CELL ? 13 : 13.5;

  return (
    <View
      accessibilityRole="tablist"
      style={[styles.track, { backgroundColor: trackColor ?? c.tabBar, borderColor: c.tabBarBorder }, style]}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
    >
      <View pointerEvents="none" style={styles.rail}>
        <Animated.View style={[styles.pill, { backgroundColor: pillColor ?? c.surface }, pillStyle]} />
      </View>
      {SLOTS.map((slot, i) => (
        <Pressable
          key={slot}
          onPress={() => {
            haptics.select();
            onChange(slot);
          }}
          accessibilityRole="tab"
          accessibilityState={{ selected: i === active }}
          style={styles.item}
        >
          <Text
            numberOfLines={1}
            style={[
              styles.label,
              { fontSize, color: i === active ? c.text : isLight ? c.textSecondary : c.textTertiary },
            ]}
          >
            {slot}
          </Text>
        </Pressable>
      ))}
    </View>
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
  pill: { position: "absolute", top: 0, bottom: 0, borderRadius: 19 },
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