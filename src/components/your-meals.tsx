import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { Utensils } from "lucide-react-native";
import { useAppTheme } from "@/theme/theme-context";
import { useNutrition } from "@/data/nutrition-context";
import { useFavouriteMeals, type FavouriteEntry, type FavouriteMeal } from "@/data/favourite-meals";
import { slotForNow } from "@/data/meals";
import { displayFoodName, entryIconName, entryName, foodAmount, mealTitle, plateParts } from "@/lib/recent-meals";
import { Sheet } from "@/components/ui/sheet";
import { FoodImage } from "@/components/ui/food-image";
import { Tick } from "@/components/ui/tick";
import { useToast } from "@/components/ui/toast-provider";
import { haptics } from "@/lib/haptics";
import { LIST_ITEM_NAME, TYPE } from "@/constants/typography";
import { estimateFood } from "@/lib/nutrition-estimator";

/** A meal the user opened. Nothing is written until they press Log. */
export type MealPreview = {
  /** The whole entry, for the receipt and the button's accessibility label. */
  name: string;
  entries: FavouriteEntry[];
  /** The slot to log into. Omitted for a saved meal, which goes to the current slot. */
  slot?: string;
  /** Opened from the diary, so the log lands on today. */
  today?: boolean;
  /** Epoch ms the entry was written, when it came from the diary. */
  loggedAt?: number;
};

/** "≈72 g" → "72 g serving". Richer portions keep their own wording. */
function servingLabel(title: string): string | null {
  const amount = foodAmount(title);
  if (!amount) return null;
  const cleaned = amount.replace(/^≈\s*/, "").trim();
  const grams = cleaned.match(/^(\d+(?:\.\d+)?)\s*g$/i);
  if (grams) return `${grams[1]} g serving`;
  return cleaned;
}

const kcalText = (kcal: number) => Math.round(kcal).toLocaleString("en-US");

/**
 * How a plate's total splits across its foods, in proportion to each food's own cost: the plate
 * was logged as one number, so a subset takes its share; weighting by the estimator keeps "4
 * rotis" from being half of "1 bowl dal". Unpriced foods borrow the average of priced ones.
 */
function partWeights(parts: string[]): number[] {
  const estimates = parts.map((part) => estimateFood(part)?.kcal ?? 0);
  const priced = estimates.filter((kcal) => kcal > 0);
  const fallback = priced.length ? priced.reduce((sum, kcal) => sum + kcal, 0) / priced.length : 1;
  const weights = estimates.map((kcal) => (kcal > 0 ? kcal : fallback));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return weights.map((weight) => weight / sum);
}

/** Selection is keyed by the open preview, so a different meal always starts fully ticked. */
const NO_SKIPS: ReadonlySet<number> = new Set();

/**
 * The round tick on a plate row. Shared with the diary's selection mode so a tick looks the same
 * wherever a food is picked; only its size changes.
 */
function PickMark({ on }: { on: boolean }) {
  return <Tick on={on} />;
}

/**
 * Saved meals and the single star toggle, shared by the Saved page and History so a save made in
 * either place shows up in both.
 */
export function useSavedMeals() {
  const { meals: favourites, addFavourite, removeFavourite } = useFavouriteMeals();
  const toast = useToast();
  // The receipt still on screen for a food, so unsaving it can take the Saved card back.
  const saveToast = useRef(new Map<string, string>());

  /** The saved copy of a meal, matched by its foods. The row title is only a label. */
  const savedCopyOf = (entries: FavouriteEntry[]): FavouriteMeal | undefined =>
    favourites.find(
      (f) => f.entries.length === entries.length && f.entries.every((e, i) => e.title === entries[i]?.title),
    );

  const toggleSave = async (entries: FavouriteEntry[]) => {
    haptics.light();
    const key = entries.map((e) => e.title).join("\n");
    const previous = saveToast.current.get(key);
    if (previous) toast.dismiss(previous);
    const copy = savedCopyOf(entries);
    const id = toast.success(
      copy
        ? {
            title: "Removed from saved",
            body: "Nothing in today’s log changed.",
            placement: "top",
            overOverlay: true,
          }
        : {
            title: "Saved",
            body: "Find it in Saved.",
            placement: "top",
            overOverlay: true,
          },
    );
    saveToast.current.set(key, id);
    if (copy) await removeFavourite(copy.id);
    else await addFavourite(mealTitle(entries.map((e) => e.title)), entries);
  };

  return { favourites, savedCopyOf, toggleSave };
}

/**
 * The confirm sheet shared by Saved and History. A plate holding several foods lists every one
 * rather than naming only the first.
 */
export function MealPreviewSheet({
  preview,
  onClose,
  onLogged,
}: {
  preview: MealPreview | null;
  onClose: () => void;
  onLogged?: () => void;
}) {
  const { colors: c } = useAppTheme();
  const { logCustomFood } = useNutrition();
  const toast = useToast();
  // Foods the user has unticked. A plate is one diary entry, so leaving one out means writing the
  // rest as their own entries at their share of the plate's total.
  const [skip, setSkip] = useState<{ preview: MealPreview; ids: Set<number> } | null>(null);
  // The preview the sheet shows. When the parent clears it, keep the last one for the length of the
  // close so the panel fades out with its foods on screen.
  const [held, setHeld] = useState<MealPreview | null>(null);
  const shown = preview ?? held;

  const single = shown?.entries.length === 1 ? shown.entries[0] : null;
  const parts = single ? plateParts(single.title) : null;
  const plate = !!parts;
  const total = shown ? Math.round(shown.entries.reduce((sum, e) => sum + e.kcal, 0)) : 0;
  const count = shown?.entries.length ?? 0;
  const serving = single ? servingLabel(single.title) : null;

  const weights = parts ? partWeights(parts) : null;
  const skipped = skip?.preview === shown ? skip.ids : NO_SKIPS;
  const kept = parts ? parts.map((_, i) => i).filter((i) => !skipped.has(i)) : [];
  const keptShare = weights
    ? weights.reduce((sum, weight, i) => (skipped.has(i) ? sum : sum + weight), 0)
    : 1;
  const plateKcal = single ? Math.round(single.kcal * keptShare) : 0;

  const togglePart = (index: number) => {
    if (!preview) return;
    haptics.light();
    setSkip((current) => {
      const base = current?.preview === preview ? current.ids : NO_SKIPS;
      const next = new Set(base);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return { preview, ids: next };
    });
  };

  const buttonLabel = parts
    ? kept.length === 0
      ? "Select a food"
      : kept.length === parts.length
        ? "Log meal"
        : `Log ${kept.length} ${kept.length === 1 ? "food" : "foods"}`
    : count > 1
      ? `Log ${count} foods`
      : "Log food";
  const heading = single && !plate ? "Confirm food" : "Confirm meal";

  // Capture the content before the parent clears it; the shell calls `forget` after the fade, so a
  // fresh sheet never inherits the old meal.
  const dismiss = useCallback(() => {
    if (preview) setHeld(preview);
    onClose();
  }, [preview, onClose]);
  const forget = useCallback(() => setHeld(null), []);

  const log = () => {
    if (!preview) return;
    const slot = preview.slot ?? slotForNow();

    if (parts && single && weights) {
      if (!kept.length) return;
      haptics.success();
      if (kept.length === parts.length) {
        // Everything is ticked: keep the plate whole, exactly as it was logged.
        logCustomFood({ ...single, slot, source: "manual" });
      } else {
        for (const i of kept) {
          const share = weights[i] ?? 0;
          logCustomFood({
            title: parts[i] ?? "",
            kcal: Math.round(single.kcal * share),
            protein: Math.round(single.protein * share * 10) / 10,
            carbs: Math.round(single.carbs * share * 10) / 10,
            fat: Math.round(single.fat * share * 10) / 10,
            slot,
            source: "manual",
          });
        }
      }
      toast.success({
        title: kept.length === parts.length ? "Meal logged" : "Logged",
        body: `${kept.length} ${kept.length === 1 ? "food" : "foods"}, ${kcalText(plateKcal)} kcal, ${slot}`,
      });
      dismiss();
      onLogged?.();
      return;
    }

    haptics.success();
    for (const e of preview.entries) logCustomFood({ ...e, slot, source: "manual" });
    const body =
      preview.entries.length > 1
        ? `${count} ${count === 1 ? "food" : "foods"}, ${kcalText(total)} kcal, ${slot}`
        : `${displayFoodName(preview.name)}, ${kcalText(total)} kcal, ${slot}`;
    toast.success({
      title: preview.entries.length > 1 ? "Meal logged" : "Logged",
      body,
    });
    onClose();
    onLogged?.();
  };

  return (
    <Sheet
      visible={preview !== null}
      onClose={dismiss}
      onClosed={forget}
      title={heading}
      header={
        <Text style={[styles.confirmTitle, { color: c.text }]} accessibilityRole="header">
          {heading}
        </Text>
      }
      footer={
        shown ? (
          <GlassButton
            onPress={log}
            disabled={plate && kept.length === 0}
            accessibilityRole="button"
            accessibilityLabel={buttonLabel}
            style={({ pressed }) => [
              styles.logBtn,
              {
                backgroundColor: c.accent,
                opacity: plate && kept.length === 0 ? 0.45 : pressed ? 0.88 : 1,
              },
            ]}
          >
            <Text style={[styles.logText, { color: c.onAccentBlue }]}>{buttonLabel}</Text>
          </GlassButton>
        ) : null
      }
    >
      {parts && single ? (
        <View style={styles.confirm}>
          <View style={[styles.itemsCard, { backgroundColor: c.surface }]}>
            {parts.map((part, i) => {
              const on = !skipped.has(i);
              return (
                <Pressable
                  key={`${part}-${i}`}
                  onPress={() => togglePart(i)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={part}
                  accessibilityHint="Leave it unticked to log the rest of the meal without it."
                  style={({ pressed }) => [
                    styles.item,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator },
                    { opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  <FoodImage name={part} size={36} radius={12} />
                  <Text
                    style={[styles.partText, { color: on ? c.text : c.textTertiary }]}
                    numberOfLines={2}
                  >
                    {part}
                  </Text>
                  <PickMark on={on} />
                </Pressable>
              );
            })}
          </View>
          <KcalCard kcal={plateKcal} slot={shown?.slot} today={shown?.today} loggedAt={shown?.loggedAt} />
        </View>
      ) : single ? (
        <View style={styles.confirm}>
          <View style={[styles.singleCard, { backgroundColor: c.surface }]}>
            <FoodImage name={displayFoodName(single.title)} size={56} radius={18} />
            <View style={styles.singleMain}>
              <Text style={[styles.foodTitle, { color: c.text }]}>{displayFoodName(single.title)}</Text>
              {serving ? (
                <Text style={[styles.serving, { color: c.textSecondary }]}>{serving}</Text>
              ) : null}
            </View>
          </View>
          <KcalCard kcal={single.kcal} slot={shown?.slot} today={shown?.today} loggedAt={shown?.loggedAt} />
        </View>
      ) : shown ? (
        <View style={styles.confirm}>
          <View style={[styles.itemsCard, { backgroundColor: c.surface }]}>
            {shown.entries.map((e, i) => {
              const amount = foodAmount(e.title);
              return (
                <View
                  key={`${e.title}-${i}`}
                  style={[
                    styles.item,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator },
                  ]}
                >
                  <FoodImage name={entryIconName(e.title)} size={36} radius={12} />
                  <View style={styles.itemMain}>
                    <Text style={[styles.itemName, { color: c.text }]} numberOfLines={1}>
                      {entryName(e.title)}
                    </Text>
                    {amount ? (
                      <Text style={[styles.itemAmount, { color: c.textSecondary }]} numberOfLines={1}>
                        {amount}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[styles.itemKcal, { color: c.textSecondary }]}>{kcalText(e.kcal)} kcal</Text>
                </View>
              );
            })}
          </View>
          <KcalCard kcal={total} slot={shown.slot} today={shown.today} loggedAt={shown.loggedAt} />
        </View>
      ) : null}
    </Sheet>
  );
}

function KcalCard({
  kcal,
  slot,
  today,
  loggedAt,
}: {
  kcal: number;
  slot?: string;
  today?: boolean;
  loggedAt?: number;
}) {
  const { colors: c } = useAppTheme();
  const time = loggedAt
    ? new Date(loggedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : null;
  return (
    <View style={[styles.kcalCard, { backgroundColor: c.surface }]}>
      <Text>
        <Text style={[styles.kcalNum, { color: c.text }]}>{kcalText(kcal)}</Text>
        <Text style={[styles.kcalUnit, { color: c.text }]}> kcal</Text>
      </Text>
      {slot || today || time ? (
        <View style={styles.kcalMeta}>
          {slot || time ? (
            <View style={styles.slotRow}>
              {slot ? <Utensils size={14} color={c.textSecondary} strokeWidth={2} /> : null}
              <Text style={[styles.context, { color: c.textSecondary }]}>
                {[slot, time].filter(Boolean).join(" · ")}
              </Text>
            </View>
          ) : (
            <View />
          )}
          {today ? <Text style={[styles.context, { color: c.textSecondary }]}>Today</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  confirmTitle: { fontSize: 17, fontWeight: "600", letterSpacing: -0.2 },
  confirm: { gap: 16, paddingTop: 4 },
  partText: { ...LIST_ITEM_NAME, flex: 1, minWidth: 0 },
  singleCard: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 18, padding: 14 },
  singleMain: { flex: 1, minWidth: 0, gap: 3 },
  foodTitle: { fontSize: 26, fontWeight: "600", letterSpacing: -0.4 },
  serving: { fontSize: 15, fontWeight: "500" },
  itemsCard: { borderRadius: 18, paddingHorizontal: 14 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  itemMain: { flex: 1, minWidth: 0, gap: 2 },
  itemName: LIST_ITEM_NAME,
  itemAmount: { fontSize: 12.5, fontWeight: "500" },
  itemKcal: { ...TYPE.label },
  kcalCard: { borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, gap: 10 },
  kcalNum: { fontSize: 28, fontWeight: "700", letterSpacing: -0.6 },
  kcalUnit: { fontSize: 17, fontWeight: "500" },
  kcalMeta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  slotRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  context: { fontSize: 14, fontWeight: "400" },
  logBtn: { height: 52, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  logText: { fontSize: 18, fontWeight: "600" },
});
