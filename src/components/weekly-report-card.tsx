import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Sparkles, X } from "lucide-react-native";
import { Text } from "@/components/ui/app-text";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Skeleton, useSkeletonSweep } from "@/components/ui/skeleton";
import { fetchWeeklyReport, fetchWorkerFeatures } from "@/lib/ai";
import { haptics } from "@/lib/haptics";
import type { WeeklySummary } from "@/lib/weekly-report";
import { useAppTheme } from "@/theme/theme-context";

type Stage = "idle" | "consent" | "loading" | "done" | "error";

/** Cowork weekly report: consent first, then numbers-only aggregates to the Sarvam Cowork agent. */
export function WeeklyReportCard(props: {
  summary: WeeklySummary;
  getToken: () => Promise<string | null>;
}) {
  const { colors: c } = useAppTheme();
  const [available, setAvailable] = useState(false);
  const [stage, setStage] = useState<Stage>("idle");
  const [report, setReport] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const { sweep } = useSkeletonSweep(stage === "loading");

  useEffect(() => {
    let cancelled = false;
    void fetchWorkerFeatures().then((f) => {
      if (!cancelled && f.coworkReport) setAvailable(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;

  const make = async () => {
    const controller = new AbortController();
    controllerRef.current = controller;
    setStage("loading");
    setError(null);
    try {
      setReport(await fetchWeeklyReport(props.summary, props.getToken, controller.signal));
      setStage("done");
    } catch (e) {
      if ((e as Error)?.name === "AbortError") {
        setStage("idle");
        return;
      }
      setError(e instanceof Error ? e.message : "Weekly reports aren’t available right now.");
      setStage("error");
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  };

  const cancel = () => {
    controllerRef.current?.abort();
    setStage("idle");
  };

  return (
    <Card variant="plain" radius={20} style={styles.block}>
      <View style={styles.head}>
        <View style={styles.titleRow}>
          <Sparkles size={18} color={c.accent} />
          <Text style={[styles.title, { color: c.text }]}>Weekly report</Text>
        </View>
        <Chip icon={<Sparkles size={13} color={c.accent} />} label="Sarvam Cowork" value="" />
      </View>
      {stage === "idle" ? (
        <>
          <Text style={[styles.foot, { color: c.textSecondary }]}>
            A short report on your week: nutrition, hydration, workouts and consistency.
          </Text>
          <Pressable
            onPress={() => { haptics.select(); setStage("consent"); }}
            accessibilityRole="button"
            accessibilityLabel="Make my weekly report"
            style={({ pressed }) => [styles.btn, { backgroundColor: c.backgroundElement, opacity: pressed ? 0.7 : 1 }]}
          >
            <Sparkles size={15} color={c.text} />
            <Text style={[styles.btnText, { color: c.text }]}>Make my weekly report</Text>
          </Pressable>
        </>
      ) : stage === "consent" ? (
        <>
          <Text style={[styles.foot, { color: c.textSecondary }]}>
            This sends only your weekly totals to Sarvam Cowork: average calories and protein, water days hit,
            workouts done, average sleep and weight change. No food names, photos or personal details.
          </Text>
          <View style={styles.actions}>
            <Pressable
              onPress={() => setStage("idle")}
              accessibilityRole="button"
              accessibilityLabel="Not now"
              style={({ pressed }) => [styles.btn, styles.btnHalf, { backgroundColor: c.backgroundElement, opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[styles.btnText, { color: c.text }]}>Not now</Text>
            </Pressable>
            <Pressable
              onPress={() => { haptics.select(); void make(); }}
              accessibilityRole="button"
              accessibilityLabel="Share my weekly totals and make the report"
              style={({ pressed }) => [styles.btn, styles.btnHalf, { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={[styles.btnText, { color: c.onAccent }]}>Share and make it</Text>
            </Pressable>
          </View>
        </>
      ) : stage === "loading" ? (
        <View>
          <View style={styles.loading} accessibilityLabel="Writing your weekly report">
            <Skeleton sweep={sweep} color={c.backgroundElement} style={[styles.bone, styles.boneWide]} />
            <Skeleton sweep={sweep} color={c.backgroundElement} style={[styles.bone, styles.boneMid]} />
            <Skeleton sweep={sweep} color={c.backgroundElement} style={[styles.bone, styles.boneShort]} />
          </View>
          <Pressable
            onPress={cancel}
            accessibilityRole="button"
            accessibilityLabel="Cancel weekly report"
            hitSlop={10}
            style={({ pressed }) => [styles.cancel, { opacity: pressed ? 0.6 : 1 }]}
          >
            <X size={14} color={c.textSecondary} />
            <Text style={[styles.cancelText, { color: c.textSecondary }]}>Cancel</Text>
          </Pressable>
        </View>
      ) : stage === "error" ? (
        <>
          <Text style={[styles.foot, { color: c.textSecondary }]}>{error ?? "Weekly reports aren’t available right now."}</Text>
          <Pressable
            onPress={() => setStage("idle")}
            accessibilityRole="button"
            accessibilityLabel="Dismiss weekly report error"
            style={({ pressed }) => [styles.btn, { backgroundColor: c.backgroundElement, opacity: pressed ? 0.7 : 1 }]}
          >
            <Text style={[styles.btnText, { color: c.text }]}>OK</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={[styles.body, { color: c.text }]}>{report}</Text>
          <Text style={[styles.foot, { color: c.textTertiary }]}>
            Written by a Sarvam Cowork agent from your weekly totals.
          </Text>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  block: { marginBottom: 16 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 17, fontWeight: "600", letterSpacing: -0.3 },
  foot: { fontSize: 13, fontWeight: "500", lineHeight: 18, marginTop: 10 },
  body: { fontSize: 14.5, fontWeight: "500", lineHeight: 21, marginTop: 4 },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, height: 42, borderRadius: 14, marginTop: 14, paddingHorizontal: 16 },
  btnHalf: { flex: 1 },
  btnText: { fontSize: 14, fontWeight: "600", letterSpacing: -0.2 },
  actions: { flexDirection: "row", gap: 10 },
  loading: { gap: 8, paddingVertical: 12 },
  bone: { height: 13, borderRadius: 7 },
  boneWide: { width: "100%" },
  boneMid: { width: "82%" },
  boneShort: { width: "55%" },
  cancel: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-end", paddingVertical: 6 },
  cancelText: { fontSize: 13, fontWeight: "600" },
});
