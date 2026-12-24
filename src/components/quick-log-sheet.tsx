import { QuickLogSheet as StandardQuickLogSheet } from "./quick-log-sheet.standard";
import React from "react";
import { LinearGradient } from "expo-linear-gradient";
import { GlassFace } from "@/components/ui/liquid-glass";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { useRouter } from "expo-router";
import Animated, { FadeInUp } from "react-native-reanimated";
import { UtensilsCrossed, GlassWater, Camera, CookingPot, type LucideIcon } from "lucide-react-native";
import { WeightIcon } from "@/components/ui/stat-icons";
import { Sheet } from "@/components/ui/sheet";
import { useAppTheme } from "@/theme/theme-context";
import { useNutrition } from "@/data/nutrition-context";
import { haptics } from "@/lib/haptics";

interface QuickAction {
  id: "meal" | "whole" | "water" | "weigh" | "scan";
  title: string;
  sub: string;
  Icon: LucideIcon | typeof WeightIcon;
  chipBg: string;
  iconColor: string;
}

interface QuickLogSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Opens the weigh-in sheet (owned by the tab bar). */
  onWeigh: () => void;
  /** Opens the water sheet (owned by the tab bar). */
  onWater: () => void;
  /** Opens the assistant chat to log a whole plate. */
  onWholeMeal: () => void;
}

function GlassQuickLogSheet({ visible, onClose, onWeigh, onWater, onWholeMeal }: QuickLogSheetProps) {
  const { colors: c, isLight } = useAppTheme();
  const { waterTodayMl, weights } = useNutrition();
  const router = useRouter();

  const tint = (light: string, dark: string) => (isLight ? light : dark);
  const actions: QuickAction[] = [
    {
      id: "meal",
      title: "Log a meal",
      sub: "Browse dishes",
      Icon: UtensilsCrossed,
      chipBg: tint("#BDA9FF73", "#A386FF40"),
      iconColor: tint("#6043B0", "#CCB9FF"),
    },
    {
      id: "whole",
      title: "Log whole meal",
      sub: "Type or snap the plate",
      Icon: CookingPot,
      chipBg: tint("#9AE0C678", "#38D8AB35"),
      iconColor: tint("#116B54", "#79E7C4"),
    },
    {
      id: "water",
      title: "Log water",
      sub: `${(waterTodayMl / 1000).toFixed(1)} L today`,
      Icon: GlassWater,
      chipBg: tint("#92CDFF75", "#299AFF40"),
      iconColor: tint("#1266B2", "#86CFFF"),
    },
    {
      id: "weigh",
      title: "Weigh in",
      sub: weights[0] ? `Last: ${weights[0].kg} kg` : "Start your trend",
      Icon: WeightIcon,
      chipBg: tint("rgba(242, 160, 174, 0.35)", "rgba(242, 160, 174, 0.22)"),
      iconColor: tint("#B04A62", "#F2A0AE"),
    },
    {
      id: "scan",
      title: "Scan barcode",
      sub: "Find the food",
      Icon: Camera,
      chipBg: tint("rgba(242, 207, 122, 0.40)", "rgba(242, 207, 122, 0.25)"),
      iconColor: tint("#7A5C14", "#E8CD85"),
    },
  ];

  const handleAction = (action: QuickAction) => {
    haptics.success();
    onClose();
    // Let the sheet begin dismissing before the next surface appears.
    if (action.id === "water") {
      setTimeout(onWater, 260);
      return;
    }
    if (action.id === "weigh") {
      setTimeout(onWeigh, 260);
      return;
    }
    if (action.id === "whole") {
      setTimeout(onWholeMeal, 260);
      return;
    }
    requestAnimationFrame(() => {
      if (action.id === "scan") {
        router.push({ pathname: "/food", params: { scan: String(Date.now()) } });
      } else {
        router.push({ pathname: "/food", params: { search: String(Date.now()) } });
      }
    });
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Quick log" subtitle="What are you tracking right now?">
      <View style={styles.grid}>
        {actions.map((a, i) => (
          <Animated.View key={a.id} entering={FadeInUp.delay(80 + i * 55).duration(380)} style={styles.cell}>
            <Pressable
              onPress={() => handleAction(a)}
              accessibilityRole="button"
              accessibilityLabel={a.title}
              accessibilityHint={a.sub}
              style={({ pressed }) => [
                styles.tile,
                {
                  backgroundColor: isLight ? "#DCE1EAAD" : c.surfaceElevated,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: c.hairline,
                  boxShadow: c.cardShadow,
                  opacity: pressed ? 0.9 : 1,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              <GlassFace radius={22} floating />
              <View style={[styles.tileIcon, { backgroundColor: a.chipBg }]}>
                <LinearGradient
                  pointerEvents="none"
                  colors={isLight ? ["#FFFFFF80", "#FFFFFF00", "#FFFFFF32"] : ["#FFFFFF30", "#FFFFFF00", "#FFFFFF0D"]}
                  style={[StyleSheet.absoluteFill, styles.iconSheen]}
                />
                <a.Icon size={20} color={a.iconColor} strokeWidth={2.1} />
              </View>
              <Text style={[styles.tileTitle, { color: c.text }]}>{a.title}</Text>
              <Text style={[styles.tileSub, { color: c.textSecondary }]}>{a.sub}</Text>
            </Pressable>
          </Animated.View>
        ))}
      </View>

    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cell: { width: "48%", flexGrow: 1 },
  tile: { borderRadius: 22, padding: 16, gap: 4 },
  tileIcon: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  iconSheen: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: "#FFFFFF38", borderTopColor: "#FFFFFF88" },
  tileTitle: { fontSize: 15, fontWeight: "600" },
  tileSub: { fontSize: 12, fontWeight: "400" },
});

export function QuickLogSheet(props: React.ComponentProps<typeof GlassQuickLogSheet>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassQuickLogSheet {...props} /> : <StandardQuickLogSheet {...props} />;
}
