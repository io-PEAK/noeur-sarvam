import { AnalyzeIcon } from "@/components/ui/analyze-icon";
import React, { useContext, useLayoutEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, {
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { Footprints, Route, Target } from "lucide-react-native";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { GlassButton } from "@/components/ui/glass-button";
import Svg, { Circle, Path } from "react-native-svg";
import { WalkIcon } from "@/components/ui/stat-icons";
import { RingGradient, ProgressRing, useProgress } from "@/components/ui/rings";
import { restartClock, useOwnCountProgress, usePageVisible, RangeClockCtx } from "@/components/ui/page-visible";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { statNumber, TYPE } from "@/constants/typography";
import { formatCount } from "@/lib/count-format";
import { haptics } from "@/lib/haptics";
import { estimateWalk, formatKm, formatSteps } from "@/lib/walk-energy";
import type { WalkDay, WalkStatus } from "@/data/steps-context";

const SIZE = 208;
const INNER = 158;
const RING = 13;
const HEAD = RING / 2;
const APath = Animated.createAnimatedComponent(Path);
const ACircle = Animated.createAnimatedComponent(Circle);

function ringBand(cx: number, r: number, startDeg: number, sweepDeg: number): string {
  "worklet";
  const sweep = Math.min(Math.max(sweepDeg, 0), 359.99);
  const half = RING / 2;
  const rOut = r + half;
  const rIn = r - half;
  const a0 = (startDeg * Math.PI) / 180;
  const x0o = cx + rOut * Math.cos(a0);
  const y0o = cx + rOut * Math.sin(a0);
  if (sweep < 0.35) return `M${x0o} ${y0o}Z`;
  const a1 = ((startDeg - sweep) * Math.PI) / 180;
  const x1o = cx + rOut * Math.cos(a1);
  const y1o = cx + rOut * Math.sin(a1);
  const x1i = cx + rIn * Math.cos(a1);
  const y1i = cx + rIn * Math.sin(a1);
  const x0i = cx + rIn * Math.cos(a0);
  const y0i = cx + rIn * Math.sin(a0);
  const large = sweep > 180 ? 1 : 0;
  return `M${x0o} ${y0o}A${rOut} ${rOut} 0 ${large} 0 ${x1o} ${y1o}L${x1i} ${y1i}A${rIn} ${rIn} 0 ${large} 1 ${x0i} ${y0i}Z`;
}

function WalkBand({ radius, angle, progress, color, track }: {
  radius: number;
  angle: number;
  progress: SharedValue<number>;
  color: string;
  track: string;
}) {
  const cx = SIZE / 2;
  const band = useAnimatedProps(() => ({ d: ringBand(cx, radius, angle, progress.value * 360) }));
  const head = useAnimatedProps(() => {
    const a = (angle - progress.value * 360) * Math.PI / 180;
    return {
      cx: cx + radius * Math.cos(a),
      cy: cx + radius * Math.sin(a),
      opacity: progress.value > 0.001 ? 1 : 0,
    };
  });
  // Draw the starting cap last so its curved edge stays visible at a full lap.
  const cap = useAnimatedProps(() => ({ opacity: progress.value > 0.001 ? 1 : 0 }));
  const seam = useAnimatedProps(() => ({ opacity: Math.max(0, Math.min(1, (progress.value - 0.96) * 25)) }));
  const a = angle * Math.PI / 180;
  const x = cx + radius * Math.cos(a);
  const y = cx + radius * Math.sin(a);
  const shadowAngle = a + 2 / radius;
  return (
    <>
      <Circle cx={cx} cy={cx} r={radius} fill="none" stroke={track} strokeWidth={RING} />
      <APath animatedProps={band} fill={color} />
      <ACircle animatedProps={head} r={HEAD} fill={color} />
      <ACircle
        animatedProps={seam}
        cx={cx + radius * Math.cos(shadowAngle)}
        cy={cx + radius * Math.sin(shadowAngle)}
        r={HEAD}
        fill="rgba(0,0,0,0.72)"
      />
      <ACircle animatedProps={cap} cx={x} cy={y} r={HEAD} fill={color} />
    </>
  );
}

function DualWalkRings({
  stepFrac,
  kmFrac,
  stepColor,
  kmColor,
  stepTrack,
  kmTrack,
  children,
}: {
  stepFrac: number;
  kmFrac: number;
  stepColor: string;
  kmColor: string;
  stepTrack: string;
  kmTrack: string;
  children?: React.ReactNode;
}) {
  const { colors: c } = useAppTheme();
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const stepsId = `steps-${uid}`;
  const kmId = `distance-${uid}`;
  const outerR = (SIZE - RING) / 2;
  const innerR = (INNER - RING) / 2;
  const stepP = useProgress(Math.min(Math.max(stepFrac, 0), 1), 160, 1000);
  const kmP = useProgress(Math.min(Math.max(kmFrac, 0), 1), 280, 1000);
  return (
    <View style={{ width: SIZE, height: SIZE }}>
      <Svg width={SIZE} height={SIZE}>
        {c.glass && <RingGradient id={stepsId} size={SIZE} color={stepColor} />}
        {c.glass && <RingGradient id={kmId} size={SIZE} color={kmColor} />}
        <WalkBand radius={outerR} angle={108} progress={stepP} color={c.glass ? `url(#${stepsId})` : stepColor} track={stepTrack} />
        <WalkBand radius={innerR} angle={92} progress={kmP} color={c.glass ? `url(#${kmId})` : kmColor} track={kmTrack} />
      </Svg>
      <View pointerEvents="none" style={styles.centerFill}>
        {children}
      </View>
    </View>
  );
}

export interface WalkCell {
  key: string;
  letter: string;
  day?: number;
  dayName?: string;
  walk: WalkDay | null;
}

function compactSteps(n: number): string {
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

function WalkHeroCount({ steps, color, fontSize, clock }: { steps: number; color: string; fontSize: number; clock: SharedValue<number> }) {
  const target = useSharedValue(steps);
  useLayoutEffect(() => {
    target.value = steps;
  }, [steps, target]);
  const [text, setText] = useState(() => formatCount(0, 0));
  useAnimatedReaction(
    () => formatCount(target.value * clock.value, 0),
    (now, prev) => {
      if (now !== prev) runOnJS(setText)(now);
    },
  );
  return (
    <Text accessible={false} numberOfLines={1} style={[statNumber(fontSize), { color, width: "100%", textAlign: "center", fontWeight: "500" }]}>
      {text}
    </Text>
  );
}

const PREVIEW_STEPS = [6200, 8432, 5100, 0, 9100, 12000, 3400];

function previewDays(days: WalkCell[]): WalkCell[] {
  return days.map((n, i) => {
    const steps = PREVIEW_STEPS[i] ?? 0;
    if (steps <= 0) return { ...n, walk: null };
    const { km, burnedKcal } = estimateWalk(steps, 170, 70);
    return { ...n, walk: { steps, km, burnedKcal, burnedEstimated: true } };
  });
}

function WalkCardBody({
  days,
  range = 1,
  initialIndex = -1,
  goal = null,
  weekOffset = 0,
  maxWeekOffset = 0,
  onPrevWeek,
  onNextWeek,
}: {
  days: WalkCell[];
  range?: number;
  initialIndex?: number;
  goal?: number | null;
  weekOffset?: number;
  maxWeekOffset?: number;
  onPrevWeek?: () => void;
  onNextWeek?: () => void;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const strong = c.text;
  const muted = c.textSecondary;
  const track = c.tintTrack;
  const cellOn = c.accentSoft;
  const inner = c.macroProtein;
  const [sel, setSel] = useState(() => {
    if (initialIndex >= 0 && initialIndex < days.length && (days[initialIndex]?.walk?.steps ?? 0) > 0) return initialIndex;
    let last = -1;
    days.forEach((n, i) => {
      if (n.walk?.steps) last = i;
    });
    if (last >= 0) return last;
    return initialIndex >= 0 && initialIndex < days.length ? initialIndex : days.length - 1;
  });
  const cell = days[sel];
  const walk = cell?.walk;
  const heroSteps = walk?.steps ?? 0;
  const heroKm = walk?.km ?? null;
  const logged = heroSteps > 0;
  const weekStepMax = Math.max(1, ...days.map((n) => n.walk?.steps ?? 0));
  const weekKmMax = Math.max(0.001, ...days.map((n) => n.walk?.km ?? 0));
  const stepScale = goal && goal > 0 ? goal : weekStepMax;
  const kmScale = goal && goal > 0 && heroKm != null && heroSteps > 0 ? (heroKm / heroSteps) * goal : weekKmMax;
  const stepFrac = logged ? Math.min(heroSteps / stepScale, 1) : 0;
  const kmFrac = heroKm != null ? Math.min(heroKm / kmScale, 1) : 0;
  const ownClock = useOwnCountProgress(usePageVisible(), { duration: reduce ? 0 : 1100 });
  const rangeClock = useContext(RangeClockCtx);
  const clock = useDerivedValue(() => ownClock.value * (rangeClock ? rangeClock.value : 1));
  const pickDay = (i: number) => {
    if (i === sel) return;
    haptics.select();
    restartClock(ownClock, reduce, { duration: 1200 });
    setSel(i);
  };
  const label = (n: WalkCell) => `${n.dayName ?? n.letter}${n.walk?.steps ? `, ${formatSteps(n.walk.steps)} steps` : ", no steps"}`;
  const heroNumSize = heroSteps >= 10000 ? 28 : 36;

  return (
    <Card variant="plain" radius={30} padded={false} style={styles.card}>
      <View style={styles.inner}>
        <View style={styles.head}>
          <View style={styles.headTitle}>
            <AnalyzeIcon><WalkIcon size={17} color={c.steps} /></AnalyzeIcon>
            <Text style={[styles.title, { color: strong }]}>Walk</Text>
          </View>
          {goal && goal > 0 ? (
            <Chip icon={<Target size={12} color={muted} />} label="goal" value={compactSteps(goal)} fill={cellOn} />
          ) : null}
        </View>

        <View style={styles.hero} accessibilityLabel={logged ? `${formatSteps(heroSteps)} steps${heroKm != null ? `, ${formatKm(heroKm)} km` : ""}` : "no steps"}>
          <DualWalkRings
            key={cell?.key ?? String(sel)}
            stepFrac={stepFrac}
            kmFrac={logged ? kmFrac : 0}
            stepColor={c.steps}
            kmColor={inner}
            stepTrack={c.stepsSoft}
            kmTrack="rgba(82, 133, 255, 0.18)"
          >
            <View style={styles.centerText}>
              {logged ? (
                <WalkHeroCount steps={heroSteps} color={c.steps} fontSize={heroNumSize} clock={clock} />
              ) : (
                <Text style={[statNumber(heroNumSize), { color: muted, fontWeight: "500" }]}>–</Text>
              )}
              <Text style={[styles.heroCap, { color: heroKm != null ? inner : muted }]}>
                {heroKm != null ? `${formatKm(heroKm)} km` : logged ? "km unknown" : "no steps"}
              </Text>
            </View>
          </DualWalkRings>
          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <Footprints size={14} color={c.steps} />
              <Text style={[styles.legendText, { color: strong }]}>Steps</Text>
            </View>
            <View style={styles.legendItem}>
              <Route size={14} color={inner} />
              <Text style={[styles.legendText, { color: strong }]}>Distance</Text>
            </View>
          </View>
        </View>

        {(maxWeekOffset ?? 0) > 0 && (
          <View style={styles.weekNav}>
            <Pressable
              onPress={() => { if (weekOffset < (maxWeekOffset ?? 0)) { haptics.select(); onPrevWeek?.(); } }}
              disabled={weekOffset >= (maxWeekOffset ?? 0)}
              accessibilityRole="button"
              accessibilityLabel="Previous week"
              style={[styles.weekNavBtn, { opacity: weekOffset >= (maxWeekOffset ?? 0) ? 0.35 : 1 }]}
            >
              <Text style={[styles.weekNavText, { color: muted }]}>‹</Text>
            </Pressable>
            <Text style={[styles.weekNavLabel, { color: muted }]}>
              {weekOffset === 0 ? "This week" : `${weekOffset} week${weekOffset === 1 ? "" : "s"} ago`}
            </Text>
            <Pressable
              onPress={() => { if (weekOffset > 0) { haptics.select(); onNextWeek?.(); } }}
              disabled={weekOffset <= 0}
              accessibilityRole="button"
              accessibilityLabel="Next week"
              style={[styles.weekNavBtn, { opacity: weekOffset <= 0 ? 0.35 : 1 }]}
            >
              <Text style={[styles.weekNavText, { color: muted }]}>›</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.week}>
          {days.map((n, i) => {
            const on = i === sel;
            const has = (n.walk?.steps ?? 0) > 0;
            return (
              <Pressable
                key={n.key}
                onPress={() => pickDay(i)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={label(n)}
                hitSlop={{ top: 6, bottom: 6 }}
                style={[styles.cell, on && { backgroundColor: cellOn }]}
              >
                <View style={styles.cellRing}>
                  <ProgressRing
                    glass={c.glass}
                    size={30}
                    stroke={3}
                    progress={has ? Math.min((n.walk?.steps ?? 0) / stepScale, 1) : 0}
                    color={c.steps}
                    track={track}
                    delay={220 + i * 55}
                  />
                  <View style={styles.cellMoon}>
                    <Footprints size={10} color={has ? c.steps : muted} />
                  </View>
                </View>
                <Text style={[styles.cellHours, { color: has ? strong : muted }]}>{has ? compactSteps(n.walk?.steps ?? 0) : "–"}</Text>
                <Text style={[styles.cellDay, { color: muted }]}>{range === 30 ? (n.day ?? n.letter) : n.letter}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </Card>
  );
}

function WalkGate({ status, onConnect }: { status: WalkStatus; onConnect: () => void }) {
  const { colors: c } = useAppTheme();
  const copy =
    status === "need-build"
      ? "This install of Noeur cannot read steps yet. You need a new native build."
      : status === "blocked"
        ? "Steps are off. Allow physical activity for Noeur in system settings."
        : "Noeur reads today’s steps from Health Connect and this phone’s pedometer. Nothing is typed in.";
  const action = status === "blocked" ? "Open settings" : status === "need-build" ? null : "Allow steps";
  return (
    <Card variant="plain" radius={30} padded={false} style={styles.card}>
      <View style={styles.inner}>
        <View style={styles.head}>
          <View style={styles.headTitle}>
            <AnalyzeIcon><WalkIcon size={17} color={c.steps} /></AnalyzeIcon>
            <Text style={[styles.title, { color: c.text }]}>Walk</Text>
          </View>
        </View>
        <Text style={[styles.gateBody, { color: c.textSecondary }]}>{copy}</Text>
        {action ? (
          <GlassButton
            onPress={() => {
              haptics.select();
              if (status === "blocked") void Linking.openSettings();
              else onConnect();
            }}
            accessibilityRole="button"
            accessibilityLabel={action}
            style={[styles.gateBtn, { backgroundColor: c.accent }]}
          >
            <Text style={[styles.gateBtnText, { color: c.glass ? c.onAccentBlue : c.onAccent }]}>{action}</Text>
          </GlassButton>
        ) : null}
      </View>
    </Card>
  );
}

export function WalkCard({
  status,
  onConnect,
  days,
  range,
  initialIndex,
  goal = null,
  weekOffset,
  maxWeekOffset,
  onPrevWeek,
  onNextWeek,
}: {
  status: WalkStatus;
  onConnect: () => void;
  days: WalkCell[];
  range?: number;
  initialIndex?: number;
  goal?: number | null;
  weekOffset?: number;
  maxWeekOffset?: number;
  onPrevWeek?: () => void;
  onNextWeek?: () => void;
}) {
  if (__DEV__ && status !== "ready") {
    return (
      <WalkCardBody
        days={previewDays(days)}
        range={range}
        initialIndex={initialIndex}
        goal={goal}
        weekOffset={weekOffset}
        maxWeekOffset={maxWeekOffset}
        onPrevWeek={onPrevWeek}
        onNextWeek={onNextWeek}
      />
    );
  }
  if (status === "loading") {
    return (
      <Card variant="plain" radius={30} padded={false} style={styles.card}>
        <View style={[styles.inner, { minHeight: 180 }]} />
      </Card>
    );
  }
  if (status !== "ready") return <WalkGate status={status} onConnect={onConnect} />;
  return (
    <WalkCardBody
      days={days}
      range={range}
      initialIndex={initialIndex}
      goal={goal}
      weekOffset={weekOffset}
      maxWeekOffset={maxWeekOffset}
      onPrevWeek={onPrevWeek}
      onNextWeek={onNextWeek}
    />
  );
}

const styles = StyleSheet.create({
  card: { overflow: "hidden" },
  inner: { padding: 20 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headTitle: { flexDirection: "row", alignItems: "center", gap: 7 },
  title: { ...TYPE.sectionTitle },
  hero: { alignItems: "center", marginTop: 16 },
  centerFill: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  centerText: { alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  heroCap: { fontSize: 16, fontWeight: "600", marginTop: 4, fontVariant: ["tabular-nums"] },
  legend: { flexDirection: "row", justifyContent: "center", marginTop: 16, gap: 28 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendText: { fontSize: 13, fontWeight: "600" },
  week: { flexDirection: "row", marginTop: 18, gap: 2 },
  cell: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 16 },
  cellRing: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  cellMoon: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  cellHours: { fontSize: 11, fontWeight: "600", marginTop: 6, fontVariant: ["tabular-nums"] },
  cellDay: { fontSize: 10, fontWeight: "600", marginTop: 2 },
  weekNav: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12, marginTop: 14, marginBottom: 4 },
  weekNavBtn: { paddingHorizontal: 10, paddingVertical: 2 },
  weekNavText: { fontSize: 20, fontWeight: "700" },
  weekNavLabel: { fontSize: 11.5, fontWeight: "600", marginTop: 3 },
  gateBody: { ...TYPE.body, marginTop: 14, marginBottom: 18 },
  gateBtn: { alignSelf: "flex-start", paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999 },
  gateBtnText: { ...TYPE.action },
});
