import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useMemo, useState } from "react";
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { Text, TextInput } from "@/components/ui/app-text";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS, useSharedValue } from "react-native-reanimated";
import { Minus, Plus } from "lucide-react-native";
import { Sheet } from "@/components/ui/sheet";
import { SheetBadge } from "@/components/ui/sheet-badge";
import { PickSurface } from "@/components/ui/pick-surface";
import { Card } from "@/components/ui/card";
import { useAppTheme } from "@/theme/theme-context";
import { useNutrition } from "@/data/nutrition-context";
import { useToast } from "@/components/ui/toast-provider";
import { haptics } from "@/lib/haptics";
import { TYPE } from "@/constants/typography";

interface WeightSheetProps {
  visible: boolean;
  onClose: () => void;
}

const MIN_KG = 20;
const MAX_KG = 400;
/** One nudge on − / +. The ruler owns the big moves; the buttons are for the last 100 g. */
const STEP_KG = 0.1;
/** How much weight sits either side of the needle. Wide enough that 2 kg of drift is a drag
 *  away, narrow enough that one tick still reads as 100 g. */
const RULER_SPAN_KG = 2.2;
const RULER_TICKS = Math.round((RULER_SPAN_KG * 2) / STEP_KG) + 1;

const round1 = (n: number) => Math.round(n * 10) / 10;
const clampKg = (n: number) => Math.min(MAX_KG, Math.max(MIN_KG, round1(n)));
/** One decimal everywhere, so 74 and 74.2 are the same width in the pills and the chip. */
const formatKg = (n: number) => n.toFixed(1);

export function WeightSheet({ visible, onClose }: WeightSheetProps) {
  const { weights } = useNutrition();
  const last = weights[0];
  const [kg, setKg] = useState(() => (last ? formatKg(last.kg) : ""));
  const [error, setError] = useState<string | null>(null);
  // A ruler drag owns the horizontal gesture; the sheet body stands down while it is active,
  // otherwise a little vertical drift scrolls the card and the number bobs with it.
  const [dragging, setDragging] = useState(false);

  // The sheet keeps its children mounted through the exit, so each open starts from the
  // latest weigh-in rather than the draft left behind by the previous one.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setKg(last ? formatKg(last.kg) : "");
      setError(null);
    }
  }

  const picked = parseFloat(kg.replace(",", "."));
  const delta = last && Number.isFinite(picked) ? round1(picked - last.kg) : null;
  // Only worth a note while the draft actually differs from the last weigh-in. The thin
  // space gives the parenthetical a little more air than a plain word gap.
  const deltaNote =
    delta == null || delta === 0
      ? ""
      : ` \u2009(${delta > 0 ? "+" : "−"}${Math.abs(delta).toFixed(1)} kg)`;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Weigh in"
      badge={
        last ? (
          <SheetBadge>
            Last logged: {formatKg(last.kg)} kg{deltaNote}
          </SheetBadge>
        ) : undefined
      }
      scrollEnabled={!dragging}
    >
      <WeightForm
        onDone={onClose}
        kg={kg}
        setKg={setKg}
        error={error}
        setError={setError}
        onDragChange={setDragging}
      />
    </Sheet>
  );
}

function WeightForm({
  onDone,
  kg,
  setKg,
  error,
  setError,
  onDragChange,
}: {
  onDone: () => void;
  kg: string;
  setKg: React.Dispatch<React.SetStateAction<string>>;
  error: string | null;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  onDragChange: (dragging: boolean) => void;
}) {
  const { colors: c } = useAppTheme();
  const { profile, weights, logWeight } = useNutrition();
  const toast = useToast();
  const last = weights[0];

  /**
   * Presets follow the person's numbers: the spread is a quarter of the change from the
   * starting weigh-in, clamped to 0.2–1 kg so a steady weight gets useful steps. No history
   * falls back to usual values.
   */
  const current = last?.kg ?? profile.weightKg ?? null;
  const initial = profile.weightKg ?? weights[weights.length - 1]?.kg ?? current;
  const step = current == null || initial == null ? 0 : Math.min(1, Math.max(0.2, round1(Math.abs(current - initial) / 4)));
  const presets = current == null
    ? [55, 60, 65, 70]
    : Array.from(
        new Set(
          [current - step, current, current + step, current + 2 * step].map((v) =>
            Math.min(MAX_KG, Math.max(MIN_KG, round1(v))),
          ),
        ),
      );

  const picked = parseFloat(kg.replace(",", "."));
  const valid = Number.isFinite(picked) && picked >= MIN_KG && picked <= MAX_KG;
  // The ruler needs a number to centre itself on while the field is empty or mid-edit.
  const rulerKg = Number.isFinite(picked) ? Math.min(MAX_KG, Math.max(MIN_KG, picked)) : current ?? 70;
  // The field grows with its digits so the − / + circles keep their place at the card's edges.
  const inputW = Math.min(132, Math.max(92, kg.length * 25 + 10));

  const pick = (next: number) => {
    setKg(formatKg(clampKg(next)));
    setError(null);
  };

  const bump = (delta: number) => {
    haptics.select();
    pick((Number.isFinite(picked) ? picked : rulerKg) + delta);
  };

  const save = () => {
    if (!valid) {
      setError(`Enter a weight between ${MIN_KG} and ${MAX_KG} kg.`);
      return;
    }
    const rounded = round1(picked);
    haptics.success();
    logWeight(rounded);
    toast.success({ title: "Weighed in", body: `${rounded} kg added to your trend.`, placement: "top" });
    onDone();
  };

  return (
    <View>
      <Card radius={22} style={styles.weightCard}>
        <View style={styles.valueRow}>
          <GlassButton tone="clear"
            onPress={() => bump(-STEP_KG)}
            disabled={Number.isFinite(picked) && picked <= MIN_KG}
            accessibilityRole="button"
            accessibilityLabel="One hundred grams less"
            accessibilityState={{ disabled: Number.isFinite(picked) && picked <= MIN_KG }}
            style={({ pressed }) => [
              styles.stepBtn,
              {
                backgroundColor: c.background,
                opacity: Number.isFinite(picked) && picked <= MIN_KG ? 0.35 : pressed ? 0.65 : 1,
              },
            ]}
          >
            <Minus size={18} color={c.text} strokeWidth={2.5} />
          </GlassButton>

          <View style={styles.valueGroup}>
            <TextInput
              value={kg}
              onChangeText={(v) => {
                setKg(v.replace(/[^0-9.,]/g, "").slice(0, 5));
                setError(null);
              }}
              placeholder={current ? formatKg(current) : "70.0"}
              placeholderTextColor={c.textTertiary}
              keyboardType="decimal-pad"
              maxLength={5}
              returnKeyType="done"
              onSubmitEditing={save}
              selectTextOnFocus
              cursorColor={c.accent}
              selectionColor={c.ringSoft}
              accessibilityLabel="Weight in kilograms"
              style={[styles.input, { width: inputW, color: c.text }]}
            />
            <Text style={[styles.unit, { color: c.textSecondary }]}>kg</Text>
          </View>

          <GlassButton tone="clear"
            onPress={() => bump(STEP_KG)}
            disabled={Number.isFinite(picked) && picked >= MAX_KG}
            accessibilityRole="button"
            accessibilityLabel="One hundred grams more"
            accessibilityState={{ disabled: Number.isFinite(picked) && picked >= MAX_KG }}
            style={({ pressed }) => [
              styles.stepBtn,
              {
                backgroundColor: c.background,
                opacity: Number.isFinite(picked) && picked >= MAX_KG ? 0.35 : pressed ? 0.65 : 1,
              },
            ]}
          >
            <Plus size={18} color={c.text} strokeWidth={2.5} />
          </GlassButton>
        </View>

        <WeightRuler value={rulerKg} onChange={pick} onDragChange={onDragChange} />
      </Card>

      <View style={styles.presets}>
        {presets.map((p) => {
          const active = Number.isFinite(picked) && Math.abs(picked - p) < 0.05;
          return (
            <PickSurface
              key={p}
              selected={active}
              onPress={() => {
                haptics.select();
                pick(p);
              }}
              accessibilityLabel={`${formatKg(p)} kilograms`}
              containerStyle={styles.presetWrap}
              style={styles.preset}
              idleColor={c.surface}
              checkSize={20}
              checkTop={-5}
              checkRight={-6}
            >
              <Text style={[styles.presetText, { color: active ? c.onAccent : c.textSecondary }]}>
                {formatKg(p)}
              </Text>
            </PickSurface>
          );
        })}
      </View>

      {error && (
        <Text style={[styles.error, { color: c.red }]} accessibilityRole="alert">
          {error}
        </Text>
      )}

      <GlassButton
        onPress={save}
        accessibilityRole="button"
        accessibilityLabel="Save weigh-in"
        style={({ pressed }) => [
          styles.save,
          { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        <Text style={[styles.saveLabel, { color: c.onAccentBlue }]}>Save</Text>
      </GlassButton>
    </View>
  );
}

interface Tick {
  x: number;
  height: number;
  major: boolean;
  label: number | null;
}

/**
 * Horizontal scale centred on the value: dragging slides the ruler under a fixed needle, so a
 * kilogram is one swipe. Ticks are plain views, not SVG, so numbers use the sheet's digit face.
 */
function WeightRuler({
  value,
  onChange,
  onDragChange,
}: {
  value: number;
  onChange: (kg: number) => void;
  onDragChange: (dragging: boolean) => void;
}) {
  const { colors: c } = useAppTheme();
  const [width, setWidth] = useState(0);

  // The drag lives on the UI thread; JS hears about it only when the needle crosses a 100 g
  // tick, so the ruler stays smooth even while every tick re-renders the numbers.
  const widthOnUI = useSharedValue(0);
  const startOnUI = useSharedValue(0);
  const lastOnUI = useSharedValue(0);

  const report = useCallback(
    (tenths: number) => {
      haptics.select();
      onChange(tenths / 10);
    },
    [onChange],
  );

  const pan = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .failOffsetY([-16, 16])
    .onBegin(() => {
      "worklet";
      const tenths = Math.round(value * 10);
      startOnUI.value = tenths;
      lastOnUI.value = tenths;
    })
    .onUpdate((e) => {
      "worklet";
      if (widthOnUI.value <= 0) return;
      const perTick = widthOnUI.value / (RULER_TICKS - 1);
      // Dragging right raises the value.
      const raw = startOnUI.value - Math.round(e.translationX / perTick);
      const tenths = Math.min(MAX_KG * 10, Math.max(MIN_KG * 10, raw));
      if (tenths === lastOnUI.value) return;
      lastOnUI.value = tenths;
      runOnJS(report)(tenths);
    });

  const ticks = useMemo<Tick[]>(() => {
    if (width <= 0) return [];
    const perTick = width / (RULER_TICKS - 1);
    const startTenths = Math.round((value - RULER_SPAN_KG) * 10);
    const out: Tick[] = [];
    for (let i = 0; i < RULER_TICKS; i++) {
      const tenths = startTenths + i;
      const major = tenths % 10 === 0;
      const mid = !major && tenths % 5 === 0;
      out.push({
        x: i * perTick,
        height: major ? 15 : mid ? 10 : 6,
        major,
        label: major ? tenths / 10 : null,
      });
    }
    return out;
  }, [value, width]);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    widthOnUI.value = w;
    setWidth(w);
  };

  return (
    <GestureDetector gesture={pan}>
      {/* Lock the sheet body for the whole touch, not just while the pan is active: a
          vertical drift would otherwise fail the pan and hand the drag back to the scroll. */}
      <View
        onLayout={onLayout}
        onTouchStart={() => onDragChange(true)}
        onTouchEnd={() => onDragChange(false)}
        onTouchCancel={() => onDragChange(false)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Weight"
        accessibilityValue={{ min: MIN_KG, max: MAX_KG, now: value }}
        accessibilityActions={[
          { name: "increment", label: "Increase weight" },
          { name: "decrement", label: "Decrease weight" },
        ]}
        onAccessibilityAction={(e) => {
          const change = e.nativeEvent.actionName === "increment" ? STEP_KG : -STEP_KG;
          haptics.select();
          onChange(clampKg(value + change));
        }}
        style={styles.ruler}
      >
        {ticks.map((t) => (
          <React.Fragment key={t.x}>
            <View
              style={{
                position: "absolute",
                left: t.x - (t.major ? 1 : 0.75),
                top: 0,
                width: t.major ? 2 : 1.5,
                height: t.height,
                borderRadius: 1,
                backgroundColor: t.major ? c.textTertiary : c.trackStrong,
              }}
            />
            {t.label != null ? (
              <Text
                numberOfLines={1}
                style={[
                  styles.rulerLabel,
                  { left: Math.max(0, Math.min(width - 32, t.x - 16)), color: c.textTertiary },
                ]}
              >
                {t.label}
              </Text>
            ) : null}
          </React.Fragment>
        ))}
        {width > 0 ? (
          <View
            pointerEvents="none"
            style={[styles.needle, { left: width / 2 - 1.5, backgroundColor: c.accent }]}
          />
        ) : null}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  valueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
  },
  stepBtn: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  valueGroup: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  input: {
    paddingVertical: 0,
    height: 46,
    fontSize: 40,
    fontWeight: "600",
    letterSpacing: -1.1,
    lineHeight: 46,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  unit: { fontSize: 15.5, fontWeight: "700", letterSpacing: -0.2, paddingTop: 6 },
  // The gap to the ruler was borrowed from the card's bottom padding so the ruler sits lower
  // without making the card taller.
  weightCard: { paddingBottom: 4 },
  ruler: { height: 38, marginTop: 20, marginHorizontal: 2, overflow: "hidden" },
  rulerLabel: {
    position: "absolute",
    top: 21,
    width: 32,
    textAlign: "center",
    fontSize: 10.5,
    fontWeight: "600",
    letterSpacing: 0,
    fontVariant: ["tabular-nums"],
  },
  needle: { position: "absolute", top: 0, width: 3, height: 18, borderRadius: 1.5 },
  presets: { flexDirection: "row", gap: 8, marginTop: 14 },
  presetWrap: { flex: 1 },
  preset: { width: "100%", height: 44, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  presetText: { fontSize: 14, fontWeight: "700", letterSpacing: -0.2, fontVariant: ["tabular-nums"] },
  error: { ...TYPE.label, marginTop: 8 },
  save: { marginTop: 14, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  saveLabel: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
});
