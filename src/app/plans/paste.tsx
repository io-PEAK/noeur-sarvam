import StandardScreen from "@/components/standard/plans-paste";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AnimatedText, Text, TextInput } from "@/components/ui/app-text";
import { Check, Clipboard, ClipboardCheck, Pencil, Sparkle, X } from "lucide-react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { getStringAsync } from "expo-clipboard";
import { PageHeader } from "@/components/ui/page-header";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/theme/theme-context";
import { PageWash } from "@/components/ui/screen";
import { router } from "expo-router";
import { parsePlanText, summarizeParse } from "@/lib/plan-parser";
import {
  normalizePlanText,
  PLAN_STYLING_MAX,
} from "@/lib/plan-markdown";
import { DiscardDialog, EXAMPLE, PlanText } from "@/components/plan-paste";
import { useToast } from "@/components/ui/toast-provider";
import { usePlan } from "@/data/plan-context";
import { haptics } from "@/lib/haptics";
import { useHideDock } from "@/components/dock-visibility";
import { TYPE } from "@/constants/typography";
import { Spinner } from "@/components/ui/spinner";
import { CheckingBorder } from "@/components/ui/checking-border";

/** How long typing must settle before the parser runs, so the checking edge has time to read. */
const CHECK_MS = 1800;

/** The result shown while the field is empty; nothing pasted, nothing found. */
const EMPTY_SUMMARY = summarizeParse("");

/** Fits the paste label, its icon and 14pt padding at 13.5pt; a narrower pill gaps the label. */
const EMPTY_ACTION_W = 196;

/** Paste a plan: type or drop in a week, see what the parser finds, then read it. */
function PastePlanPage() {
  useHideDock();
  const { colors: c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardHeight();
  const { savePlan } = usePlan();
  const toast = useToast();
  const [text, setText] = useState("");
  // Android's TextInput forbids `value` next to styled children, so the styled lines are the
  // content; replacing the whole text remounts the field instead.
  const [inputKey, setInputKey] = useState(0);
  const replaceText = (next: string) => {
    setText(next);
    setInputKey((k) => k + 1);
  };
  const [parsed, setParsed] = useState(() => ({ text: "", summary: EMPTY_SUMMARY }));
  const [discard, setDiscard] = useState(false);

  // Wait for the typing to settle before parsing, and remember which text the result belongs to.
  // That makes "checking" a derived fact: the field holds text the parser has not seen yet, so the
  // edge light runs for the whole wait and the old result never flashes per keystroke.
  useEffect(() => {
    if (!text.trim()) return;
    const t = setTimeout(() => setParsed({ text, summary: summarizeParse(text) }), CHECK_MS);
    return () => clearTimeout(t);
  }, [text]);

  const dirty = text.trim().length > 0;
  const checking = dirty && parsed.text !== text;
  const summary = dirty ? parsed.summary : EMPTY_SUMMARY;
  const canRead = summary.found && !checking;

  // Ease the footer CTA between states rather than snapping when the parser starts or stops finding
  // a plan. One timing drives the fill and the label colour.
  const active = useSharedValue(canRead ? 1 : 0);
  useEffect(() => {
    active.value = withTiming(canRead ? 1 : 0, { duration: 180 });
  }, [active, canRead]);
  const primaryFill = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      active.value,
      [0, 1],
      [c.backgroundElement, c.accent],
    ),
  }));
  const primaryInk = useAnimatedStyle(() => ({
    color: interpolateColor(active.value, [0, 1], [c.textTertiary, c.onAccent]),
  }));

  // Always land on the plans page: `router.back()` can pop past the Plans tab when this page was
  // opened directly (a link, a relaunch) and drop the user on Home.
  const leave = () => router.dismissTo("/plans");

  const back = () => {
    if (dirty) setDiscard(true);
    else leave();
  };

  const pasteFromClipboard = async () => {
    const clip = await getStringAsync();
    if (clip.trim()) {
      haptics.light();
      replaceText(normalizePlanText(clip));
    }
  };

  const read = async () => {
    if (!canRead) return;
    haptics.success();
    await savePlan(parsePlanText(text).plan);
    toast.success({ title: "Plan ready", body: "Your week is set up." });
    router.replace("/plans");
  };

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      <PageWash />
      <PageHeader title="" onBack={back} />

      <View style={styles.content}>
        <View style={styles.heading}>
          <Text style={[styles.title, { color: c.text }]}>Paste a plan</Text>
          <Text style={[styles.sub, { color: c.textSecondary }]}>From AI, a dietitian, a note, anything</Text>
        </View>

        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.fieldBorder }]}>
          <TextInput
            key={inputKey}
            onChangeText={(t) => setText(normalizePlanText(t))}
            multiline
            accessibilityLabel="Plan text"
            textAlignVertical="top"
            style={[styles.input, { color: c.text }]}
          >
            {text.length <= PLAN_STYLING_MAX ? <PlanText text={text} colors={c} /> : null}
          </TextInput>

          {dirty ? null : (
            <View pointerEvents="none" style={styles.hint}>
              <Sparkle size={14} color={c.textTertiary} strokeWidth={2} style={styles.hintIcon} />
              <Text style={[styles.hintText, { color: c.textTertiary }]}>
                Day names like Monday on their own line work best
              </Text>
            </View>
          )}

          {dirty ? null : (
            <View pointerEvents="box-none" style={styles.empty}>
              <View pointerEvents="none" style={styles.art}>
                <View style={[styles.artBlob, { backgroundColor: c.backgroundElement }]} />
                <ClipboardCheck size={30} color={c.textSecondary} strokeWidth={1.8} />
              </View>

              <GlassButton
                onPress={pasteFromClipboard}
                accessibilityRole="button"
                accessibilityLabel="Paste from clipboard"
                style={({ pressed }) => [styles.emptyBtn, { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 }]}
              >
                <View style={styles.emptyBtnIcon}>
                  <Clipboard size={13} color={c.onAccentBlue} strokeWidth={2.2} />
                </View>
                <Text style={[styles.emptyBtnText, { color: c.onAccentBlue }]}>Paste from clipboard</Text>
              </GlassButton>

              <View pointerEvents="none" style={styles.or}>
                <View style={[styles.orLine, { backgroundColor: c.fieldBorder }]} />
                <Text style={[styles.orText, { color: c.textTertiary }]}>or</Text>
                <View style={[styles.orLine, { backgroundColor: c.fieldBorder }]} />
              </View>

              <GlassButton tone="clear"
                onPress={() => {
                  haptics.light();
                  replaceText(EXAMPLE);
                }}
                accessibilityRole="button"
                accessibilityLabel="Try an example"
                style={({ pressed }) => [
                  styles.emptyGhost,
                  { borderColor: c.fieldBorder, backgroundColor: pressed ? c.backgroundElement : "transparent" },
                ]}
              >
                <View style={styles.emptyBtnIcon}>
                  <Pencil size={13} color={c.text} strokeWidth={2.2} />
                </View>
                <Text style={[styles.emptyGhostText, { color: c.text }]}>Try an example</Text>
              </GlassButton>
            </View>
          )}

          {dirty ? (
            <GlassButton tone="clear"
              onPress={() => {
                haptics.light();
                replaceText("");
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear"
              hitSlop={6}
              style={({ pressed }) => [styles.clear, { backgroundColor: c.backgroundSelected, opacity: pressed ? 0.6 : 1 }]}
            >
              <X size={13} color={c.textSecondary} strokeWidth={2.6} />
              <Text style={[styles.clearText, { color: c.textSecondary }]}>Clear</Text>
            </GlassButton>
          ) : null}
        </View>

        {dirty ? (
          <View style={styles.found}>
            {checking ? (
              <>
                <Spinner size="sm" color={c.textSecondary} />
                <Text style={[styles.foundText, { color: c.textSecondary }]}>Checking for days…</Text>
              </>
            ) : summary.found ? (
              <>
                <Check size={15} color={c.green} strokeWidth={3} />
                <Text style={[styles.foundText, { color: c.text }]}>{summary.text}</Text>
              </>
            ) : (
              <Text style={[styles.foundText, { color: c.textSecondary }]}>{summary.text}</Text>
            )}
          </View>
        ) : null}
      </View>

      <View
        style={[
          styles.footer,
          { borderTopColor: c.separator, paddingBottom: Math.max(insets.bottom, 12) + (kb > 0 ? kb : 0) },
        ]}
      >
        <Pressable
          onPress={() => void read()}
          disabled={!canRead}
          accessibilityRole="button"
          accessibilityLabel="Read my plan"
          accessibilityState={{ disabled: !canRead }}
          style={({ pressed }) => [
            styles.primary,
            { opacity: canRead && pressed ? 0.85 : 1 },
          ]}
        >
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, styles.primaryFill, primaryFill]}
          />
          <AnimatedText style={[styles.primaryText, primaryInk]}>
            Read my plan
          </AnimatedText>
        </Pressable>
      </View>

      <CheckingBorder active={checking && dirty} />

      {discard ? (
        <DiscardDialog
          onKeep={() => setDiscard(false)}
          onDiscard={() => {
            setDiscard(false);
            leave();
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1, paddingHorizontal: 20, paddingTop: 6, gap: 12 },
  heading: { gap: 2 },
  title: { ...TYPE.pageTitle },
  sub: { ...TYPE.pageSub },
  card: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 16 },
  input: { flex: 1, padding: 0 },
  line: { fontSize: 15, lineHeight: 22 },
  clear: {
    position: "absolute",
    top: 10,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  clearText: { fontSize: 12.5, fontWeight: "700" },
  hint: {
    position: "absolute",
    top: 16,
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
  },
  hintIcon: { marginTop: 3 },
  hintText: { flex: 1, fontSize: 14.5, lineHeight: 21, fontWeight: "500" },
  empty: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  art: {
    width: 64,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 22,
  },
  artBlob: {
    position: "absolute",
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  emptyBtn: {
    width: EMPTY_ACTION_W,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  /** Optical lift: the label's glyphs sit above the line box centre, so the icon needs the same 1pt raise. */
  emptyBtnIcon: { height: 18, alignItems: "center", justifyContent: "center", transform: [{ translateY: -1 }] },
  emptyBtnText: { fontSize: 13.5, fontWeight: "700", lineHeight: 18 },
  or: {
    width: EMPTY_ACTION_W,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 10,
  },
  orLine: { flex: 1, height: 1 },
  orText: { fontSize: 12, fontWeight: "600" },
  emptyGhost: {
    width: EMPTY_ACTION_W,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  emptyGhostText: { fontSize: 13.5, fontWeight: "600", lineHeight: 18 },
  found: { flexDirection: "row", alignItems: "center", gap: 8 },
  foundText: { fontSize: 14, fontWeight: "600", flex: 1 },
  footer: { paddingHorizontal: 20, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  primary: {
    height: 52,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryFill: { borderRadius: 24 },
  primaryText: { fontSize: 16, fontWeight: "700" },
  dialogOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 28, backgroundColor: "rgba(12,18,30,0.45)" },
  dialogCard: { width: "100%", maxWidth: 340, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 20 },
  dialogTitle: { ...TYPE.dialogTitle },
  dialogBody: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  dialogBtns: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 22 },
  dialogGhost: { minHeight: 44, paddingHorizontal: 18, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  dialogGhostText: { ...TYPE.action },
  dialogPrimary: { minHeight: 44, paddingHorizontal: 22, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  dialogPrimaryText: { ...TYPE.action },
});

export default function ThemedScreen() {
  const { colors } = useAppTheme();
  return colors.glass ? <PastePlanPage /> : <StandardScreen />;
}
