import StandardScreen from "@/components/standard/history";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useState } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Star, UtensilsCrossed } from "lucide-react-native";
import { useAppTheme } from "@/theme/theme-context";
import { todayKey, useNutrition, type PlannedMeal } from "@/data/nutrition-context";
import { MealPreviewSheet, useSavedMeals, type MealPreview } from "@/components/your-meals";
import { BackButton } from "@/components/ui/back-button";
import { ClipViewport, useClipInset } from "@/components/ui/clip-viewport";
import { PageWash } from "@/components/ui/screen";
import { FoodImage } from "@/components/ui/food-image";
import { RingedCard } from "@/components/ui/ringed-card";
import { entryIconName, entryName } from "@/lib/recent-meals";
import { haptics } from "@/lib/haptics";
import { LIST_ITEM_NAME, TYPE } from "@/constants/typography";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";

/** How many days the page reads back. */
const RECENT_DAYS = 7;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Move a YYYY-MM-DD key by whole days, using local noon so DST can't skip a date. */
function shiftDay(key: string, delta: number): string {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, (month ?? 1) - 1, day ?? 1, 12);
  date.setDate(date.getDate() + delta);
  return todayKey(date);
}

/** "Today", "Yesterday", or the weekday and date — "Wed, 3 Dec". */
function dayLabel(key: string, today: string): string {
  if (key === today) return "Today";
  if (key === shiftDay(today, -1)) return "Yesterday";
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, (month ?? 1) - 1, day ?? 1, 12);
  return `${WEEKDAYS[date.getDay()]}, ${day} ${MONTHS[(month ?? 1) - 1]}`;
}

const kcalText = (kcal: number) => Math.round(kcal).toLocaleString("en-US");

/**
 * The last week's diary, grouped by day. Rows open the same confirm sheet as Saved; nothing is
 * written until Log is pressed.
 */
function HistoryScreen() {
  const { colors: c, isLight } = useAppTheme();
  const { history, mealsFor, today } = useNutrition();
  const { savedCopyOf, toggleSave } = useSavedMeals();
  const [preview, setPreview] = useState<MealPreview | null>(null);
  // Tab that opened this page. A tab navigator has no real back stack, so router.back() would
  // land on the first tab instead.
  const { from } = useLocalSearchParams<{ from?: string }>();
  const clipInset = useClipInset();

  const close = useCallback(() => {
    if (from === "food") router.replace("/food");
    else if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [from]);

  // Hardware back follows the same path as the round button.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [close]);

  const cutoff = shiftDay(today, -(RECENT_DAYS - 1));
  const days = history
    .filter((d) => d.date >= cutoff)
    .reverse()
    .map((d) => ({
      date: d.date,
      label: dayLabel(d.date, today),
      kcal: d.kcal,
      items: mealsFor(d.date),
    }));

  const total = days.reduce((sum, d) => sum + d.kcal, 0);

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      <PageWash />
      {!c.glass && !isLight && (
        <LinearGradient
          colors={[c.wash, c.background, c.background]}
          locations={[0, 0.45, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      )}
      <SafeAreaView style={styles.flex} edges={["top", "left", "right"]}>
        <View style={styles.topBar}>
          <BackButton onPress={close} />
          <Text style={[styles.topTitle, { color: c.text }]} accessibilityRole="header">
            History
          </Text>
          <View style={styles.circle} />
        </View>

        <ClipViewport style={[styles.flex, { marginHorizontal: clipInset }]}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.scroll, days.length === 0 && styles.emptyScroll]}
          >
            {days.length === 0 ? (
              <View style={styles.empty}>
                <View style={styles.emptyIconSlot}>
                  <View style={[styles.emptyIcon, { backgroundColor: c.backgroundElement }]}>
                    <UtensilsCrossed size={26} color={c.textTertiary} strokeWidth={2} />
                  </View>
                </View>
                <Text style={[styles.emptyTitle, { color: c.text }]}>Nothing in the last 7 days</Text>
                <Text style={[styles.emptyBody, { color: c.textSecondary }]}>
                  Foods you log will show up here, grouped by day.
                </Text>
                <GlassButton
                  onPress={() => {
                    haptics.light();
                    router.replace("/food");
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Log food"
                  style={({ pressed }) => [
                    styles.emptyBtn,
                    { backgroundColor: c.accent, opacity: pressed ? 0.88 : 1 },
                  ]}
                >
                  <Text style={[styles.emptyBtnText, { color: c.onAccentBlue }]}>Log food</Text>
                </GlassButton>
              </View>
            ) : (
              <>
                <View style={styles.summary}>
                  <Text style={[styles.summaryTitle, { color: c.text }]}>Last 7 days</Text>
                  <Text style={[styles.summaryMeta, { color: c.textSecondary }]} numberOfLines={1}>
                    {kcalText(total)} kcal
                  </Text>
                </View>

                {days.map((day) => (
                  <View key={day.date} style={styles.group}>
                    <View style={styles.groupHead}>
                      <Text style={[styles.groupDay, { color: c.text }]}>{day.label}</Text>
                      <Text style={[styles.groupKcal, { color: c.textSecondary }]}>
                        {kcalText(day.kcal)} kcal
                      </Text>
                    </View>
                    <RingedCard
                      radius={22}
                      color={c.separator}
                      style={[styles.groupCard, { backgroundColor: c.surface }]}
                    >
                      {day.items.map((item, i) => (
                        <View key={item.id}>
                          {i > 0 ? (
                            <View style={[styles.divider, { backgroundColor: c.separator }]} />
                          ) : null}
                          <HistoryRow
                            item={item}
                            saved={!!savedCopyOf([item])}
                            onOpen={() => {
                              haptics.light();
                              setPreview({
                                name: item.title,
                                entries: [item],
                                slot: item.label,
                                today: true,
                                loggedAt: item.loggedAt,
                              });
                            }}
                            onToggleSave={() => void toggleSave([item])}
                            c={c}
                          />
                        </View>
                      ))}
                    </RingedCard>
                  </View>
                ))}
              </>
            )}
          </ScrollView>
        </ClipViewport>
      </SafeAreaView>

      <MealPreviewSheet preview={preview} onClose={() => setPreview(null)} />
    </View>
  );
}

function HistoryRow({
  item,
  saved,
  onOpen,
  onToggleSave,
  c,
}: {
  item: PlannedMeal;
  saved: boolean;
  onOpen: () => void;
  onToggleSave: () => void;
  c: ReturnType<typeof useAppTheme>["colors"];
}) {
  // Keep the plate's full text; cutting at the first comma named a three-food meal after its eggs.
  // A single dish drops its portion, which the confirm sheet shows.
  const title = entryName(item.title);
  // Rows keep the clock time they were saved at; logs from before timestamps existed have none.
  const clock = item.loggedAt
    ? new Date(item.loggedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : null;
  // Day headers already carry the calories, so rows show only the meal and the time.
  const meta = [item.label, clock].filter(Boolean).join(" · ");
  const spoken = `${title}, ${item.label}${clock ? `, ${clock}` : ""}`;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={spoken}
        accessibilityHint="Shows the foods. Nothing is logged until you confirm."
        style={({ pressed }) => [styles.rowMain, { opacity: pressed ? 0.72 : 1 }]}
      >
        <FoodImage source={item.image} name={entryIconName(item.title)} size={40} radius={13} />
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, { color: c.text }]} numberOfLines={1} ellipsizeMode="tail">
            {title}
          </Text>
          <Text style={[styles.rowMeta, { color: c.textSecondary }]} numberOfLines={1}>
            {meta}
          </Text>
        </View>
      </Pressable>
      <Pressable
        onPress={onToggleSave}
        accessibilityRole="button"
        accessibilityLabel={saved ? `Remove ${title} from saved meals` : `Save ${title}`}
        accessibilityState={{ selected: saved }}
        hitSlop={4}
        style={styles.star}
      >
        <Star
          size={18}
          color={saved ? c.amber : c.textTertiary}
          fill={saved ? c.amber : "transparent"}
          strokeWidth={saved ? 2.2 : 2}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 12,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  topTitle: { ...TYPE.topBarTitle },
  circle: { width: HEADER_BUTTON_SIZE, height: HEADER_BUTTON_SIZE },
  scroll: {
    paddingTop: 10,
    paddingBottom: 48,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  summary: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 4,
    paddingTop: 6,
    paddingBottom: 2,
  },
  summaryTitle: { fontSize: 24, fontWeight: "600", letterSpacing: -0.5 },
  summaryMeta: { flexShrink: 1, fontSize: 13.5, fontWeight: "500", textAlign: "right" },
  group: { marginTop: 26 },
  groupHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    marginBottom: 10,
  },
  groupDay: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
  groupKcal: { ...TYPE.meta },
  groupCard: {
    borderRadius: 22,
    overflow: "hidden",
  },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: 12, paddingRight: 2 },
  rowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
  },
  rowText: { flex: 1, minWidth: 0, gap: 3 },
  rowTitle: LIST_ITEM_NAME,
  rowMeta: { fontSize: 12, fontWeight: "500" },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 64 },
  star: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  emptyScroll: { flexGrow: 1, justifyContent: "center", paddingTop: 0, paddingBottom: 0 },
  empty: { alignItems: "center", paddingHorizontal: 24 },
  /** The icon hangs above the copy, so the text block alone is what centers. */
  emptyIconSlot: {
    position: "absolute",
    bottom: "100%",
    left: 0,
    right: 0,
    alignItems: "center",
    marginBottom: 18,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { ...TYPE.emptyTitle },
  emptyBody: { ...TYPE.emptyBody, marginTop: 6, maxWidth: 260 },
  emptyBtn: {
    marginTop: 22,
    height: 46,
    paddingHorizontal: 24,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBtnText: { fontSize: 15.5, fontWeight: "600" },
});

export default function ThemedScreen() {
  const { colors } = useAppTheme();
  return colors.glass ? <HistoryScreen /> : <StandardScreen />;
}
