import React from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated from "react-native-reanimated";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { useAppTheme } from "@/theme/theme-context";

/**
 * Floating surface behind the app's dropdowns: the chat header menu and the composer's attachment
 * picker. One component: lifted panel, visible edge, compact rows, a hairline fence before the
 * destructive row. Icons take an optional tint; red ink marks only actions that remove something.
 */

interface MenuPanelProps {
  children: React.ReactNode;
  /** Handed the panel so a menu can move screen-reader focus inside when it opens. */
  innerRef?: React.Ref<View>;
  onEscape?: () => void;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}

export function MenuPanel({ children, innerRef, onEscape, accessibilityLabel, style }: MenuPanelProps) {
  const { colors: c, isLight } = useAppTheme();
  return (
    <Animated.View
      ref={innerRef}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="menu"
      accessibilityViewIsModal
      onAccessibilityEscape={onEscape}
      style={[
        styles.panel,
        {
          backgroundColor: c.surfaceElevated,
          borderColor: c.separator,
          // Two layers — a contact shadow plus a soft lift. Fabric boxShadow instead of
          // elevation: elevation doesn't follow the entry fade on Android, so it would
          // flash in before the panel and linger while it fades out.
          boxShadow: isLight
            ? "0px 2px 4px rgba(11,18,30,0.10), 0px 12px 26px rgba(11,18,30,0.16)"
            : "0px 2px 4px rgba(0,0,0,0.45), 0px 12px 26px rgba(0,0,0,0.50)",
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

interface MenuItemProps {
  /** Lucide glyph; drawn small and quiet by default, the label carries the meaning. */
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  /** Tints the glyph so side-by-side actions stay tellable apart. The destructive row
      ignores it and always inks red. */
  iconColor?: string;
  /** The one row that removes something: red ink, red glyph. */
  destructive?: boolean;
  disabled?: boolean;
  /** Quiet right-side value, e.g. the current choice. Kept short so the label keeps its room. */
  hint?: string;
  /** Marks a row that opens a submenu instead of acting immediately. */
  chevron?: boolean;
}

export function MenuItem({
  icon: Icon,
  label,
  onPress,
  iconColor,
  destructive,
  disabled,
  hint,
  chevron,
}: MenuItemProps) {
  const { colors: c } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={hint ? `${label}, ${hint}` : label}
      style={({ pressed }) => [
        styles.item,
        disabled && styles.itemOff,
        pressed && { backgroundColor: destructive ? c.redSoft : c.backgroundElement },
      ]}
    >
      <Icon size={18} color={destructive ? c.red : iconColor ?? c.textSecondary} strokeWidth={2.1} />
      <Text style={[styles.label, { color: destructive ? c.red : c.text }]} numberOfLines={1}>
        {label}
      </Text>
      {hint ? (
        <Text style={[styles.hint, { color: c.textTertiary }]} numberOfLines={1}>
          {hint}
        </Text>
      ) : null}
      {chevron ? <ChevronRight size={14} color={c.textTertiary} strokeWidth={2.2} /> : null}
    </Pressable>
  );
}

/** Hairline between a menu's groups; the destructive row sits past it. */
export function MenuSeparator() {
  const { colors: c } = useAppTheme();
  return <View style={[styles.separator, { backgroundColor: c.separator }]} />;
}

const styles = StyleSheet.create({
  panel: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 5,
    zIndex: 2,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 10,
    paddingVertical: 11,
    borderRadius: 11,
  },
  /** An action that exists but has nothing to act on yet (clearing an empty thread). */
  itemOff: { opacity: 0.45 },
  label: { fontSize: 14.5, fontWeight: "600", flex: 1 },
  hint: { fontSize: 12.5, fontWeight: "500" },
  separator: { height: StyleSheet.hairlineWidth, marginHorizontal: 8, marginVertical: 5 },
});
