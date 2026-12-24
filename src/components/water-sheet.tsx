import { GlassButton } from "@/components/ui/glass-button";
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/components/ui/app-text";
import Svg, { Path, Rect } from "react-native-svg";
import { Minus, Plus } from "lucide-react-native";
import { Sheet } from "@/components/ui/sheet";
import { SheetBadge } from "@/components/ui/sheet-badge";
import { PickSurface } from "@/components/ui/pick-surface";
import { Toggle } from "@/components/ui/toggle";
import { useAppTheme } from "@/theme/theme-context";
import { useNutrition } from "@/data/nutrition-context";
import { WATER_GOAL_DEFAULT_ML } from "@/data/profile";
import { useToast } from "@/components/ui/toast-provider";
import { haptics } from "@/lib/haptics";
import { TYPE } from "@/constants/typography";

interface WaterSheetProps {
  visible: boolean;
  onClose: () => void;
}

/** Vessels offered on the quick-pick row. */
type Vessel = "glass" | "cup" | "bottle" | "jug";

/** Quick-pick amounts, each labelled by its usual vessel. */
const QUICK = [
  { ml: 250, label: "Glass", vessel: "glass" },
  { ml: 330, label: "Cup", vessel: "cup" },
  { ml: 500, label: "Bottle", vessel: "bottle" },
  { ml: 750, label: "Large bottle", vessel: "jug" },
] as const;

/** Outline and water fill for a quick-pick vessel. */
function VesselIcon({
  vessel,
  size,
  color,
  strokeWidth,
}: {
  vessel: Vessel;
  size: number;
  color: string;
  strokeWidth: number;
}) {
  const { colors: c } = useAppTheme();
  const line = {
    fill: "none",
    stroke: color,
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  const body = {
    fill: c.track,
    stroke: color,
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  const water = { fill: c.water, fillOpacity: 0.55 };

  if (vessel === "glass") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d="M6.6 7.2h10.8l-1 11.1c-.1 1.1-1 1.9-2.1 1.9H9.7c-1.1 0-2-.8-2.1-1.9L6.6 7.2z"
          {...body}
        />
        <Path d="M7.6 12.4h8.8l-.8 5.9c-.1 1.1-1 1.9-2.1 1.9h-3c-1.1 0-2-.8-2.1-1.9l-.8-5.9z" {...water} />
        <Path d="M7.6 12.4h8.8" {...line} />
      </Svg>
    );
  }

  if (vessel === "cup") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d="M6.8 5.4c0 .9 2.3 1.6 5.2 1.6s5.2-.7 5.2-1.6-2.3-1.6-5.2-1.6S6.8 4.5 6.8 5.4z" {...body} />
        <Path
          d="M6.8 5.4l1.4 13.1c.1 1.1 1 1.9 2.1 1.9h3.4c1.1 0 2-.8 2.1-1.9l1.4-13.1z"
          {...body}
        />
        <Path d="M8.2 12.4h7.6l-.7 5.8c-.1 1.1-1 1.9-2.1 1.9h-2c-1.1 0-2-.8-2.1-1.9l-.7-5.8z" {...water} />
        <Path d="M8.2 12.4h7.6" {...line} />
      </Svg>
    );
  }

  if (vessel === "bottle") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Rect x="10.3" y="2.6" width="3.4" height="2.6" rx="0.7" {...body} />
        <Path
          d="M10.6 5.2v2.2c0 .7-.3 1.3-.9 1.7-1.2.9-1.9 2.3-1.9 3.9v5.4c0 1.6 1.3 2.9 2.9 2.9h3.6c1.6 0 2.9-1.3 2.9-2.9v-5.4c0-1.6-.7-3-1.9-3.9-.6-.4-.9-1-.9-1.7V5.2z"
          {...body}
        />
        <Path d="M7.8 12.6h8.4v5.8c0 1.6-1.3 2.9-2.9 2.9h-2.6c-1.6 0-2.9-1.3-2.9-2.9v-5.8z" {...water} />
        <Path d="M7.8 12.6h8.4" {...line} />
      </Svg>
    );
  }

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M14.5 4.2h1.6a2.4 2.4 0 1 1 0 4.8h-1.6" {...line} />
      <Rect x="9.4" y="3" width="5.8" height="3.2" rx="1.1" {...body} />
      <Path
        d="M10 6.2v1.5c0 .8-.4 1.5-1.1 1.9-1.3.8-2.1 2.2-2.1 3.7v5.3c0 1.6 1.3 2.9 2.9 2.9h5.6c1.6 0 2.9-1.3 2.9-2.9v-5.3c0-1.5-.8-2.9-2.1-3.7-.7-.4-1.1-1.1-1.1-1.9V6.2z"
        {...body}
      />
      <Path d="M7 12.8h10v5.3c0 1.6-1.3 2.9-2.9 2.9H9.9C8.3 21 7 19.7 7 18.1v-5.3z" {...water} />
      <Path d="M7 12.8h10" {...line} />
    </Svg>
  );
}

const MIN = 50;
/** Same ceiling as Settings and onboarding; allows a 5 L manual entry. */
const MAX = 10000;
/** Manual stepper increment, in ml. */
const STEP = 50;

export function WaterSheet({ visible, onClose }: WaterSheetProps) {
  const { profile } = useNutrition();
  const goal = profile.waterGoalMl ?? WATER_GOAL_DEFAULT_ML;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Log water"
      badge={<SheetBadge>Water Goal: {goal.toLocaleString()} ml</SheetBadge>}
    >
      <WaterForm onDone={onClose} />
    </Sheet>
  );
}

function WaterForm({ onDone }: { onDone: () => void }) {
  const { colors: c } = useAppTheme();
  const { profile, saveProfile, logWater } = useNutrition();
  const toast = useToast();

  const [ml, setMl] = useState(profile.glassMl ? String(profile.glassMl) : "250");
  const [usual, setUsual] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const picked = parseInt(ml, 10);
  const valid = Number.isFinite(picked) && picked >= MIN && picked <= MAX;
  // Grow the field with its digits so the − / + buttons stay in place.
  const inputW = Math.min(130, Math.max(54, 20 + ml.length * 19));

  const bump = (delta: number) => {
    const base = Number.isFinite(picked) ? picked : profile.glassMl ?? 250;
    const next = Math.min(MAX, Math.max(MIN, base + delta));
    haptics.select();
    setMl(String(next));
    setError(null);
  };

  const save = () => {
    if (!valid) {
      setError(`Enter an amount between ${MIN} and ${MAX.toLocaleString()} ml.`);
      return;
    }
    haptics.success();
    if (usual) saveProfile({ ...profile, glassMl: picked });
    logWater(picked);
    toast.success({ title: "Water logged", body: `${picked.toLocaleString()} ml added to today.`, placement: "top" });
    onDone();
  };

  return (
    <View>
      <View style={styles.quickGrid}>
        {QUICK.map(({ ml: q, label, vessel }) => {
          const active = picked === q;
          return (
            <PickSurface
              key={q}
              selected={active}
              onPress={() => {
                haptics.select();
                setMl(String(q));
                setError(null);
              }}
              accessibilityLabel={`${q} millilitres, ${label}`}
              containerStyle={styles.quickTileWrap}
              style={styles.quickTile}
              idleColor={c.surface}
              checkSize={20}
              checkTop={-5}
              checkRight={-6}
            >
              <VesselIcon vessel={vessel} size={24} color={active ? c.onAccent : c.water} strokeWidth={1.7} />
              <View style={styles.quickText}>
                <Text style={[styles.quickAmount, { color: active ? c.onAccent : c.text }]}>{q} ml</Text>
                <Text
                  numberOfLines={1}
                  style={[styles.quickLabel, { color: active ? c.onAccent : c.textSecondary }]}
                >
                  {label}
                </Text>
              </View>
            </PickSurface>
          );
        })}
      </View>

      <View style={[styles.stepper, { backgroundColor: c.surface }]}>
        <GlassButton tone="clear"
          onPress={() => bump(-STEP)}
          disabled={valid && picked <= MIN}
          accessibilityRole="button"
          accessibilityLabel={`${STEP} millilitres less`}
          accessibilityState={{ disabled: valid && picked <= MIN }}
          style={({ pressed }) => [
            styles.stepBtn,
            {
              backgroundColor: c.background,
              opacity: valid && picked <= MIN ? 0.35 : pressed ? 0.65 : 1,
            },
          ]}
        >
          <Minus size={18} color={c.text} strokeWidth={2.5} />
        </GlassButton>

        <View style={styles.amountGroup}>
          <TextInput
            value={ml}
            onChangeText={(v) => {
              setMl(v.replace(/[^0-9]/g, "").slice(0, 4));
              setError(null);
            }}
            keyboardType="number-pad"
            maxLength={4}
            returnKeyType="done"
            onSubmitEditing={save}
            selectTextOnFocus
            cursorColor={c.accent}
            selectionColor={c.ringSoft}
            accessibilityLabel="Amount in millilitres"
            style={[styles.input, { width: inputW, color: c.text }]}
          />
          <Text style={[styles.unit, { color: c.textSecondary }]}>ml</Text>
        </View>

        <GlassButton tone="clear"
          onPress={() => bump(STEP)}
          disabled={valid && picked >= MAX}
          accessibilityRole="button"
          accessibilityLabel={`${STEP} millilitres more`}
          accessibilityState={{ disabled: valid && picked >= MAX }}
          style={({ pressed }) => [
            styles.stepBtn,
            {
              backgroundColor: c.background,
              opacity: valid && picked >= MAX ? 0.35 : pressed ? 0.65 : 1,
            },
          ]}
        >
          <Plus size={18} color={c.text} strokeWidth={2.5} />
        </GlassButton>
      </View>

      {error && (
        <Text style={[styles.error, { color: c.red }]} accessibilityRole="alert">
          {error}
        </Text>
      )}

      <Pressable
        onPress={() => {
          haptics.select();
          setUsual((u) => !u);
        }}
        accessibilityRole="switch"
        accessibilityLabel="Set as my usual glass"
        accessibilityState={{ checked: usual }}
        style={({ pressed }) => [styles.usualRow, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Text style={[styles.usualText, { color: c.text }]}>Set as my usual glass</Text>
        <View
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
        >
          <Toggle value={usual} onChange={setUsual} />
        </View>
      </Pressable>

      <GlassButton
        onPress={save}
        accessibilityRole="button"
        accessibilityLabel={valid ? `Log ${picked} millilitres of water` : "Log water"}
        style={({ pressed }) => [
          styles.save,
          { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        <Text numberOfLines={1} style={[styles.saveText, { color: c.onAccentBlue }]}>
          Log water
        </Text>
      </GlassButton>
    </View>
  );
}

const styles = StyleSheet.create({
  quickGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  quickTileWrap: { width: "48.2%" },
  quickTile: {
    width: "100%",
    height: 62,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 13,
  },
  quickText: { flex: 1, minWidth: 0, gap: 1 },
  quickAmount: { ...TYPE.sectionTitle, fontVariant: ["tabular-nums"] },
  quickLabel: { fontSize: 12, fontWeight: "600", letterSpacing: -0.05 },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    height: 68,
    borderRadius: 22,
    paddingHorizontal: 8,
    marginTop: 14,
  },
  stepBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  amountGroup: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  input: {
    paddingVertical: 0,
    fontSize: 29,
    fontWeight: "600",
    letterSpacing: -0.7,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  unit: { fontSize: 15, fontWeight: "700", letterSpacing: -0.2, paddingTop: 6 },
  error: { ...TYPE.label, marginTop: 8 },
  usualRow: {
    height: 52,
    marginTop: 4,
    paddingLeft: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  usualText: { fontSize: 14.5, fontWeight: "600", letterSpacing: -0.2 },
  save: { marginTop: 10, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  saveText: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
});
