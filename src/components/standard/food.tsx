import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text, TextInput, type TextInputRef } from "@/components/ui/app-text";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeOutLeft,
  interpolate,
  LinearTransition,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import {
  Cookie,
  ArrowDown,
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Coffee,
  History,
  Moon,
  ScanLine,
  Search,
  SlidersHorizontal,
  Star,
  Utensils,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Path } from "react-native-svg";
import { BackButton } from "@/components/ui/back-button";
import { Card } from "@/components/ui/card";
import { ClipViewport, PAGE_RADIUS } from "@/components/ui/clip-viewport";
import { FoodImage } from "@/components/ui/food-image";
import { Screen } from "@/components/ui/screen";
import { SearchEmpty } from "@/components/ui/search-empty";
import { DictateMicButton } from "@/components/ui/dictate-mic-button";
import { Sheet } from "@/components/ui/sheet";
import { PickSurface } from "@/components/ui/pick-surface";
import { setDockSelection } from "@/components/dock-selection";
import { useHoldDockWhile } from "@/components/dock-visibility";
import { BarcodeScanner, type ScanResult } from "@/components/barcode-scanner";
import { ChatModal } from "@/components/chat-modal";
import { GlowCloud, type GlowCloudHandle } from "@/components/ui/glow-cloud";
import { LogFoodSheet, type LogTarget } from "@/components/log-food-sheet";
import { FoodFilterSheet } from "@/components/food-filter-sheet";
import { HEADER_BUTTON_SIZE, HEADER_ICON_SIZE, TAB_BAR_CLEARANCE } from "@/constants/theme";
import { LIST_ITEM_NAME, TYPE } from "@/constants/standard-typography";
import { useFavouriteMeals } from "@/data/favourite-meals";
import { usePlan } from "@/data/plan-context";
import { planDayOn } from "@/data/plan";
import { splitMealItems, type MealItem } from "@/lib/meal-items";
import { useReduceMotion } from "@/components/ui/ai-status";
import { Tick } from "@/components/ui/tick";
import { useAppTheme } from "@/theme/theme-context";
import { useToast } from "@/components/ui/toast-provider";
import {
  loadProductImages,
  lookupBarcode,
  searchFoods,
  type OffProduct,
} from "@/lib/openfoodfacts";
import { haptics } from "@/lib/haptics";
import { dismissKeyboard } from "@/hooks/use-keyboard-height";
import { friendlyErrorMessage } from "@/lib/errors";
import { searchIndianFoods, type IndianFood } from "@/data/indian-foods";
import {
  activeFilterCount,
  applyFilters,
  DEFAULT_FILTERS,
  type FoodFilters,
} from "@/lib/food-filters";
import { createFoodSearchSession } from "@/lib/food-search-session";
import { parseQuery } from "@/lib/portion";
import { entryIconName, mealTitle } from "@/lib/recent-meals";
import { useNutrition, todayKey, type PlannedMeal, type RemovedMeal } from "@/data/nutrition-context";
import { SLOTS, type Slot } from "@/data/meals";

/** The everyday dishes, so an empty search still has something worth tapping. */
const POPULAR: IndianFood[] = ["chapati", "idli", "dosa", "sambar", "poha", "paneer", "dalma", "upma"]
  .map((q) => searchIndianFoods(q, 1)[0])
  .filter((f): f is IndianFood => !!f);

/** When a log was written, as the day reads it back: "9:12 AM". */
function loggedClock(at?: number) {
  return at ? new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;
}

/** Search takeover timings. Close is longer so the return doesn't stall at the end. */
const SEARCH_OPEN_MS = 220;
const SEARCH_CLOSE_MS = 420;
/** Animates the search takeover. `onEnd` fires once the glide has landed. */
function glideSearch(
  open: SharedValue<number>,
  to: 0 | 1,
  reduce: boolean,
  duration: number,
  onEnd?: () => void,
) {
  if (reduce) {
    open.value = to;
    onEnd?.();
    return;
  }
  open.value = withTiming(
    to,
    {
      duration,
      // The close keeps moving through the last stretch; a hard ease-out would land abruptly.
      easing: to === 0 ? Easing.bezier(0.22, 0.8, 0.28, 1) : Easing.out(Easing.cubic),
    },
    (finished) => {
      if (finished && onEnd) runOnJS(onEnd)();
    },
  );
}

function LocalRow({ food, onPress }: { food: IndianFood; onPress: () => void }) {
  const { colors: c } = useAppTheme();
  // Calories for one serving (unitGrams).
  const perServing = Math.round((food.kcal100 * food.unitGrams) / 100);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${food.name}, one ${food.unit || "serving"} is about ${perServing} calories. Choose a portion`}
      style={({ pressed }) => ({
        opacity: pressed ? 0.8 : 1,
        transform: [{ scale: pressed ? 0.985 : 1 }],
      })}
    >
      <Card padded={false} style={styles.row}>
        <FoodImage name={food.name} size={52} radius={16} />
        <View style={styles.info}>
          <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
            {food.name}
          </Text>
          <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={1}>
            1 {food.unit || "serving"} ≈ {Math.round(food.unitGrams)} g · {perServing} kcal
          </Text>
          <Text style={[styles.meta, { color: c.green }]} numberOfLines={1}>
            {Math.round((food.protein100 * food.unitGrams) / 100)} g protein ·{" "}
            {Math.round((food.carbs100 * food.unitGrams) / 100)} g carbs
          </Text>
        </View>
        <ChevronRight size={16} color={c.textTertiary} />
      </Card>
    </Pressable>
  );
}

function ProductRow({ product, onPress }: { product: OffProduct; onPress: () => void }) {
  const { colors: c } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${product.title}, ${product.nutriments.kcal100g} calories per 100 grams`}
      style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
    >
      <Card padded={false} style={styles.row}>
        <FoodImage
          source={product.image ? { uri: product.image } : null}
          name={product.title}
          size={58}
          radius={16}
        />
        <View style={styles.info}>
          <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
            {product.title}
          </Text>
          <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={1}>
            {product.nutriments.kcal100g} kcal / 100g
            {product.brand ? ` (${product.brand})` : ""}
          </Text>
          <Text style={[styles.meta, { color: c.green }]}>
            {product.nutriments.protein100g}g protein / 100g
          </Text>
        </View>
        <ChevronRight size={16} color={c.textTertiary} />
      </Card>
    </Pressable>
  );
}

/**
 * Diary entry card. Planned plates show the slot with the full plate underneath; tapping unfolds
 * the items, the round control removes the entry. Long press starts selection mode.
 */
function LoggedMealCard({
  meal,
  items,
  selecting,
  selected,
  onSelect,
  onLongPress,
  swipeX,
}: {
  meal: PlannedMeal;
  items: MealItem[];
  selecting: boolean;
  selected: boolean;
  onSelect: () => void;
  onLongPress: () => void;
  /** Horizontal swipe offset, so the edge the panel uncovers can go straight. */
  swipeX: SharedValue<number>;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const [expanded, setExpanded] = useState(false);
  const expandable = items.length > 1;
  const at = loggedClock(meal.loggedAt);
  const corners = useAnimatedStyle(() => swipeCardCorners(swipeX.value));
  const fold = useSharedValue(0);
  /** The open plate's own height, measured while it sits clipped inside the card. */
  const contentH = useSharedValue(0);
  /** Selection folds every plate shut; each row keeps its own expanded state. */
  const unfolded = expanded && !selecting;

  useEffect(() => {
    fold.value = reduce
      ? unfolded
        ? 1
        : 0
      : withTiming(unfolded ? 1 : 0, {
          // Opening can be quick; closing needs a gentler curve so the card doesn't snap
          // shut in its last third.
          duration: unfolded ? 220 : 300,
          easing: unfolded ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic),
        });
  }, [unfolded, fold, reduce]);

  const chevron = useAnimatedStyle(() => ({
    transform: [{ rotate: `${fold.value * 180}deg` }],
  }));

  /** The plate grows and shrinks by animating its measured height, so the cards below travel
   *  with it instead of jumping when the block mounts. */
  const unfold = useAnimatedStyle(() => ({
    height: fold.value * contentH.value,
  }));

  const comma = meal.title.indexOf(",");
  const named = expandable
    ? { name: meal.label, detail: meal.title }
    : comma > 0
      ? { name: meal.title.slice(0, comma).trim(), detail: meal.title.slice(comma + 1).trim() }
      : { name: meal.title, detail: "" };

  const row = (
    <View style={styles.loggedRow}>
      <FoodImage source={meal.image} name={entryIconName(meal.title)} size={54} radius={15} />
      <View style={styles.loggedInfo}>
        <View style={styles.loggedTitleRow}>
          <Text numberOfLines={1} style={[styles.loggedName, { color: c.text }]}>
            {named.name}
          </Text>
          {expandable && !selecting ? (
            <Animated.View style={chevron}>
              <ChevronDown size={17} color={c.textTertiary} strokeWidth={2.4} />
            </Animated.View>
          ) : null}
        </View>
        {named.detail ? (
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            style={[styles.loggedDetail, { color: c.textSecondary }]}
          >
            {named.detail}
          </Text>
        ) : null}
        <Text numberOfLines={1} style={[styles.loggedMeta, { color: c.textTertiary }]}>
          {meal.kcal} kcal · {meal.protein} g protein{at ? ` · ${at}` : ""}
        </Text>
      </View>
      {selecting ? <View style={styles.loggedSelectSlot} /> : null}
      {selecting ? (
        <View style={styles.selectMark} pointerEvents="none">
          <Tick on={selected} size={26} />
        </View>
      ) : null}
    </View>
  );

  return (
    <Animated.View
      style={[
        styles.loggedCard,
        {
          backgroundColor: selecting && selected ? c.ringSoft : c.surface,
        },
        corners,
      ]}
    >
      <Pressable
        onPress={() => {
          if (selecting) {
            haptics.select();
            onSelect();
            return;
          }
          if (!expandable) return;
          haptics.light();
          setExpanded((v) => !v);
        }}
        onLongPress={() => {
          if (selecting) return;
          onLongPress();
        }}
        delayLongPress={320}
        accessibilityRole="button"
        accessibilityState={{
          selected: selecting ? selected : undefined,
          expanded: selecting ? undefined : expandable ? unfolded : undefined,
        }}
        accessibilityLabel={
          selecting
            ? `${named.name}, ${selected ? "selected" : "not selected"}`
            : `${named.name}, ${meal.kcal} kcal${expandable ? `, ${items.length} items` : ""}${at ? `, logged ${at}` : ""}`
        }
        accessibilityHint={
          selecting
            ? "Double tap to toggle selection"
            : expandable
              ? "Double tap to show the items. Long press to select"
              : "Long press to select"
        }
        style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}
      >
        {row}
      </Pressable>
      {expandable ? (
        <Animated.View
          style={[styles.loggedFold, unfold]}
          pointerEvents={unfolded ? "auto" : "none"}
          accessibilityElementsHidden={!unfolded}
          importantForAccessibility={unfolded ? "auto" : "no-hide-descendants"}
        >
          <View
            onLayout={(e) => {
              contentH.value = e.nativeEvent.layout.height;
            }}
            style={[styles.loggedItems, { borderTopColor: c.separator }]}
          >
            {items.map((item) => (
              <View key={item.id} style={styles.loggedItemRow}>
                <View style={[styles.loggedItemDot, { backgroundColor: c.textTertiary }]} />
                <Text style={[styles.loggedItem, { color: c.textSecondary }]}>{item.text}</Text>
              </View>
            ))}
          </View>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

/** Width of the action column behind a logged card, and how far the card must travel to commit. */
const SWIPE_ACTION = 96;
const SWIPE_COMMIT = 92;
/** The share of the row a card must cross for the bin lid to stand fully open. */
const SWIPE_OPEN = 0.45;
/** The Save panel's gold is light in both skins, so its ink stays dark instead of following `text`. */
const SAVE_INK = "#1B1923";

/** Square off the card edge that the swipe uncovers so the action fill meets it flush. */
function swipeCardCorners(translation: number) {
  "worklet";
  const curve = interpolate(Math.abs(translation), [0, 16], [22, 0], Extrapolation.CLAMP);
  return {
    borderTopLeftRadius: translation > 0 ? curve : 22,
    borderBottomLeftRadius: translation > 0 ? curve : 22,
    borderTopRightRadius: translation < 0 ? curve : 22,
    borderBottomRightRadius: translation < 0 ? curve : 22,
  };
}

/** The save star's outline, matching the reference star icon's geometry. */
const STAR_PATH =
  "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z";

/** Save star, scrubbed by `progress`; solid once the food is saved. */
function StarGlyph({
  progress,
  saved,
  color,
  size = 28,
}: {
  progress: SharedValue<number>;
  saved: boolean;
  color: string;
  size?: number;
}) {
  const style = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      transform: [
        {
          rotate: `${interpolate(
            p,
            [0, 0.25, 0.5, 0.75, 1],
            [0, -12, 10, -5, 0],
            Extrapolation.CLAMP,
          )}deg`,
        },
        {
          scale: interpolate(
            p,
            [0, 0.25, 0.5, 0.75, 1],
            [1, 1.06, 0.97, 1.02, 1],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, style]}
      >
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Path
            d={STAR_PATH}
            fill={saved ? color : "none"}
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** Removal bin, scrubbed by `progress`; only the lid and bars move. */
function TrashGlyph({
  progress,
  color,
  size = 32,
}: {
  progress: SharedValue<number>;
  color: string;
  size?: number;
}) {
  const stroke = { stroke: color, strokeWidth: 2, fill: "none" };
  const bars = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.55], [1, 0], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(
          progress.value,
          [0, 0.55],
          [0, (5 / 24) * size],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));
  const lid = useAnimatedStyle(() => ({
    transform: [{ rotate: `${24 * progress.value}deg` }],
  }));
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, bars]}>
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Path d="M10 11v6M14 11v6" {...stroke} strokeLinecap="round" />
        </Svg>
      </Animated.View>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Path
            d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"
            {...stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </View>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { transformOrigin: `${(21 / 24) * size}px ${(6 / 24) * size}px` },
          lid,
        ]}
      >
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Path d="M3 6h18" {...stroke} strokeLinecap="round" />
          <Path
            d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
            {...stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** Action icon and label, centred on the strip the card has uncovered. */
function SwipeAction({
  side,
  swipeX,
  icon,
  label,
  ink,
}: {
  side: "left" | "right";
  swipeX: SharedValue<number>;
  icon: React.ReactNode;
  label: string;
  ink: string;
}) {
  const style = useAnimatedStyle(() => ({
    transform: [
      {
        translateX:
          swipeX.value / 2 + (side === "left" ? -SWIPE_ACTION / 2 : SWIPE_ACTION / 2),
      },
    ],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.swipeAction, side === "left" ? { left: 0 } : { right: 0 }, style]}
    >
      {icon}
      <Text style={[styles.swipeActionLabel, { color: ink }]}>{label}</Text>
    </Animated.View>
  );
}

/**
 * Swipeable diary entry: right saves to favourites, left removes. The row behind the card takes
 * the action colour so a long pull fills the well.
 */
function SwipeableLoggedMeal({
  meal,
  items,
  saved,
  selecting,
  selected,
  onSelect,
  onLongPress,
  onRemove,
  onFavourite,
}: {
  meal: PlannedMeal;
  items: MealItem[];
  saved: boolean;
  selecting: boolean;
  selected: boolean;
  onSelect: () => void;
  onLongPress: () => void;
  onRemove: () => void;
  onFavourite: () => void;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  /** The card's travel, shared with the backdrops, the icons and the card's own corners. */
  const swipeX = useSharedValue(0);
  const rowWidth = useSharedValue(0);
  /** A commit's finish animation is running; further drags wait for it to land. */
  const settling = useSharedValue(false);
  /** How far into a full pull the card is — the lid's and star's cue. */
  const open = useDerivedValue(() =>
    Math.min(1, Math.abs(swipeX.value) / (Math.max(rowWidth.value, 1) * SWIPE_OPEN)),
  );
  const saveBackdrop = useAnimatedStyle(() => ({
    opacity: swipeX.value > 0 ? 1 : 0,
  }));
  const removeBackdrop = useAnimatedStyle(() => ({
    opacity: swipeX.value < 0 ? 1 : 0,
  }));
  const card = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeX.value }],
  }));
  /** Square the backing's uncovered edge like the card, or it paints white crescents at the seam. */
  const cardShell = useAnimatedStyle(() => swipeCardCorners(swipeX.value));

  const pan = Gesture.Pan()
    .enabled(!selecting)
    .activeOffsetX([-10, 10])
    .failOffsetY([-12, 12])
    .onUpdate((event) => {
      "worklet";
      if (settling.value) return;
      const width = Math.max(rowWidth.value, 1);
      let x = event.translationX;
      // Past the row's own width the pull turns rubbery, so the card can never tear out of its
      // well and show the page underneath.
      if (x > width) x = width + (x - width) * 0.18;
      else if (x < -width) x = -width + (x + width) * 0.18;
      swipeX.set(x);
    })
    .onEnd((event) => {
      "worklet";
      if (settling.value) return;
      const travel = swipeX.value;
      const far = Math.abs(travel) >= SWIPE_COMMIT;
      const flick = Math.abs(event.velocityX) > 900 && Math.abs(travel) > 24;
      if (!far && !flick) {
        // A plain ease home, not a spring: an underdamped return crosses zero and flips the
        // action colour for a frame, which reads as a jump even when the card barely moved.
        swipeX.set(
          withTiming(0, { duration: reduce ? 0 : 220, easing: Easing.out(Easing.cubic) }),
        );
        return;
      }
      settling.set(true);
      if (travel > 0) {
        // Saving keeps the row: flash the gold, then return the card under the updated star.
        runOnJS(onFavourite)();
        swipeX.set(
          withTiming(0, { duration: reduce ? 0 : 260, easing: Easing.out(Easing.cubic) }, () => {
            settling.set(false);
          }),
        );
        return;
      }
      // Commit at once; the row's own exit carries the card out. A separate glide here
      // delayed removal.
      runOnJS(onRemove)();
    });

  return (
    <GestureDetector gesture={pan} touchAction="pan-y">
      <View
        style={[styles.swipeable, { backgroundColor: c.surface }]}
        onLayout={(e) => {
          rowWidth.set(e.nativeEvent.layout.width);
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: c.amber }, saveBackdrop]}
        />
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: c.danger }, removeBackdrop]}
        />
        <SwipeAction
          side="left"
          swipeX={swipeX}
          icon={<StarGlyph progress={open} saved={saved} color={SAVE_INK} />}
          label={saved ? "Unsave" : "Save"}
          ink={SAVE_INK}
        />
        <SwipeAction
          side="right"
          swipeX={swipeX}
          icon={<TrashGlyph progress={open} color={c.onDanger} />}
          label="Remove"
          ink={c.onDanger}
        />
        <Animated.View
          style={[styles.swipeableCard, { backgroundColor: c.surface }, card, cardShell]}
        >
          <LoggedMealCard
            meal={meal}
            items={items}
            selecting={selecting}
            selected={selected}
            onSelect={onSelect}
            onLongPress={onLongPress}
            swipeX={swipeX}
          />
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.swipeRing,
            {
              borderColor: selecting && selected ? c.ring : c.separator,
              borderWidth: selecting && selected ? 1.5 : StyleSheet.hairlineWidth,
            },
            card,
            cardShell,
          ]}
        />
      </View>
    </GestureDetector>
  );
}

/** A YYYY-MM-DD key at local noon, so a day never shifts under a DST change. */
function dateFromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 12);
}

/** "Sat, Dec 5" — the spoken form of a diary day. */
function moveDayLabel(key: string): string {
  return dateFromKey(key).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** The four pages a correction can land on, oldest first, so today sits on the right. */
function moveDays(today: string): string[] {
  return [3, 2, 1, 0].map((back) => {
    const date = dateFromKey(today);
    date.setDate(date.getDate() - back);
    return todayKey(date);
  });
}

function defaultMoveTarget(current: string, today: string): string {
  if (current !== today) return today;
  const date = dateFromKey(today);
  date.setDate(date.getDate() - 1);
  return todayKey(date);
}

/** The id a diary entry is addressed by. Every row has a logId; the fallback keeps older rows safe. */
const mealKey = (meal: PlannedMeal) => meal.logId ?? meal.id;

/** One date in the target row. The shared pick surface carries the fill and check. */
function MoveDayOption({
  week,
  date,
  today,
  selected,
  disabled,
  onPress,
}: {
  week: string;
  date: number;
  today: boolean;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors: c } = useAppTheme();

  return (
    <PickSurface
      selected={selected}
      disabled={disabled}
      onPress={onPress}
      accessibilityLabel={
        disabled ? `${week}, ${date}, the current day` : `Move to ${week}, ${date}${today ? ", today" : ""}`
      }
      containerStyle={styles.moveDay}
      style={[styles.moveDayCard, today && styles.moveDayCardToday]}
      checkSize={20}
      checkTop={-5}
      checkRight={-6}
    >
      <Text
        style={[styles.moveDayWeek, { color: selected ? c.onAccent : c.textSecondary }]}
        numberOfLines={1}
      >
        {week}
      </Text>
      <Text
        style={[styles.moveDayDate, { color: selected ? c.onAccent : c.text }]}
        numberOfLines={1}
      >
        {date}
      </Text>
      {today ? (
        <Text
          style={[styles.moveDayToday, { color: selected ? c.onAccent : c.textTertiary }]}
          numberOfLines={1}
        >
          TODAY
        </Text>
      ) : null}
    </PickSurface>
  );
}

/** One meal plate, drawn by the same shared pick surface as the date above it. */
function MoveMealOption({
  slot,
  icon: Icon,
  selected,
  onPress,
}: {
  slot: Slot;
  icon: LucideIcon;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors: c } = useAppTheme();

  return (
    <PickSurface
      selected={selected}
      onPress={onPress}
      accessibilityLabel={`File under ${slot}`}
      containerStyle={styles.moveMeal}
      style={styles.moveMealCard}
      checkSize={20}
      checkTop={-5}
      checkRight={-6}
    >
      <Icon size={20} color={selected ? c.onAccent : c.textSecondary} strokeWidth={2.1} />
      <Text
        style={[styles.moveMealLabel, { color: selected ? c.onAccent : c.textSecondary }]}
        numberOfLines={1}
      >
        {slot}
      </Text>
    </PickSurface>
  );
}

/**
 * Move picker: entries leave their page and land on another within the Home history window.
 * Shows the current day and meal, then the target; the current day is not selectable.
 */
function MoveDaySheet({
  visible,
  items,
  from,
  day,
  today,
  slot,
  canPickSlot,
  onPick,
  onSlot,
  onClose,
  onMove,
}: {
  visible: boolean;
  /** The selected diary entries; count, calories and the thumbnail all come from them. */
  items: PlannedMeal[];
  /** The day the entries are on now. */
  from: string;
  day: string;
  today: string;
  /** The meal the entries share, or null when the selection mixes meals. */
  slot: string | null;
  canPickSlot: boolean;
  onPick: (date: string) => void;
  onSlot: (slot: string) => void;
  onClose: () => void;
  onMove: (date: string) => void;
}) {
  const { colors: c } = useAppTheme();
  const days = useMemo(() => moveDays(today), [today]);
  const count = items.length;
  const kcal = items.reduce((sum, item) => sum + item.kcal, 0);
  const first = items[0];
  const picked = moveDayLabel(day);
  // The title names what is being moved; the source and the TO card name where it sits and lands.
  const source = canPickSlot ? first?.label ?? null : null;
  const title = `Move ${source ? source.toLowerCase() : count === 1 ? "entry" : `${count} entries`}`;

  const icons: Record<Slot, LucideIcon> = {
    Breakfast: Coffee,
    Lunch: Utensils,
    Snack: Cookie,
    Dinner: Moon,
  };
  const sourceSlot = source && SLOTS.includes(source as Slot) ? (source as Slot) : null;
  const SourceIcon = sourceSlot ? icons[sourceSlot] : Utensils;

  const fromDate = dateFromKey(from);
  const stamp = `${from === today ? "TODAY · " : ""}${fromDate
    .toLocaleDateString(undefined, { weekday: "short" })
    .toUpperCase()}, ${fromDate
    .toLocaleDateString(undefined, { month: "short", day: "numeric" })
    .toUpperCase()}`;
  const sourceTitle = sourceSlot ?? (count === 1 ? "Entry" : `${count} entries`);
  const itemLine = `${count === 1 ? "1 item" : `${count} items`}${
    kcal > 0 ? ` · ~${Math.round(kcal)} kcal` : ""
  }`;

  // Nudge the connector and fade the TO card whenever the target changes; skip the first render.
  const settled = useRef(false);
  const nudge = useSharedValue(0);
  const toPulse = useSharedValue(1);
  useEffect(() => {
    if (!settled.current) {
      settled.current = true;
      return;
    }
    nudge.value = withSequence(
      withTiming(3.5, { duration: 140, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: 220, easing: Easing.inOut(Easing.quad) }),
    );
    toPulse.value = withSequence(
      withTiming(0.5, { duration: 110, easing: Easing.out(Easing.quad) }),
      withTiming(1, { duration: 240, easing: Easing.inOut(Easing.quad) }),
    );
  }, [day, slot, nudge, toPulse]);
  const arrowDrop = useAnimatedStyle(() => ({ transform: [{ translateY: nudge.value }] }));
  // Target card fades only, no slide or bounce.
  const toSettle = useAnimatedStyle(() => ({ opacity: toPulse.value }));

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      header={
        <View style={styles.moveHead}>
          <View
            style={[
              styles.moveHeadIcon,
              {
                backgroundColor: c.surface,
                borderColor: c.separator,
              },
            ]}
          >
            <ArrowLeftRight size={20} color={c.text} strokeWidth={2.2} />
          </View>
          <View style={styles.moveHeadCopy}>
            <Text style={[styles.moveTitle, { color: c.text }]} accessibilityRole="header">
              {title}
            </Text>
            <Text style={[styles.moveSub, { color: c.textSecondary }]}>
              {count === 1
                ? "Choose where this item should go"
                : "Choose where these items should go"}
            </Text>
          </View>
        </View>
      }
      footer={
        <Pressable
          disabled={!count || day === from}
          onPress={() => {
            haptics.success();
            onMove(day);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Move to ${picked}${slot ? `, ${slot}` : ""}`}
          style={({ pressed }) => [
            styles.moveCta,
            {
              backgroundColor: c.accent,
              opacity: !count || day === from ? 0.4 : pressed ? 0.88 : 1,
            },
          ]}
        >
          <Text style={[styles.moveCtaLabel, { color: c.onAccent }]}>
            {count === 1 ? "Move item" : `Move ${count} items`}
          </Text>
        </Pressable>
      }
    >
      <View style={styles.moveBody}>
        <View>
          <Text style={[styles.moveSection, { color: c.textTertiary }]}>From</Text>
          <View
            style={[
              styles.moveSource,
              { backgroundColor: c.surface, borderColor: c.separator },
            ]}
          >
            <View style={[styles.moveSourceIcon, { backgroundColor: c.background }]}>
              <SourceIcon size={21} color={c.textSecondary} strokeWidth={2.1} />
            </View>
            <View style={styles.moveSourceCopy}>
              <Text style={[styles.moveSourceTitle, { color: c.text }]} numberOfLines={1}>
                {sourceTitle}
              </Text>
              <Text style={[styles.moveSourceSub, { color: c.textSecondary }]} numberOfLines={1}>
                {itemLine}
              </Text>
            </View>
            <View style={[styles.moveStamp, { backgroundColor: c.backgroundElement }]}>
              <Text style={[styles.moveStampText, { color: c.textSecondary }]} numberOfLines={1}>
                {stamp}
              </Text>
            </View>
          </View>
        </View>

        <View
          style={styles.moveFlow}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={styles.moveFlowDots}>
            {[0, 1, 2, 3, 4].map((i) => (
              <View key={i} style={[styles.moveFlowDot, { backgroundColor: c.trackStrong }]} />
            ))}
          </View>
          <Animated.View style={arrowDrop}>
            <ArrowDown size={18} color={c.textSecondary} strokeWidth={2.2} />
          </Animated.View>
        </View>

        <View>
          <Text style={[styles.moveSection, { color: c.textTertiary }]}>Move to</Text>
          <View style={styles.moveDates}>
            {days.map((key) => {
              const d = dateFromKey(key);
              return (
                <MoveDayOption
                  key={key}
                  week={d.toLocaleDateString(undefined, { weekday: "short" })}
                  date={d.getDate()}
                  today={key === today}
                  selected={key === day}
                  disabled={key === from}
                  onPress={() => {
                    haptics.select();
                    onPick(key);
                  }}
                />
              );
            })}
          </View>

          {canPickSlot ? (
            <View style={styles.moveMeals}>
              {SLOTS.map((s) => (
                <MoveMealOption
                  key={s}
                  slot={s}
                  icon={icons[s]}
                  selected={s === slot}
                  onPress={() => {
                    haptics.select();
                    onSlot(s);
                  }}
                />
              ))}
            </View>
          ) : null}
        </View>

        <View style={styles.moveToSection}>
          <Text style={[styles.moveSection, { color: c.textTertiary }]}>To</Text>
          <Animated.View
            style={[
              styles.moveReceipt,
              { backgroundColor: c.surface, borderColor: c.separator },
              toSettle,
            ]}
          >
            <FoodImage source={first?.image} name={first?.title} size={44} radius={22} />
            <View style={styles.moveReceiptCopy}>
              <Text style={[styles.moveReceiptTitle, { color: c.text }]} numberOfLines={1}>
                {picked}
                {slot ? ` · ${slot}` : ""}
              </Text>
              <Text style={[styles.moveReceiptSub, { color: c.textSecondary }]} numberOfLines={1}>
                {itemLine}
              </Text>
            </View>
          </Animated.View>
        </View>
      </View>
    </Sheet>
  );
}

export default function FoodScreen() {
  const { colors: c } = useAppTheme();
  const { mealsFor, today, removeLoggedMeal, restoreLoggedMeal, moveLoggedMeals } = useNutrition();
  const { meals: savedMeals, addFavourite, removeFavourite } = useFavouriteMeals();
  const toast = useToast();
  const { plan } = usePlan();
  const { scan, date: dateParam, search: searchParam, slot: slotParam } = useLocalSearchParams<{ scan?: string; date?: string; search?: string; slot?: string }>();
  /** The meal tab Add food was pressed under: foods logged from this visit file there first. */
  const initialSlot = slotParam && SLOTS.includes(slotParam as Slot) ? (slotParam as Slot) : undefined;

  const searchSession = useMemo(
    () =>
      createFoodSearchSession({
        searchRemote: searchFoods,
        searchLocal: (text) => searchIndianFoods(text, 20),
        loadImages: loadProductImages,
      }),
    [],
  );
  const searchState = useSyncExternalStore(searchSession.subscribe, searchSession.getState, searchSession.getState);
  const query = searchState.query;
  const results = searchState.products;
  const searching = searchState.searching;
  const searchError = searchState.error;
  /** The focused search: the field takes the page and everything below it steps aside. */
  const [searchOpen, setSearchOpen] = useState(false);
  /** What the list is narrowed by. The sheet edits a copy and applies it in one go. */
  const [filters, setFilters] = useState<FoodFilters>(DEFAULT_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [handledScan, setHandledScan] = useState<string | null>(null);
  const [target, setTarget] = useState<LogTarget | null>(null);
  const barcodeLookupGen = useRef(0);
  const [chatOpen, setChatOpen] = useState(false);
  /** Long-press selection over the day's entries. */
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveDay, setMoveDay] = useState(() => defaultMoveTarget(today, today));
  const [moveSlot, setMoveSlot] = useState<string | null>(null);
  const exitSelection = useCallback(() => {
    setSelecting(false);
    setSelectedIds(new Set());
    setMoveOpen(false);
  }, []);
  const reduce = useReduceMotion();
  /** Natural height of the title block, measured once. Search folds it away; measuring the
   *  folded height would shrink it again on the next frame. */
  const [titleH, setTitleH] = useState(0);
  const open = useSharedValue(0);
  /** What the close animation is heading for. A reopen during the glide must not let the
   *  landing callback shut the search. */
  const searchWanted = useRef(false);
  /** The results stay mounted for the closing fade, but stop taking taps the moment it starts. */
  const [searchClosing, setSearchClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearCloseTimer = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);
  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);
  // Leaving the diary page (tab switch, history, settings) ends the selection with it.
  useFocusEffect(
    useCallback(
      () => () => {
        dismissKeyboard();
        exitSelection();
      },
      [exitSelection],
    ),
  );
  const inputRef = useRef<TextInputRef>(null);
  /** Back to a clean field: the next search starts from nothing, not from the last query. */
  const resetSearch = useCallback(() => {
    searchSession.reset();
  }, [searchSession]);
  const setSearchMode = useCallback(
    (next: boolean) => {
      searchWanted.current = next;
      clearCloseTimer();
      if (next) {
        // Selection belongs to the diary page; the search surface replaces it.
        exitSelection();
        // The glide starts on tap rather than after commit, so it runs while the page rebuilds.
        setSearchClosing(false);
        glideSearch(open, 1, reduce, SEARCH_OPEN_MS);
        setSearchOpen(true);
        return;
      }
      // Closing swaps nothing on tap. The title folds back in, and the food page
      // only takes the layout back once that glide has landed.
      dismissKeyboard();
      setSearchClosing(true);
      glideSearch(open, 0, reduce, SEARCH_CLOSE_MS, () => {
        if (searchWanted.current) return;
        setSearchClosing(false);
        setSearchOpen(false);
        resetSearch();
      });
      // A screen frozen mid-glide can drop the landing callback. Settle the state once the
      // close window has passed so the results layer cannot linger over the page.
      if (!reduce) {
        closeTimer.current = setTimeout(() => {
          closeTimer.current = null;
          if (searchWanted.current) return;
          setSearchClosing(false);
          setSearchOpen(false);
          resetSearch();
        }, SEARCH_CLOSE_MS + 120);
      }
    },
    [reduce, open, clearCloseTimer, resetSearch, exitSelection],
  );
  const titleStyle = useAnimatedStyle(() => {
    // Unmeasured, the row sizes itself. A height of 0 here would hide it before onLayout runs.
    if (titleH <= 0) return { marginBottom: 18 };
    return {
      height: titleH * (1 - open.value),
      marginBottom: 18 * (1 - open.value),
      opacity: interpolate(open.value, [0, 0.5], [1, 0], Extrapolation.CLAMP),
    };
  }, [titleH]);
  const backStyle = useAnimatedStyle(() => ({
    opacity: interpolate(open.value, [0.4, 0.8], [0, 1], Extrapolation.CLAMP),
  }));
  const filterStyle = useAnimatedStyle(() => ({
    opacity: interpolate(open.value, [0.62, 0.94], [0, 1], Extrapolation.CLAMP),
    transform: [
      { scale: interpolate(open.value, [0.62, 1], [0.55, 1], Extrapolation.CLAMP) },
    ],
  }));
  const barStyle = useAnimatedStyle(() => ({
    marginLeft: (HEADER_BUTTON_SIZE + 6) * open.value,
    marginRight: (HEADER_BUTTON_SIZE + 6) * open.value,
  }));
  /** The browse and results bodies cross-fade during the first half of the glide. Both are
   *  mounted, so neither appears as a skeleton. */
  const browseStyle = useAnimatedStyle(() => ({
    opacity: interpolate(open.value, [0, 0.55], [1, 0], Extrapolation.CLAMP),
  }));
  const popularStyle = useAnimatedStyle(() => ({
    opacity: interpolate(open.value, [0, 0.55], [0, 1], Extrapolation.CLAMP),
  }));

  // A ref, not state: recording the handled param must not re-render and re-run the effect
  // below — its cleanup would cancel the focus timer before the keyboard ever opens.
  const handledSearch = useRef<string | null>(null);
  // Quick log asks for the search to be open on arrival. Focus is what opens it.
  useEffect(() => {
    if (!searchParam || searchParam === handledSearch.current) return;
    handledSearch.current = searchParam;
    // The route change lands before the screen is idle; opening on the next frame keeps the
    // search glide from competing with the first render.
    const frame = requestAnimationFrame(() => {
      setSearchMode(true);
    });
    const t = setTimeout(() => inputRef.current?.focus(), 280);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(t);
    };
  }, [searchParam, setSearchMode]);
  const cloudRef = useRef<GlowCloudHandle>(null);

  useEffect(() => () => searchSession.dispose(), [searchSession]);

  // The quick-log sheet navigates here with a fresh ?scan=<timestamp>. Derived, not an effect:
  // the scanner shows while that value hasn't been consumed yet.
  const scanRequested = !!scan && scan !== handledScan;
  const scannerVisible = scannerOpen || scanRequested;
  const closeScanner = () => {
    setScannerOpen(false);
    if (scan) setHandledScan(scan);
  };

  const isSearching = searchState.isSearching;
  /** The results surface owns the page and its taps; false once the close starts. */
  const searchActive = searchOpen && !searchClosing;
  useHoldDockWhile(searchActive);
  const parsed = useMemo(() => parseQuery(query), [query]);
  const selectedDate = typeof dateParam === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : today;
  const loggedToday = mealsFor(selectedDate);
  /** The plan's plates for the day, so a combined diary entry can list what it was made of. */
  const planMeals = useMemo(
    () => (plan ? planDayOn(plan, selectedDate)?.meals ?? [] : []),
    [plan, selectedDate],
  );
  const selectedDateLabel = selectedDate === today ? "today" : new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

  // Changing pages resets the selection: those ids belong to the day that was on screen.
  const selectionDate = useRef(selectedDate);
  useEffect(() => {
    if (selectionDate.current === selectedDate) return;
    selectionDate.current = selectedDate;
    exitSelection();
  }, [selectedDate, exitSelection]);

  const selectedMeals = selecting
    ? loggedToday.filter((meal) => selectedIds.has(mealKey(meal)))
    : [];
  const selectedCount = selectedMeals.length;
  /** A batch can only be re-filed under one meal when every entry already shares it. */
  const selectedSlots = [...new Set(selectedMeals.map((meal) => meal.label))];
  const toggleSelection = useCallback((key: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const startSelection = useCallback((key: string) => {
    haptics.medium();
    setSelecting(true);
    setSelectedIds(new Set([key]));
  }, []);

  /** Everything the local table matched, before the filters narrow it down. */
  const indianAll = searchState.local;
  /** What the list is showing: the search's matches, or the everyday dishes before a search. */
  const listed = isSearching ? indianAll : POPULAR;
  /** The filtered list: the serving size, the macros, the diet — then the order. */
  const indian = useMemo(() => applyFilters(indianAll, filters), [indianAll, filters]);
  const products = useMemo(() => {
    if (filters.sort === "protein") {
      return [...results].sort((a, b) => b.nutriments.protein100g - a.nutriments.protein100g);
    }
    if (filters.sort === "kcal") {
      return [...results].sort((a, b) => a.nutriments.kcal100g - b.nutriments.kcal100g);
    }
    return results;
  }, [results, filters.sort]);
  const filtersOn = activeFilterCount(filters);

  const onQueryChange = (v: string) => {
    searchSession.setQuery(v);
  };

  const clearQuery = () => {
    onQueryChange("");
    inputRef.current?.focus();
  };
  const closeSearch = useCallback(() => {
    dismissKeyboard();
    setSearchMode(false);
  }, [setSearchMode]);

  // The hardware back closes search before leaving the screen.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      // Selection is the top layer over the diary, so back leaves it before the page.
      if (selecting) {
        exitSelection();
        return true;
      }
      if (!searchActive) return false;
      closeSearch();
      return true;
    });
    return () => sub.remove();
  }, [searchActive, closeSearch, selecting, exitSelection]);

  // Dark mode uses the accent-soft surface with a cream icon; a full accent card would be
  // too bright against the dark screen.
  const darkAsk = c.mode === "dark";
  const ask = {
        card: darkAsk ? c.accentSoft : c.lime,
        border: darkAsk ? c.separator : "transparent",
        // Icon tile: a dark wash on the light card and a light wash on the dark card.
        iconBg: darkAsk ? c.accentLight : "rgba(18,20,10,0.12)",
        title: darkAsk ? c.text : c.onLime,
        sub: darkAsk ? c.textSecondary : c.onLime,
        accent: darkAsk ? c.accent : c.onLime,
      };

  const handleScan = async (result: ScanResult) => {
    closeScanner();
    if (result.kind === "text") {
      setSearchMode(true);
      onQueryChange(result.value.slice(0, 120));
      setTimeout(() => inputRef.current?.focus(), 280);
      return;
    }
    const code = result.value;
    const gen = ++barcodeLookupGen.current;
    setTarget({ kind: "barcodeLookup", code });
    try {
      const product = await lookupBarcode(code);
      if (barcodeLookupGen.current !== gen) return;
      setTarget(
        product
          ? { kind: "product", product, source: "barcode" }
          : { kind: "manual", barcode: code },
      );
    } catch (e) {
      if (barcodeLookupGen.current !== gen) return;
      setTarget({
        kind: "barcodeLookup",
        code,
        error: friendlyErrorMessage(e, "Couldn’t look up that barcode. Try again."),
      });
    }
  };

  const openFood = (food: IndianFood) =>
    setTarget({
      kind: "indian",
      food,
      // The query carries the portion: "2 rotis", "a large plate", "with 2 tsp oil".
      hint: { qty: parsed.qty, unit: parsed.unit, size: parsed.size, oilTsp: parsed.oilTsp },
    });

  /** The search settled with nothing to show on either side of the directory — whether the
   *  directory answered "none" or the request failed. Both end on the same door: log it yourself. */
  const noMatches =
    !searching && products.length === 0 && indian.length === 0;
  /** A search is still in flight and has nothing to show yet. */
  const searchingEmpty = searching && products.length === 0 && indian.length === 0;

  /** Search results, the manual-log link, and the empty state. */
  const resultsList = (
    <>
      {/* A failed product search still says so when local matches are listed; otherwise the
          empty screen below carries the reason and the manual-log door. */}
      {searchError && (indian.length > 0 || products.length > 0) && (
        <Text
          style={[styles.searchNoticeText, { color: c.textSecondary }]}
          accessibilityRole="alert"
        >
          {indian.length > 0
            ? "Online search unavailable. Showing saved foods only."
            : searchError}
        </Text>
      )}
      {searchingEmpty && (
        <View style={styles.searchWait}>
          <ActivityIndicator
            size="small"
            color={c.accent}
            style={styles.searchSpinner}
          />
        </View>
      )}
      {noMatches ? (
        <Animated.View entering={reduce ? undefined : FadeIn.duration(220)}>
          <SearchEmpty
            onLogIt={() => setTarget({ kind: "manual" })}
            body={searchError ?? undefined}
          />
        </Animated.View>
      ) : (
        <>
          {indian.map((f) => (
            <LocalRow key={f.id} food={f} onPress={() => openFood(f)} />
          ))}
          {products.map((r) => (
            <ProductRow
              key={r.code || r.title}
              product={r}
              onPress={() => setTarget({ kind: "product", product: r, source: "search" })}
            />
          ))}
        </>
      )}
    </>
  );

  /** The everyday dishes, for a search that hasn't started yet. */
  const popularList = (
    <>
      <Text style={[styles.filterLabel, { color: c.textSecondary }]}>Popular</Text>
      {applyFilters(POPULAR, filters).map((f) => (
        <View key={f.id}>
          <LocalRow food={f} onPress={() => openFood(f)} />
        </View>
      ))}
    </>
  );

  const openChat = () => {
    haptics.light();
    setChatOpen(true);
  };

  /** A swipe left: the entry leaves and the receipt offers it back. */
  const removeMeal = (meal: PlannedMeal) => {
    const removed = removeLoggedMeal(meal.logId ?? meal.id);
    if (!removed) return;
    haptics.light();
    const where = selectedDate === today ? "today’s log" : selectedDateLabel;
    toast.show({
      title: "Removed",
      body: `${mealTitle([meal.title])} is out of ${where}.`,
      placement: "top",
      duration: 4500,
      key: `removed-${removed.id}`,
      action: {
        label: "Undo",
        onPress: () => {
          haptics.success();
          restoreLoggedMeal(removed);
        },
      },
    });
  };

  /** The saved copy of a logged food, if the star already holds it. */
  const savedCopyOf = (meal: PlannedMeal) =>
    savedMeals.find((f) => f.entries.length === 1 && f.entries[0]?.title === meal.title);

  /** A swipe right toggles the food under the star: the first time saves it, the next unsaves. */
  const toggleFavourite = (meal: PlannedMeal) => {
    const name = mealTitle([meal.title]);
    const copy = savedCopyOf(meal);
    if (copy) {
      haptics.light();
      void removeFavourite(copy.id);
      toast.show({
        title: "Unsaved",
        body: `${name} left the star.`,
        placement: "top",
        key: `saved-${meal.id}`,
      });
      return;
    }
    haptics.success();
    void addFavourite(name, [
      {
        title: meal.title,
        kcal: meal.kcal,
        protein: meal.protein,
        carbs: meal.carbs,
        fat: meal.fat,
      },
    ]);
    toast.success({
      title: "Saved",
      body: `${name} is under the star.`,
      placement: "top",
      key: `saved-${meal.id}`,
    });
  };

  /** The selection's Remove: one receipt offers the whole batch back. */
  const removeSelected = () => {
    if (!selectedMeals.length) return;
    const removed: RemovedMeal[] = [];
    for (const meal of selectedMeals) {
      const gone = removeLoggedMeal(mealKey(meal));
      if (gone) removed.push(gone);
    }
    if (!removed.length) return;
    haptics.light();
    const where = selectedDate === today ? "today’s log" : selectedDateLabel;
    const n = removed.length;
    const first = selectedMeals[0];
    toast.show({
      title: n === 1 ? "Removed" : `Removed ${n} meals`,
      body:
        n === 1 && first
          ? `${mealTitle([first.title])} is out of ${where}.`
          : `${n} entries are out of ${where}.`,
      placement: "top",
      duration: 4500,
      key: "removed-batch",
      action: {
        label: "Undo",
        onPress: () => {
          haptics.success();
          for (const meal of removed) restoreLoggedMeal(meal);
        },
      },
    });
    exitSelection();
  };

  /** Selected dishes the star does not have yet. Duplicates of one title count once. */
  const unsavedSelected = (() => {
    const seen = new Set<string>();
    return selectedMeals.filter((meal) => {
      if (savedCopyOf(meal)) return false;
      if (seen.has(meal.title)) return false;
      seen.add(meal.title);
      return true;
    });
  })();
  /** Every picked entry is already under the star, so the bar says Saved instead of offering Save. */
  const selectionSaved = selectedCount > 0 && unsavedSelected.length === 0;

  /** The selection's Save: one saved meal per distinct dish, skipping what the star has. */
  const saveSelected = () => {
    if (!unsavedSelected.length) return;
    const fresh = unsavedSelected;
    const already = selectedMeals.filter((meal) => savedCopyOf(meal)).length;
    haptics.success();
    void (async () => {
      for (const meal of fresh) {
        await addFavourite(mealTitle([meal.title]), [
          {
            title: meal.title,
            kcal: meal.kcal,
            protein: meal.protein,
            carbs: meal.carbs,
            fat: meal.fat,
          },
        ]);
      }
    })();
    toast.success({
      title: fresh.length === 1 ? "Saved" : `Saved ${fresh.length} meals`,
      body:
        already > 0
          ? `${already} ${already === 1 ? "was" : "were"} already under the star.`
          : fresh.length === 1
            ? "It’s under the star for next time."
            : "They’re under the star for next time.",
      placement: "top",
      key: "saved-batch",
    });
    exitSelection();
  };

  /** The selection's Saved: tapping the filled star takes the selected dishes back out. */
  const unsaveSelected = () => {
    if (!selectionSaved) return;
    const ids = [
      ...new Set(
        selectedMeals
          .map((meal) => savedCopyOf(meal)?.id)
          .filter((id): id is string => !!id),
      ),
    ];
    if (!ids.length) return;
    haptics.light();
    void (async () => {
      for (const id of ids) await removeFavourite(id);
    })();
    toast.show({
      title: ids.length === 1 ? "Unsaved" : `Unsaved ${ids.length} meals`,
      body: ids.length === 1 ? "It left the star." : "They left the star.",
      placement: "top",
      key: "saved-batch",
    });
    exitSelection();
  };

  /** The selection's Move: re-file the batch on another day (and meal), with this page as the undo. */
  const moveSelected = (date: string) => {
    if (!selectedMeals.length) return;
    const ids = selectedMeals.map(mealKey);
    const from = selectedDate;
    const n = ids.length;
    const originalSlot = selectedSlots.length === 1 ? selectedSlots[0] : null;
    const nextSlot =
      originalSlot && moveSlot && moveSlot !== originalSlot ? moveSlot : undefined;
    moveLoggedMeals(ids, date, nextSlot);
    haptics.success();
    const to = date === today ? "today’s log" : moveDayLabel(date);
    const slotNote = nextSlot ? ` (${nextSlot.toLowerCase()})` : "";
    toast.show({
      title: n === 1 ? "Moved" : `Moved ${n} meals`,
      body:
        n === 1
          ? date === today
            ? `The entry is back in today’s log${slotNote}.`
            : `The entry now sits in ${to}${slotNote}.`
          : date === today
            ? `The entries are back in today’s log${slotNote}.`
            : `The entries now sit in ${to}${slotNote}.`,
      placement: "top",
      duration: 4500,
      key: "moved-batch",
      action: {
        label: "Undo",
        onPress: () => {
          haptics.success();
          moveLoggedMeals(ids, from, nextSlot ? originalSlot ?? undefined : undefined);
        },
      },
    });
    exitSelection();
  };

  /** Selects every entry in the day's log; the header's pill greys out once all are picked. */
  const selectAll = () => {
    if (!loggedToday.length) return;
    haptics.light();
    setSelectedIds(new Set(loggedToday.map(mealKey)));
  };

  /** Hands the selection's actions to the tab dock for as long as it is running. */
  useEffect(() => {
    if (!selecting) {
      setDockSelection(null);
      return;
    }
    setDockSelection({
      count: selectedCount,
      saved: selectionSaved,
      onMove: () => {
        haptics.light();
        setMoveDay(defaultMoveTarget(selectedDate, today));
        const unique = [...new Set(selectedMeals.map((meal) => meal.label))];
        setMoveSlot(unique.length === 1 ? unique[0] : null);
        setMoveOpen(true);
      },
      onSave: selectionSaved ? unsaveSelected : saveSelected,
      onRemove: removeSelected,
      onCancel: exitSelection,
    });
  });
  useEffect(() => () => setDockSelection(null), []);

  /** Today's log. Saved meals and the last 7 days open from the title row. */
  const askCard = (
    <Pressable
      onPressIn={() => cloudRef.current?.react()}
      onPress={openChat}
      accessibilityRole="button"
      accessibilityLabel="Ask Noeur what you ate, describe it or snap a photo"
      style={({ pressed }) => [
        styles.askCard,
        { backgroundColor: ask.card, borderColor: ask.border, opacity: pressed ? 0.88 : 1 },
      ]}
    >
      <View style={[styles.askIcon, { backgroundColor: ask.iconBg }]}>
        <GlowCloud ref={cloudRef} size={38} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.askTitle, { color: ask.title }]}>Not sure what’s in it?</Text>
        <Text style={[styles.askSub, { color: ask.sub }]}>
          Describe your meal or snap a photo. Noeur estimates it.
        </Text>
      </View>
      <ChevronRight size={18} color={ask.accent} />
    </Pressable>
  );

  const todayPage = (
    <View style={[styles.loggedList, loggedToday.length === 0 && styles.loggedListEmpty]}>
      <View style={[styles.loggedHead, selecting && styles.loggedHeadSelecting]}>
        {selecting ? (
          <>
            <Text style={[styles.loggedTitle, { color: c.text }]}>
              {selectedCount === 0 ? "Select meals" : `${selectedCount} selected`}
            </Text>
            <Pressable
              onPress={selectAll}
              disabled={selectedCount >= loggedToday.length}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Select all entries"
              style={({ pressed }) => [
                styles.selectPill,
                {
                  backgroundColor: c.backgroundElement,
                  opacity: selectedCount >= loggedToday.length ? 0.45 : pressed ? 0.55 : 1,
                },
              ]}
            >
              <Text style={[styles.selectPillLabel, { color: c.textSecondary }]}>Select all</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={[styles.loggedTitle, { color: c.text }]}>Logged {selectedDateLabel}</Text>
            {loggedToday.length > 0 ? (
              <Text style={[styles.loggedCount, { color: c.text }]}>
                {loggedToday.length} {loggedToday.length === 1 ? "item" : "items"}
              </Text>
            ) : null}
          </>
        )}
      </View>
      {loggedToday.length > 0 ? (
        <>
          {loggedToday.map((meal) => {
            /** A planned plate logged whole keeps its items in the plan, not the diary row. */
            const plate = planMeals.find((m) => m.slot === meal.label && m.text === meal.title);
            const items = plate ? splitMealItems(plate) : [];
            const key = mealKey(meal);
            return (
              <Animated.View
                key={meal.id}
                exiting={reduce ? undefined : FadeOutLeft.duration(200)}
                layout={reduce ? undefined : LinearTransition.duration(220)}
              >
                <SwipeableLoggedMeal
                  meal={meal}
                  items={items}
                  saved={!!savedCopyOf(meal)}
                  selecting={selecting}
                  selected={selectedIds.has(key)}
                  onSelect={() => {
                    // Taking the last tick off leaves nothing to act on; leave selection in
                    // the same tap, the way Cancel would.
                    if (selectedCount === 1 && selectedIds.has(key)) {
                      exitSelection();
                      return;
                    }
                    toggleSelection(key);
                  }}
                  onLongPress={() => startSelection(key)}
                  onRemove={() => removeMeal(meal)}
                  onFavourite={() => toggleFavourite(meal)}
                />
              </Animated.View>
            );
          })}
        </>
      ) : (
        <View style={styles.loggedEmptyStage}>
          <View style={styles.loggedEmpty}>
            <View style={styles.loggedEmptyIconSlot}>
              <UtensilsCrossed size={22} color={c.textTertiary} strokeWidth={2} />
            </View>
            <Text style={[styles.loggedEmptyText, { color: c.textTertiary }]}>Nothing logged yet</Text>
          </View>
        </View>
      )}
    </View>
  );

  return (
    <Screen scroll={false}>
      {/* The header keeps the field in the same slot whether the page is showing or the search
          has taken over, so opening the search never remounts the input and drops the keyboard. */}
      <View style={styles.column}>
      <View style={styles.headerBlock}>
        <Animated.View
          style={[styles.titleRow, titleStyle]}
          pointerEvents={searchActive ? "none" : "auto"}
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            // The folded height is smaller. Recording it would collapse the title for good.
            if (h > 0) setTitleH((prev) => (prev > 0 ? prev : h));
          }}
        >
          <Text style={[styles.pageTitle, { color: c.text }]}>Food</Text>
          <View style={styles.titleTools}>
            <Pressable
              onPress={() => {
                haptics.light();
                router.push({ pathname: "/history", params: { from: "food" } });
              }}
              accessibilityRole="button"
              accessibilityLabel="Open food history"
              style={({ pressed }) => [
                styles.toolBtn,
                {
                  backgroundColor: c.surface,
                  borderColor: c.separator,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <History size={HEADER_ICON_SIZE} color={c.text} strokeWidth={2.2} />
            </Pressable>
            <Pressable
              onPress={() => {
                haptics.light();
                router.push({ pathname: "/saved", params: { from: "food" } });
              }}
              accessibilityRole="button"
              accessibilityLabel={savedMeals.length > 0 ? `Saved meals, ${savedMeals.length}` : "Saved meals"}
              style={({ pressed }) => [
                styles.toolBtn,
                {
                  backgroundColor: c.surface,
                  borderColor: c.separator,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Star
                size={HEADER_ICON_SIZE}
                color={savedMeals.length > 0 ? c.amber : c.text}
                fill={savedMeals.length > 0 ? c.amber : "transparent"}
                strokeWidth={2.2}
              />
            </Pressable>
            <Pressable
              onPress={() => {
                haptics.light();
                setScannerOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Scan a barcode"
              style={({ pressed }) => [
                styles.scanBtn,
                { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <ScanLine size={HEADER_ICON_SIZE} color={c.onAccent} />
            </Pressable>
          </View>
        </Animated.View>

        <View style={styles.searchRow}>
          {/* The back and filter controls sit at their final offsets and fade in; the field's
              margins animate to make room. Animating slot widths clipped the controls at the
              screen edge. The input stays mounted to keep the keyboard open. */}
          <Animated.View
            style={[styles.backSlot, backStyle]}
            pointerEvents={searchActive ? "auto" : "none"}
          >
            <BackButton
              onPress={closeSearch}
              label="Back to the food page"
              disabled={!searchActive}
              tint={undefined}
              tintStrong={undefined}
              ink={undefined}
            />
          </Animated.View>
          <Animated.View
            style={[
              styles.searchBar,
              { backgroundColor: c.surface, borderColor: c.separator },
              barStyle,
            ]}
          >
            <Search size={18} color={c.textSecondary} />
            <TextInput
              ref={inputRef}
              value={searchClosing ? "" : query}
              onChangeText={onQueryChange}
              onFocus={() => {
                if (!searchActive) setSearchMode(true);
              }}
              placeholder="Search foods"
              placeholderTextColor={c.textSecondary}
              accessibilityLabel="Search foods"
              autoCorrect={false}
              returnKeyType="search"
              style={[styles.searchInput, { color: c.text }]}
            />
            <DictateMicButton
              contextNames={POPULAR.map((f) => f.name)}
              accessibilityLabel="Dictate a food to search"
              onText={(text) => {
                onQueryChange(text);
                if (!searchActive) setSearchMode(true);
              }}
            />
            {query.length > 0 && !searchClosing ? (
              <Pressable
                onPress={clearQuery}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                style={({ pressed }) => [
                  styles.clearBtn,
                  {
                    backgroundColor: c.accent,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <X size={11} color={c.onAccent} strokeWidth={3} />
              </Pressable>
            ) : null}
          </Animated.View>
          {/* The filters live in a sheet: there are more of them than a row can hold. They only
              make sense once there is a search to narrow, so the disc arrives with the field. */}
          <Animated.View
            style={[styles.filterSlot, filterStyle]}
            pointerEvents={searchActive ? "auto" : "none"}
          >
            <Pressable
              onPress={() => setFilterOpen(true)}
              disabled={!searchActive}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={filtersOn ? `Filters, ${filtersOn} on` : "Filters"}
              style={({ pressed }) => [
                styles.filterBtn,
                { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <SlidersHorizontal size={HEADER_ICON_SIZE} color={c.onAccent} strokeWidth={2.2} />
            </Pressable>
          </Animated.View>
        </View>
      </View>

      <ClipViewport style={styles.stage}>
        {/* The pager stays mounted under search, so a swipe to Meals is still there when
            the field closes. The stage height never changes, so the cross-fade doesn't jump. */}
        <Animated.View
          style={[styles.stageLayer, browseStyle]}
          pointerEvents={searchActive ? "none" : "auto"}
          accessibilityElementsHidden={searchActive}
          importantForAccessibility={searchActive ? "no-hide-descendants" : "auto"}
        >
          <ScrollView
            style={styles.fill}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.searchScroll,
              !selecting && loggedToday.length === 0 && styles.loggedEmptyScroll,
            ]}
          >
            {askCard}
            {todayPage}
          </ScrollView>
        </Animated.View>
        {searchOpen ? (
          <Animated.View
            style={[styles.stageLayer, popularStyle]}
            pointerEvents={searchActive ? "auto" : "none"}
            accessibilityElementsHidden={!searchActive}
            importantForAccessibility={!searchActive ? "no-hide-descendants" : "auto"}
          >
            <ScrollView
              style={styles.fill}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              // The stage clips with a 24pt curve, and the Popular/error text starts flush at
              // its top-left. Inset the surface so the first line clears the corner.
              contentContainerStyle={[
                styles.searchScroll,
                isSearching ? styles.resultsTop : styles.searchTop,
                isSearching && (noMatches || searchingEmpty) && styles.emptyScroll,
              ]}
            >
              {isSearching ? resultsList : popularList}
            </ScrollView>
          </Animated.View>
        ) : null}
      </ClipViewport>
      </View>

      <MoveDaySheet
        visible={moveOpen}
        items={selectedMeals}
        from={selectedDate}
        day={moveDay}
        today={today}
        slot={moveSlot}
        canPickSlot={selectedSlots.length === 1}
        onPick={setMoveDay}
        onSlot={setMoveSlot}
        onClose={() => setMoveOpen(false)}
        onMove={moveSelected}
      />
      <ChatModal visible={chatOpen} onClose={() => setChatOpen(false)} />
      <BarcodeScanner
        visible={scannerVisible}
        onClose={closeScanner}
        onResult={handleScan}
      />
      <LogFoodSheet
        target={target}
        onClose={() => {
          barcodeLookupGen.current += 1;
          setTarget(null);
        }}
        date={selectedDate}
        initialSlot={initialSlot}
        onLabelProduct={(product) =>
          setTarget({ kind: "product", product, source: "barcode" })
        }
      />
      <FoodFilterSheet
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        foods={listed}
        filters={filters}
        onApply={setFilters}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  column: { flex: 1 },
  fill: { flex: 1 },
  /** Must not shrink. The stage below is flex: 1, and a shrinking header is what flattened the field. */
  headerBlock: { marginBottom: 6, flexShrink: 0 },
  /** The pager and the search suggestions share one slot and cross-fade inside it. */
  stage: { flex: 1 },
  stageLayer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  searchScroll: { paddingBottom: TAB_BAR_CLEARANCE },
  loggedEmptyScroll: { flexGrow: 1 },
  /** Clears the stage's rounded top corner so the Popular/first-line text isn't clipped. */
  searchTop: { paddingTop: PAGE_RADIUS },
  /** Results cards are inset past the stage corner, so they need less clearance than Popular. */
  resultsTop: { paddingTop: 8 },
  /** A no-match answer has no list to head: centre the illustration in the free stage. */
  emptyScroll: { flexGrow: 1, justifyContent: "center" },
  searchWait: { alignItems: "center" },
  searchSpinner: { transform: [{ scale: 1.5 }] },
  searchNoticeText: { ...TYPE.label, alignSelf: "flex-start", maxWidth: "100%", marginBottom: 12 },
  titleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    overflow: "hidden",
  },
  pageTitle: { ...TYPE.pageTitle },
  titleTools: { flexDirection: "row", alignItems: "center", gap: 10 },
  toolBtn: {
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    borderRadius: HEADER_BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  scanBtn: {
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    borderRadius: HEADER_BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  searchRow: { position: "relative", marginBottom: 16, flexShrink: 0 },
  /** End controls are positioned at their final offsets; only the field margins animate. */
  backSlot: {
    position: "absolute",
    left: -2,
    top: 0,
    bottom: 0,
    width: HEADER_BUTTON_SIZE,
    justifyContent: "center",
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { ...TYPE.field, flex: 1, paddingVertical: 0, textAlignVertical: "center" },
  /** Circular clear button. */
  clearBtn: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  filterSlot: {
    position: "absolute",
    right: 0,
    top: 0,
    bottom: 0,
    width: HEADER_BUTTON_SIZE,
    justifyContent: "center",
    alignItems: "center",
  },
  filterBtn: {
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    borderRadius: HEADER_BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  filterScroll: { gap: 8, paddingRight: 8 },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterChipText: { fontSize: 13, fontWeight: "700" },
  clearAll: { fontSize: 12.5, fontWeight: "700", marginTop: 10 },
  filterLabel: {
    fontSize: 12.5,
    fontWeight: "700",
    letterSpacing: 0.3,
    marginBottom: 10,
  },
  msg: { ...TYPE.label, marginBottom: 12 },
  loggedHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 3, marginBottom: 6 },
  loggedTitle: { fontSize: 18, fontWeight: "600", letterSpacing: -0.18 },
  loggedCount: { fontSize: 12, fontWeight: "600" },
  loggedListEmpty: { flex: 1 },
  loggedEmptyStage: { flex: 1, justifyContent: "center" },
  loggedEmpty: { alignItems: "center", paddingHorizontal: 24 },
  loggedEmptyIconSlot: {
    position: "absolute",
    bottom: "100%",
    left: 0,
    right: 0,
    alignItems: "center",
    marginBottom: 18,
  },
  loggedEmptyText: { textAlign: "center", fontSize: 15, fontWeight: "600" },
  loggedList: { gap: 10 },
  loggedCard: { borderRadius: 22, overflow: "hidden" },
  /** The rounded shell the card and its action panels share, so neither leaks a square corner. */
  swipeable: { borderRadius: 22, overflow: "hidden" },
  swipeableCard: { borderRadius: 22 },
  /** Card's border ring, painted above the rounded shell. */
  swipeRing: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 22,
  },
  swipeAction: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: SWIPE_ACTION,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  swipeActionLabel: { fontSize: 11.5, fontWeight: "600", letterSpacing: 0.2 },
  loggedRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
  },
  loggedInfo: { flex: 1, minWidth: 0 },
  loggedTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  loggedName: { ...LIST_ITEM_NAME, flexShrink: 1 },
  loggedDetail: { fontSize: 13, fontWeight: "500", lineHeight: 18, marginTop: 3 },
  loggedMeta: { fontSize: 12, fontWeight: "600", marginTop: 5 },
  loggedItems: {
    marginLeft: 78,
    marginRight: 14,
    paddingTop: 11,
    paddingBottom: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 7,
  },
  /** Clips the plate as its measured height animates open and shut. */
  loggedFold: { overflow: "hidden" },
  loggedItemRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  loggedItemDot: { width: 4, height: 4, borderRadius: 2, marginTop: 7.5 },
  loggedItem: { flex: 1, fontSize: 13.5, fontWeight: "600", lineHeight: 19 },
  /** Keeps the title clear of the selection tick while a selection is running. */
  loggedSelectSlot: { width: 34, height: 34, alignSelf: "flex-start" },
  /** Where the selection tick sits in the card's top corner. */
  selectMark: {
    position: "absolute",
    top: 15,
    right: 15,
  },
  loggedHeadSelecting: { alignItems: "center" },
  selectPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  selectPillLabel: { ...TYPE.meta },
  moveHead: { flexDirection: "row", alignItems: "center", gap: 13 },
  moveHeadIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  moveHeadCopy: { flex: 1, gap: 2 },
  moveTitle: { fontSize: 25, fontWeight: "600", letterSpacing: -0.7 },
  moveSub: { fontSize: 13.5, fontWeight: "500" },
  moveBody: { gap: 10, paddingBottom: 2 },
  moveSection: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.2,
    marginBottom: 8,
    marginLeft: 2,
  },
  /** The receipt gets a touch more air than the picker above it. */
  moveToSection: { marginTop: 4 },
  moveSource: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  moveSourceIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  moveSourceCopy: { flex: 1, minWidth: 0, gap: 2 },
  moveSourceTitle: { fontSize: 16.5, fontWeight: "700", letterSpacing: -0.3 },
  moveSourceSub: { fontSize: 12.5, fontWeight: "500" },
  moveStamp: {
    alignSelf: "flex-start",
    marginTop: 3,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexShrink: 0,
  },
  moveStampText: { fontSize: 9, fontWeight: "700", letterSpacing: 0.4 },
  moveFlow: { height: 50, alignItems: "center", justifyContent: "center", gap: 4 },
  moveFlowDots: { alignItems: "center", gap: 3 },
  moveFlowDot: { width: 3, height: 3, borderRadius: 1.5 },
  moveDates: { flexDirection: "row", gap: 7 },
  moveDay: { flex: 1, height: 70, justifyContent: "center" },
  moveDayCard: {
    width: "100%",
    height: 62,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  /** The today caption adds a third line; lifting the stack keeps the number clear of it. */
  moveDayCardToday: { paddingBottom: 5 },
  moveDayWeek: { fontSize: 11.5, fontWeight: "600", letterSpacing: 0.1 },
  moveDayDate: {
    fontSize: 20,
    fontWeight: "600",
    letterSpacing: -0.5,
    lineHeight: 24,
    fontVariant: ["tabular-nums"],
  },
  moveDayToday: { fontSize: 8, fontWeight: "700", letterSpacing: 0.8, lineHeight: 10 },
  moveMeals: { flexDirection: "row", gap: 7, marginTop: 10 },
  moveMeal: { flex: 1 },
  moveMealCard: {
    height: 74,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  moveMealLabel: { fontSize: 12.5, fontWeight: "700", letterSpacing: -0.1 },
  moveReceipt: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingLeft: 12,
    paddingRight: 12,
  },
  moveReceiptCopy: { flex: 1, gap: 2 },
  moveReceiptTitle: { fontSize: 16, fontWeight: "700", letterSpacing: -0.25 },
  moveReceiptSub: { fontSize: 12.5, fontWeight: "500" },
  moveCta: {
    height: 56,
    borderRadius: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  moveCtaLabel: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
  askCard: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 22,
    marginBottom: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  askIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  askTitle: { fontSize: 15, fontWeight: "600" },
  askSub: { fontSize: 12, fontWeight: "600", marginTop: 2, opacity: 0.8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    marginBottom: 10,
    gap: 14,
  },
  info: { flex: 1 },
  name: { fontSize: 15, fontWeight: "700", marginBottom: 4 },
  meta: { fontSize: 12, fontWeight: "600" },
});
