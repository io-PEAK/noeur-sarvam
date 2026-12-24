import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { AnimatedText, Text, TextInput } from "@/components/ui/app-text";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useReduceMotion } from "@/components/ui/ai-status";
import { Skeleton, useSkeletonSweep } from "@/components/ui/skeleton";
import { Donut } from "@/components/ui/rings";
import { useCountUp } from "@/components/ui/count-up";
import { Sheet } from "@/components/ui/sheet";
import { SelectChips } from "@/components/ui/select-chips";
import { NumberStepper } from "@/components/ui/number-stepper";
import { PickSurface } from "@/components/ui/pick-surface";
import { FoodImage } from "@/components/ui/food-image";
import { TYPE } from "@/constants/typography";
import { todayKey, useNutrition, type CustomFoodInput } from "@/data/nutrition-context";
import {
  Cookie,
  Camera,
  ChevronDown,
  Coffee,
  Flame,
  Minus,
  Moon,
  Package,
  Plus,
  Sparkles,
  Utensils,
} from "lucide-react-native";
import { useToast } from "@/components/ui/toast-provider";
import { SLOTS, slotForNow, type Dish, type Slot } from "@/data/meals";
import type { OffProduct } from "@/lib/openfoodfacts";
import type { IndianFood } from "@/data/indian-foods";
import { HOUSEHOLD_UNITS, macrosFor, PORTION_FACTOR, type ParsedQuery } from "@/lib/portion";
import { estimateFood, type FoodContext, type PortionSize } from "@/lib/nutrition-estimator";
import { haptics } from "@/lib/haptics";
import { useAuth } from "@/auth/AuthContext";
import { aiConfigured, prepareImage, readNutritionLabel } from "@/lib/ai";
import { loadImagePicker, photoPickerAvailable } from "@/lib/photo";
import type { ThemeColors } from "@/constants/theme";
import { useAppTheme } from "@/theme/theme-context";

/** What the sheet is logging. `null` = closed. */
export type LogTarget =
  | { kind: "product"; product: OffProduct; source: "barcode" | "search" }
  | { kind: "dish"; dish: Dish }
  // A search can also bring a size and added oil; the assistant's suggestion brings neither.
  | {
      kind: "indian";
      food: IndianFood;
      hint?: Pick<ParsedQuery, "qty" | "unit"> & Partial<Pick<ParsedQuery, "size" | "oilTsp">>;
    }
  | { kind: "manual"; initialTitle?: string; initialKcal?: number; barcode?: string }
  /** Barcode scan: sheet opens immediately while Open Food Facts is fetched. */
  | { kind: "barcodeLookup"; code: string; error?: string };

interface LogFoodSheetProps {
  target: LogTarget | null;
  onClose: () => void;
  onLogged?: () => void;
  date?: string;
  /** The meal tab the sheet was opened from: the default slot beats the clock. */
  initialSlot?: Slot;
  /** A label photo read into a product, shown in place of the manual form. */
  onLabelProduct?: (product: OffProduct) => void;
}

/** Description of what was logged, used by the toast after the sheet closes. */
interface LoggedFood {
  title: string;
  kcal: number;
  slot: string;
}

const GRAMS = [50, 100, 150, 200, 300];

/** Where a meal's clock starts when it is being filled in for a day that has already passed. */
const SLOT_MINUTES: Record<string, number> = {
  Breakfast: 8 * 60,
  Lunch: 13 * 60,
  Snack: 17 * 60,
  Dinner: 20 * 60,
};

function clockLabel(minutes: number): string {
  return new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function stampFor(date: string, minutes: number): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, Math.floor(minutes / 60), minutes % 60).getTime();
}

/**
 * A log written for an earlier day carries the clock the user chooses, not the moment they
 * remembered to write it down. Today's log is stamped as it is saved.
 */
function useLogTime(date: string | undefined, slot: string) {
  const past = !!date && date !== todayKey();
  const [minutes, setMinutes] = useState(() => SLOT_MINUTES[slot] ?? 12 * 60);
  const shownSlot = useRef(slot);

  useEffect(() => {
    if (shownSlot.current === slot) return;
    shownSlot.current = slot;
    setMinutes(SLOT_MINUTES[slot] ?? 12 * 60);
  }, [slot]);

  return {
    past,
    minutes,
    setMinutes,
    at: past && date ? stampFor(date, minutes) : undefined,
  };
}

const TITLES: Record<LogTarget["kind"], string> = {
  product: "Log this food",
  dish: "Log this dish",
  indian: "How much did you have?",
  manual: "Log it manually",
  barcodeLookup: "Log this food",
};

function logBodyKey(target: LogTarget): string {
  switch (target.kind) {
    case "barcodeLookup":
      return `lookup-${target.code}`;
    case "product":
      return `product-${target.product.code || target.product.title}`;
    case "indian":
      return `indian-${target.food.id}`;
    case "dish":
      return `dish-${target.dish.id}`;
    case "manual":
      return `manual-${target.barcode ?? target.initialTitle ?? "new"}`;
  }
}

export function LogFoodSheet({ target, onClose, onLogged, date, initialSlot, onLabelProduct }: LogFoodSheetProps) {
  const reduce = useReduceMotion();
  const toast = useToast();
  // Keep the body on screen while the shell fades out; the parent clears `target` as
  // soon as it asks to close, which would otherwise leave an empty panel.
  const [held, setHeld] = useState<LogTarget | null>(null);
  const shown = target ?? held;
  const dismiss = useCallback(() => {
    if (target) setHeld(target);
    onClose();
  }, [target, onClose]);
  const forget = useCallback(() => setHeld(null), []);

  const done = (logged: LoggedFood) => {
    haptics.success();
    dismiss();
    onLogged?.();
    // The sheet is unmounted by the time this runs; the toast confirms the result.
    toast.success({
      title: "Meal logged",
      body: `${logged.title}, ${logged.kcal} kcal, ${logged.slot}`,
      placement: "top",
      overOverlay: true,
    });
  };
  return (
    <Sheet
      visible={target !== null}
      onClose={dismiss}
      onClosed={forget}
      title={shown ? TITLES[shown.kind] : ""}
    >
      {shown ? (
        <Animated.View
          key={logBodyKey(shown)}
          entering={reduce ? undefined : FadeIn.duration(260).easing(Easing.out(Easing.cubic))}
          exiting={reduce ? undefined : FadeOut.duration(180)}
        >
          {shown.kind === "barcodeLookup" && <BarcodeLookupBody code={shown.code} error={shown.error} />}
          {shown.kind === "product" && <ProductBody target={shown} onDone={done} date={date} initialSlot={initialSlot} />}
          {shown.kind === "indian" && <IndianBody food={shown.food} hint={shown.hint} onDone={done} date={date} initialSlot={initialSlot} />}
          {shown.kind === "dish" && <DishBody dish={shown.dish} onDone={done} date={date} initialSlot={initialSlot} />}
          {shown.kind === "manual" && (
            <ManualBody
              initialTitle={shown.initialTitle}
              initialKcal={shown.initialKcal}
              barcode={shown.barcode}
              onDone={done}
              date={date}
              initialSlot={initialSlot}
              onLabelProduct={onLabelProduct}
            />
          )}
        </Animated.View>
      ) : null}
    </Sheet>
  );
}

const PORTION_CHIP_W = [54, 60, 64, 60, 64] as const;

/** Mirrors `ProductBody` while Open Food Facts loads. */
function BarcodeLookupBody({ code, error }: { code: string; error?: string }) {
  const { colors: c, isLight } = useAppTheme();
  const loading = !error;
  const { sweep } = useSkeletonSweep(loading);

  const soft = isLight ? "rgba(28, 30, 38, 0.07)" : "rgba(255, 255, 255, 0.07)";
  const mid = isLight ? "rgba(28, 30, 38, 0.11)" : "rgba(255, 255, 255, 0.11)";
  const cardFill = isLight ? "rgba(46, 158, 107, 0.1)" : c.surface;
  const a11y = error ? `Barcode lookup failed: ${error}` : `Looking up barcode ${code}`;

  return (
    <View accessibilityLabel={a11y} accessibilityLiveRegion="polite">
      <View style={styles.productRow}>
        <Skeleton
          sweep={sweep}
          color={soft}
          style={[
            styles.lookupImage,
            { borderColor: isLight ? "rgba(28, 30, 38, 0.08)" : c.separator },
          ]}
        >
          <View style={{ opacity: 0.42 }}>
            <Package size={24} color={c.textTertiary} strokeWidth={1.8} />
          </View>
        </Skeleton>
        <View style={styles.productInfo}>
          <Skeleton sweep={sweep} color={mid} style={styles.lookupTitle} />
          <Skeleton sweep={sweep} color={soft} style={styles.lookupBrand} />
          <Skeleton sweep={sweep} color={soft} style={styles.lookupPer100} />
        </View>
      </View>

      {loading ? (
        <View style={styles.lookupStatus}>
          <ActivityIndicator size="small" color={c.textTertiary} />
          <Text style={[styles.lookupStatusText, { color: c.textSecondary }]}>
            Looking up nutrition…
          </Text>
          <Text style={[styles.lookupCodePill, { color: c.textTertiary }]} numberOfLines={1}>
            {code}
          </Text>
        </View>
      ) : null}

      {error ? (
        <Text style={[styles.lookupError, { color: c.textSecondary }]} accessibilityRole="alert">
          {error}
        </Text>
      ) : (
        <>
          <Text style={[styles.label, { color: c.textSecondary }]}>Portion</Text>
          <View style={styles.lookupChipRow}>
            {PORTION_CHIP_W.map((w, i) => (
              <Skeleton
                key={i}
                sweep={sweep}
                color={i === 1 ? mid : soft}
                style={[styles.lookupChip, { width: w }]}
              />
            ))}
          </View>

          <View style={[styles.summaryWrap, styles.lookupSummaryWrap]}>
            <View style={[styles.summaryCard, styles.lookupSummaryCard, { backgroundColor: cardFill }]}>
              <Skeleton sweep={sweep} color={mid} style={styles.lookupDonut} />
              <View style={styles.lookupSummaryHead}>
                <Skeleton sweep={sweep} color={mid} style={styles.lookupKcal} />
                <Skeleton sweep={sweep} color={soft} style={styles.lookupCaption} />
              </View>
              <View
                style={[
                  styles.summaryRule,
                  styles.lookupSummaryRule,
                  { backgroundColor: isLight ? "rgba(46, 158, 107, 0.18)" : c.separator },
                ]}
              />
              <View style={styles.summaryMacros}>
                {[0, 1, 2].map((i) => (
                  <View key={i} style={styles.lookupMacroCol}>
                    <Skeleton sweep={sweep} color={mid} style={styles.lookupMacroVal} />
                    <Skeleton sweep={sweep} color={soft} style={styles.lookupMacroLbl} />
                  </View>
                ))}
              </View>
            </View>
          </View>

          <Text style={[styles.label, { color: c.textSecondary }]}>Meal</Text>
          <View style={styles.mealRow}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} sweep={sweep} color={soft} style={styles.lookupMealChip} />
            ))}
          </View>
          <Skeleton sweep={sweep} color={mid} style={styles.lookupSubmit} />
        </>
      )}
    </View>
  );
}

function ProductBody({ target, onDone, date, initialSlot }: { target: Extract<LogTarget, { kind: "product" }>; onDone: (logged: LoggedFood) => void; date?: string; initialSlot?: string }) {
  const { colors: c } = useAppTheme();
  const { logCustomFood } = useNutrition();
  const { product } = target;
  const [grams, setGrams] = useState(100);
  const [slot, setSlot] = useState<string>(initialSlot ?? slotForNow());
  const time = useLogTime(date, slot);
  const f = grams / 100;
  const kcal = Math.round(product.nutriments.kcal100g * f);
  const title = product.brand ? `${product.title} (${product.brand})` : product.title;

  const submit = () => {
    logCustomFood({
      title,
      kcal: product.nutriments.kcal100g * f,
      protein: round1(product.nutriments.protein100g * f),
      carbs: round1(product.nutriments.carbs100g * f),
      fat: round1(product.nutriments.fat100g * f),
      slot,
      photoURL: product.image,
      source: target.source,
      date,
      at: time.at,
    });
    onDone({ title, kcal, slot });
  };

  return (
    <>
      <View style={styles.productRow}>
        <FoodImage source={product.image ? { uri: product.image } : null} name={product.title} size={64} radius={16} />
        <View style={styles.productInfo}>
          <Text style={[styles.productTitle, { color: c.text }]} numberOfLines={2}>
            {product.title}
          </Text>
          {!!product.brand && (
            <Text style={[styles.productBrand, { color: c.textSecondary }]} numberOfLines={1}>
              {product.brand}
            </Text>
          )}
          <Text style={[styles.per100, { color: c.textTertiary }]}>{product.nutriments.kcal100g} kcal / 100g</Text>
        </View>
      </View>

      <Text style={[styles.label, { color: c.textSecondary }]}>Portion</Text>
      <SelectChips
        values={GRAMS}
        selected={grams}
        onPick={setGrams}
        text={(g) => `${g}g`}
        a11y={(g) => `${g} grams`}
        c={c}
      />
      <NutritionSummary
        kcal={kcal}
        protein={product.nutriments.protein100g * f}
        carbs={product.nutriments.carbs100g * f}
        fat={product.nutriments.fat100g * f}
        caption={`per ${grams} g`}
        c={c}
      />
      <SlotChips slot={slot} onPick={setSlot} c={c} />
      {time.past ? (
        <TimeRow minutes={time.minutes} onChange={time.setMinutes} c={c} />
      ) : null}
      <Submit label={`Log ${kcal} kcal`} onPress={submit} c={c} a11y={`Log ${kcal} calories`} />
    </>
  );
}


type PortionMode = "serving" | "katori" | "g";

function qtyText(q: number) {
  return String(q);
}

function IndianBody({ food, hint, onDone, date, initialSlot }: { food: IndianFood; hint?: Pick<ParsedQuery, "qty" | "unit"> & Partial<Pick<ParsedQuery, "size" | "oilTsp">>; onDone: (logged: LoggedFood) => void; date?: string; initialSlot?: string }) {
  const { colors: c } = useAppTheme();
  const { logCustomFood } = useNutrition();
  const hintUnit = hint?.unit ?? null;
  const hintQty = hint?.qty ?? null;
  const startMode: PortionMode = hintUnit === "g" ? "g" : hintUnit === "katori" ? "katori" : "serving";
  const [mode, setMode] = useState<PortionMode>(startMode);
  const [qty, setQty] = useState<number>(hintQty && hintUnit !== "g" && hintUnit !== null ? hintQty : 1);
  const [gramsText, setGramsText] = useState(String(hintUnit === "g" && hintQty ? hintQty : Math.round(food.unitGrams)));
  // "a large plate of dal" and "dal with 2 tsp oil" arrive pre-decided; the user can change them.
  const [oil, setOil] = useState(hint?.oilTsp ?? 0);
  // Oil sits behind a disclosure: most portions need no extra fat, so the sheet does not open
  // with a zero it does not care about.
  const [oilOpen, setOilOpen] = useState((hint?.oilTsp ?? 0) > 0);
  const reduce = useReduceMotion();
  /**
   * The disclosure opens by measured height so cards below travel with it. The fade sits on the
   * clipping view, not the body: on iOS a transparent child gets its own layer and can escape
   * the clip.
   */
  const oilFold = useSharedValue(oilOpen ? 1 : 0);
  const oilAlpha = useSharedValue(oilOpen ? 1 : 0);
  const oilHeight = useSharedValue(0);
  // The closed fold cannot measure its body on Android, so an invisible twin reports the height
  // once; without it the first open animates from zero and jumps. The ref lets the effect read
  // the report on the frame it lands, since a render later restarts the timing.
  const [oilReported, setOilReported] = useState(0);
  const oilReportedRef = useRef(0);
  // Match the Settings row: eased-in-out fold both ways, content fading on a slightly shorter
  // curve so text leads the clip. Values aim at the target rather than multiplying by progress,
  // so a late height report re-aims in one glide.
  const FOLD_OPEN_MS = 420;
  const FOLD_CLOSE_MS = 380;
  useEffect(() => {
    if (reduce) {
      oilFold.value = oilOpen ? 1 : 0;
      oilAlpha.value = oilOpen ? 1 : 0;
      oilHeight.value = oilOpen ? (oilReportedRef.current > 0 ? oilReportedRef.current : 29) : 0;
      return;
    }
    if (oilOpen) {
      const aim = oilReportedRef.current > 0 ? oilReportedRef.current : 29;
      oilFold.value = withTiming(1, { duration: FOLD_OPEN_MS, easing: Easing.inOut(Easing.cubic) });
      oilAlpha.value = withTiming(1, { duration: 280, easing: Easing.inOut(Easing.quad) });
      // Re-aiming while open restarts from the live height, so a mid-flight report joins the
      // same curve.
      oilHeight.value = withTiming(aim, { duration: FOLD_OPEN_MS, easing: Easing.inOut(Easing.cubic) });
    } else {
      oilFold.value = withTiming(0, { duration: FOLD_CLOSE_MS, easing: Easing.inOut(Easing.cubic) });
      oilAlpha.value = withTiming(0, { duration: 240, easing: Easing.inOut(Easing.quad) });
      oilHeight.value = withTiming(0, { duration: FOLD_CLOSE_MS, easing: Easing.inOut(Easing.cubic) });
    }
  }, [oilAlpha, oilFold, oilHeight, oilOpen, oilReported, reduce]);
  const oilBody = useAnimatedStyle(() => ({
    height: oilHeight.value,
    opacity: oilAlpha.value,
  }));
  const oilChevron = useAnimatedStyle(() => ({
    transform: [{ rotate: `${oilFold.value * 180}deg` }],
  }));
  const [portion, setPortion] = useState<PortionSize>(hint?.size ?? "medium");
  const [context, setContext] = useState<FoodContext>("unknown");
  const [slot, setSlot] = useState<string>(initialSlot ?? slotForNow());
  const time = useLogTime(date, slot);

  const curated = /(?:roti|chapati|phulka|paratha|dosa|idli)/i.test(food.name);
  const estimate = curated
    ? estimateFood(`${qty} ${food.name}`, { portion, context, preparation: oil ? "oil" : "dry", addedFatTsp: oil })
    : null;
  // Grams shown must be the grams priced. Curated staples scale with their own tables
  // (the estimate carries the grams it used); databank foods scale by the shared factor.
  const servingGrams = curated
    ? qty * (estimate?.assumptions.grams ?? food.unitGrams)
    : qty * food.unitGrams * PORTION_FACTOR[portion];
  const grams =
    mode === "g"
      ? Math.max(parseFloat(gramsText.replace(",", ".")) || 0, 0)
      : qty * (mode === "katori" ? HOUSEHOLD_UNITS.katori.grams : servingGrams);
  const m = estimate ?? macrosFor(food, grams, oil);
  const kcal = Math.round(m.kcal);
  const low = Math.round(m.kcal * 0.85);
  const high = Math.round(m.kcal * 1.15);
  const unitLabel = food.unit || "serving";
  const modes: { key: PortionMode; label: string }[] = [
    { key: "serving", label: `${unitLabel}, ${Math.round(food.unitGrams)} g` },
    { key: "katori", label: `katori, ${HOUSEHOLD_UNITS.katori.grams} g` },
    { key: "g", label: "grams" },
  ];
  // The size is named, never implied: "1 medium plate (≈302 g)", "1 large plate (≈408 g)".
  const amountLabel = mode === "g" ? `${Math.round(grams)} g` : `${qtyText(qty)} ${mode === "katori" ? "katori" : `${portion} ${unitLabel}`} (≈${Math.round(grams)} g)`;

  const oilStepper = (
    <NumberStepper
      label="Extra oil or ghee (teaspoons)"
      value={oil}
      onChange={setOil}
      step={1}
      min={0}
      c={c}
      style={styles.additionsStepper}
    />
  );

  const submit = () => {
    if (grams <= 0) return;
    logCustomFood({
      title: `${food.name}, ${amountLabel}${oil ? ` + ${oil} tsp oil` : ""}`,
      kcal: m.kcal,
      protein: round1(m.protein),
      carbs: round1(m.carbs),
      fat: round1(m.fat),
      slot,
      source: "search",
      date,
      at: time.at,
    });
    onDone({ title: food.name, kcal, slot });
  };

  return (
    <>
      <View style={styles.foodRow}>
        <FoodImage name={food.name} size={74} radius={22} />
        <View style={styles.foodInfo}>
          <Text style={[styles.productTitle, { color: c.text }]} numberOfLines={2}>
            {food.name}
          </Text>
          <Text style={[styles.per100, { color: c.textSecondary }]}>
            {food.kcal100} kcal per 100 g
          </Text>
        </View>
      </View>

      <Text style={[styles.label, { color: c.textSecondary }]}>Measure</Text>
      <SelectChips
        values={modes.map((o) => o.key)}
        selected={mode}
        onPick={setMode}
        text={(key) => modes.find((o) => o.key === key)?.label ?? key}
        a11y={(key) =>
          key === "g" ? "Grams" : `${modes.find((o) => o.key === key)?.label ?? key}, measure`
        }
        c={c}
      />

      {mode === "g" ? (
        <>
          <Text style={[styles.label, { color: c.textSecondary }]}>Grams</Text>
          <TextInput
            value={gramsText}
            onChangeText={setGramsText}
            keyboardType="decimal-pad"
            accessibilityLabel="Grams"
            style={[styles.field, { backgroundColor: c.surface, borderColor: c.separator, color: c.text }]}
          />
        </>
      ) : (
        <NumberStepper label="Quantity" value={qty} onChange={setQty} step={0.5} min={0.5} c={c} />
      )}

      <View
        style={[
          styles.additionsCard,
          { backgroundColor: c.surface, borderColor: c.separator },
        ]}
      >
        <Pressable
          onPress={() => {
            haptics.select();
            setOilOpen((open) => !open);
          }}
          accessibilityRole="button"
          accessibilityState={{ expanded: oilOpen }}
          accessibilityLabel="Cooking additions, optional"
          style={styles.additionsHead}
        >
          <Flame size={17} color={c.textSecondary} strokeWidth={2.1} />
          <Text style={[styles.additionsLabel, { color: c.text }]} numberOfLines={1}>
            Cooking additions (optional)
          </Text>
          <Animated.View style={oilChevron}>
            <ChevronDown size={18} color={c.textTertiary} strokeWidth={2.2} />
          </Animated.View>
        </Pressable>
        {/* Invisible twin, measured while the fold is shut. Nothing is pushed or seen; it
            unmounts as soon as the true height has been reported. */}
        {oilReported === 0 ? (
          <View
            style={[styles.additionsBody, styles.additionsProbe, { borderTopColor: c.separator }]}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onLayout={(e) => {
              const h = e.nativeEvent.layout.height;
              if (h > 0) {
                oilReportedRef.current = h;
                setOilReported(h);
              }
            }}
          >
            {oilStepper}
          </View>
        ) : null}
        <Animated.View
          style={[styles.additionsFold, oilBody]}
          pointerEvents={oilOpen ? "auto" : "none"}
          accessibilityElementsHidden={!oilOpen}
          importantForAccessibility={oilOpen ? "auto" : "no-hide-descendants"}
        >
          <View
            style={[styles.additionsBody, { borderTopColor: c.separator }]}
            onLayout={(e) => {
              const h = e.nativeEvent.layout.height;
              // The stepper never resizes on its own; a later pass only matters if it reports
              // a larger body (a font-scale change while open). The effect above re-aims.
              if (oilOpen && h > 0 && h > oilReportedRef.current + 1) {
                oilReportedRef.current = h;
                setOilReported(h);
              }
            }}
          >
            {oilStepper}
          </View>
        </Animated.View>
      </View>
      {curated && (
        <>
          <Text style={[styles.label, { color: c.textSecondary }]}>Typical size</Text>
          <SelectChips
            values={["small", "medium", "large"] as PortionSize[]}
            selected={portion}
            onPick={setPortion}
            text={(value) => value[0].toUpperCase() + value.slice(1)}
            a11y={(value) => `${value} portion`}
            c={c}
          />
          <Text style={[styles.label, { color: c.textSecondary }]}>Where was it made?</Text>
          <SelectChips
            values={["unknown", "homemade", "restaurant"] as FoodContext[]}
            selected={context}
            onPick={setContext}
            text={(value) => value === "unknown" ? "Not sure" : value[0].toUpperCase() + value.slice(1)}
            a11y={(value) => `${value} food`}
            c={c}
          />
        </>
      )}

      <NutritionSummary
        kcal={kcal}
        protein={m.protein}
        carbs={m.carbs}
        fat={m.fat}
        caption={`per ${Math.round(grams)} g`}
        estimate={{ kcalMin: estimate ? estimate.kcalMin : low, kcalMax: estimate ? estimate.kcalMax : high }}
        note={estimate ? undefined : "Katori sizes differ, so check the grams."}
        c={c}
      />
      <SlotChips slot={slot} onPick={setSlot} c={c} />
      {time.past ? (
        <TimeRow minutes={time.minutes} onChange={time.setMinutes} c={c} />
      ) : null}
      <Submit label={`Log ${kcal} kcal`} a11y={`Log ${kcal} calories`} onPress={submit} c={c} />
    </>
  );
}

function DishBody({ dish, onDone, date, initialSlot }: { dish: Dish; onDone: (logged: LoggedFood) => void; date?: string; initialSlot?: string }) {
  const { colors: c } = useAppTheme();
  const { logDish } = useNutrition();
  const [servings, setServings] = useState(1);
  const [slot, setSlot] = useState<string>(initialSlot ?? dish.label);
  const time = useLogTime(date, slot);
  const kcal = Math.round(dish.kcal * servings);

  return (
    <>
      <View style={styles.productRow}>
        <FoodImage source={dish.image} size={64} radius={16} />
        <View style={styles.productInfo}>
          <Text style={[styles.productTitle, { color: c.text }]} numberOfLines={2}>
            {dish.title}
          </Text>
          <Text style={[styles.per100, { color: c.textTertiary }]}>
            {dish.kcal} kcal per serving{dish.time ? `, ${dish.time}` : ""}
          </Text>
        </View>
      </View>

      <NumberStepper label="Servings" value={servings} onChange={setServings} step={0.5} min={0.5} c={c} />
      <NutritionSummary
        kcal={kcal}
        protein={dish.protein * servings}
        carbs={dish.carbs * servings}
        fat={dish.fat * servings}
        caption={`per ${qtyText(servings)} serving${servings === 1 ? "" : "s"}`}
        c={c}
      />
      <SlotChips slot={slot} onPick={setSlot} c={c} />
      {time.past ? (
        <TimeRow minutes={time.minutes} onChange={time.setMinutes} c={c} />
      ) : null}
      <Submit
        label={`Log ${kcal} kcal`}
        a11y={`Log ${kcal} calories`}
        c={c}
        onPress={() => {
          logDish(dish, { slot, servings, date, at: time.at });
          onDone({ title: dish.title, kcal, slot });
        }}
      />
    </>
  );
}

/** Vertical distance the floating label moves above the input. */
const LABEL_LIFT = 42;

/**
 * Text field with a floating label. The label sits in the input while empty and moves above it
 * once the field is focused or has a value.
 */
function FloatingField({
  label,
  value,
  onChangeText,
  c,
  keyboardType,
  style,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  c: ThemeColors;
  keyboardType?: "decimal-pad";
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useReduceMotion();
  const [focused, setFocused] = useState(false);
  const lifted = focused || value.length > 0;
  const lift = useSharedValue(lifted ? 1 : 0);

  useEffect(() => {
    const to = lifted ? 1 : 0;
    lift.value = reduce
      ? to
      : withTiming(to, { duration: 180, easing: Easing.out(Easing.cubic) });
  }, [lift, lifted, reduce]);

  const labelStyle = useAnimatedStyle(() => ({
    // Scale from the left edge to keep the label aligned with the input text.
    // The lifted label stays readable (16 → 13.6) instead of shrinking to a whisper.
    transform: [
      { translateY: LABEL_LIFT * (1 - lift.value) },
      { scale: 1 - 0.15 * lift.value },
    ],
    color: interpolateColor(
      lift.value,
      [0, 1],
      [c.textTertiary, focused ? c.accent : c.textSecondary],
    ),
  }));

  return (
    <View style={[styles.floatField, style]}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType={keyboardType}
        accessibilityLabel={label}
        style={[
          styles.field,
          {
            backgroundColor: c.surface,
            borderColor: focused ? c.accent : c.separator,
            color: c.text,
          },
        ]}
      />
      {/* Rendered after the input so its background does not cover the label. */}
      <AnimatedText
        pointerEvents="none"
        numberOfLines={1}
        style={[styles.floatLabel, labelStyle]}
      >
        {label}
      </AnimatedText>
    </View>
  );
}

function ManualBody({
  initialTitle,
  initialKcal,
  barcode,
  onDone,
  date,
  initialSlot,
  onLabelProduct,
}: {
  initialTitle?: string;
  initialKcal?: number;
  barcode?: string;
  onDone: (logged: LoggedFood) => void;
  date?: string;
  initialSlot?: string;
  onLabelProduct?: (product: OffProduct) => void;
}) {
  const { colors: c } = useAppTheme();
  const { logCustomFood } = useNutrition();
  const { getIdToken } = useAuth();
  const [slot, setSlot] = useState<string>(initialSlot ?? slotForNow());
  const time = useLogTime(date, slot);
  const [title, setTitle] = useState(initialTitle ?? "");
  const [kcal, setKcal] = useState(initialKcal && initialKcal > 0 ? String(Math.round(initialKcal)) : "");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [labelBusy, setLabelBusy] = useState(false);
  const [labelError, setLabelError] = useState<string | null>(null);

  const num = (v: string) => {
    const n = parseFloat(v.replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };

  const photographLabel = async () => {
    if (labelBusy || !onLabelProduct) return;
    setLabelError(null);
    if (!photoPickerAvailable()) {
      setLabelError("Photo scanning isn’t available in this version.");
      return;
    }
    try {
      const Picker = await loadImagePicker();
      if (!Picker) {
        setLabelError("Couldn’t open the camera.");
        return;
      }
      const perm = await Picker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setLabelError("Camera access is off. Allow it in Settings.");
        return;
      }
      const shot = await Picker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 });
      if (shot.canceled || !shot.assets?.[0]?.uri) return;
      setLabelBusy(true);
      const base64 = await prepareImage(shot.assets[0].uri, 1200, 0.75);
      const label = await readNutritionLabel(base64, getIdToken);
      haptics.success();
      onLabelProduct({
        code: "",
        title: label.title,
        brand: label.brand,
        image: null,
        serving: label.serving,
        nutriments: {
          kcal100g: label.kcal100g,
          protein100g: label.protein100g,
          carbs100g: label.carbs100g,
          fat100g: label.fat100g,
        },
      });
    } catch (e) {
      setLabelError(e instanceof Error ? e.message : "Couldn’t read that label.");
    } finally {
      setLabelBusy(false);
    }
  };

  const submit = () => {
    if (!title.trim()) {
      setError("Give it a name first.");
      return;
    }
    if (num(kcal) <= 0) {
      setError("Calories have to be more than zero.");
      return;
    }
    const input: CustomFoodInput = {
      title: title.trim(),
      kcal: num(kcal),
      protein: num(protein),
      carbs: num(carbs),
      fat: num(fat),
      slot,
      source: barcode ? "barcode" : "manual",
    };
    logCustomFood({ ...input, date, at: time.at });
    onDone({ title: input.title, kcal: Math.round(input.kcal), slot });
  };

  const fields = [
    { v: kcal, set: setKcal, label: "Calories" },
    { v: protein, set: setProtein, label: "Protein (g)" },
    { v: carbs, set: setCarbs, label: "Carbs (g)" },
    { v: fat, set: setFat, label: "Fat (g)" },
  ];

  return (
    <>
      {barcode ? (
        <View style={[styles.scanNote, { borderColor: c.separator }]}>
          <Text style={[styles.scanNoteTitle, { color: c.text }]}>
            Not in Open Food Facts
          </Text>
          <Text style={[styles.scanNoteBody, { color: c.textSecondary }]}>
            Barcode {barcode} is new to the database. Enter the values from the label.
          </Text>
          {onLabelProduct && aiConfigured() ? (
            <>
              <Pressable
                onPress={() => void photographLabel()}
                disabled={labelBusy}
                accessibilityRole="button"
                accessibilityLabel="Photograph the nutrition label"
                style={({ pressed }) => [
                  styles.labelBtn,
                  { borderColor: c.separator, opacity: pressed || labelBusy ? 0.7 : 1 },
                ]}
              >
                {labelBusy ? (
                  <ActivityIndicator size="small" color={c.accent} />
                ) : (
                  <Camera size={16} color={c.accent} strokeWidth={2.2} />
                )}
                <Text style={[styles.labelBtnText, { color: c.accent }]}>
                  {labelBusy ? "Reading label" : "Photograph the label"}
                </Text>
              </Pressable>
              {labelError ? (
                <Text style={[styles.labelError, { color: c.red }]} accessibilityRole="alert">
                  {labelError}
                </Text>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}
      <FloatingField
        label="Food name"
        value={title}
        onChangeText={(v) => {
          setTitle(v);
          setError(null);
        }}
        c={c}
        style={styles.titleField}
      />
      <View style={styles.macroGrid}>
        {fields.map((f) => (
          <FloatingField
            key={f.label}
            label={f.label}
            value={f.v}
            onChangeText={(v) => {
              f.set(v);
              setError(null);
            }}
            c={c}
            keyboardType="decimal-pad"
            style={styles.half}
          />
        ))}
      </View>
      <SlotChips slot={slot} onPick={setSlot} c={c} />
      {time.past ? (
        <TimeRow minutes={time.minutes} onChange={time.setMinutes} c={c} />
      ) : null}
      {error && (
        <Text style={[styles.error, { color: c.red }]} accessibilityRole="alert">
          {error}
        </Text>
      )}
      <Submit
        label={num(kcal) > 0 ? `Log ${Math.round(num(kcal))} kcal` : "Log it"}
        a11y="Log food"
        onPress={submit}
        c={c}
      />
    </>
  );
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The calorie figure rolls up from zero when the sheet opens. Zero-padding to the final width
 * keeps the number in its finished space, so the caption never shifts.
 */
function KcalCount({ value, c }: { value: number; c: ThemeColors }) {
  const shown = Math.round(useCountUp(value, 700, 160));
  const width = Math.max(String(Math.round(value)).length, 1);
  return (
    <Text style={[styles.summaryKcal, { color: c.text }]}>
      {String(shown).padStart(width, "0")}
      <Text style={[styles.summaryUnit, { color: c.textSecondary }]}> kcal</Text>
    </Text>
  );
}

/**
 * What this portion adds up to: calories lead, macros beside them behind a hairline, the range
 * outside as a caveat. The ring splits this portion's macro energy.
 */
function NutritionSummary({
  kcal,
  protein,
  carbs,
  fat,
  caption,
  estimate,
  note,
  c,
}: {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** What the figures are for, e.g. "per 257 g". */
  caption?: string;
  /** The range this figure is guessed from, when the app is guessing. */
  estimate?: { kcalMin: number; kcalMax: number };
  /** A line under the badge, for the caveat that does not fit in it. */
  note?: string;
  c: ThemeColors;
}) {
  const { isLight } = useAppTheme();
  // The ring is the macro split by energy (4/4/9 kcal per gram), so every food and portion
  // draws a different shape. It also matches the three macro columns beside it.
  const slices = [
    { value: Math.max(protein, 0) * 4, color: c.macroProteinInk },
    { value: Math.max(carbs, 0) * 4, color: c.macroCarbsInk },
    { value: Math.max(fat, 0) * 9, color: c.macroFatInk },
  ].filter((slice) => slice.value > 0);
  const macros = [
    { value: protein, label: "Protein" },
    { value: carbs, label: "Carbs" },
    { value: fat, label: "Fat" },
  ];
  return (
    <View style={styles.summaryWrap}>
      <View style={[styles.summaryCard, { backgroundColor: isLight ? "#E2F3EA" : c.surface }]}>
        {/* Light keeps the pale-mint diagonal wash. Dark is flat on purpose: the sheet behind
            is surfaceElevated, so a gradient running into that tone would melt the card's right
            edge into the sheet and leave only the left corners visible. */}
        {isLight ? (
          <LinearGradient
            pointerEvents="none"
            colors={["#F7FCF9", "#E8F6EE", "#D8F0E3"]}
            locations={[0, 0.55, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[StyleSheet.absoluteFill, styles.summaryCardFill]}
          />
        ) : null}

          <View style={styles.summaryFlame}>
          <Donut size={50} thickness={2.4} slices={slices} track={c.track}>
            <View
              style={[
                styles.summaryFlameDisc,
                {
                  backgroundColor: isLight
                    ? "rgba(46, 158, 107, 0.16)"
                    : "rgba(116, 214, 165, 0.14)",
                },
              ]}
            >
              <Flame size={18} color={c.greenText} strokeWidth={2.1} />
            </View>
          </Donut>
        </View>

        <View style={styles.summaryHead}>
          <KcalCount value={kcal} c={c} />
          {caption ? (
            <View
              style={[
                styles.summaryCaptionPill,
                {
                  backgroundColor: isLight
                    ? "rgba(46, 158, 107, 0.12)"
                    : "rgba(116, 214, 165, 0.12)",
                },
              ]}
            >
              <Text style={[styles.summaryCaption, { color: c.textSecondary }]} numberOfLines={1}>
                {caption}
              </Text>
            </View>
          ) : null}
        </View>

        <View
          style={[
            styles.summaryRule,
            { backgroundColor: isLight ? "rgba(46, 158, 107, 0.22)" : c.separator },
          ]}
        />
        <View style={styles.summaryMacros}>
          {macros.map((macro, i) => (
            <React.Fragment key={macro.label}>
              {i > 0 ? (
                <View
                  style={[
                    styles.summaryMacroRule,
                    { backgroundColor: isLight ? "rgba(46, 158, 107, 0.16)" : c.separator },
                  ]}
                />
              ) : null}
              <View style={styles.summaryMacro}>
                <Text style={[styles.summaryMacroValue, { color: c.text }]}>
                  {Math.round(macro.value)} g
                </Text>
                <Text
                  style={[styles.summaryMacroLabel, { color: c.textSecondary }]}
                  numberOfLines={1}
                >
                  {macro.label}
                </Text>
              </View>
            </React.Fragment>
          ))}
        </View>
      </View>
      {estimate ? (
        <View
          style={[
            styles.estimateChip,
            { backgroundColor: isLight ? c.tintSun : c.amberSoft },
          ]}
        >
          <Sparkles size={14} color={c.amber} strokeWidth={2.2} />
          <Text style={[styles.estimateText, { color: c.amber }]}>
            Estimated {estimate.kcalMin}–{estimate.kcalMax} kcal
          </Text>
        </View>
      ) : null}
      {note ? <Text style={[styles.summaryNote, { color: c.textTertiary }]}>{note}</Text> : null}
    </View>
  );
}

const SLOT_ICONS = {
  Breakfast: Coffee,
  Lunch: Utensils,
  Snack: Cookie,
  Dinner: Moon,
} as const;

function SlotChips({ slot, onPick, c }: { slot: string; onPick: (s: string) => void; c: ThemeColors }) {
  return (
    <>
      <Text style={[styles.label, { color: c.textSecondary }]}>Meal</Text>
      <View style={styles.mealRow}>
        {SLOTS.map((s) => (
          <MealChip key={s} slot={s} on={slot === s} c={c} onPick={() => onPick(s)} />
        ))}
      </View>
    </>
  );
}

/** One meal pill, drawn by the app's shared selection surface. */
function MealChip({
  slot,
  on,
  c,
  onPick,
}: {
  slot: string;
  on: boolean;
  c: ThemeColors;
  onPick: () => void;
}) {
  const Icon = SLOT_ICONS[slot as keyof typeof SLOT_ICONS] ?? Utensils;
  return (
    <PickSurface
      selected={on}
      onPress={onPick}
      accessibilityLabel={`Log as ${slot}`}
      containerStyle={styles.mealPress}
      style={styles.mealChip}
      idleColor={c.surface}
      checkSize={18}
    >
      <Icon size={18} color={on ? c.onAccent : c.textSecondary} strokeWidth={2.1} />
      <Text style={[styles.mealChipText, { color: on ? c.onAccent : c.textSecondary }]} numberOfLines={1}>
        {slot}
      </Text>
    </PickSurface>
  );
}

/** The clock for a log written for an earlier day. Quarter-hour steps cover "late lunch" without a wheel. */
function TimeRow({
  minutes,
  onChange,
  c,
}: {
  minutes: number;
  onChange: (m: number) => void;
  c: ThemeColors;
}) {
  const step = (delta: number) => {
    haptics.select();
    onChange(Math.max(0, Math.min(23 * 60 + 45, minutes + delta)));
  };
  return (
    <View style={styles.timeRow}>
      <Text style={[styles.timeLabel, { color: c.textSecondary }]}>Time</Text>
      <View style={[styles.timeStepper, { backgroundColor: c.background, borderColor: c.separator }]}>
        <Pressable
          onPress={() => step(-15)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="15 minutes earlier"
          style={styles.timeBtn}
        >
          <Minus size={15} color={c.textSecondary} strokeWidth={2.6} />
        </Pressable>
        <Text
          style={[styles.timeValue, { color: c.text }]}
          accessibilityLabel={`Eaten at ${clockLabel(minutes)}`}
        >
          {clockLabel(minutes)}
        </Text>
        <Pressable
          onPress={() => step(15)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="15 minutes later"
          style={styles.timeBtn}
        >
          <Plus size={15} color={c.textSecondary} strokeWidth={2.6} />
        </Pressable>
      </View>
    </View>
  );
}

function Submit({ label, a11y, onPress, c }: { label: string; a11y: string; onPress: () => void; c: ThemeColors }) {
  return (
    <GlassButton
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => [styles.submit, { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 }]}
    >
      <Text style={[styles.submitLabel, { color: c.onAccentBlue }]}>{label}</Text>
    </GlassButton>
  );
}

const styles = StyleSheet.create({
  lookupImage: {
    width: 64,
    height: 64,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  lookupTitle: { height: 20, borderRadius: 7, width: "94%" },
  lookupBrand: { height: 14, borderRadius: 6, width: "62%", marginTop: 5 },
  lookupPer100: { height: 12, borderRadius: 5, width: "48%", marginTop: 7 },
  lookupStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
    marginBottom: 2,
    flexWrap: "wrap",
  },
  lookupStatusText: { fontSize: 13, fontWeight: "600", letterSpacing: -0.1 },
  lookupCodePill: {
    fontSize: 11.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    letterSpacing: 0.2,
    maxWidth: "100%",
  },
  lookupError: { fontSize: 13.5, fontWeight: "500", lineHeight: 19, marginTop: 16 },
  lookupChipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  lookupChip: { height: 38, borderRadius: 999 },
  lookupSummaryWrap: { marginTop: 20 },
  lookupSummaryCard: { minHeight: 72 },
  lookupDonut: { width: 50, height: 50, borderRadius: 25 },
  lookupSummaryHead: { flex: 1, minWidth: 0, gap: 6, paddingVertical: 2 },
  lookupKcal: { height: 26, borderRadius: 8, width: "72%" },
  lookupCaption: { height: 18, borderRadius: 999, width: "46%" },
  lookupSummaryRule: { height: 36 },
  lookupMacroCol: { alignItems: "center", gap: 5, paddingHorizontal: 8 },
  lookupMacroVal: { height: 14, borderRadius: 5, width: 36 },
  lookupMacroLbl: { height: 9, borderRadius: 4, width: 40 },
  lookupMealChip: { flex: 1, height: 64, borderRadius: 20 },
  lookupSubmit: { height: 52, borderRadius: 18, marginTop: 22 },
  productRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  productInfo: { flex: 1, marginLeft: 14, gap: 2 },
  foodRow: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 2 },
  foodInfo: { flex: 1, minWidth: 0, gap: 3 },
  productTitle: { fontSize: 18, fontWeight: "600", letterSpacing: -0.3 },
  productBrand: { fontSize: 13, fontWeight: "500" },
  per100: { fontSize: 12.5, fontWeight: "400" },
  label: { fontSize: 13.5, fontWeight: "600", letterSpacing: -0.1, marginTop: 20, marginBottom: 10 },
  additionsCard: {
    marginTop: 18,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  additionsHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 52,
    paddingHorizontal: 16,
  },
  additionsFold: { overflow: "hidden" },
  additionsProbe: { position: "absolute", left: 0, right: 0, top: 0, opacity: 0 },
  additionsBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingBottom: 16,
  },
  additionsStepper: { marginTop: 14 },
  additionsLabel: { flex: 1, fontSize: 13.5, fontWeight: "600", letterSpacing: -0.1 },
  timeRow: {
    marginTop: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  timeLabel: { fontSize: 12.5, fontWeight: "600", letterSpacing: 0.3 },
  timeStepper: {
    flexDirection: "row",
    alignItems: "center",
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  timeBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  timeValue: {
    minWidth: 78,
    textAlign: "center",
    fontSize: 14,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  summaryWrap: { marginTop: 20, gap: 8 },
  summaryCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 24,
    paddingLeft: 11,
    paddingRight: 13,
    paddingVertical: 11,
    overflow: "hidden",
  },
  summaryCardFill: { borderRadius: 24 },
  summaryFlame: { width: 50, height: 50, alignItems: "center", justifyContent: "center" },
  summaryFlameDisc: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  summaryHead: { flex: 1, minWidth: 0, gap: 3, alignItems: "flex-start" },
  summaryKcal: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.6,
    lineHeight: 28,
    fontVariant: ["tabular-nums"],
  },
  summaryUnit: { fontSize: 12.5, fontWeight: "600", letterSpacing: 0 },
  summaryCaptionPill: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: "100%",
  },
  summaryCaption: { fontSize: 10.5, fontWeight: "500" },
  summaryRule: { width: StyleSheet.hairlineWidth, height: 36 },
  summaryMacros: { flexDirection: "row", alignItems: "center", flexShrink: 1 },
  summaryMacroRule: {
    width: StyleSheet.hairlineWidth,
    height: 30,
    marginHorizontal: 10,
  },
  summaryMacro: { alignItems: "center", paddingHorizontal: 3 },
  summaryMacroValue: {
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: -0.2,
    fontVariant: ["tabular-nums"],
  },
  summaryMacroLabel: { fontSize: 9.5, fontWeight: "500", marginTop: 3 },
  estimateChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 7,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  estimateText: { ...TYPE.meta },
  summaryNote: { fontSize: 12, fontWeight: "500", lineHeight: 17 },
  mealRow: { flexDirection: "row", gap: 8, paddingRight: 8 },
  mealPress: { flex: 1 },
  mealChip: {
    width: "100%",
    height: 64,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  mealChipText: { fontSize: 11, fontWeight: "600", letterSpacing: -0.1 },
  field: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, height: 56, fontSize: 16, fontWeight: "500" },
  // Room above the input for the lifted label, with a little air under it.
  floatField: { paddingTop: 24 },
  floatLabel: {
    position: "absolute",
    left: 16,
    top: 0,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: "600",
    transformOrigin: "left center",
    zIndex: 1,
  },
  scanNote: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
    gap: 3,
  },
  scanNoteTitle: { fontSize: 13.5, fontWeight: "700" },
  scanNoteBody: { fontSize: 12.5, fontWeight: "500", lineHeight: 17 },
  labelBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 10,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  labelBtnText: { fontSize: 13, fontWeight: "700" },
  labelError: { fontSize: 12.5, fontWeight: "500", lineHeight: 17, marginTop: 8 },
  titleField: { marginBottom: 12 },
  macroGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  half: { flexGrow: 1, width: "47%" },
  error: { ...TYPE.label, textAlign: "center", marginTop: 4 },
  submit: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 20,
    height: 56,
    borderRadius: 28,
  },
  submitLabel: { fontSize: 16, fontWeight: "600" },
});
