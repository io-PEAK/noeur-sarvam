import { GlassButton } from "@/components/ui/glass-button";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, { FadeInUp } from "react-native-reanimated";
import {
  BellOff,
  RefreshCw,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react-native";
import { Sheet } from "@/components/ui/sheet";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { WHATS_NEW, type WhatsNewIcon, type WhatsNewNotes } from "@/data/whats-new";

const ICONS: Record<WhatsNewIcon, LucideIcon> = {
  bell: BellOff,
  refresh: RefreshCw,
  settings: SlidersHorizontal,
};

interface WhatsNewSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Defaults to the notes bundled with the running update. */
  notes?: WhatsNewNotes;
  /** The main footer button. Defaults to "Got it" and closes the sheet. */
  primaryLabel?: string;
  onPrimary?: () => void;
  /** Opens the website changelog. Omit to hide the link. */
  onOpenChangelog?: () => void;
  /** Download or check failures, shown above the main button. */
  error?: string | null;
}

/**
 * One sheet for one set of notes. Used twice: before a download with "Update now",
 * and from Settings as the quieter "Got it" receipt.
 */
export function WhatsNewSheet({
  visible,
  onClose,
  notes,
  primaryLabel = "Got it",
  onPrimary,
  onOpenChangelog,
  error,
}: WhatsNewSheetProps) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const shown = notes ?? WHATS_NEW;
  const subtitle = shown.version
    ? `Version ${shown.version}${shown.date ? ` · ${shown.date}` : ""}`
    : shown.date || undefined;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="What’s new"
      subtitle={subtitle}
      footer={
        <>
          {error ? (
            <Text
              style={[styles.error, { color: c.red }]}
              accessibilityRole="alert"
            >
              {error}
            </Text>
          ) : null}
          <GlassButton
            onPress={onPrimary ?? onClose}
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            style={({ pressed }) => [
              styles.gotIt,
              {
                backgroundColor: c.accent,
                boxShadow: c.shadow,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={[styles.gotItText, { color: c.onAccentBlue }]}>
              {primaryLabel}
            </Text>
          </GlassButton>
          {onOpenChangelog ? (
            <Pressable
              onPress={onOpenChangelog}
              accessibilityRole="link"
              accessibilityLabel="See the full changelog"
              hitSlop={8}
              style={styles.changelogHit}
            >
              <Text style={[styles.changelog, { color: c.textSecondary }]}>
                See the full changelog
              </Text>
            </Pressable>
          ) : null}
        </>
      }
    >
      <View>
        {shown.items.map((item, i) => {
          const Icon = ICONS[item.icon];
          const row = (
            <View
              style={[
                styles.item,
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: c.separator,
                },
              ]}
            >
              <View style={[styles.iconTile, { backgroundColor: c.accentLight }]}>
                <Icon size={19} color={c.lime} strokeWidth={2.2} />
              </View>
              <View style={styles.copy}>
                <Text style={[styles.itemTitle, { color: c.text }]}>{item.title}</Text>
                <Text style={[styles.itemBody, { color: c.textSecondary }]}>{item.body}</Text>
              </View>
            </View>
          );

          if (reduce) return <View key={`${item.title}-${i}`}>{row}</View>;
          return (
            <Animated.View
              key={`${item.title}-${i}`}
              entering={FadeInUp.delay(80 + i * 55).duration(240)}
            >
              {row}
            </Animated.View>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  item: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 13,
    paddingVertical: 14,
  },
  iconTile: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  copy: { flex: 1, paddingTop: 1 },
  itemTitle: { fontSize: 15, fontWeight: "600", letterSpacing: -0.2 },
  itemBody: {
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 19,
    marginTop: 3,
  },
  error: {
    fontSize: 12.5,
    fontWeight: "500",
    lineHeight: 18,
    textAlign: "center",
    marginBottom: 12,
    paddingHorizontal: 6,
  },
  gotIt: {
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  gotItText: { fontSize: 15.5, fontWeight: "600" },
  changelogHit: {
    alignSelf: "center",
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  changelog: { fontSize: 13, fontWeight: "500" },
});
