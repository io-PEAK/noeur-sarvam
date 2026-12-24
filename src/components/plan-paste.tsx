import { PastePlanPopup as StandardPastePlanPopup, DiscardDialog as StandardDiscardDialog } from "./plan-paste.standard";
import { GlassButton } from "@/components/ui/glass-button";
import React, { memo, useEffect, useMemo, useState } from "react";
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { AnimatedText, Text, TextInput } from "@/components/ui/app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Check, Clipboard, X } from "lucide-react-native";
import { getStringAsync } from "expo-clipboard";
import { useAppTheme } from "@/theme/theme-context";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { parsePlanText, summarizeParse } from "@/lib/plan-parser";
import {
  normalizePlanText,
  PLAN_STYLING_MAX,
  tokenizePlanLine,
  type PlanHue,
} from "@/lib/plan-markdown";
import { usePortal } from "@/components/ui/overlay-host";
import { CloseButton } from "@/components/ui/close-button";
import { haptics } from "@/lib/haptics";
import { Spinner } from "@/components/ui/spinner";
import type { Plan } from "@/data/plan";
import type { ThemeColors } from "@/constants/theme";
import { TYPE } from "@/constants/typography";

/** How long typing must settle before the parser runs, matching the full-page paste screen. */
const CHECK_MS = 1800;

/** The result shown while the field is empty; nothing pasted, nothing found. */
const EMPTY_SUMMARY = summarizeParse("");

/** Sample week that shows the shape of a readable plan. */
export const EXAMPLE = `Monday
Breakfast: Poha (350 kcal)
Lunch: 2 roti, dal, sabzi
Snack: Roasted chana
Dinner: Paneer bhurji with 1 roti
Workout: Upper body 45 min

Tuesday
Breakfast: Idli x3 with sambar
Lunch: Rajma chawal
Dinner: Dal, rice, salad
Workout: 30 min brisk walk`;

/** Day chips colour their part of the week; one map for both modes. */
export const hueColors = (c: ThemeColors): Record<PlanHue, string> => ({
  amber: c.amber,
  green: c.green,
  blue: c.blue,
  sleep: c.sleep,
  dim: c.textSecondary,
});

/**
 * One styled line, memoized on the raw line so a keystroke restyles only the changed
 * line. Weight, colour and opacity only; size and line height match every line, so the
 * pieces concatenate back exactly and the caret stays put.
 */
export const PlanLine = memo(function PlanLine({
  raw,
  tail,
  c,
  lineStyle,
}: {
  raw: string;
  tail: boolean;
  c: ThemeColors;
  lineStyle?: StyleSize;
}) {
  const spans = useMemo(() => tokenizePlanLine(raw), [raw]);
  const hue = useMemo(() => hueColors(c), [c]);
  return (
    <Text style={[lineStyle ?? styles.line, { color: c.text }]}>
      {spans.map((s, j) =>
        s.weight || s.hue || s.soft || s.faint ? (
          <Text
            key={j}
            style={{
              fontWeight: s.weight,
              opacity: s.faint ? 0.3 : s.soft ? 0.35 : 1,
              color: s.hue ? hue[s.hue] : undefined,
            }}
          >
            {s.text}
          </Text>
        ) : (
          s.text
        ),
      )}
      {tail ? null : "\n"}
    </Text>
  );
});

type StyleSize = { fontSize: number; lineHeight: number };

/** The whole paste rendered as styled lines, exactly matching the input's `value`. */
export function PlanText({ text, colors, lineStyle }: { text: string; colors: ThemeColors; lineStyle?: StyleSize }) {
  const lines = useMemo(() => text.split("\n"), [text]);
  return (
    <>
      {lines.map((raw, i) => (
        <PlanLine key={i} raw={raw} tail={i === lines.length - 1} c={colors} lineStyle={lineStyle} />
      ))}
    </>
  );
}

/**
 * Paste a plan in a popup: type or drop in a week, see what the parser finds, then read it.
 * The plans page has its own full-page layout; this reuses the same body and hands the
 * plan to `onRead`.
 *
 * A centred card, not a bottom sheet: pasting in onboarding is a decision point in the flow.
 */
function GlassPastePlanPopup({
  visible,
  onClose,
  onRead,
}: {
  visible: boolean;
  onClose: () => void;
  onRead: (plan: Plan) => Promise<void> | void;
}) {
  // Mounted only while open, so the text, parser summary and discard question never carry over from
  // a previous visit.
  usePortal(visible ? <PastePlanPopupView onClose={onClose} onRead={onRead} /> : null);
  return null;
}

function PastePlanPopupView({
  onClose,
  onRead,
}: {
  onClose: () => void;
  onRead: (plan: Plan) => Promise<void> | void;
}) {
  const { colors: c, isLight } = useAppTheme();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardHeight();
  const win = useWindowDimensions();
  const [text, setText] = useState("");
  // The field is entirely child-driven: React Native's Android TextInput forbids `value` next to
  // styled children, so the styled lines ARE the content. Replacing the whole text therefore
  // remounts the field instead of pushing a value prop.
  const [inputKey, setInputKey] = useState(0);
  const replaceText = (next: string) => {
    setText(next);
    setInputKey((k) => k + 1);
  };
  const [parsed, setParsed] = useState(() => ({ text: "", summary: EMPTY_SUMMARY }));
  const [discard, setDiscard] = useState(false);
  const [reading, setReading] = useState(false);

  // The summary trails typing so it does not race the keystrokes. `checking` is derived from the
  // text the result belongs to, which keeps Read disabled until the parse has seen what is on
  // screen without a second state to keep in sync.
  useEffect(() => {
    if (!text.trim()) return;
    const t = setTimeout(() => setParsed({ text, summary: summarizeParse(text) }), CHECK_MS);
    return () => clearTimeout(t);
  }, [text]);

  // The discard confirm rides the overlay layer above the popup: portal entries stack in
  // registration order, so a dialog registered here paints over the card rather than under it.
  usePortal(
    discard ? (
      <DiscardDialog
        onKeep={() => setDiscard(false)}
        onDiscard={() => {
          setDiscard(false);
          onClose();
        }}
      />
    ) : null,
  );

  const dirty = text.trim().length > 0;
  const checking = dirty && parsed.text !== text;
  const summary = dirty ? parsed.summary : EMPTY_SUMMARY;
  const canRead = summary.found && !checking;

  const close = () => {
    if (dirty) setDiscard(true);
    else onClose();
  };

  // Android back follows the same path as the X: a dirty field asks first, and "discard" dismisses
  // the whole popup.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (discard) onClose();
      else if (dirty) setDiscard(true);
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [dirty, discard, onClose]);

  // The card stays centred in the room above the keyboard and scrolls inside that cap.
  const free = win.height - kb - insets.top - 24;
  const cap = Math.max(260, Math.min(free, win.height * 0.88));

  const pasteFromClipboard = async () => {
    const clip = await getStringAsync();
    if (clip.trim()) {
      haptics.light();
      replaceText(normalizePlanText(clip));
    }
  };

  const read = async () => {
    if (dirty && canRead) {
      setReading(true);
      try {
        await onRead(parsePlanText(text).plan);
        onClose();
      } finally {
        setReading(false);
      }
    }
  };

  return (
    <View
      style={[styles.popupOverlay, { paddingBottom: kb, backgroundColor: c.scrim }]}
      accessibilityViewIsModal
    >
      <Animated.View entering={FadeIn.duration(180)} style={styles.popupBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={close}
        />
      </Animated.View>

      <Animated.View
        entering={FadeIn.duration(180)}
        style={[
          styles.popup,
          {
            backgroundColor: c.surfaceElevated,
            borderColor: c.tabBarBorder,
            maxHeight: cap,
            shadowOpacity: isLight ? 0.16 : 0.5,
          },
        ]}
      >
        <View style={styles.popupHeader}>
          <View style={styles.popupHeading}>
            <Text accessibilityRole="header" style={[styles.popupTitle, { color: c.text }]}>
              Paste a plan
            </Text>
          </View>
          <CloseButton
            onPress={close}
            label="Close paste a plan"
            style={styles.popupClose}
          />
        </View>

        <ScrollView
          style={styles.popupBody}
          contentContainerStyle={styles.popupBodyContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[styles.card, styles.popupInputCard, { backgroundColor: c.background, borderColor: c.fieldBorder }]}>
            <TextInput
              key={inputKey}
              onChangeText={(t) => setText(normalizePlanText(t))}
              multiline
              placeholder=""
              accessibilityLabel="Plan text"
              textAlignVertical="top"
              style={[styles.input, { color: c.text, minHeight: 200, maxHeight: 220 }]}
            >
              {text.length <= PLAN_STYLING_MAX ? <PlanText text={text} colors={c} /> : null}
            </TextInput>

            {dirty ? null : (
              <View pointerEvents="box-none" style={styles.empty}>
                <Clipboard size={26} color={c.textTertiary} />
                <Text style={[styles.emptyTitle, { color: c.text }]}>Paste or type your plan</Text>
                <Pressable
                  onPress={() => void pasteFromClipboard()}
                  accessibilityRole="button"
                  accessibilityLabel="Paste from clipboard"
                  style={({ pressed }) => [styles.emptyBtn, { backgroundColor: c.blueSoft, opacity: pressed ? 0.6 : 1 }]}
                >
                  <Clipboard size={14} color={c.blue} />
                  <Text style={[styles.emptyBtnText, { color: c.blue }]}>Paste from clipboard</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    haptics.light();
                    replaceText(EXAMPLE);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Try an example"
                  hitSlop={6}
                  style={({ pressed }) => [styles.emptyLink, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Text style={[styles.emptyLinkText, { color: c.blue }]}>Try an example</Text>
                </Pressable>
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
        </ScrollView>

        <View style={[styles.popupFooter, { borderTopColor: c.separator }]}>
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
          <ReadPill canRead={canRead} busy={reading} onRead={() => void read()} />
        </View>
      </Animated.View>
    </View>
  );
}

/**
 * The popup's single black pill: a quiet outline while the field is empty, ink once there
 * is something to read.
 */
function ReadPill({ canRead, busy, onRead }: { canRead: boolean; busy: boolean; onRead: () => void }) {
  const { colors: c, isLight } = useAppTheme();
  const ink = isLight ? c.text : c.accent;
  const t = useSharedValue(canRead ? 1 : 0);
  useEffect(() => {
    t.value = withTiming(canRead ? 1 : 0, { duration: 200 });
  }, [canRead, t]);
  const pill = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(t.value, [0, 1], ["rgba(0,0,0,0)", ink]),
    borderColor: interpolateColor(t.value, [0, 1], [c.fieldBorder, ink]),
  }));
  const label = useAnimatedStyle(() => ({
    color: interpolateColor(t.value, [0, 1], [c.textTertiary, isLight ? "#FFFFFF" : c.onAccent]),
  }));
  return (
    <Animated.View style={[styles.primary, pill]}>
      <Pressable
        onPress={onRead}
        disabled={!canRead || busy}
        accessibilityRole="button"
        accessibilityLabel="Read my plan"
        accessibilityState={{ disabled: !canRead || busy }}
        style={({ pressed }) => [
          styles.primaryInner,
          { transform: [{ scale: pressed ? 0.98 : 1 }], opacity: pressed && canRead && !busy ? 0.9 : 1 },
        ]}
      >
        <AnimatedText style={[styles.primaryText, label]}>Read my plan</AnimatedText>
      </Pressable>
    </Animated.View>
  );
}

function GlassDiscardDialog({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const { colors: c } = useAppTheme();
  return (
    <View style={styles.dialogOverlay} accessibilityViewIsModal>
      <View style={[styles.dialogCard, { backgroundColor: c.surfaceElevated, borderColor: c.separator }]}>
        <Text style={[styles.dialogTitle, { color: c.text }]}>Discard changes?</Text>
        <Text style={[styles.dialogBody, { color: c.textSecondary }]}>The text you pasted will be gone.</Text>
        <View style={styles.dialogBtns}>
          <GlassButton tone="clear"
            onPress={onKeep}
            accessibilityRole="button"
            accessibilityLabel="Keep editing"
            style={[styles.dialogGhost, { backgroundColor: c.backgroundSelected }]}
          >
            <Text style={[styles.dialogGhostText, { color: c.text }]}>Keep editing</Text>
          </GlassButton>
          <GlassButton tone="danger"
            onPress={onDiscard}
            accessibilityRole="button"
            accessibilityLabel="Discard"
            style={[styles.dialogPrimary, { backgroundColor: c.danger }]}
          >
            <Text style={[styles.dialogPrimaryText, { color: c.onDanger }]}>Discard</Text>
          </GlassButton>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  popupOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, paddingTop: 24 },
  popupBackdrop: StyleSheet.absoluteFill,
  popup: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    shadowColor: "#000",
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 18 },
    elevation: 18,
  },
  popupHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12 },
  popupHeading: { flex: 1 },
  popupTitle: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4 },
  popupClose: { marginTop: -2 },
  popupBody: { flexShrink: 1 },
  popupBodyContent: { paddingHorizontal: 20, paddingBottom: 14, gap: 10 },
  popupInputCard: { borderRadius: 16, padding: 14, minHeight: 200 },
  popupFooter: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, borderTopWidth: StyleSheet.hairlineWidth },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 16, minHeight: 300 },
  input: { padding: 0 },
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
  emptyTitle: { fontSize: 15, fontWeight: "600", marginTop: 10, textAlign: "center" },
  emptyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 999,
    marginTop: 12,
  },
  emptyBtnText: { fontSize: 13, fontWeight: "700" },
  emptyLink: { marginTop: 4, paddingVertical: 6, paddingHorizontal: 10 },
  emptyLinkText: { fontSize: 13.5, fontWeight: "700" },
  found: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  foundText: { fontSize: 14, fontWeight: "600", flex: 1 },
  primary: { height: 52, borderRadius: 24, borderWidth: 1.5, overflow: "hidden" },
  primaryInner: { flex: 1, alignItems: "center", justifyContent: "center" },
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

export function PastePlanPopup(props: React.ComponentProps<typeof GlassPastePlanPopup>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassPastePlanPopup {...props} /> : <StandardPastePlanPopup {...props} />;
}

export function DiscardDialog(props: React.ComponentProps<typeof GlassDiscardDialog>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassDiscardDialog {...props} /> : <StandardDiscardDialog {...props} />;
}
