import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackButton } from "@/components/ui/back-button";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/typography";

interface PageHeaderProps {
  title: string;
  onBack: () => void;
  /** A small tag under the title, like "Today". */
  tag?: string;
  /** Optional content for the right slot (a "Copy this day to…" button, etc.). */
  right?: React.ReactNode;
}

/**
 * Header for every full page under Plans: tinted round back button, page title, optional right
 * action. Replaces the tab dock's chrome so these pages read as stack screens.
 */
export function PageHeader({ title, onBack, tag, right }: PageHeaderProps) {
  const { colors: c } = useAppTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 6 }]}>
      <View style={styles.row}>
        <BackButton
          onPress={onBack}
        />
        <View style={styles.titleWrap}>
          <Text style={[styles.title, { color: c.text }]}>{title}</Text>
          {tag ? <Text style={[styles.tag, { color: c.textSecondary }]}>{tag}</Text> : null}
        </View>
        <View style={styles.right}>{right}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  titleWrap: { flex: 1 },
  title: { fontSize: 24, fontWeight: "600", letterSpacing: -0.4 },
  tag: { ...TYPE.label, marginTop: 1 },
  right: { flexDirection: "row", alignItems: "center", gap: 8 },
});
