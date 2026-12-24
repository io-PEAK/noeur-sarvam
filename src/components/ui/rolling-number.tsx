import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type TextStyle } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/** Three blocks of 0–9. The middle block is home, so a roll can wrap in either direction. */
const ROWS = Array.from({ length: 30 }, (_, i) => i % 10);
const HOME = 10;
const ROLL_MS = 360;
/** How far a leading place travels, in rows, as it arrives or falls away. */
const ARRIVE_TRAVEL = 0.45;
const DEPART_TRAVEL = 0.65;
/** A new leading place rises into its slot and fades in. */
const ARRIVE_MS = 220;
/** A spent leading place falls away and fades out. */
const DEPART_MS = 190;

/**
 * Eases a departing place's measured slot shut with its glyph so later places slide over
 * instead of snapping. Module scope: the compiler lint forbids mutating hook-owned values inline.
 */
function closeSlot(slot: SharedValue<number>, measuredWidth: number) {
  slot.value = measuredWidth;
  slot.value = withTiming(0, {
    duration: DEPART_MS,
    easing: Easing.inOut(Easing.quad),
  });
}

interface RollingNumberProps {
  value: number;
  format: (value: number) => string;
  height: number;
  textStyle: StyleProp<TextStyle>;
  /** Extra pull-in on each side of a thousands comma, in em. */
  commaGap?: number;
}

interface Tracking {
  value: number;
  direction: number;
  added: Set<string>;
  removed: Token[];
}

/**
 * A number whose digits roll in place when the value changes: each place value is its own reel,
 * so only moved digits roll and commas stay put. A gained or lost leading place rises in or
 * falls away instead of rolling through zero.
 */
export function RollingNumber({ value, format, height, textStyle, commaGap = 0 }: RollingNumberProps) {
  const [tracking, setTracking] = useState<Tracking>(() => ({
    value,
    direction: 0,
    added: new Set<string>(),
    removed: [],
  }));

  let next = tracking;
  if (tracking.value !== value) {
    const previousTokens = tokenize(format(tracking.value));
    const currentTokens = tokenize(format(value));
    const previousKeys = new Set(previousTokens.map((token) => token.key));
    const currentKeys = new Set(currentTokens.map((token) => token.key));

    const added = new Set<string>();
    for (const token of currentTokens) {
      if (token.digit != null && !previousKeys.has(token.key)) added.add(token.key);
    }

    // Keep still-missing departures, then add dropped places; removed places are the most
    // significant, so appending keeps the row in order.
    const removedByKey = new Map<string, Token>();
    for (const token of tracking.removed) {
      if (!currentKeys.has(token.key)) removedByKey.set(token.key, token);
    }
    for (const token of previousTokens) {
      if (!currentKeys.has(token.key)) removedByKey.set(token.key, token);
    }
    const removed = [...removedByKey.values()];
    const keptExit =
      removed.length === tracking.removed.length &&
      removed.every((token, index) => token.key === tracking.removed[index].key);

    next = {
      value,
      direction: value > tracking.value ? 1 : -1,
      added,
      removed: keptExit ? tracking.removed : removed,
    };
    setTracking(next);
  }

  // Drop spent places once they finish falling away. Keying on the place keys, not the array,
  // keeps a burst of changes from holding the space open after the digit is gone.
  const departed = next.removed.map((token) => token.key).join("|");
  useLayoutEffect(() => {
    if (departed === "") return;
    const timer = setTimeout(() => {
      setTracking((state) => (state.removed.length === 0 ? state : { ...state, removed: [] }));
    }, DEPART_MS + 60);
    return () => clearTimeout(timer);
  }, [departed]);

  const tokens = tokenize(format(value));
  const commaPull = commaGap * (StyleSheet.flatten(textStyle)?.fontSize ?? 0);

  return (
    <View style={styles.row} accessible accessibilityLabel={format(value)}>
      {next.removed.map((token) => (
        <DepartingPlace
          key={`depart-${token.key}`}
          token={token}
          height={height}
          textStyle={textStyle}
        />
      ))}
      {tokens.map((token) =>
        token.digit == null ? (
          <Text
            key={token.key}
            style={[
              textStyle,
              styles.digit,
              { height, lineHeight: height },
              token.char === "," && commaPull > 0 ? { marginHorizontal: -commaPull } : null,
            ]}
          >
            {token.char}
          </Text>
        ) : (
          <DigitPlace
            key={token.key}
            digit={token.digit}
            direction={next.direction}
            appear={next.added.has(token.key)}
            height={height}
            textStyle={textStyle}
          />
        ),
      )}
    </View>
  );
}

interface DigitPlaceProps {
  digit: number;
  direction: number;
  /** True only on the render that first added this place to the number. */
  appear: boolean;
  height: number;
  textStyle: StyleProp<TextStyle>;
}

/** One place in the number: it rises in when new, then hands over to its reel. */
function DigitPlace({ digit, direction, appear, height, textStyle }: DigitPlaceProps) {
  const [settled, setSettled] = useState(!appear);

  useEffect(() => {
    if (settled) return;
    const timer = setTimeout(() => setSettled(true), ARRIVE_MS);
    return () => clearTimeout(timer);
  }, [settled]);

  if (!settled) {
    return <ArrivingPlace digit={digit} height={height} textStyle={textStyle} />;
  }
  return (
    <RollingDigit
      digit={digit}
      direction={direction}
      height={height}
      textStyle={textStyle}
    />
  );
}

/**
 * A new leading place: a single glyph, since a reel would show the `0` below through the
 * window. Swaps to a reel once settled, at the same pixels.
 */
function ArrivingPlace({
  digit,
  height,
  textStyle,
}: {
  digit: number;
  height: number;
  textStyle: StyleProp<TextStyle>;
}) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(1, {
      duration: ARRIVE_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [progress]);

  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * height * ARRIVE_TRAVEL }],
  }));

  return (
    <View style={[styles.reel, { height }]} collapsable={false}>
      <Animated.View style={style}>
        <Text style={[textStyle, styles.digit, { height, lineHeight: height }]}>{digit}</Text>
      </Animated.View>
    </View>
  );
}

/** A spent leading place: the glyph falls out of the bottom of its slot and fades. */
function DepartingPlace({
  token,
  height,
  textStyle,
}: {
  token: Token;
  height: number;
  textStyle: StyleProp<TextStyle>;
}) {
  const progress = useSharedValue(0);
  // Starts unmeasured (-1) so the slot lays out at its natural width for the first frame.
  const width = useSharedValue(-1);
  const measured = useRef(false);

  useEffect(() => {
    progress.value = withTiming(1, {
      duration: DEPART_MS,
      easing: Easing.in(Easing.quad),
    });
  }, [progress]);

  const style = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [{ translateY: progress.value * height * DEPART_TRAVEL }],
  }));

  // Close the spent place's slot in step with its fall so the places after it don't snap left.
  const frame = useAnimatedStyle(() => ({
    width: width.value < 0 ? undefined : width.value,
  }));

  // Measured once, then the slot closes so the places after it slide over smoothly.
  const settle = (event: LayoutChangeEvent) => {
    if (measured.current) return;
    measured.current = true;
    closeSlot(width, event.nativeEvent.layout.width);
  };

  return (
    <Animated.View
      style={[styles.reel, { height }, frame]}
      collapsable={false}
      onLayout={settle}
    >
      <Animated.View style={style}>
        <Text style={[textStyle, styles.digit, { height, lineHeight: height }]}>{token.char}</Text>
      </Animated.View>
    </Animated.View>
  );
}

interface RollingDigitProps {
  digit: number;
  direction: number;
  height: number;
  textStyle: StyleProp<TextStyle>;
}

function RollingDigit({ digit, direction, height, textStyle }: RollingDigitProps) {
  const position = useSharedValue(HOME + digit);
  const lastDigit = useRef(digit);

  useEffect(() => {
    if (digit === lastDigit.current) return;
    const currentRow = Math.round(position.value);
    const currentDigit = ((currentRow % 10) + 10) % 10;
    const steps =
      direction > 0
        ? (digit - currentDigit + 10) % 10
        : direction < 0
          ? -((currentDigit - digit + 10) % 10)
          : 0;

    lastDigit.current = digit;

    // Start from the nearest row on screen: an interrupted roll would otherwise leave the reel
    // between rows and drift it out of the strip.
    const base = HOME + currentDigit;
    const target = base + steps;
    if (steps === 0) {
      position.value = base;
      return;
    }
    position.value = base;
    position.value = withTiming(
      target,
      { duration: ROLL_MS, easing: Easing.out(Easing.cubic) },
      (finished) => {
        // Land on the same visible digit in the home block; the jump is whole reels, so it is
        // invisible and keeps the next roll from running out of rows.
        if (finished) position.value = HOME + digit;
      },
    );
  }, [digit, direction, position]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -position.value * height }],
  }));

  return (
    <View style={[styles.reel, { height }]} collapsable={false}>
      <Animated.View style={animatedStyle}>
        {ROWS.map((row, i) => (
          <Text key={i} style={[textStyle, styles.digit, { height, lineHeight: height }]}>
            {row}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
}

interface Token {
  key: string;
  char: string;
  digit?: number;
}

/** Keys count from the right, so the ones place keeps its reel when the number gains a digit. */
function tokenize(text: string): Token[] {
  const chars = [...text];
  const tokens: Token[] = [];
  let place = 0;

  for (let i = chars.length - 1; i >= 0; i -= 1) {
    const char = chars[i];
    if (/\d/.test(char)) {
      tokens.push({ key: `digit-${place}`, char, digit: Number(char) });
      place += 1;
    } else if (char === ".") {
      tokens.push({ key: "decimal", char });
    } else if (char === ",") {
      tokens.push({ key: `group-${place}`, char });
    } else {
      tokens.push({ key: `char-${i}`, char });
    }
  }

  return tokens.reverse();
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  reel: { overflow: "hidden" },
  digit: { textAlign: "center" },
});
