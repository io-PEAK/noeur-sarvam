import StandardScreen from "@/components/standard/saved";
import React, { useCallback, useEffect, useState } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Star } from "lucide-react-native";
import { useAppTheme } from "@/theme/theme-context";
import { MealPreviewSheet, useSavedMeals, type MealPreview } from "@/components/your-meals";
import { BackButton } from "@/components/ui/back-button";
import { ClipViewport, useClipInset } from "@/components/ui/clip-viewport";
import { PageWash } from "@/components/ui/screen";
import { FoodImage } from "@/components/ui/food-image";
import { RingedCard } from "@/components/ui/ringed-card";
import { haptics } from "@/lib/haptics";
import { LIST_ITEM_NAME, TYPE } from "@/constants/typography";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";
import type { FavouriteMeal } from "@/data/favourite-meals";

const kcalText = (kcal: number) => Math.round(kcal).toLocaleString("en-US");

/** Saved meals as their own page: one card, a count, and a star that removes a meal. */
function SavedScreen() {
  const { colors: c, isLight } = useAppTheme();
  const { favourites, toggleSave } = useSavedMeals();
  const [preview, setPreview] = useState<MealPreview | null>(null);
  const { from } = useLocalSearchParams<{ from?: string }>();
  const clipInset = useClipInset();

  const close = useCallback(() => {
    if (from === "food") router.replace("/food");
    else if (router.canGoBack()) router.back();
    else router.replace("/food");
  }, [from]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [close]);

  const countLabel = favourites.length === 1 ? "1 meal" : `${favourites.length} meals`;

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
            Saved
          </Text>
          <View style={styles.circle} />
        </View>

        <ClipViewport style={[styles.flex, { marginHorizontal: clipInset }]}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.scroll, favourites.length === 0 && styles.emptyScroll]}
          >
            {favourites.length === 0 ? (
              <View style={styles.empty}>
                <View style={styles.emptyIconSlot}>
                  <View style={[styles.emptyIcon, { backgroundColor: c.backgroundElement }]}>
                    <Star size={26} color={c.textTertiary} strokeWidth={2} />
                  </View>
                </View>
                <Text style={[styles.emptyTitle, { color: c.text }]}>Nothing saved</Text>
                <Text style={[styles.emptyBody, { color: c.textSecondary }]}>
                  Star a meal and it stays here, ready to log again.
                </Text>
              </View>
            ) : (
              <>
                <Text style={[styles.count, { color: c.textSecondary }]}>{countLabel}</Text>
                <RingedCard
                  radius={22}
                  color={c.separator}
                  style={[styles.card, { backgroundColor: c.surface }]}
                >
                  {favourites.map((meal, index) => (
                    <View key={meal.id}>
                      {index > 0 ? <View style={[styles.divider, { backgroundColor: c.separator }]} /> : null}
                      <SavedRow
                        meal={meal}
                        onOpen={() => {
                          haptics.light();
                          setPreview({ name: meal.name, entries: meal.entries });
                        }}
                        onUnsave={() => void toggleSave(meal.entries)}
                        c={c}
                      />
                    </View>
                  ))}
                </RingedCard>
              </>
            )}
          </ScrollView>
        </ClipViewport>
      </SafeAreaView>

      <MealPreviewSheet preview={preview} onClose={() => setPreview(null)} />
    </View>
  );
}

function SavedRow({
  meal,
  onOpen,
  onUnsave,
  c,
}: {
  meal: FavouriteMeal;
  onOpen: () => void;
  onUnsave: () => void;
  c: ReturnType<typeof useAppTheme>["colors"];
}) {
  const kcal = meal.entries.reduce((sum, entry) => sum + entry.kcal, 0);
  const foods = meal.entries.length;
  const meta = foods > 1 ? `${kcalText(kcal)} kcal · ${foods} foods` : `${kcalText(kcal)} kcal`;
  const icon = meal.entries[0]?.title ?? meal.name;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${meal.name}, ${meta}`}
        accessibilityHint="Shows the foods. Nothing is logged until you confirm."
        style={({ pressed }) => [styles.rowMain, { opacity: pressed ? 0.72 : 1 }]}
      >
        <FoodImage name={icon} size={40} radius={13} />
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, { color: c.text }]} numberOfLines={2}>
            {meal.name}
          </Text>
          <Text style={[styles.rowMeta, { color: c.textSecondary }]} numberOfLines={1}>
            {meta}
          </Text>
        </View>
      </Pressable>
      <Pressable
        onPress={onUnsave}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${meal.name} from saved meals`}
        hitSlop={4}
        style={styles.star}
      >
        <Star size={18} color={c.amber} fill={c.amber} strokeWidth={2.2} />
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
    paddingTop: 18,
    paddingBottom: 48,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  count: { ...TYPE.label, paddingHorizontal: 4, marginBottom: 10 },
  card: { borderRadius: 22, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: 12, paddingRight: 2 },
  rowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
  },
  rowText: { flex: 1, minWidth: 0, gap: 3 },
  rowTitle: LIST_ITEM_NAME,
  rowMeta: { fontSize: 12.5, fontWeight: "500" },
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
});

export default function ThemedScreen() {
  const { colors } = useAppTheme();
  return colors.glass ? <SavedScreen /> : <StandardScreen />;
}
