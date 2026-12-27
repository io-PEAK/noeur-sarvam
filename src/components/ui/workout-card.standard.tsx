import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { Dumbbell, Pencil } from "lucide-react-native";
import { Card } from "@/components/ui/card";
import { RowFill, TickBox } from "@/components/ui/plan-row";
import { WorkoutCoachButton } from "@/components/ui/workout-coach-button";
import { useAppTheme } from "@/theme/theme-context";

export interface WorkoutCardItem {
  id: string;
  text: string;
  group?: string;
  done: boolean;
  missed: boolean;
  /** The first row of its group, so the group label only prints once. */
  first: boolean;
  /** True when the rows carry group labels at all. */
  labelled: boolean;
}

interface WorkoutCardProps {
  title: string;
  subtitle: string;
  /** The session's exercises. Empty for a rest day. */
  items?: WorkoutCardItem[];
  /** A rest day: no ticks, one muted line pointing at the pencil. */
  rest?: boolean;
  onEdit: () => void;
  onToggle?: (id: string) => void;
}

/**
 * The day's session card. A rest day uses the same card and header with no ticks, so the two
 * variants never drift apart.
 */
export function WorkoutCard({ title, subtitle, items = [], rest, onEdit, onToggle }: WorkoutCardProps) {
  const { colors: c } = useAppTheme();
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.mark, { backgroundColor: c.backgroundElement }]}>
          <Dumbbell size={17} color={c.textSecondary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: c.text }]}>{title}</Text>
          {subtitle ? <Text style={[styles.subtitle, { color: c.textSecondary }]}>{subtitle}</Text> : null}
        </View>
        {!rest && items.length > 0 ? <WorkoutCoachButton title={title} items={items} onToggle={onToggle} /> : null}
        <Pressable
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${title.toLowerCase()}`}
          hitSlop={10}
          style={({ pressed }) => [styles.edit, { backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement }]}
        >
          <Pencil size={15} color={c.textSecondary} />
        </Pressable>
      </View>

      {rest ? (
        <Pressable
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel="Add a workout"
          style={({ pressed }) => [styles.row, styles.restRow, styles.rowBleed, { borderColor: c.separator, opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.restText, { color: c.textSecondary }]}>Add a workout</Text>
        </Pressable>
      ) : (
        items.map((item, index) => {
          // The last row's wash must cover the card's padding too, or the bottom stays white.
          const bleed = index === items.length - 1 && item.done;
          return (
          <Pressable
            key={item.id}
            onPress={() => onToggle?.(item.id)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.done }}
            accessibilityLabel={`${item.text}, ${item.done ? "done" : item.missed ? "missed" : "not done"}`}
            style={[styles.row, bleed && styles.rowBleed, { borderColor: c.separator }]}
          >
            <RowFill done={item.done} missed={item.missed} />
            {/* The group column is reserved so the exercise text lines up with the meal text in
                the card above; a label can never widen it. */}
            {item.labelled && item.first && item.group ? (
              <View style={styles.groupCell}>
                <Text numberOfLines={1} style={[styles.group, { color: c.textTertiary }]}>
                  {item.group}
                </Text>
              </View>
            ) : (
              <View style={styles.groupBlank} />
            )}
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.exercise,
                  { color: c.text, textDecorationLine: item.done ? "line-through" : "none", opacity: item.done ? 0.6 : 1 },
                ]}
              >
                {item.text}
              </Text>
            </View>
            <TickBox done={item.done} missed={item.missed} />
          </Pressable>
          );
        })
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 14, gap: 0, overflow: "hidden" },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 14 },
  mark: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 17, fontWeight: "600", letterSpacing: -0.3 },
  subtitle: { fontSize: 12, fontWeight: "500", marginTop: 3 },
  edit: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginHorizontal: -18,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  restRow: { alignItems: "center", justifyContent: "center" },
  /** Covers the card's 18px bottom padding once the last exercise is done. */
  rowBleed: { marginBottom: -18, paddingBottom: 30 },
  groupCell: { width: 36, flexShrink: 0 },
  group: { fontSize: 11.5, fontWeight: "700", letterSpacing: 0.2, lineHeight: 16, textAlign: "center" },
  groupBlank: { width: 36, flexShrink: 0 },
  exercise: { fontSize: 14.5, fontWeight: "400", lineHeight: 20 },
  restText: { width: "100%", fontSize: 14.5, fontWeight: "400", lineHeight: 20, textAlign: "center" },
});
