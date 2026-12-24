import { GlassButton } from "@/components/ui/glass-button";
import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Svg, { Defs, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";
import { ChevronRight, Search } from "lucide-react-native";
import { haptics } from "@/lib/haptics";
import { useAppTheme } from "@/theme/theme-context";

/**
 * Empty state for food search: a bowl-and-magnifier drawing, a title and body, and the
 * manual-log button. The drawing uses the active theme's colors, so light and dark modes
 * recolor it with the page.
 */
export function SearchEmpty({
  onLogIt,
  title = "No results found",
  body = "Try a different search term",
}: {
  onLogIt: () => void;
  /** Headline; the network failure swaps in its own answer. */
  title?: string;
  /** The line under the headline, e.g. why the online lookup failed. */
  body?: string;
}) {
  const { colors: c } = useAppTheme();

  return (
    <View style={styles.wrap}>
      <Svg width={156} height={117} viewBox="0 0 144 108" fill="none">
        <Defs>
          <RadialGradient id="ground" cx={69} cy={95} rx={60} ry={8} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={c.accent} stopOpacity={0.14} />
            <Stop offset={0.65} stopColor={c.accent} stopOpacity={0.07} />
            <Stop offset={1} stopColor={c.accent} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="mouth" x1={30} y1={47} x2={95} y2={65} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={c.surface} />
            <Stop offset={1} stopColor={c.backgroundSelected} />
          </LinearGradient>
          <LinearGradient id="body" x1={30} y1={56} x2={102} y2={89} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={c.surface} />
            <Stop offset={0.48} stopColor={c.backgroundElement} />
            <Stop offset={1} stopColor={c.backgroundSelected} />
          </LinearGradient>
          <LinearGradient id="metal" x1={81} y1={17} x2={127} y2={69} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={c.accent} />
            <Stop offset={0.56} stopColor={c.text} />
            <Stop offset={1} stopColor={c.accent} />
          </LinearGradient>
        </Defs>

        {/* Ground shadow, bowl, pedestal. */}
        <Path
          d="M69 103C102.137 103 129 99.4183 129 95C129 90.5817 102.137 87 69 87C35.8629 87 9 90.5817 9 95C9 99.4183 35.8629 103 69 103Z"
          fill="url(#ground)"
        />
        <Path
          d="M69 96.8C85.0163 96.8 98 95.5464 98 94C98 92.4536 85.0163 91.2 69 91.2C52.9837 91.2 40 92.4536 40 94C40 95.5464 52.9837 96.8 69 96.8Z"
          fill={c.accent}
          opacity={0.1}
        />
        <Path d="M54 85H84V92C79 96 59 96 54 92V85Z" fill={c.backgroundSelected} />
        <Path d="M55 86H64V92C60 92 57 91 55 90V86Z" fill={c.backgroundElement} />
        <Path
          d="M67 68C91.8528 68 112 62.6274 112 56C112 49.3726 91.8528 44 67 44C42.1472 44 22 49.3726 22 56C22 62.6274 42.1472 68 67 68Z"
          fill={c.surface}
        />

        {/* Mouth, the band of food, then the bowl body. */}
        <Path
          d="M67 65C89.9198 65 108.5 60.9706 108.5 56C108.5 51.0294 89.9198 47 67 47C44.0802 47 25.5 51.0294 25.5 56C25.5 60.9706 44.0802 65 67 65Z"
          fill="url(#mouth)"
        />
        <Path d="M28 56C39 50 86 50 106 57C94 65 42 66 28 56Z" fill={c.backgroundSelected} />
        <Path
          d="M22 56C28 65 99 69 112 56C109 77 94 92 69 92C43 92 26 79 22 56Z"
          fill="url(#body)"
        />
        <Path
          d="M98 62C97 75 85 88 70 92C93 92 109 77 112 56C109 59 104 61 98 62Z"
          fill={c.accent}
          opacity={0.08}
        />
        <Path
          d="M30 63C32 73 40 81 50 84C43 78 40 71 39 65L30 63Z"
          fill="#FFFFFF"
          opacity={0.62}
        />
        <Path d="M23 56C28 63 51 66 71 65.5" stroke={c.surface} strokeWidth={2.1} strokeLinecap="round" />
        <Path
          d="M72 65.5C90 65.4 106 62 111 57"
          stroke={c.trackStrong}
          strokeWidth={1.6}
          strokeLinecap="round"
        />

        {/* Steam marks over the rim. */}
        <Path
          d="M27 34L18 32M34 24L28 17M45 19L44 10"
          stroke={c.ring}
          strokeWidth={3}
          strokeLinecap="round"
        />

        {/* Magnifier over the right rim: the handle is one thick round-capped line on the lens
            centre's 45° axis, with its highlight on the same axis. */}
        <Path
          d="M118.8 55.8L136.5 73.5"
          stroke="url(#metal)"
          strokeWidth={10}
          strokeLinecap="round"
        />
        <Path
          d="M121.6 58.6L132.9 69.9"
          stroke="#FFFFFF"
          strokeOpacity={0.22}
          strokeWidth={1.8}
          strokeLinecap="round"
        />
        <Path
          d="M99 59C111.703 59 122 48.7025 122 36C122 23.2975 111.703 13 99 13C86.2975 13 76 23.2975 76 36C76 48.7025 86.2975 59 99 59Z"
          fill="none"
          strokeWidth={4.5}
          stroke="url(#metal)"
        />
        <Path
          d="M84 34C84 27 89 22 95 21"
          stroke="#FFFFFF"
          strokeOpacity={0.8}
          strokeWidth={3.3}
          strokeLinecap="round"
        />
        <Path
          d="M81 23C88 13 103 11 112 20"
          stroke={c.textTertiary}
          strokeOpacity={0.55}
          strokeLinecap="round"
        />
      </Svg>

      <Text
        accessibilityRole="header"
        style={[styles.title, { color: c.text }]}
      >
        {title}
      </Text>
      <Text style={[styles.body, { color: c.textSecondary }]}>
        {body}
      </Text>

      <GlassButton tone="clear"
        onPress={() => {
          haptics.light();
          onLogIt();
        }}
        accessibilityRole="button"
        accessibilityLabel="Can’t find it? Log it yourself"
        accessibilityHint="Opens a form to add a food that isn’t in the list"
        hitSlop={6}
        style={({ pressed }) => [
          styles.cta,
          {
            backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement,
            borderColor: c.separator,
          },
        ]}
      >
        <Search size={17} color={c.textSecondary} strokeWidth={2.4} />
        <Text style={[styles.ctaText, { color: c.text }]} numberOfLines={1}>
          Can’t find it? Log it yourself
        </Text>
        <ChevronRight size={17} color={c.textSecondary} strokeWidth={2.4} />
      </GlassButton>
    </View>
  );
}

const styles = StyleSheet.create({
  // Extra bottom padding lifts the group above the stage's centre so the button sits nearer the
  // middle of the free space.
  wrap: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 64,
  },
  title: {
    fontSize: 22,
    fontWeight: "500",
    letterSpacing: -0.4,
    lineHeight: 28,
    textAlign: "center",
    marginTop: 26,
  },
  body: {
    fontSize: 14.5,
    fontWeight: "500",
    lineHeight: 20,
    textAlign: "center",
    marginTop: 12,
  },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    width: "100%",
    maxWidth: 300,
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 30,
  },
  ctaText: { flex: 1, textAlign: "center", fontSize: 14.5, fontWeight: "700", letterSpacing: -0.1 },
});
