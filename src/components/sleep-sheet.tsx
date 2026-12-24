import { GlassButton } from "@/components/ui/glass-button";
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { Sheet } from "@/components/ui/sheet";
import { SheetBadge } from "@/components/ui/sheet-badge";
import { PickSurface } from "@/components/ui/pick-surface";
import { WheelPicker, WheelReel } from "@/components/ui/wheel-picker";
import { useAppTheme } from "@/theme/theme-context";
import { useSleep } from "@/data/sleep-context";
import { useToast } from "@/components/ui/toast-provider";
import { haptics } from "@/lib/haptics";
import {
  DEFAULT_SLEEP_HOURS,
  MAX_SLEEP_MINUTES,
  SLEEP_GOAL_HOURS,
  SLEEP_STEP_MINUTES,
  formatSleepGoal,
  joinSleep,
  selectSleepHour,
  selectSleepMinute,
  splitSleep,
} from "@/lib/sleep-time";

interface SleepSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The day you woke up. Defaults to today in the caller. */
  date: string;
  /** Nightly goal shown in the badge; defaults to the app value. */
  goalHours?: number;
}

const PRESETS = [6, 7, 8, 9];
/** 00 … 24 h, two digits so the pair stays centred as the reel turns. */
const HOUR_OPTIONS = Array.from({ length: MAX_SLEEP_MINUTES / 60 + 1 }, (_, i) =>
  String(i).padStart(2, "0"),
);
/** 00 … 55 min, on the same 5-minute grid the wheels snap to. */
const MINUTE_OPTIONS = Array.from({ length: 60 / SLEEP_STEP_MINUTES }, (_, i) =>
  String(i * SLEEP_STEP_MINUTES).padStart(2, "0"),
);

export function SleepSheet({ visible, onClose, date, goalHours = SLEEP_GOAL_HOURS }: SleepSheetProps) {
  // Disable sheet scrolling while a wheel is being dragged.
  const [dragging, setDragging] = useState(false);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Log sleep"
      badge={<SheetBadge>Sleep Goal: {formatSleepGoal(goalHours, true)}</SheetBadge>}
      scrollEnabled={!dragging}
    >
      <SleepForm date={date} onDone={onClose} onDragChange={setDragging} />
    </Sheet>
  );
}

function SleepForm({
  date,
  onDone,
  onDragChange,
}: {
  date: string;
  onDone: () => void;
  onDragChange: (dragging: boolean) => void;
}) {
  const { colors: c, isLight } = useAppTheme();
  const { sleepFor, logSleep } = useSleep();
  const toast = useToast();
  const [parts, setParts] = useState(() => splitSleep(sleepFor(date) ?? DEFAULT_SLEEP_HOURS));
  // Light panels use the selected tint; the band flips to white and the fade follows the panel.
  const panel = isLight ? c.backgroundSelected : c.surfaceElevated;
  const band = isLight ? c.surface : undefined;

  const pickHours = (v: string) => setParts((s) => selectSleepHour(s, Number(v)));
  const pickMinutes = (v: string) => setParts((s) => selectSleepMinute(s, Number(v)));

  return (
    <View>
      <View style={styles.wheelHeadings}>
        <Text style={[styles.wheelHeading, { color: c.text }]}>Hours</Text>
        <Text style={[styles.wheelHeading, { color: c.text }]}>Minutes</Text>
      </View>
      <WheelReel
        bandWidth={140}
        gap={28}
        separator=":"
        band={band}
        surface={panel}
        style={styles.reel}
      >
        <WheelPicker
          width={52}
          label="Hours"
          options={HOUR_OPTIONS}
          value={String(parts.h).padStart(2, "0")}
          onChange={pickHours}
          wrap
          onDragChange={onDragChange}
        />
        <WheelPicker
          width={52}
          label="Minutes"
          options={MINUTE_OPTIONS}
          value={String(parts.m).padStart(2, "0")}
          onChange={pickMinutes}
          wrap
          onDragChange={onDragChange}
        />
      </WheelReel>

      <View style={styles.chips}>
        {PRESETS.map((p) => {
          const active = parts.h === p && parts.m === 0;
          return (
            <PickSurface
              key={p}
              selected={active}
              onPress={() => {
                haptics.select();
                setParts({ h: p, m: 0 });
              }}
              accessibilityLabel={`${p} hours`}
              containerStyle={styles.chipWrap}
              style={styles.chip}
              idleColor={c.surface}
              checkSize={20}
              checkTop={-5}
              checkRight={-6}
            >
              <Text style={[styles.chipText, { color: active ? c.onAccent : c.textSecondary }]}>{p}h</Text>
            </PickSurface>
          );
        })}
      </View>

      <GlassButton
        onPress={() => {
          haptics.success();
          logSleep(date, joinSleep(parts.h, parts.m));
          const duration = parts.m > 0 ? `${parts.h} h ${parts.m} min` : `${parts.h} h`;
          toast.success({ title: "Sleep logged", body: `${duration} saved for that night.`, placement: "top" });
          onDone();
        }}
        accessibilityRole="button"
        accessibilityLabel="Save sleep"
        style={({ pressed }) => [styles.save, { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 }]}
      >
        <Text style={[styles.saveText, { color: c.onAccentBlue }]}>Save</Text>
      </GlassButton>
    </View>
  );
}

const styles = StyleSheet.create({
  wheelHeadings: {
    width: 132,
    flexDirection: "row",
    alignSelf: "center",
    justifyContent: "space-between",
    marginTop: 10,
  },
  wheelHeading: { width: 52, fontSize: 12, fontWeight: "700", textAlign: "center" },
  reel: { marginTop: 4 },
  chips: { flexDirection: "row", gap: 8, marginTop: 26 },
  chipWrap: { flex: 1 },
  chip: { width: "100%", height: 44, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  chipText: { fontSize: 14, fontWeight: "700" },
  save: { marginTop: 22, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center" },
  saveText: { fontSize: 16, fontWeight: "700" },
});
