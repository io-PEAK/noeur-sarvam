import { AnalyzeIcon } from "@/components/ui/analyze-icon";
import { SleepCard as StandardSleepCard } from "./sleep-card.standard";
import React, { useContext, useEffect, useLayoutEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Svg, { Path } from "react-native-svg";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Moon, Target } from "lucide-react-native";
import { Card } from "@/components/ui/card";
import { GlassFace } from "@/components/ui/liquid-glass";
import { Chip } from "@/components/ui/chip";
import { SleepIcon } from "@/components/ui/stat-icons";
import { RingGradient, ProgressRing } from "@/components/ui/rings";
import { restartClock, useOwnCountProgress, usePageVisible, RangeClockCtx } from "@/components/ui/page-visible";
import { useReduceMotion } from "@/components/ui/ai-status";
import { useAppTheme } from "@/theme/theme-context";
import { analyzeTracks } from "@/constants/theme";
import { statNumber, TYPE } from "@/constants/typography";
import { SLEEP_GOAL_HOURS, formatSleepGoal } from "@/lib/sleep-time";
import { haptics } from "@/lib/haptics";

/**
 * Sleep card: a 270° arc for the selected night, a weekday row of small rings to switch nights,
 * and a footer with the period's total and average. Empty nights keep a faint ring and a dash.
 */

const APath = Animated.createAnimatedComponent(Path);

/** Hours stay the same width for the whole count, so 9h rolling into 10h does not tug the line. */
function formatSleepCount(mins: number, hourDigits: number): string {
  "worklet";
  const total = Math.max(Math.round(mins), 0);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const mm = m < 10 ? `0${m}` : `${m}`;
  let hs = `${h}`;
  while (hs.length < hourDigits) hs = `\u2007${hs}`;
  return `${hs}h ${mm}m`;
}

/**
 * The big sleep total. Counts on the UI thread from the moment the Body page is visible,
 * without waiting for the rings underneath.
 */
function SleepHeroCount({ minutes, color, fontSize, clock }: { minutes: number; color: string; fontSize: number; clock: SharedValue<number> }) {
  const hourDigits = Math.max(1, String(Math.floor(Math.max(minutes, 0) / 60)).length);
  const target = useSharedValue(minutes);
  const digits = useSharedValue(hourDigits);
  // Sync after commit: reading `.value` in render trips Reanimated's strict logger and stalls
  // the count.
  useLayoutEffect(() => {
    target.value = minutes;
  }, [minutes, target]);
  useLayoutEffect(() => {
    digits.value = hourDigits;
  }, [digits, hourDigits]);
  const [text, setText] = useState(() => formatSleepCount(0, Math.max(1, hourDigits)));
  useAnimatedReaction(
    () => formatSleepCount(target.value * clock.value, digits.value),
    (now, prev) => {
      if (now !== prev) runOnJS(setText)(now);
    },
  );
  return (
    <Text
      accessible={false}
      numberOfLines={1}
      style={[
        statNumber(fontSize),
        {
          color,
          width: "100%",
          textAlign: "center",
          fontWeight: "500",
        },
      ]}
    >
      {text}
    </Text>
  );
}

const SIZE = 208;
const STROKE = 11;
const R = SIZE / 2 - STROKE / 2 - 6;
const START = 135;
const SWEEP = 270;
const ARC_LEN = (2 * Math.PI * R * SWEEP) / 360;

export interface SleepNight {
  /** Date key, for the a11y label and React's list. */
  key: string;
  /** Single weekday letter for the column foot. */
  letter: string;
  /** Day of the month, for the date label. */
  day?: number;
  /** Spoken weekday name for the a11y label, when known. */
  dayName?: string;
  /** Hours, or null when nothing was logged. */
  hours: number | null;
}

const rad = (deg: number) => {
  "worklet";
  return (deg * Math.PI) / 180;
};
const pt = (a: number, r: number) => ({ x: SIZE / 2 + Math.cos(rad(a)) * r, y: SIZE / 2 + Math.sin(rad(a)) * r });

/** Minutes as "7h 23m"; under an hour it drops the hours. */
export function fmtSleepMinutes(mins: number): string {
  const total = Math.max(Math.round(mins), 0);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/** The 270° track arc, bottom-left round to bottom-right. */
const trackPath = (() => {
  const a = pt(START, R);
  const b = pt(START + SWEEP, R);
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}A${R} ${R} 0 1 1 ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
})();

function GlassSleepCard({ nights, range = 1, monthAvgHours, monthTotalHours, weekOffset = 0, maxWeekOffset = 0, initialIndex = -1, goalHours = SLEEP_GOAL_HOURS, onPrevWeek, onNextWeek }: { nights: SleepNight[]; range?: number; monthAvgHours?: number; monthTotalHours?: number; weekOffset?: number; maxWeekOffset?: number; /** Today's index in this week, or -1 for a past week. */ initialIndex?: number; /** Nightly goal hours; a week fills toward seven nights. */ goalHours?: number; onPrevWeek?: () => void; onNextWeek?: () => void }) {
  const { colors: c, isLight } = useAppTheme();
  const reduce = useReduceMotion();
  const strong = c.text;
  const muted = c.textSecondary;
  const track = c.tintTrack;
  const cellOn = c.accentSoft;
  const gradient = `sleep-${React.useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const frost = isLight ? "rgba(255, 255, 255, 0.55)" : "rgba(255, 255, 255, 0.07)";
  const frostLine = c.separator;
  /** Moon on the arc marker: white on the light fill, card colour on the dark fill. */
  const glyph = isLight ? "#FFFFFF" : c.surfaceElevated;
  // Open on the most recent night that has data; an all-empty week opens on today.
  const [sel, setSel] = useState(() => {
    let last = -1;
    nights.forEach((n, i) => {
      if (n.hours != null) last = i;
    });
    if (last >= 0) return last;
    return initialIndex >= 0 && initialIndex < nights.length ? initialIndex : nights.length - 1;
  });
  const [showAvg, setShowAvg] = useState(false);
  // Sliding pill for the total/avg toggle (Avg is cell 0, Total is cell 1).
  const SLEEP_TOGGLE_CELL = 56;
  const toggleOn = showAvg ? 0 : 1;
  const togglePillX = useSharedValue(toggleOn * SLEEP_TOGGLE_CELL);
  const reduceToggle = useReduceMotion();
  useEffect(() => {
    togglePillX.value = reduceToggle ? toggleOn * SLEEP_TOGGLE_CELL : withTiming(toggleOn * SLEEP_TOGGLE_CELL, { duration: 220, easing: Easing.out(Easing.cubic) });
  }, [toggleOn, reduceToggle, togglePillX]);
  const toggleSlide = useAnimatedStyle(() => ({ transform: [{ translateX: togglePillX.value }] }));
  const night = nights[sel];
  const hours = night?.hours ?? 0;
  const loggedNights = nights.filter((n) => n.hours != null && n.hours > 0);
  const totalMin = loggedNights.reduce((s, n) => s + (n.hours ?? 0) * 60, 0);
  const avgMin = loggedNights.length ? totalMin / loggedNights.length : 0;
  // The footer reflects the selected range: week figures, or the month's.
  const footerTotalMin = range === 30 ? (monthTotalHours ?? 0) * 60 : totalMin;
  const footerAvgMin = range === 30 ? (monthAvgHours ?? 0) * 60 : avgMin;
  const footerTotalLabel = range === 30 ? "this month" : "this week";
  // The hero reflects the selected range and the total/avg toggle.
  const weekAvgHours = loggedNights.length ? loggedNights.reduce((s, n) => s + (n.hours ?? 0), 0) / loggedNights.length : 0;
  const resolvedMonthAvg = (monthAvgHours != null && monthAvgHours > 0) ? monthAvgHours : weekAvgHours;
  const resolvedMonthTotal = (monthTotalHours != null && monthTotalHours > 0) ? monthTotalHours : weekAvgHours * (30 / 7);
  const periodDays = range === 1 ? 1 : range === 7 ? 7 : 30;
  const heroAvgHours =
    range === 1 ? hours :
    range === 7 ? weekAvgHours :
    resolvedMonthAvg;
  const heroTotalHours =
    range === 1 ? hours :
    range === 7 ? (totalMin / 60) :
    resolvedMonthTotal;
  const heroHours = showAvg ? heroAvgHours : heroTotalHours;
  const heroGoalHours = showAvg ? goalHours : goalHours * periodDays;
  const heroCap = heroHours > 0 ? `of ${formatSleepGoal(heroGoalHours)}` : "no log";
  const heroNumSize = (() => {
    const target = fmtSleepMinutes(Math.round(heroHours * 60));
    if (target.length >= 8) return 26;
    if (target.length >= 6) return 32;
    return 38;
  })();
  const logged = heroHours > 0;
  const frac = logged ? Math.min(heroHours / heroGoalHours, 1) : 0;

  const minutes = Math.round(heroHours * 60);
  // One clock for the number and the arc, so Avg/Total redraws the ring even when
  // the fill lands on the same share of the goal.
  const ownClock = useOwnCountProgress(usePageVisible(), { duration: reduce ? 0 : 1100 });
  const rangeClock = useContext(RangeClockCtx);
  const clock = useDerivedValue(() => ownClock.value * (rangeClock ? rangeClock.value : 1));
  /** Restarts the hero build before the new total commits. */
  const pickAvg = (avg: boolean) => {
    if (avg === showAvg) return;
    haptics.select();
    restartClock(ownClock, reduce, { duration: 1200 });
    setShowAvg(avg);
  };
  const fill = useSharedValue(frac);
  // Sync after commit: a render-time read here trips Reanimated's strict logger.
  useEffect(() => {
    fill.value = frac;
  }, [fill, frac]);

  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: ARC_LEN * (1 - clock.value * fill.value) }));
  const marker = useAnimatedStyle(() => {
    const a = START + SWEEP * clock.value * fill.value;
    const x = SIZE / 2 + Math.cos(rad(a)) * R;
    const y = SIZE / 2 + Math.sin(rad(a)) * R;
    return { transform: [{ translateX: x - 12 }, { translateY: y - 12 }] };
  });

  const label = (n: SleepNight) => `${n.dayName ?? n.letter}${n.hours ? `, ${fmtSleepMinutes(n.hours * 60)}` : ", no log"}`;

  return (
    <Card variant="plain" radius={30} padded={false} style={styles.card}>
      <View style={styles.inner}>
        <View style={styles.head}>
          <View style={styles.headTitle}>
            <AnalyzeIcon><SleepIcon size={17} color={c.sleep} /></AnalyzeIcon>
            <Text style={[styles.title, { color: strong }]}>Sleep</Text>
          </View>
          {/* The goal reads as the same tappable chip the Weight card gives the height. */}
          <Chip icon={<Target size={12} color={muted} />} label="goal" value={formatSleepGoal(goalHours)} fill={cellOn} />
        </View>

        {range > 1 && (
          <View style={[styles.toggle, { backgroundColor: analyzeTracks[c.mode].card }]}>
            <Animated.View pointerEvents="none" style={[styles.togglePill, { backgroundColor: analyzeTracks[c.mode].cardPill, boxShadow: c.pillShadow }, toggleSlide]}>
            {c.glass ? <GlassFace radius={12} /> : null}
          </Animated.View>
            <Pressable
              onPress={() => pickAvg(true)}
              accessibilityRole="tab"
              accessibilityState={{ selected: showAvg }}
              style={styles.toggleCell}
            >
              <Text style={[styles.toggleText, { color: showAvg ? c.text : muted }]}>Avg</Text>
            </Pressable>
            <Pressable
              onPress={() => pickAvg(false)}
              accessibilityRole="tab"
              accessibilityState={{ selected: !showAvg }}
              style={styles.toggleCell}
            >
              <Text style={[styles.toggleText, { color: !showAvg ? c.text : muted }]}>Total</Text>
            </Pressable>
          </View>
        )}

        {/* Hero: the selected night against the goal, moon riding the end of the arc. */}
        <View style={styles.hero}>
          <View style={{ width: SIZE, height: SIZE }}>
            <Svg width={SIZE} height={SIZE}>
              <RingGradient id={gradient} size={SIZE} color={c.sleep} />
              <Path d={trackPath} stroke={track} strokeWidth={STROKE} strokeLinecap="round" fill="none" />
              <APath
                animatedProps={arcProps}
                d={trackPath}
                stroke={`url(#${gradient})`}
                strokeWidth={STROKE}
                strokeLinecap="round"
                strokeDasharray={`${ARC_LEN} ${ARC_LEN}`}
                fill="none"
              />
            </Svg>
            {logged && (
              <Animated.View pointerEvents="none" style={[styles.marker, { backgroundColor: c.sleep }, marker]}>
                <Moon size={11} color={glyph} fill={glyph} />
              </Animated.View>
            )}
            <View style={styles.center} pointerEvents="none">
              {logged ? (
                <SleepHeroCount minutes={minutes} color={strong} fontSize={heroNumSize} clock={clock} />
              ) : (
                <Text style={[statNumber(heroNumSize), { color: muted, fontWeight: "500" }]}>–</Text>
              )}
              <Text style={[styles.heroCap, { color: muted }]}>{logged ? heroCap : "no log"}</Text>
            </View>
          </View>
        </View>

        {/* Week navigation: look back at older nights. */}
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

        {/* The week: a small ring per night, the selected day in a pill. */}
        <View style={styles.week}>
          {nights.map((n, i) => {
            const on = i === sel;
            const has = n.hours != null && n.hours > 0;
            return (
              <Pressable
                key={n.key}
                onPress={() => {
                  haptics.select();
                  setSel(i);
                }}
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
                    progress={has ? Math.min((n.hours ?? 0) / goalHours, 1) : 0}
                    color={c.sleep}
                    track={track}
                    delay={220 + i * 55}
                  />
                  <View style={styles.cellMoon}>
                    <Moon size={10} color={has ? strong : muted} />
                  </View>
                </View>
                <Text style={[styles.cellHours, { color: has ? strong : muted }]}>{has ? (n.hours ?? 0).toFixed(1) : "–"}</Text>
                <Text style={[styles.cellDay, { color: muted }]}>{range === 30 ? (n.day ?? n.letter) : n.letter}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* Frosted foot: the period's two figures, split by a hairline, plus the goal ring. */}
        <View style={[styles.frost, { backgroundColor: frost }]}>
          <View style={styles.frostCol}>
            <Text style={[styles.frostNum, { color: strong }]}>{footerTotalMin > 0 ? fmtSleepMinutes(footerTotalMin) : "–"}</Text>
            <Text style={[styles.frostCap, { color: muted }]}>{footerTotalLabel}</Text>
          </View>
          <View style={[styles.frostDiv, { backgroundColor: frostLine }]} />
          <View style={styles.frostCol}>
            <Text style={[styles.frostNum, { color: strong }]}>{footerAvgMin > 0 ? fmtSleepMinutes(footerAvgMin) : "–"}</Text>
            <Text style={[styles.frostCap, { color: muted }]}>a night</Text>
          </View>
          <View style={styles.frostRing}>
            <ProgressRing
              glass={c.glass}
              size={38}
              stroke={4}
              progress={footerAvgMin > 0 ? Math.min(footerAvgMin / 60 / goalHours, 1) : 0}
              color={c.sleep}
              track={track}
              delay={520}
            />
          </View>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { overflow: "hidden" },
  inner: { padding: 20 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headTitle: { flexDirection: "row", alignItems: "center", gap: 7 },
  toggle: { flexDirection: "row", alignSelf: "center", marginTop: 10, borderRadius: 18, padding: 3 },
  togglePill: { position: "absolute", top: 3, bottom: 3, left: 3, width: 56, borderRadius: 12 },
  toggleCell: { width: 56, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", zIndex: 1 },
  toggleText: { fontSize: 11, fontWeight: "600" },
  title: { ...TYPE.sectionTitle },
  hero: { alignItems: "center", marginTop: 12 },
  marker: { position: "absolute", left: 0, top: 0, width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  heroCap: { fontSize: 12, fontWeight: "600", marginTop: 3 },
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
  frost: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 18,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 22,
  },
  frostCol: { flex: 1 },
  frostNum: { ...statNumber(17) },
  frostCap: { fontSize: 10.5, fontWeight: "600", marginTop: 2 },
  frostDiv: { width: StyleSheet.hairlineWidth, alignSelf: "stretch", marginHorizontal: 12 },
  frostRing: { marginLeft: 10 },
});

export function SleepCard(props: React.ComponentProps<typeof GlassSleepCard>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassSleepCard {...props} /> : <StandardSleepCard {...props} />;
}
