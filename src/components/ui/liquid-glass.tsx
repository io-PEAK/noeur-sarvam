import React, { memo } from "react";
import { Image, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useAppTheme } from "@/theme/theme-context";

// Snell v11 specular and deflection maps, split at the corner tangents.
// Only straight sections stretch. Android does not implement Image capInsets.
const panel = [
  require("../../../assets/snell/panel-00.png"),
  require("../../../assets/snell/panel-01.png"),
  require("../../../assets/snell/panel-02.png"),
  require("../../../assets/snell/panel-10.png"),
  require("../../../assets/snell/panel-12.png"),
  require("../../../assets/snell/panel-20.png"),
  require("../../../assets/snell/panel-21.png"),
  require("../../../assets/snell/panel-22.png"),
];
const darkPanel = [
  require("../../../assets/snell/dark-panel-00.png"),
  require("../../../assets/snell/dark-panel-01.png"),
  require("../../../assets/snell/dark-panel-02.png"),
  require("../../../assets/snell/dark-panel-10.png"),
  require("../../../assets/snell/dark-panel-12.png"),
  require("../../../assets/snell/dark-panel-20.png"),
  require("../../../assets/snell/dark-panel-21.png"),
  require("../../../assets/snell/dark-panel-22.png"),
];
const darkPill = [
  require("../../../assets/snell/dark-pill-left.png"),
  require("../../../assets/snell/dark-pill-middle.png"),
  require("../../../assets/snell/dark-pill-right.png"),
];
const caps = {
  pill: [
    require("../../../assets/snell/pill-left.png"),
    require("../../../assets/snell/pill-middle.png"),
    require("../../../assets/snell/pill-right.png"),
  ],
  ink: [
    require("../../../assets/snell/ink-left.png"),
    require("../../../assets/snell/ink-middle.png"),
    require("../../../assets/snell/ink-right.png"),
  ],
};
const orb = require("../../../assets/snell/orb-face.png");
const blueLens = ["#FFFFFF47", "#FFFFFF08", "#FFFFFF00", "#8ADFFF70"] as const;
const tints = {
  action: blueLens,
  panel: ["#FFFFFF45", "#FFFFFF16", "#FFFFFF03", "#FFFFFF19"],
  sheet: ["#FFFFFF90", "#FFFFFF20", "#FFFFFF00", "#FFFFFF00"],
  dock: ["#E9ECF2EB", "#DFE1E6F2", "#DBDEE5F2", "#E4E7EDEE"],
  pill: ["#EBEEF4DB", "#DFE1E6D9", "#DBDEE5D9", "#E5E8EEDB"],
  ink: ["#FFFFFF1E", "#FFFFFF07", "#FFFFFF00", "#FFFFFF0F"],
  orb: blueLens,
} as const;

type Kind = keyof typeof tints;

function hexChannels(hex: string): readonly [number, number, number] | null {
  const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!match) return null;
  const full = match[1].length === 3 ? match[1].split("").map((ch) => ch + ch).join("") : match[1];
  const value = parseInt(full, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Blends a hex hue toward a target; non-hex colours pass through unchanged. */
export function mixHex(color: string, target: string, amount: number): string {
  const from = hexChannels(color);
  const to = hexChannels(target);
  if (!from || !to) return color;
  const t = Math.min(Math.max(amount, 0), 1);
  const channel = (i: number) => Math.round(from[i] + (to[i] - from[i]) * t).toString(16).padStart(2, "0");
  return `#${channel(0)}${channel(1)}${channel(2)}`.toUpperCase();
}

/** Low-contrast shading keeps the two circular macro charts consistent. */
export function macroStops(color: string) {
  return [
    { offset: 0, color: mixHex(color, "#182039", 0.055) },
    { offset: 0.4, color },
    { offset: 0.78, color: mixHex(color, "#FFFFFF", 0.14) },
    { offset: 1, color: mixHex(color, "#FFFFFF", 0.055) },
  ];
}

/** One SVG gradient stop for a glass metric fill. */
export interface GlassStop {
  offset: number;
  color: string;
  opacity?: number;
}

/** Light-to-deep stops with a narrow specular band at the light edge. */
export function glassStops(color: string, pale = false): GlassStop[] {
  if (pale) {
    return [
      { offset: 0, color: mixHex(color, "#FFFFFF", 0.72), opacity: 0.85 },
      { offset: 0.45, color: mixHex(color, "#FFFFFF", 0.52), opacity: 0.85 },
      { offset: 1, color: mixHex(color, "#FFFFFF", 0.34), opacity: 0.85 },
    ];
  }
  return [
    { offset: 0, color: mixHex(color, "#FFFFFF", 0.5) },
    { offset: 0.14, color: mixHex(color, "#FFFFFF", 0.24) },
    { offset: 0.52, color: mixHex(color, "#FFFFFF", 0.05) },
    { offset: 1, color: mixHex(color, "#000000", 0.16) },
  ];
}

/** A single reflection across the fill keeps segment boundaries precise. */
export function MetricSheen({ vertical = false }: { vertical?: boolean }) {
  return (
    <LinearGradient
      pointerEvents="none"
      colors={["#FFFFFF99", "#FFFFFF28", "#FFFFFF00", "#10183424", "#FFFFFF48"]}
      locations={[0, 0.22, 0.5, 0.84, 1]}
      start={{ x: 0, y: 0 }}
      end={vertical ? { x: 1, y: 0 } : { x: 0, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
}

/** A shallow highlight for the selected calendar day. */
export function SelectedDayFace({ radius }: { radius: number }) {
  const { isLight } = useAppTheme();
  return (
    <LinearGradient
      pointerEvents="none"
      colors={isLight
        ? ["#49505D", "#252932", "#15181F", "#303641"]
        : ["#FFFFFF", "#F0F3F9", "#DBE1EB", "#F5F7FC"]}
      locations={[0, 0.26, 0.82, 1]}
      style={{ ...StyleSheet.absoluteFill, borderRadius: radius, borderWidth: 1,
        borderColor: "#FFFFFF20", borderTopColor: "#FFFFFF65" }}
    />
  );
}

/** Small circular lens shared by plan headings and edit controls. */
export function PlanLens() {
  const { isLight } = useAppTheme();
  return (
    <View pointerEvents="none" style={{
      ...StyleSheet.absoluteFill, borderRadius: 18,
      backgroundColor: isLight ? "#DCE7FB" : "#414D66",
      boxShadow: isLight ? "0 1px 3px #25385B22" : "0 1px 3px #00000038",
    }}>
      <GlassFace kind="pill" radius={18} />
    </View>
  );
}

const darkTints = {
  action: blueLens,
  orb: blueLens,
  panel: ["#FFFFFF17", "#FFFFFF06", "#FFFFFF00", "#B5C9FF0D"],
  sheet: ["#FFFFFF16", "#FFFFFF04", "#FFFFFF00", "#FFFFFF00"],
  dock: ["#54565AC9", "#303136ED", "#26272AED", "#414248D9"],
  pill: ["#FFFFFF25", "#FFFFFF08", "#FFFFFF00", "#CCD8FF18"],
  ink: ["#FFFFFF70", "#FFFFFF10", "#15171E09", "#C9D4FB33"],
} as const;

const Rim = memo(function Rim({ kind, radius: r }: { kind: Kind; radius: number }) {
  const { isLight } = useAppTheme();
  const pill = isLight ? caps.pill : darkPill;
  if (kind === "orb") {
    return <Image accessible={false} source={orb} fadeDuration={0} resizeMode="stretch" style={styles.full} />;
  }
  // End caps follow the actual height even when the label scales.
  if (r === 999) {
    const edges = kind === "pill" ? pill : caps.ink;
    return (
      <View style={styles.buttonRim}>
        {edges.map((source, i) => (
          <Image key={i} accessible={false} source={source} resizeMode="stretch"
            fadeDuration={0} style={i === 1 ? styles.bridge : styles.end} />
        ))}
      </View>
    );
  }
  const capsule = kind === "ink" || kind === "pill" || kind === "dock";
  const slices = capsule ? (kind === "ink" ? caps.ink : pill) : (isLight ? panel : darkPanel);
  const top = { top: 0, height: r };
  const bottom = { bottom: 0, height: r };
  const middle = { top: r, bottom: r };
  const left = { left: 0, width: r };
  const right = { right: 0, width: r };
  const across = { left: r, right: r };
  const positions = capsule
    ? [left, across, right].map(part => ({ ...part, top: 0, bottom: 0 }))
    : [
        { ...top, ...left }, { ...top, ...across }, { ...top, ...right },
        { ...middle, ...left }, { ...middle, ...right },
        { ...bottom, ...left }, { ...bottom, ...across }, { ...bottom, ...right },
      ];
  return (
    <>
      {slices.map((source, i) => kind === "sheet" && i > 4 ? null : (
        <Image key={i} accessible={false} fadeDuration={0} source={source} resizeMode="stretch"
          style={[styles.slice, positions[i]]} />
      ))}
    </>
  );
});

export function GlassFace({ radius, kind = "panel", floating = false }: { radius: number; kind?: Kind; floating?: boolean }) {
  const { colors: c } = useAppTheme();
  const panelFace = kind === "panel";
  // Dark content panels use the same matte surface as the meal editor.
  if (!c.glass || (panelFace && c.mode === "dark" && !floating)) return null;
  const corners = kind === "sheet"
    ? { borderTopLeftRadius: radius, borderTopRightRadius: radius }
    : { borderRadius: radius };
  return (
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      style={[styles.face, corners]}>
      <LinearGradient
        colors={c.mode === "dark" ? darkTints[kind] : tints[kind]}
        start={{ x: panelFace ? 0.25 : 0.5, y: 0 }}
        end={{ x: panelFace ? 0.75 : 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Rim kind={kind} radius={radius} />
    </View>
  );
}

const styles = StyleSheet.create({
  buttonRim: { ...StyleSheet.absoluteFill, flexDirection: "row" },
  end: { width: undefined, height: "100%", aspectRatio: 0.5, flexShrink: 1 },
  bridge: { width: 0, height: "100%", flexGrow: 1 },
  face: { ...StyleSheet.absoluteFill, overflow: "hidden" },
  full: { position: "absolute", width: "100%", height: "100%" },
  slice: { position: "absolute", width: undefined, height: undefined },
});
