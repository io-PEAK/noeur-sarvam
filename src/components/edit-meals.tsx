import { GlassFace } from "@/components/ui/card";
import { MealsSide as StandardMealsSide } from "./edit-meals.standard";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GestureDetector } from "react-native-gesture-handler";
import { useSlotMotion } from "@/components/ui/slot-tabs";
import { useFocusEffect } from "expo-router";
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AnimatedText, Text, TextInput, type TextInputRef } from "@/components/ui/app-text";
import { Cookie, Bookmark, Coffee, Minus, Moon, Plus, Search, Trash2, UtensilsCrossed, X } from "lucide-react-native";
import Animated, {
  Easing,
  interpolateColor,
  LinearTransition,
  SlideInLeft,
  SlideOutLeft,
  useAnimatedStyle,
  useReducedMotion,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { FoodImage } from "@/components/ui/food-image";
import { DictateMicButton } from "@/components/ui/dictate-mic-button";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { Radius, POPOVER_SHADOW, type ThemeColors } from "@/constants/theme";
import { SLOTS, type Slot } from "@/data/meals";
import { searchIndianFoods, type IndianFood } from "@/data/indian-foods";
import { newId, type PlanDay, type PlanMeal } from "@/data/plan";
import { splitFoods } from "@/lib/foods";
import { estimateFood, estimateMeal } from "@/lib/nutrition-estimator";
import { macrosFor, parseQuery, type ParsedQuery } from "@/lib/portion";
import { haptics } from "@/lib/haptics";
import type { DayHandle } from "@/lib/week-draft";

const FORM_SPRING = { duration: 280, dampingRatio: 0.92 };

function slotMeta(c: ThemeColors) {
  const dark = c.mode === "dark";
  return {
    Breakfast: { color: c.macroFatInk, soft: dark ? "#493821" : "#FFEBC7", icon: Coffee },
    Lunch: {
      color: dark ? "#74D6A5" : "#1F7A4D",
      soft: dark ? "#213F36" : "#D6F3E7",
      icon: UtensilsCrossed,
    },
    Snack: {
      color: c.macroProteinInk,
      soft: dark ? "#26385B" : "#DFEAFF",
      icon: Cookie,
    },
    Dinner: {
      color: dark ? "#B0A3FF" : "#5B4BC4",
      soft: dark ? "#393257" : "#E9E4FF",
      icon: Moon,
    },
  } as const;
}

/** The incoming form follows the navigator: forward from the right, back from the left. */
function formEnter(direction: number) {
  "worklet";
  return {
    initialValues: {
      opacity: 0,
      // Stays inside the card's 18dp padding so the card never clips the sliding form or the
      // search results below it.
      transform: [{ translateX: 16 * direction }],
    },
    animations: {
      // No exit phase: an outgoing form holding layout space would push the incoming one down and
      // jump the fixed search field.
      opacity: withTiming(1, { duration: 160, easing: Easing.out(Easing.quad) }),
      transform: [{ translateX: withSpring(0, FORM_SPRING) }],
    },
  };
}

/**
 * How the stepper moves the leading number of a planned food; foods are free text
 * ("2 katori dal"). Grams step by 25 g, millilitres by 50 ml, everything else by one.
 */
const LEADING_AMOUNT = /^(\s*~?\s*)(\d+(?:[.,]\d+)?)(?=\s|$)(\s*(g|gm|gms|gram|grams|ml)\b)?/i;
const LEADING_ARTICLE = /^\s*(?:a|an|the)\s+/i;
const LEADING_FRACTION = /^\s*(½|¼|¾)\s*/;
const FRACTION_VALUES: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75 };

function amountLabel(line: string): string {
  const m = line.match(LEADING_AMOUNT);
  if (m) return m[2];
  const fraction = line.match(LEADING_FRACTION);
  if (fraction) return fraction[1];
  return "1";
}

/**
 * Portion behind the number, in plate words: "1 bowl (≈180 g)". A bare "1" reads like one
 * vegetable, so the grams show what the estimate used. Whole-food counts ("4 rotis") carry
 * the total weight.
 */
const PORTION_WORD: Record<string, [string, string]> = {
  katori: ["bowl", "bowls"],
  cup: ["cup", "cups"],
  glass: ["glass", "glasses"],
  serving: ["serving", "servings"],
  ml: ["ml", "ml"],
  tbsp: ["tbsp", "tbsp"],
  tsp: ["tsp", "tsp"],
  g: ["g", "g"],
};

const fmtQty = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const fmtGrams = (n: number) => Math.round(n).toLocaleString("en-US");

function portionLabel(qty: number | null, unit: ParsedQuery["unit"], gramsPer: number | undefined) {
  if (!unit) {
    if (!gramsPer) return null;
    return `≈${fmtGrams(gramsPer * (qty ?? 1))} g`;
  }
  const count = qty ?? 1;
  const word = PORTION_WORD[unit]?.[count === 1 ? 0 : 1];
  if (!word) return null;
  const amount = `${fmtQty(count)} ${word}`;
  const household = unit === "serving" || unit === "katori" || unit === "cup" || unit === "glass";
  return household && gramsPer ? `${amount} (≈${fmtGrams(gramsPer * count)} g)` : amount;
}

function stepAmount(line: string, delta: number): string {
  const m = line.match(LEADING_AMOUNT);
  if (m) {
    const unit = m[4]?.toLowerCase();
    const grams = unit === "g" || unit === "gm" || unit === "gms" || unit === "gram" || unit === "grams";
    const millilitres = unit === "ml";
    const step = grams ? 25 : millilitres ? 50 : 1;
    const min = grams ? 5 : millilitres ? 10 : 1;
    const value = parseFloat(m[2].replace(",", ".")) || 1;
    if (delta < 0 && value <= min) return line;
    const next = Math.max(min, Math.round((value + delta * step) * 100) / 100);
    return `${m[1]}${next}${m[3] ?? ""}${line.slice(m[0].length)}`;
  }
  const fraction = line.match(LEADING_FRACTION);
  if (fraction) {
    if (delta < 0) return line;
    const next = Math.round(((FRACTION_VALUES[fraction[1]] ?? 1) + delta) * 100) / 100;
    return `${next} ${line.replace(LEADING_FRACTION, "")}`;
  }
  if (delta < 0) return line;
  return `${1 + delta} ${line.replace(LEADING_ARTICLE, "")}`;
}

interface MealsSideProps {
  day: PlanDay;
  handle: DayHandle;
  onUndo: (message: string, action?: () => void) => void;
  /** Long-pressing a food hands it to the page, which owns the move sheet and its weeks. */
  onMoveFood?: (slot: Slot, index: number) => void;
  /** Voice editor: switch to a meal slot, prefill the search, or briefly highlight a row. */
  voiceSlotRequest?: { slot: Slot; nonce: number } | null;
  voiceFoodQuery?: { text: string; slot: Slot; nonce: number } | null;
  voiceHighlight?: { day: number; slot?: Slot; text: string; nonce: number } | null;
  onSlotChange?: (slot: Slot) => void;
  onFoodResultsChange?: (names: string[]) => void;
}

/**
 * Meals side of the day editor: a four-way meal navigator over one form card. Only the
 * active meal is mounted; the form slides in from the capsule's direction.
 */
function GlassMealsSide({
  day,
  handle,
  onUndo,
  onMoveFood,
  voiceSlotRequest,
  voiceFoodQuery,
  voiceHighlight,
  onSlotChange,
  onFoodResultsChange,
}: MealsSideProps) {
  const { colors: c } = useAppTheme();
  const reduce = useReducedMotion();
  const [active, setActive] = useState<Slot>("Breakfast");
  const [searchResultsActive, setSearchResultsActive] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const index = SLOTS.indexOf(active);
  const [direction, setDirection] = useState(1);
  // Food restored by Undo slides in from the left; cleared once it has landed.
  const [restored, setRestored] = useState<{ slot: Slot; key: string } | null>(null);

  useEffect(() => {
    if (!restored) return;
    const t = setTimeout(() => setRestored(null), 300);
    return () => clearTimeout(t);
  }, [restored]);
  const selectMeal = (slot: Slot) => {
    if (slot === active) return;
    setDirection(SLOTS.indexOf(slot) > index ? 1 : -1);
    setActive(slot);
    onSlotChange?.(slot);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  // Voice navigation: the agent asked for another meal slot.
  const lastSlotNonce = useRef(0);
  useEffect(() => {
    if (!voiceSlotRequest || voiceSlotRequest.nonce === lastSlotNonce.current) return;
    lastSlotNonce.current = voiceSlotRequest.nonce;
    selectMeal(voiceSlotRequest.slot);
  }, [voiceSlotRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  // Voice food search: show the query in the active meal's search field.
  const lastFoodNonce = useRef(0);
  useEffect(() => {
    if (!voiceFoodQuery || voiceFoodQuery.nonce === lastFoodNonce.current) return;
    lastFoodNonce.current = voiceFoodQuery.nonce;
    selectMeal(voiceFoodQuery.slot);
  }, [voiceFoodQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  const dictateNames = useMemo(() => day.meals.flatMap((m) => splitFoods(m.text)), [day.meals]);
  const activeHighlight =
    voiceHighlight && voiceHighlight.slot === active ? { text: voiceHighlight.text, nonce: voiceHighlight.nonce } : null;

  const { at, setWidth, pan, select, pillStyle } = useSlotMotion(active, selectMeal, 0);
  const meta = slotMeta(c);
  const capsuleTint = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      at.value,
      [0, 1, 2, 3],
      SLOTS.map((s) => meta[s].soft),
    ),
  }));

  const writeSlot = (slot: Slot, text: string) => {
    handle.update((d) => {
      const exists = d.meals.some((m) => m.slot === slot);
      const meals = exists
        ? d.meals.map((m) => (m.slot === slot ? { ...m, text } : m))
        : [...d.meals, { id: newId(), slot, text }];
      return { ...d, meals: meals.filter((m) => m.text.trim() || m.userKcal) };
    });
  };

  const foodsOf = (slot: Slot) => {
    const meal = day.meals.find((m) => m.slot === slot);
    return meal ? splitFoods(meal.text) : [];
  };

  const addLine = (slot: Slot, line: string) => {
    const clean = line.trim();
    if (!clean) return;
    const foods = foodsOf(slot);
    writeSlot(slot, foods.length ? `${foods.join(", ")}, ${clean}` : clean);
    haptics.light();
  };

  const editLine = (slot: Slot, index: number, line: string) => {
    const clean = line.trim();
    if (!clean) return;
    const foods = foodsOf(slot);
    const next = foods.slice();
    next[index] = clean;
    writeSlot(slot, next.join(", "));
  };

  const stepFood = (slot: Slot, index: number, delta: number) => {
    const foods = foodsOf(slot);
    const line = foods[index];
    if (!line) return;
    const next = stepAmount(line, delta);
    if (next === line) return;
    editLine(slot, index, next);
    haptics.light();
  };

  const removeFood = (slot: Slot, index: number) => {
    const foods = foodsOf(slot);
    const removed = foods[index];
    const seen = foods.slice(0, index).filter((f) => f === removed).length;
    writeSlot(slot, foods.filter((_, i) => i !== index).join(", "));
    haptics.light();
    onUndo(`Deleted ${removed}`, () => {
      setRestored({ slot, key: `${removed}#${seen}` });
      handle.update((d) => {
        const cur = d.meals.find((m) => m.slot === slot);
        const curFoods = cur ? splitFoods(cur.text) : [];
        curFoods.splice(index, 0, removed);
        const text = curFoods.join(", ");
        const exists = d.meals.some((m) => m.slot === slot);
        const meals = exists
          ? d.meals.map((m) => (m.slot === slot ? { ...m, text } : m))
          : [...d.meals, { id: newId(), slot, text }];
        return { ...d, meals };
      });
    });
  };

  return (
    <View style={styles.root}>
      <View style={[styles.picker, { backgroundColor: c.track, borderColor: c.mode === "light" ? "transparent" : c.hairline }]}>
        {c.mode === "light" && <GlassFace radius={27} />}
        <GestureDetector gesture={pan}>
          <View accessibilityRole="tablist" style={styles.segments} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            <Animated.View
              pointerEvents="none"
              style={[styles.capsule, { boxShadow: c.pillShadow }, pillStyle, capsuleTint]}
            >
              <GlassFace radius={22} />
            </Animated.View>
            {SLOTS.map((slot, i) => (
              <MealTab
                key={slot}
                slot={slot}
                index={i}
                shift={at}
                selected={slot === active}
                onPress={() => select(i)}
                c={c}
              />
            ))}
          </View>
        </GestureDetector>
      </View>

      {/* The card stays put. Scrolling it under the meal tabs clipped its rounded corners,
          so only the food list moves, inside the card. */}
      <View
        style={[styles.card, styles.cardFill]}
      >
        <View
          pointerEvents="none"
          style={[styles.cardPlate, c.glass && c.mode === "light" && { borderRadius: Radius.group }, { backgroundColor: c.glass && c.mode === "light" ? c.surface : c.mode === "light" ? "#FFFFFF" : c.surfaceElevated, borderColor: c.glass && c.mode === "light" ? "transparent" : c.hairline }]}>
          {c.glass && c.mode === "light" && <GlassFace radius={Radius.group} />}
        </View>
        <MealHead slot={active} meal={day.meals.find((m) => m.slot === active)} />

        <MealSearch
          slot={active}
          onAddFood={(line) => addLine(active, line)}
          onSearchActiveChange={setSearchResultsActive}
          externalQuery={voiceFoodQuery && voiceFoodQuery.slot === active ? voiceFoodQuery : null}
          dictateNames={dictateNames}
          onResultsChange={onFoodResultsChange}
        />

        <ScrollView
          ref={scrollRef}
          scrollEnabled={!searchResultsActive}
          pointerEvents={searchResultsActive ? "none" : "auto"}
          style={styles.scroll}
          contentContainerStyle={styles.foodScroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View
            key={`body-${active}`}
            entering={
              reduce
                ? undefined
                : () => {
                    "worklet";
                    return formEnter(direction);
                  }
            }
          >
            <MealFoods
              meal={day.meals.find((m) => m.slot === active)}
              restoredKey={restored?.slot === active ? restored.key : null}
              highlight={activeHighlight}
              onStepFood={(i, delta) => stepFood(active, i, delta)}
              onRemoveFood={(i) => removeFood(active, i)}
              onEditFood={(i, line) => editLine(active, i, line)}
              onMoveFood={onMoveFood ? (i) => onMoveFood(active, i) : undefined}
            />
          </Animated.View>
        </ScrollView>
      </View>
    </View>
  );
}

/** A navigator label; its colour follows the capsule as it travels past. */
function MealTab({
  slot,
  index,
  shift,
  selected,
  onPress,
  c,
}: {
  slot: Slot;
  index: number;
  shift: SharedValue<number>;
  selected: boolean;
  onPress: () => void;
  c: ThemeColors;
}) {
  const accent = slotMeta(c)[slot].color;
  const labelStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      Math.abs(shift.value - index),
      [0, 0.55],
      [accent, c.textSecondary],
    ),
  }));

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={slot}
      style={styles.tab}
    >
      <AnimatedText
        style={[styles.tabLabel, labelStyle]}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
      >
        {slot}
      </AnimatedText>
    </Pressable>
  );
}

interface MealHeadProps {
  slot: Slot;
  meal: PlanMeal | undefined;
}

/** The active meal's badge, title and running total. */
function MealHead({ slot, meal }: MealHeadProps) {
  const { colors: c } = useAppTheme();
  const meta = slotMeta(c)[slot];
  const MealIcon = meta.icon;
  const estimate = meal?.text.trim() ? estimateMeal(meal.text) : null;
  const kcal = meal?.userKcal ?? estimate?.kcal ?? meal?.kcal ?? null;

  return (
    <View style={styles.head}>
      <View style={[styles.mealBadge, { backgroundColor: meta.soft }]}>
        <MealIcon size={17} color={meta.color} strokeWidth={2.2} />
      </View>
      <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
        {slot}
      </Text>
      <View style={[styles.kcalChip, { backgroundColor: meta.soft }]}>
        <Text style={[styles.kcalText, { color: meta.color }]} numberOfLines={1}>
          {kcal != null
            ? meal?.userKcal
              ? `${Math.round(kcal).toLocaleString("en-US")} kcal · yours`
              : `≈ ${Math.round(kcal).toLocaleString("en-US")} kcal`
            : "Not estimated"}
        </Text>
      </View>
    </View>
  );
}

interface MealSearchProps {
  slot: Slot;
  onAddFood: (line: string) => void;
  onSearchActiveChange: (active: boolean) => void;
  /** Voice search: the query the agent searched for, shown as if typed. */
  externalQuery?: { text: string; nonce: number } | null;
  dictateNames?: readonly string[];
  onResultsChange?: (names: string[]) => void;
}

/**
 * The active meal's search. Stays mounted across meal changes so the field and keyboard do
 * not disappear with the outgoing form; a new slot clears the query.
 */
function MealSearch({ slot, onAddFood, onSearchActiveChange, externalQuery, dictateNames, onResultsChange }: MealSearchProps) {
  const { colors: c } = useAppTheme();
  const meta = slotMeta(c)[slot];
  const [query, setQuery] = useState("");
  const searchRef = useRef<TextInputRef>(null);
  const lastSlot = useRef(slot);
  const lastExternalNonce = useRef(0);

  useEffect(() => {
    if (!externalQuery || externalQuery.nonce === lastExternalNonce.current) return;
    lastExternalNonce.current = externalQuery.nonce;
    setQuery(externalQuery.text);
  }, [externalQuery]);

  useEffect(() => {
    onSearchActiveChange(query.trim().length >= 2);
  }, [onSearchActiveChange, query]);

  useLayoutEffect(() => {
    if (lastSlot.current === slot) return;
    lastSlot.current = slot;
    setQuery("");
  }, [slot]);

  // Tab screens stay mounted; returning to the editor must not restore the previous visit's query
  // or its results list.
  useFocusEffect(
    useCallback(() => {
      return () => {
        setQuery("");
        searchRef.current?.blur();
        Keyboard.dismiss();
      };
    }, []),
  );

  const results = useMemo(
    () => (query.trim().length >= 2 ? searchIndianFoods(query, 20) : []),
    [query],
  );

  // Keep the voice agent's view of the displayed results in sync with manual typing too.
  useEffect(() => {
    onResultsChange?.(results.map((f) => f.name));
  }, [results, onResultsChange]);

  // Add the name only; the estimator knows the serving. Writing grams here turned one egg
  // into the databank's whole serving.
  const addPicked = (food: IndianFood) => {
    onAddFood(food.name);
    setQuery("");
    finish();
  };

  const finish = () => {
    searchRef.current?.blur();
    Keyboard.dismiss();
  };

  const typed = query.trim();
  const addTyped = () => {
    if (!typed) return;
    onAddFood(typed);
    setQuery("");
    finish();
  };

  return (
    <View>
      <View style={[styles.search, c.mode === "light"
        ? { backgroundColor: c.background, borderColor: c.separator }
        : { backgroundColor: c.backgroundSelected, borderColor: c.hairline }]}>
        <Search size={18} color={c.textSecondary} />
        <TextInput
          ref={searchRef}
          value={query}
          onChangeText={(value) => {
            setQuery(value);
            onSearchActiveChange(value.trim().length >= 2);
          }}
          onSubmitEditing={() => {
            if (results.length > 0) addPicked(results[0]);
            else if (typed.length >= 2) addTyped();
          }}
          placeholder={`Search ${slot.toLowerCase()}`}
          placeholderTextColor={c.textSecondary}
          accessibilityLabel={`Search foods for ${slot}`}
          returnKeyType="search"
          style={[styles.searchInput, { color: c.text }]}
        />
        <DictateMicButton
          contextNames={dictateNames}
          accessibilityLabel={`Dictate a food for ${slot}`}
          onText={(text) => {
            setQuery(text);
            onSearchActiveChange(text.trim().length >= 2);
          }}
        />
        {query ? (
          <GlassButton
            onPress={() => setQuery("")}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={10}
            style={({ pressed }) => [
              styles.searchClear,
              { backgroundColor: c.accent, opacity: pressed ? 0.75 : 1 },
            ]}
          >
            <X size={10} color={c.onAccentBlue} strokeWidth={2.7} />
          </GlassButton>
        ) : null}
      </View>

      {results.length > 0 ? (
        <View
          style={[
            styles.results,
            { backgroundColor: c.background, borderColor: c.separator, boxShadow: POPOVER_SHADOW },
          ]}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
            style={styles.resultsList}
          >
            <View style={styles.resultsHeader}>
              <Text style={[styles.resultsHeading, { color: c.textSecondary }]}>Results</Text>
            </View>
            {results.map((food, i) => {
              // Priced exactly as it will be added, so the row's number never changes on tap.
              const per = estimateFood(food.name);
              const foodKcal = Math.round(per?.kcal ?? macrosFor(food, food.unitGrams).kcal);
              return (
                <View key={food.id}>
                  {i > 0 ? (
                    <View style={[styles.resultDivider, { backgroundColor: c.separator }]} />
                  ) : null}
                  <Pressable
                    onPress={() => addPicked(food)}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${food.name}`}
                    style={({ pressed }) => [styles.result, pressed && styles.resultPressed]}
                  >
                    <FoodImage name={food.name} size={36} radius={11} />
                    <View style={styles.foodMain}>
                      <Text style={[styles.resultName, { color: c.text }]} numberOfLines={1}>
                        {food.name}
                      </Text>
                      <Text
                        style={[styles.resultMeta, { color: c.textSecondary }]}
                        numberOfLines={1}
                      >
                        {`1 ${food.unit || "serving"} · ≈${foodKcal} kcal`}
                      </Text>
                    </View>
                    <View style={[styles.resultAdd, { backgroundColor: c.backgroundElement }]}>
                      <Plus size={16} color={c.textSecondary} strokeWidth={2.4} />
                    </View>
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        </View>
      ) : query.trim().length >= 2 ? (
        <Pressable
          onPress={addTyped}
          accessibilityRole="button"
          accessibilityLabel={`Add ${query.trim()} to ${slot}`}
          style={({ pressed }) => [
            styles.results,
            styles.manual,
            { backgroundColor: c.background, borderColor: c.separator, boxShadow: POPOVER_SHADOW },
            pressed && styles.resultPressed,
          ]}
        >
          <View style={[styles.manualIcon, { backgroundColor: meta.soft }]}>
            <Plus size={17} color={meta.color} strokeWidth={2.4} />
          </View>
          <View style={styles.foodMain}>
            <Text style={[styles.resultName, { color: c.text }]} numberOfLines={1}>
              Add &ldquo;{query.trim()}&rdquo;
            </Text>
            <Text style={[styles.resultMeta, { color: c.textSecondary }]} numberOfLines={1}>
              Your own entry
            </Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

interface MealFoodsProps {
  meal: PlanMeal | undefined;
  restoredKey: string | null;
  highlight?: { text: string; nonce: number } | null;
  onStepFood: (index: number, delta: number) => void;
  onRemoveFood: (index: number) => void;
  onEditFood: (index: number, line: string) => void;
  onMoveFood?: (index: number) => void;
}

/** The active meal's foods, their portions and their steppers. */
function MealFoods({ meal, restoredKey, highlight, onStepFood, onRemoveFood, onEditFood, onMoveFood }: MealFoodsProps) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const [editing, setEditing] = useState<{ index: number; text: string } | null>(null);
  const foods = meal ? splitFoods(meal.text) : [];
  const [glow, setGlow] = useState<{ index: number; nonce: number } | null>(null);
  useEffect(() => {
    if (!highlight) return;
    const at = foods.findIndex((f) => f === highlight.text || f.toLowerCase().includes(highlight.text.toLowerCase()));
    if (at < 0) return;
    const show = setTimeout(() => setGlow({ index: at, nonce: highlight.nonce }), 0);
    const hide = setTimeout(() => setGlow((g) => (g?.nonce === highlight.nonce ? null : g)), 1800);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [highlight]); // eslint-disable-line react-hooks/exhaustive-deps
  // Text is a plan line's only identity, so identical lines are keyed by occurrence. That keeps a
  // row mounted when a sibling is removed or restored by Undo, so the layout transition carries it.
  const taken = new Map<string, number>();
  const rows = foods.map((food) => {
    const seen = taken.get(food) ?? 0;
    taken.set(food, seen + 1);
    return { food, key: `${food}#${seen}` };
  });

  const commitEdit = () => {
    if (!editing) return;
    const line = editing.text.trim();
    if (line) onEditFood(editing.index, line);
    setEditing(null);
  };

  const startEdit = (index: number, text: string) => {
    setEditing({ index, text });
  };

  const finish = () => Keyboard.dismiss();

  return (
    <View>
      {foods.length > 0 ? (
        <View style={styles.foods}>
          {rows.map(({ food, key }, i) => {
            const parsed = parseQuery(food);
            const label = parsed.text || food;
            const item = estimateFood(food);
            const portion = amountLabel(food);
            const amount = portionLabel(parsed.qty, parsed.unit, item?.assumptions.grams);
            return (
              <Animated.View
                key={key}
                layout={LinearTransition.duration(220)}
                entering={!reduce && restoredKey === key ? SlideInLeft.duration(260) : undefined}
                exiting={reduce ? undefined : SlideOutLeft.duration(240)}
                style={[
                  styles.foodRow,
                  i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator },
                  glow?.index === i && { backgroundColor: c.accentSoft, borderRadius: 14 },
                ]}
              >
                {editing?.index === i ? (
                  <>
                    <FoodImage name={label} size={44} radius={12} />
                    <TextInput
                      value={editing.text}
                      onChangeText={(text) => setEditing({ index: i, text })}
                      onBlur={commitEdit}
                      onSubmitEditing={() => {
                        commitEdit();
                        finish();
                      }}
                      autoFocus
                      returnKeyType="done"
                      accessibilityLabel={`Edit ${label}`}
                      style={[
                        styles.foodInput,
                        { color: c.text, borderColor: c.accent, backgroundColor: c.surface },
                      ]}
                    />
                    <GlassButton
                      onPress={() => {
                        commitEdit();
                        finish();
                      }}
                      disabled={!editing.text.trim()}
                      accessibilityRole="button"
                      accessibilityLabel={`Save ${label}`}
                      accessibilityState={{ disabled: !editing.text.trim() }}
                      style={[
                        styles.foodEditSave,
                        { backgroundColor: editing.text.trim() ? c.accent : c.backgroundElement },
                      ]}
                    >
                      <Bookmark
                        size={17}
                        color={editing.text.trim() ? c.onAccentBlue : c.textTertiary}
                        strokeWidth={2.4}
                      />
                    </GlassButton>
                  </>
                ) : (
                  <>
                    <Pressable
                      onPress={() => startEdit(i, food)}
                      onLongPress={onMoveFood ? () => onMoveFood(i) : undefined}
                      delayLongPress={320}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${label}`}
                      accessibilityHint={onMoveFood ? "Long press to move this food" : undefined}
                      style={styles.foodTap}
                    >
                      <FoodImage name={label} size={44} radius={12} />
                      <View style={styles.foodMain}>
                        <Text style={[styles.foodName, { color: c.text }]} numberOfLines={1}>
                          {label}
                        </Text>
                        {amount ? (
                          <Text
                            style={[styles.foodMeta, { color: c.textSecondary }]}
                            numberOfLines={2}
                          >
                            {amount}
                          </Text>
                        ) : null}
                        <Text style={[styles.foodMeta, { color: c.textSecondary }]} numberOfLines={1}>
                          {item
                            ? `≈ ${Math.round(item.kcal).toLocaleString("en-US")} kcal`
                            : "Estimate unavailable"}
                        </Text>
                      </View>
                    </Pressable>
                    <View
                      style={[styles.stepper, { backgroundColor: c.mode === "light" ? "#EDF2FA" : c.backgroundSelected, borderColor: c.hairline }]}
                    >
                      <Pressable
                        onPress={() => onStepFood(i, -1)}
                        accessibilityRole="button"
                        accessibilityLabel={`Less ${label}`}
                        hitSlop={6}
                        style={styles.stepBtn}
                      >
                        <Minus size={15} color={c.textSecondary} strokeWidth={2.6} />
                      </Pressable>
                      <Text style={[styles.stepValue, { color: c.text }]} numberOfLines={1}>
                        {portion}
                      </Text>
                      <Pressable
                        onPress={() => onStepFood(i, 1)}
                        accessibilityRole="button"
                        accessibilityLabel={`More ${label}`}
                        hitSlop={6}
                        style={styles.stepBtn}
                      >
                        <Plus size={15} color={c.textSecondary} strokeWidth={2.6} />
                      </Pressable>
                    </View>
                    <Pressable
                      onPress={() => onRemoveFood(i)}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${label}`}
                      hitSlop={6}
                      style={styles.del}
                    >
                      {({ pressed }) => (
                        <Trash2 size={16} color={pressed ? c.red : c.textTertiary} />
                      )}
                    </Pressable>
                  </>
                )}
              </Animated.View>
            );
          })}
        </View>
      ) : (
        <View style={styles.empty}>
          <UtensilsCrossed size={15} color={c.textTertiary} strokeWidth={2.2} />
          <Text style={[styles.emptyText, { color: c.textSecondary }]}>Nothing added yet</Text>
        </View>
      )}
      {foods.length > 0 && onMoveFood ? (
        <Text style={[styles.moveHint, { color: c.textTertiary }]}>
          Long-press a food to move it
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },

  picker: {
    marginHorizontal: 20,
    marginTop: 12,
    height: 54,
    padding: 5,
    borderRadius: 27,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segments: { flex: 1, flexDirection: "row", position: "relative" },
  capsule: {
    position: "absolute",
    top: 0,
    bottom: 0,
    borderRadius: 22,
    shadowColor: "#000",
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 3 },
  },
  tab: { flex: 1, alignItems: "center", justifyContent: "center" },
  tabLabel: { fontSize: 13.5, fontWeight: "700", letterSpacing: -0.1 },

  scroll: { flex: 1, zIndex: 0 },
  foodScroll: { paddingBottom: 4 },
  card: {
    borderRadius: 20,
    padding: 18,
    overflow: "visible",
  },
  cardFill: { flex: 1, marginHorizontal: 20, marginTop: 12, marginBottom: 8 },
  cardPlate: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },

  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  mealBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  title: { flexShrink: 1, fontSize: 20, fontWeight: "700", letterSpacing: -0.3 },
  kcalChip: {
    marginLeft: "auto",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexShrink: 0,
  },
  kcalText: { fontSize: 11.5, fontWeight: "700", fontVariant: ["tabular-nums"] },

  foods: { marginTop: 16 },
  foodRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 64 },
  foodTap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minWidth: 0,
    paddingVertical: 14,
  },
  foodMain: { flex: 1, minWidth: 0, gap: 1 },
  foodName: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
  foodMeta: { fontSize: 13, fontWeight: "500" },
  foodInput: {
    flex: 1,
    minHeight: 48,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 16,
    fontWeight: "500",
  },
  foodEditSave: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  stepBtn: { width: 30, height: 34, alignItems: "center", justifyContent: "center" },
  stepValue: {
    minWidth: 24,
    textAlign: "center",
    fontSize: 13,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  del: { width: 32, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },

  empty: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 28,
    paddingHorizontal: 2,
    paddingBottom: 2,
  },
  emptyText: { fontSize: 13.5, fontWeight: "600" },
  moveHint: { fontSize: 11.5, fontWeight: "500", textAlign: "center", marginTop: 12 },

  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    minHeight: 52,
    marginTop: 16,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
    fontSize: 15,
    fontWeight: "500",
    textAlignVertical: "center",
  },
  searchClear: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  results: { marginTop: 8, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden", flexShrink: 1 },
  resultsList: { maxHeight: 260, flexGrow: 0, flexShrink: 1 },
  resultsHeader: { paddingHorizontal: 14, paddingTop: 11, paddingBottom: 3 },
  resultsHeading: { fontSize: 12, fontWeight: "600", letterSpacing: -0.1 },
  result: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  resultAdd: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  resultDivider: { height: StyleSheet.hairlineWidth, marginLeft: 60, marginRight: 12 },
  resultName: { fontSize: 15, fontWeight: "400", letterSpacing: -0.1 },
  resultMeta: { fontSize: 12.5, fontWeight: "400" },
  manual: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  manualIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  resultPressed: { opacity: 0.65 },
});

export function MealsSide(props: React.ComponentProps<typeof GlassMealsSide>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassMealsSide {...props} /> : <StandardMealsSide {...props} />;
}
