import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Svg, {
  ClipPath,
  Defs,
  G,
  Polygon,
  Rect,
} from "react-native-svg";
import { LinearGradient } from "expo-linear-gradient";
import { Check } from "lucide-react-native";
import { GlassFace } from "@/components/ui/liquid-glass";
import { useAppTheme, type ThemePreference } from "@/theme/theme-context";

export const THEME_OPTIONS: {
  id: ThemePreference;
  title: string;
}[] = [
  {
    id: "system",
    title: "System",
  },
  {
    id: "light",
    title: "Light",
  },
  {
    id: "dark",
    title: "Dark",
  },
];

const MOCK_W = 160;
const MOCK_H = 140;

/** One miniature page: a top bar, a hero panel and two cards under it. */
function MockElements({ tone, glassy }: { tone: "light" | "dark"; glassy?: boolean }) {
  const bar = glassy
    ? tone === "light" ? "rgba(75,81,92,0.55)" : "rgba(201,205,212,0.55)"
    : tone === "light" ? "#4B515C" : "#C9CDD4";
  // The dark mock copies the real page: near-black behind, a clearly lighter card.
  const panel = glassy
    ? tone === "light" ? "rgba(255,255,255,0.38)" : "rgba(255,255,255,0.10)"
    : tone === "light" ? "#FDFDFD" : "#2D2D32";
  return (
    <>
      <Rect x={16} y={13} width={52} height={10} rx={5} fill={bar} />
      <Rect x={12} y={30} width={136} height={56} rx={12} fill={panel} />
      <Rect x={12} y={96} width={64} height={32} rx={10} fill={panel} />
      <Rect x={84} y={96} width={64} height={32} rx={10} fill={panel} />
    </>
  );
}

function ThemeMock({ id }: { id: ThemePreference }) {
  if (id === "system") {
    return (
      <Svg viewBox={`0 0 ${MOCK_W} ${MOCK_H}`} width="100%" height="100%">
        <Defs>
          <ClipPath id="tcSystemSplit">
            <Polygon points="128,0 160,0 160,140 44,140" />
          </ClipPath>
        </Defs>
        <Rect width={MOCK_W} height={MOCK_H} fill="#E3E7EF" />
        <MockElements tone="light" />
        <G clipPath="url(#tcSystemSplit)">
          <Rect width={MOCK_W} height={MOCK_H} fill="#0B0B0D" />
          <MockElements tone="dark" />
        </G>
      </Svg>
    );
  }


  const dark = id === "dark";
  return (
    <Svg viewBox={`0 0 ${MOCK_W} ${MOCK_H}`} width="100%" height="100%">
      <Rect
        width={MOCK_W}
        height={MOCK_H}
        fill={dark ? "#0B0B0D" : "#E3E7EF"}
      />
      <MockElements tone={dark ? "dark" : "light"} />
    </Svg>
  );
}

const CARD_BG: Record<ThemePreference, string> = {
  system: "#E3E7EF",
  light: "#E3E7EF",
  dark: "#0B0B0D",
};

function ThemeCard({
  id,
  title,
  selected,
  onSelect,
}: {
  id: ThemePreference;
  title: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const { colors: c } = useAppTheme();
  return (
    <Pressable
      onPress={onSelect}
      accessibilityRole="radio"
      accessibilityLabel={`${title} theme`}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.cardWrap,
        { transform: [{ scale: pressed ? 0.98 : 1 }] },
      ]}
    >
      <View style={styles.card}>
        <View
          style={[
            styles.mock,
            { backgroundColor: CARD_BG[id] },
          ]}
        >
          <ThemeMock id={id} />
        </View>
        {selected && (
          <>
            <View
              pointerEvents="none"
              style={[styles.ring, { borderColor: c.text }]}
            />
            <View
              style={[
                styles.check,
                { backgroundColor: c.text, borderColor: c.surface },
              ]}
            >
              <Check size={14} color={c.background} strokeWidth={3.2} />
            </View>
          </>
        )}
      </View>
      <Text style={[styles.label, { color: c.text }]}>{title}</Text>
    </Pressable>
  );
}

export function ThemeCards({
  value,
  onSelect,
  glass,
  onGlassSelect,
}: {
  /** The draft being previewed. */
  value: ThemePreference;
  onSelect: (id: ThemePreference) => void;
  glass: boolean;
  onGlassSelect: (glass: boolean) => void;
}) {
  return (
    <View style={styles.gridRow}>
      {THEME_OPTIONS.map(({ id, title }) => (
        <ThemeCard
          key={id}
          id={id}
          title={title}
          selected={value === id}
          onSelect={() => onSelect(id)}
        />
      ))}
      <GlassCard selected={glass} onSelect={() => onGlassSelect(!glass)} />
    </View>
  );
}

function GlassMock({ tone }: { tone: "light" | "dark" }) {
  return (
    <Svg viewBox={`0 0 ${MOCK_W} ${MOCK_H}`} width="100%" height="100%">
      <Rect width={MOCK_W} height={MOCK_H} fill={tone === "dark" ? "#0B0B0D" : "#E3E7EF"} />
      <MockElements tone={tone} glassy />
    </Svg>
  );
}

function GlassCard({
  selected,
  onSelect,
}: {
  selected: boolean;
  onSelect: () => void;
}) {
  const { colors: c, resolved } = useAppTheme();
  const dark = resolved === "dark";
  return (
    <Pressable
      onPress={onSelect}
      accessibilityRole="checkbox"
      accessibilityLabel="Glass look"
      accessibilityState={{ checked: selected }}
      style={({ pressed }) => [
        styles.cardWrap,
        { transform: [{ scale: pressed ? 0.98 : 1 }] },
      ]}
    >
      <View style={styles.card}>
        <View
          style={[
            styles.mock,
            { backgroundColor: dark ? "#0B0B0D" : "#E3E7EF" },
          ]}
        >
          <GlassMock tone={resolved} />
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <LinearGradient
              colors={dark ? ["rgba(70,90,130,0.50)", "rgba(30,34,44,0.35)", "rgba(70,90,130,0.50)"] : ["rgba(165,195,230,0.55)", "rgba(235,246,255,0.30)", "rgba(165,195,230,0.55)"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              colors={dark ? ["rgba(255,255,255,0.28)", "rgba(255,255,255,0.05)", "rgba(255,255,255,0.00)", "rgba(181,201,255,0.12)"] : ["rgba(255,255,255,0.70)", "rgba(255,255,255,0.10)", "rgba(255,255,255,0.00)", "rgba(255,255,255,0.35)"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                styles.glassRim,
                {
                  borderColor: dark ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.80)",
                  borderTopColor: dark ? "rgba(255,255,255,0.55)" : "#FFFFFF",
                },
              ]}
            />
          </View>
        </View>
        {selected && (
          <>
            <View
              pointerEvents="none"
              style={[styles.ring, { borderColor: c.text }]}
            />
            <View
              style={[
                styles.check,
                { backgroundColor: c.text, borderColor: c.surface },
              ]}
            >
              <Check size={14} color={c.background} strokeWidth={3.2} />
            </View>
          </>
        )}
      </View>
      <Text style={[styles.label, { color: c.text }]}>Glass</Text>
    </Pressable>
  );
}

/** Small sphere beside the Appearance row's value, showing the saved theme. */
export function ThemeDot({
  id,
  size = 14,
}: {
  id: ThemePreference;
  size?: number;
}) {
  const { colors: c } = useAppTheme();
  const ring =
    id === "dark" ? "rgba(255,255,255,0.28)" : id === "light" ? "rgba(11,16,24,0.14)" : c.separator;
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.dot,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
          },
        ]}
      >
        {id === "system" ? (
          <>
            {/* The System ball splits the two themes down the middle, both lit from the top. */}
            <LinearGradient
              colors={dotColors("light")}
              style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "50%" }}
            />
            <LinearGradient
              colors={dotColors("dark")}
              style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: "50%" }}
            />
          </>
        ) : (
          <LinearGradient
            colors={dotColors(id)}
            style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]}
          />
        )}
        <View
          style={{
            position: "absolute",
            top: size * 0.16,
            left: size * 0.2,
            width: size * 0.48,
            height: size * 0.28,
            borderRadius: size,
            // The dark sphere needs a softer highlight or it reads as a flat hole; the
            // light one needs the gradient beneath it to have any shape at all.
            backgroundColor:
              id === "dark" ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.62)",
          }}
        />
        <GlassFace kind="orb" radius={size / 2} />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          borderRadius: size / 2,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ring,
        }}
      />
    </View>
  );
}

/** The row sphere's fill: a top-lit gradient, so each theme reads as a small ball. */
function dotColors(id: ThemePreference): [string, string] {
  return id === "dark" ? ["#5A6D8A", "#10161F"] : ["#FFFFFF", "#C9D5E4"];
}

const styles = StyleSheet.create({
  gridRow: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 14 },
  cardWrap: { flexBasis: "47%", flexGrow: 1 },
  glassRim: { ...StyleSheet.absoluteFill, borderRadius: 20, borderWidth: 1 },
  card: { width: "100%", aspectRatio: MOCK_W / MOCK_H },
  mock: {
    flex: 1,
    borderRadius: 20,
    overflow: "hidden",
  },
  ring: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 20,
    borderWidth: 2.5,
  },
  check: {
    position: "absolute",
    right: -7,
    bottom: -7,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    marginTop: 9,
    textAlign: "center",
    fontSize: 14.5,
    fontWeight: "600",
    letterSpacing: -0.1,
  },
  dot: {
    overflow: "hidden",
  },
});
