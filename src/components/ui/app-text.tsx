import React, { createContext, forwardRef, useCallback, useContext, useEffect, useRef } from "react";
import {
  Platform,
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from "react-native";
import Animated from "react-native-reanimated";

import { airyCommas, hasThousandsComma } from "@/components/ui/airy-commas";
import {
  readsUppercase,
  resolveTracking,
  resolveWeight,
  type FontWeightToken,
} from "@/constants/typography";
import { useAppTheme } from "@/theme/theme-context";
import { releaseFocusedInput, trackFocusedInput } from "@/hooks/use-keyboard-height";

/** Android font padding pushes glyphs below the line-box centre and misaligns icons beside labels. */
const BASE_TEXT: TextStyle = { includeFontPadding: false };

/** Same metrics plus the gravity a label needs once its box is taller than its line. */
const BASE_TEXT_CENTERED: TextStyle = {
  ...BASE_TEXT,
  ...(Platform.OS === "android" ? { textAlignVertical: "center" as const } : null),
};

const BODY_BY_WEIGHT: Record<FontWeightToken, string> = {
  "400": "SchibstedGrotesk_400Regular",
  "500": "SchibstedGrotesk_500Medium",
  "600": "SchibstedGrotesk_600SemiBold",
  "700": "SchibstedGrotesk_700Bold",
};

const DIGITS_BY_WEIGHT: Record<FontWeightToken, string> = {
  "400": "BricolageGrotesque_400Regular",
  "500": "BricolageGrotesque_500Medium",
  "600": "BricolageGrotesque_600SemiBold",
  "700": "BricolageGrotesque_700Bold",
};

type Family = "body" | "digits";

/** Tabular figures keep digit and comma spacing identical in every number. */
function withTabular(style: StyleProp<TextStyle>): StyleProp<TextStyle> {
  const flat = StyleSheet.flatten(style);
  const variants = flat?.fontVariant ?? [];
  if (variants.includes("tabular-nums")) return style;
  return [style, { fontVariant: [...variants, "tabular-nums"] as TextStyle["fontVariant"] }];
}

/** Tabular commas here are a full digit wide, so comma text drops the variant. */
function withoutTabular(style: StyleProp<TextStyle>): StyleProp<TextStyle> {
  const flat = StyleSheet.flatten(style);
  if (!flat?.fontVariant?.includes("tabular-nums")) return style;
  return [style, { fontVariant: flat.fontVariant.filter((v) => v !== "tabular-nums") }];
}

/** Checks string children for a thousands comma, even beside a nested unit Text. */
function childrenHaveCommas(children: React.ReactNode): boolean {
  if (typeof children === "string") return hasThousandsComma(children);
  if (Array.isArray(children)) return children.some(childrenHaveCommas);
  return false;
}

/** A nested Text inherits its parent's face, so only the outermost picks one. */
const FamilyContext = createContext<{ family: Family; nested: boolean; weight: FontWeightToken }>({
  family: "body",
  nested: false,
  weight: "400",
});

/** Short values that begin with a number read in the digit face; prose stays in the body face. */
function looksNumeric(value: string) {
  const trimmed = value.trim();
  if (!/\d/.test(trimmed) || !/^[\d$€₹£+\-–—(.]/.test(trimmed)) return false;
  return trimmed.replace(/[^A-Za-z]/g, "").length <= 4;
}

function childText(children: React.ReactNode): string | null {
  if (typeof children === "string") return children;
  if (typeof children === "number") return String(children);
  if (Array.isArray(children)) {
    let out = "";
    for (const child of children) {
      if (typeof child === "string" || typeof child === "number") out += String(child);
      else if (child != null && typeof child !== "boolean") return null;
    }
    return out;
  }
  return null;
}

function faceFor(
  style: StyleProp<TextStyle>,
  parent: { family: Family; weight: FontWeightToken },
  nested: boolean,
  forceDigits: boolean,
  numeric: boolean,
): { face: TextStyle | null; family: Family; weight: FontWeightToken } {
  const flat = StyleSheet.flatten(style);
  if (flat?.fontFamily) return { face: null, family: parent.family, weight: parent.weight };
  const family: Family = forceDigits || numeric ? "digits" : nested ? parent.family : "body";
  const weight =
    nested && flat?.fontWeight == null ? parent.weight : resolveWeight(flat?.fontWeight);
  if (nested && !forceDigits && !numeric && (flat?.fontWeight == null || weight === parent.weight)) {
    return { face: null, family, weight: parent.weight };
  }
  // The weight becomes a face because Android will not select weights by fontWeight.
  const map = family === "digits" ? DIGITS_BY_WEIGHT : BODY_BY_WEIGHT;
  return { face: { fontFamily: map[weight], fontWeight: "normal" }, family, weight };
}

/** Resolves a style weight to the numeric value the comma optics need. */
function weightValue(weight: TextStyle["fontWeight"] | undefined): number {
  return Number(resolveWeight(weight));
}

interface AppTextProps extends TextProps {
  /** Force the digit face for values that mix a number with a longer label. */
  digits?: boolean;
  /** Extra pull-in on each side of a thousands comma, in em. */
  commaGap?: number;
}

export type TextRef = React.ComponentRef<typeof RNText>;

const TextBase = forwardRef<TextRef, AppTextProps>(function AppText(
  { style, children, digits = false, commaGap = 0, ...rest },
  ref,
) {
  const { resolved } = useAppTheme();
  const parent = useContext(FamilyContext);
  const flat = StyleSheet.flatten(style);
  const raw = childText(children);
  const numeric = raw != null && looksNumeric(raw);
  const { face, family, weight } = faceFor(style, parent, parent.nested, digits, numeric);
  const tracking = resolveTracking(flat?.fontSize, flat?.letterSpacing, readsUppercase(flat ?? {}, raw), resolved);
  const commaText = childrenHaveCommas(children);
  const ink =
    family === "digits" ? withTabular(style) : commaText ? withoutTabular(style) : style;
  const body =
    family === "digits" && commaText
      ? airyCommas(
          children,
          flat?.fontSize ?? 14,
          tracking,
          weightValue(flat?.fontWeight),
          commaGap,
        )
      : children;
  // Custom faces resolve by family name; a leftover fontWeight would synthesize a weight.
  const locked = flat?.fontFamily ? null : { fontWeight: "normal" as const };
  return (
    <FamilyContext.Provider value={{ family, nested: true, weight }}>
      <RNText {...rest} ref={ref} style={[BASE_TEXT, ink, { letterSpacing: tracking }, locked, face]}>
        {body}
      </RNText>
    </FamilyContext.Provider>
  );
});

export { TextBase as Text };

export const AnimatedText = Animated.createAnimatedComponent(TextBase);

export type TextInputRef = React.ComponentRef<typeof RNTextInput>;

const TextInputBase = forwardRef<TextInputRef, TextInputProps>(function AppTextInput(
  { style, onFocus, onBlur, ...rest },
  ref,
) {
  const { resolved } = useAppTheme();
  const inner = useRef<TextInputRef | null>(null);
  const setRef = useCallback(
    (node: TextInputRef | null) => {
      inner.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref && typeof ref === "object") {
        (ref as { current: TextInputRef | null }).current = node;
      }
    },
    [ref],
  );
  useEffect(() => {
    const node = inner.current;
    return () => {
      releaseFocusedInput(node);
    };
  }, []);
  const flat = StyleSheet.flatten(style);
  const weight = resolveWeight(flat?.fontWeight);
  const face = flat?.fontFamily
    ? null
    : {
        fontFamily: BODY_BY_WEIGHT[weight],
        fontWeight: "normal" as const,
      };
  const tracking = resolveTracking(
    flat?.fontSize,
    flat?.letterSpacing,
    flat?.textTransform === "uppercase",
    resolved,
  );
  // A multiline field keeps its own top alignment; only a single-line field centres.
  const metrics = !rest.multiline && !flat?.textAlignVertical ? BASE_TEXT_CENTERED : BASE_TEXT;
  const locked = flat?.fontFamily ? null : { fontWeight: "normal" as const };
  return (
    <RNTextInput
      {...rest}
      ref={setRef}
      onFocus={(event) => {
        trackFocusedInput(inner.current);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        releaseFocusedInput(inner.current);
        onBlur?.(event);
      }}
      style={[metrics, style, { letterSpacing: tracking }, locked, face]}
    />
  );
});

export { TextInputBase as TextInput };
