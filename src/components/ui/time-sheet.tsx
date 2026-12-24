import { TimeWheelSheet as StandardTimeWheelSheet } from "./time-sheet.standard";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { WheelPicker, WheelReel } from "@/components/ui/wheel-picker";
import { CloseButton } from "@/components/ui/close-button";
import { useBackClose, usePortal } from "@/components/ui/overlay-host";
import { useAppTheme } from "@/theme/theme-context";

/** Whole hours and minutes on the 5-minute grid, the same stops the sleep drum rolls. */
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));

// Every shared-value write lives in a module-level helper: the compiler lint forbids mutating a
// hook-owned value in the component, and worklets need plain functions.

/** How long the popup takes to arrive and to leave. */
const OPEN_MS = 280;
const CLOSE_MS = 180;
/** Shows the card immediately and eases the dim out from the first frame. */
function openUp(open: SharedValue<number>, cardFade: SharedValue<number>, shown: SharedValue<number>) {
  "worklet";
  shown.value = 1;
  cardFade.value = 1;
  open.value = withTiming(1, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) });
}

/** Closes the popup: restores the room and fades the card out. */
function shutDown(open: SharedValue<number>, cardFade: SharedValue<number>, onDone: () => void) {
  "worklet";
  open.value = withTiming(0, { duration: CLOSE_MS });
  cardFade.value = withTiming(
    0,
    { duration: CLOSE_MS },
    (finished) => {
      "worklet";
      if (finished) runOnJS(onDone)();
    },
  );
}

interface TimeWheelSheetProps {
  /** Popup title, e.g. "Lunch time". */
  title: string;
  /** The time the popup opens on, "HH:MM". */
  value: string;
  /** The card the popup sits on, and the ink it writes with. */
  surface: string;
  ink: string;
  /** Colour the drum fades into at its edges, matching the card. */
  fade: string;
  /** Ink for the rows away from the centre. Defaults to the wheel's theme colour. */
  muted?: string;
  /** The band behind the selected row. Defaults to the wheel's theme tint. */
  band?: string;
  /** Hairline around the card. Defaults to the theme's separator. */
  border?: string;
  /** The card's drop shadow. Defaults to the theme's shadow. */
  shadow?: string;
  /** The close X's circle at rest and under a pointer or press. Default to the theme's fills. */
  closeTint?: string;
  closeTintStrong?: string;
  /** The Done pill: its fill and its label. */
  accent: string;
  onAccent: string;
  /** Font family for the title and the Done label, so the popup matches the screen around it. */
  textFont?: string;
  /** Hour rows. Defaults to a full day, 00–23. A duration such as a sleep goal passes its own. */
  hours?: string[];
  /** Minute rows. Defaults to the 5-minute grid, 00–55. */
  minutes?: string[];
  /** Called once, on Done, with the chosen "HH:MM". */
  onPick: (next: string) => void;
  onClose: () => void;
  /** False keeps a mounted clock hidden until the fade should play. */
  presented?: boolean;
}

/**
 * Clock popup: a dimmed room, a floating card, and the hour/minute drums. Holds the time until
 * Done, so the app only ever receives a settled value.
 */
function GlassTimeWheelSheet({
  title,
  value,
  surface,
  ink,
  fade,
  accent,
  onAccent,
  textFont,
  hours = HOURS,
  minutes = MINUTES,
  muted,
  band,
  border,
  shadow,
  closeTint,
  closeTintStrong,
  onPick,
  onClose,
  presented = true,
}: TimeWheelSheetProps) {
  const { colors: c } = useAppTheme();
  const [dragging, setDragging] = useState(false);
  /** A ref, not state: re-rendering the step on close would block the JS thread for the frames
   *  the dismissal needs. */
  const closing = useRef(false);
  /** Wheels own their values here: a wheel reporting a new band must not be sent back to the
   *  parent's value. */
  const [hour, setHour] = useState(() => (value.split(":")[0] ?? "09").padStart(2, "0"));
  const [minute, setMinute] = useState(() => (value.split(":")[1] ?? "00").padStart(2, "0"));
  /** 0 while a preloaded clock is hidden, 1 once it is presented. */
  const shown = useSharedValue(0);
  /** One value for the whole popup: 0 closed, 1 open. The dim fades with it and the card rises;
   *  the card never fades in (a see-through card flickers) but fades out on close. */
  const open = useSharedValue(0);
  /** 1 solid, 0 gone: the card's own fade, used only on the way out. */
  const cardFade = useSharedValue(1);
  /** Bumped when a hidden clock is shown, parking the drums on the tapped time. */
  const [jumpNonce, setJumpNonce] = useState(0);
  const valueRef = useRef(value);
  const hourRef = useRef(hour);
  const minuteRef = useRef(minute);

  // The open effect reads the latest value without re-running when it changes mid-popup.
  useLayoutEffect(() => {
    valueRef.current = value;
    hourRef.current = hour;
    minuteRef.current = minute;
  });

  useLayoutEffect(() => {
    if (!presented) return;
    closing.current = false;
    const [rawH, rawM] = valueRef.current.split(":");
    const nextH = (rawH ?? "09").padStart(2, "0");
    const nextM = (rawM ?? "00").padStart(2, "0");
    if (hourRef.current !== nextH) setHour(nextH);
    if (minuteRef.current !== nextM) setMinute(nextM);
    if (hourRef.current !== nextH || minuteRef.current !== nextM) setJumpNonce((n) => n + 1);
    openUp(open, cardFade, shown);
  }, [presented, open, cardFade, shown]);

  /** Deadline for the close: the animation callback round-trips through the UI thread, and a
   *  popup that stopped moving but is still on screen reads as stuck. */
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    shutDown(open, cardFade, onClose);
    // Backstop for the animation callback, which comes back a frame or two late; cutting the
    // motion short makes a dismissal snap.
    timer.current = setTimeout(onClose, CLOSE_MS + 90);
  };

  const done = () => {
    onPick(`${hour}:${minute}`);
    close();
  };

  useBackClose(close, presented);

  const veilStyle = useAnimatedStyle(() => ({ opacity: shown.value }));
  const roomStyle = useAnimatedStyle(() => ({ opacity: open.value }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: cardFade.value,
    transform: [
      { translateY: 8 * (1 - open.value) },
      { scale: 0.96 + 0.04 * open.value },
    ],
  }));

  usePortal(
    <Animated.View
      style={[styles.room, veilStyle]}
      pointerEvents={presented ? "box-none" : "none"}
      accessibilityElementsHidden={!presented}
      importantForAccessibility={presented ? "auto" : "no-hide-descendants"}
    >
      {/* Only the dim fades, so the card is never see-through while it arrives. */}
      <Animated.View pointerEvents="none" style={[styles.dim, roomStyle]} />
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={close}
        accessibilityRole="button"
        accessibilityLabel="Close the time picker"
      />
      <View style={styles.center} pointerEvents="box-none">
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: surface,
              borderColor: border ?? c.separator,
              boxShadow: shadow ?? c.shadow,
            },
            cardStyle,
          ]}
        >
          <Text style={[styles.title, { color: ink, fontFamily: textFont }]}>{title}</Text>
      {/* The close button paints after the title so it takes the touch; an overlapping title
          would swallow the tap. */}
          <CloseButton
            onPress={close}
            label={`Close ${title}`}
            ink={ink}
            tint={closeTint}
            tintStrong={closeTintStrong}
            style={styles.closeBtn}
          />
          <WheelReel
            bandWidth={122}
            gap={22}
            separator=":"
            band={band}
            surface={fade}
            ink={ink}
            muted={muted}
            style={styles.reel}
          >
            <WheelPicker
              width={40}
              label="Hour"
              options={hours}
              value={hour}
              jumpNonce={jumpNonce}
              onChange={setHour}
              onDragChange={setDragging}
            />
            <WheelPicker
              width={40}
              label="Minutes"
              options={minutes}
              value={minute}
              jumpNonce={jumpNonce}
              onChange={setMinute}
              onDragChange={setDragging}
            />
          </WheelReel>
          <GlassButton
            onPress={done}
            disabled={dragging}
            accessibilityRole="button"
            accessibilityLabel={`Save the ${title.toLowerCase()}`}
            style={({ pressed }: { pressed: boolean }) => [
              styles.done,
              { backgroundColor: accent, opacity: dragging ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={[styles.doneText, { color: onAccent, fontFamily: textFont }]}>Done</Text>
          </GlassButton>
        </Animated.View>
      </View>
    </Animated.View>,
    { toastsAbove: !presented },
  );

  return null;
}

const styles = StyleSheet.create({
  room: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  dim: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(16, 20, 24, 0.45)" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28 },
  card: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
  },
  title: { fontSize: 18, textAlign: "center", paddingHorizontal: 40 },
  closeBtn: {
    position: "absolute",
    top: 12,
    right: 12,
  },
  reel: { marginTop: 18 },
  done: { marginTop: 28, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  doneText: { fontSize: 15 },
});

export function TimeWheelSheet(props: React.ComponentProps<typeof GlassTimeWheelSheet>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassTimeWheelSheet {...props} /> : <StandardTimeWheelSheet {...props} />;
}
