import { GlassButton } from "@/components/ui/glass-button";
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import {
  ChartColumn,
  Droplet,
  Dumbbell,
  Flame,
  Leaf,
  Salad,
  Utensils,
  Wheat,
  Zap,
  type LucideIcon,
} from "lucide-react-native";
import { Sheet } from "@/components/ui/sheet";
import { SelectChips } from "@/components/ui/select-chips";
import { FoodImage } from "@/components/ui/food-image";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";
import type { ThemeColors } from "@/constants/theme";
import { TYPE } from "@/constants/typography";
import {
  activeFilterCount,
  applyFilters,
  CARB_BANDS,
  DEFAULT_FILTERS,
  FAT_BANDS,
  FIBRE_BANDS,
  KCAL_BANDS,
  PROTEIN_BANDS,
  type Diet,
  type FoodFilters,
  type SortKey,
  type WeightBand,
} from "@/lib/food-filters";
import { INDIAN_FOODS, type IndianFood } from "@/data/indian-foods";

const SECTIONS = {
  weight: { icon: Utensils, title: "Serving size", sub: "How much food one serving holds" },
  kcal: { icon: Flame, title: "Calories per serving", sub: "Keep meals within your calorie goal" },
  protein: { icon: Dumbbell, title: "Protein per serving", sub: "Meet your protein needs" },
  carbs: { icon: Wheat, title: "Carbs per serving", sub: "Control your carb intake" },
  fat: { icon: Droplet, title: "Fat per serving", sub: "Keep fat in check" },
  fibre: { icon: Leaf, title: "Fibre per serving", sub: "Get more fibre" },
  diet: { icon: Salad, title: "Diet", sub: "Choose your diet preference" },
  sort: { icon: ChartColumn, title: "Order by", sub: "How the matches are sorted" },
} as const;

/** The three shortcuts a person reaches for before touching a single band. */
const PRESETS: {
  label: string;
  on: (f: FoodFilters) => boolean;
  toggle: (f: FoodFilters) => FoodFilters;
}[] = [
  {
    label: "High protein",
    on: (f) => f.minProtein === 20,
    toggle: (f) =>
      f.minProtein === 20
        ? { ...f, minProtein: null, sort: f.sort === "protein" ? "relevance" : f.sort }
        : { ...f, minProtein: 20, sort: "protein" },
  },
  {
    label: "Low calorie",
    on: (f) => f.maxKcal === 250,
    toggle: (f) =>
      f.maxKcal === 250
        ? { ...f, maxKcal: null, sort: f.sort === "kcal" ? "relevance" : f.sort }
        : { ...f, maxKcal: 250, sort: "kcal" },
  },
  {
    label: "High fibre",
    on: (f) => f.minFibre === 6,
    toggle: (f) =>
      f.minFibre === 6
        ? { ...f, minFibre: null, sort: f.sort === "fibre" ? "relevance" : f.sort }
        : { ...f, minFibre: 6, sort: "fibre" },
  },
];

/**
 * Every filter the food search can answer, in one place: serving unit, its weight, and the
 * calories, protein, carbs, fat and fibre. Diet filters read the dish's own name. Cooking details
 * are not filters; added oil is priced in the portion sheet.
 */
export function FoodFilterSheet({
  visible,
  onClose,
  foods,
  filters,
  onApply,
}: {
  visible: boolean;
  onClose: () => void;
  /** The rows the search matched, before any filter. */
  foods: IndianFood[];
  filters: FoodFilters;
  onApply: (f: FoodFilters) => void;
}) {
  const { colors: c, isLight } = useAppTheme();
  const surface = isLight ? c.backgroundSelected : c.surfaceElevated;

  // The footer lives outside the scroll, so the draft lives here rather than in the body.
  // Reset on the way in: every open starts from what is applied.
  const [draft, setDraft] = useState<FoodFilters>(filters);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setDraft(filters);
  }

  const count = useMemo(() => applyFilters(foods, draft).length, [foods, draft]);
  const active = activeFilterCount(draft);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Filters"
      header={
        <Text style={[styles.heading, { color: c.text }]} accessibilityRole="header">
          Filters
        </Text>
      }
      maxHeight="88%"
      surface={surface}
      footer={
        <View style={styles.footer}>
          <Pressable
            onPress={() => {
              haptics.light();
              setDraft(DEFAULT_FILTERS);
            }}
            disabled={active === 0}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear all filters"
            accessibilityState={{ disabled: active === 0 }}
            style={({ pressed }) => [
              styles.clear,
              { opacity: active === 0 ? 0.38 : pressed ? 0.6 : 1 },
            ]}
          >
            <Text style={[styles.clearText, { color: c.red }]}>Clear all</Text>
          </Pressable>
          <GlassButton
            onPress={() => {
              haptics.medium();
              onApply(draft);
              onClose();
            }}
            accessibilityRole="button"
            accessibilityLabel={`Apply filters, show ${count} ${count === 1 ? "dish" : "dishes"}`}
            style={({ pressed }) => [
              styles.apply,
              { backgroundColor: c.accent, opacity: pressed ? 0.86 : 1 },
            ]}
          >
            <Text style={[styles.applyText, { color: c.onAccentBlue }]}>Apply filters</Text>
          </GlassButton>
        </View>
      }
    >
      <View style={styles.body}>
        <View
          style={[styles.summary, { backgroundColor: c.accentLight }]}
          accessible
          accessibilityLabel={`${count} ${count === 1 ? "result" : "results"} out of ${INDIAN_FOODS.length} dishes`}
        >
          <FoodImage
            name="Mixed salad"
            size={68}
            style={{ backgroundColor: "transparent" }}
          />
          <View style={styles.summaryText}>
            <Text style={[styles.summaryEyebrow, { color: c.textSecondary }]}>
              {active ? "Filters applied" : "All dishes"}
            </Text>
            <Text style={[styles.summaryCount, { color: c.text }]}>
              {count} {count === 1 ? "result" : "results"}
            </Text>
            <Text style={[styles.summarySub, { color: c.textSecondary }]}>
              Out of {INDIAN_FOODS.length.toLocaleString()} dishes
            </Text>
          </View>
          <ChartColumn size={24} color={c.text} strokeWidth={2.2} />
        </View>

        <Section c={c} {...SECTIONS.weight}>
          <SelectChips
            values={["all", "light", "regular", "heavy"] as WeightBand[]}
            selected={draft.weight}
            onPick={(v) => set("weight", v)}
            text={(v) =>
              v === "all" ? "Any" : v === "light" ? "Light" : v === "regular" ? "Regular" : "Heavy"
            }
            a11y={(v) => (v === "all" ? "Any weight" : `${v} servings`)}
            c={c}
          />
        </Section>

        <Section c={c} {...SECTIONS.kcal}>
          <SelectChips
            values={[...KCAL_BANDS] as number[]}
            selected={draft.maxKcal ?? -1}
            onPick={(v) => set("maxKcal", draft.maxKcal === v ? null : v)}
            text={(v) => `≤ ${v} kcal`}
            a11y={(v) => `At most ${v} calories`}
            c={c}
          />
        </Section>

        <Section c={c} {...SECTIONS.protein}>
          <SelectChips
            values={[...PROTEIN_BANDS] as number[]}
            selected={draft.minProtein ?? -1}
            onPick={(v) => set("minProtein", draft.minProtein === v ? null : v)}
            text={(v) => `≥ ${v} g`}
            a11y={(v) => `At least ${v} grams of protein`}
            c={c}
          />
        </Section>

        <Section c={c} {...SECTIONS.carbs}>
          <SelectChips
            values={[...CARB_BANDS] as number[]}
            selected={draft.maxCarbs ?? -1}
            onPick={(v) => set("maxCarbs", draft.maxCarbs === v ? null : v)}
            text={(v) => `≤ ${v} g`}
            a11y={(v) => `At most ${v} grams of carbs`}
            c={c}
          />
        </Section>

        <Section c={c} {...SECTIONS.fat}>
          <SelectChips
            values={[...FAT_BANDS] as number[]}
            selected={draft.maxFat ?? -1}
            onPick={(v) => set("maxFat", draft.maxFat === v ? null : v)}
            text={(v) => `≤ ${v} g`}
            a11y={(v) => `At most ${v} grams of fat`}
            c={c}
          />
        </Section>

        <Section c={c} {...SECTIONS.fibre}>
          <SelectChips
            values={[...FIBRE_BANDS] as number[]}
            selected={draft.minFibre ?? -1}
            onPick={(v) => set("minFibre", draft.minFibre === v ? null : v)}
            text={(v) => `≥ ${v} g`}
            a11y={(v) => `At least ${v} grams of fibre`}
            c={c}
          />
        </Section>

        <Section c={c} {...SECTIONS.diet}>
          <SelectChips
            values={["all", "veg", "noMeat"] as Diet[]}
            selected={draft.diet}
            onPick={(v) => set("diet", v)}
            text={(v) => (v === "all" ? "Everything" : v === "veg" ? "Vegetarian" : "No meat")}
            a11y={(v) =>
              v === "all" ? "Everything" : v === "veg" ? "Vegetarian only" : "No meat"
            }
            c={c}
          />
        </Section>

        <Section c={c} {...SECTIONS.sort} last>
          <SelectChips
            values={["relevance", "protein", "kcal", "fibre"] as SortKey[]}
            selected={draft.sort}
            onPick={(v) => set("sort", v)}
            text={(v) =>
              v === "relevance"
                ? "Best match"
                : v === "protein"
                  ? "Most protein"
                  : v === "kcal"
                    ? "Fewest kcal"
                    : "Most fibre"
            }
            a11y={(v) =>
              v === "relevance"
                ? "Best match"
                : v === "protein"
                  ? "Most protein"
                  : v === "kcal"
                    ? "Fewest calories"
                    : "Most fibre"
            }
            c={c}
          />
        </Section>

        <View style={[styles.presets, { backgroundColor: c.surface, borderColor: c.separator }]}>
          <View style={styles.presetHead}>
            <Zap size={18} color={c.text} strokeWidth={2.2} />
            <Text style={[styles.presetTitle, { color: c.text }]}>Quick presets</Text>
          </View>
          <View style={styles.presetChips}>
            {PRESETS.map((preset) => {
              const on = preset.on(draft);
              return (
                <Pressable
                  key={preset.label}
                  onPress={() => {
                    haptics.light();
                    setDraft(preset.toggle);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={preset.label}
                  accessibilityState={{ selected: on }}
                  style={({ pressed }) => [
                    styles.preset,
                    {
                      backgroundColor: on ? c.accent : c.backgroundElement,
                      borderColor: on ? c.accent : c.separator,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.presetText,
                      { color: on ? c.onAccent : c.textSecondary },
                    ]}
                  >
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Sheet>
  );

  function set<K extends keyof FoodFilters>(key: K, value: FoodFilters[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }
}

/** A section's icon, title and quiet subtitle, over the row of pills it owns. */
function Section({
  c,
  icon: Icon,
  title,
  sub,
  last = false,
  children,
}: {
  c: ThemeColors;
  icon: LucideIcon;
  title: string;
  sub: string;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View
      style={[
        styles.section,
        last ? styles.sectionLast : { borderBottomColor: c.separator },
      ]}
    >
      <View style={styles.sectionHead}>
        <View style={styles.sectionIconBox}>
          <Icon size={18} color={c.text} strokeWidth={2} />
        </View>
        <View style={styles.sectionText}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>{title}</Text>
          <Text style={[styles.sectionSub, { color: c.textSecondary }]}>{sub}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 26, fontWeight: "700", letterSpacing: -0.6 },
  body: { paddingBottom: 8 },

  summary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 22,
    paddingVertical: 12,
    paddingLeft: 8,
    paddingRight: 16,
    marginBottom: 22,
  },
  summaryText: { flex: 1 },
  summaryEyebrow: { fontSize: 12.5, fontWeight: "600", letterSpacing: 0.1 },
  summaryCount: { fontSize: 24, fontWeight: "700", letterSpacing: -0.6, marginTop: 1 },
  summarySub: { fontSize: 12.5, fontWeight: "500", marginTop: 2 },

  section: {
    paddingBottom: 18,
    marginBottom: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionLast: { paddingBottom: 2, marginBottom: 20, borderBottomWidth: 0 },
  sectionHead: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 12 },
  sectionIconBox: { height: 22, justifyContent: "center" },
  sectionText: { flex: 1 },
  sectionTitle: { ...TYPE.sectionTitle, lineHeight: 22 },
  sectionSub: { fontSize: 12.5, fontWeight: "500", lineHeight: 17, marginTop: 2 },

  presets: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    marginTop: 2,
  },
  presetHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  presetTitle: { fontSize: 15, fontWeight: "600", letterSpacing: -0.1 },
  presetChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  preset: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  presetText: { ...TYPE.label },

  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingTop: 4,
  },
  clear: { paddingVertical: 10, paddingHorizontal: 4 },
  clearText: { fontSize: 15, fontWeight: "600" },
  apply: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 56,
    paddingHorizontal: 24,
    borderRadius: 28,
  },
  applyText: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
});
