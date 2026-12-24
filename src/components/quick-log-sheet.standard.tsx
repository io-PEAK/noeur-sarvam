import React from "react";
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

export function QuickLogSheet({ visible, onClose, onWeigh, onWater, onWholeMeal }: QuickLogSheetProps) {
  const { colors: c, isLight } = useAppTheme();
  const { waterTodayMl, weights } = useNutrition();
  const router = useRouter();

  const actions: QuickAction[] = [
    {
      id: "meal",
      title: "Log a meal",
      sub: "Browse dishes",
      Icon: UtensilsCrossed,
      chipBg: c.greenSoft,
      iconColor: c.green,
    },
    {
      id: "whole",
      title: "Log whole meal",
      sub: "Type or snap the plate",
      Icon: CookingPot,
      chipBg: c.blueSoft,
      iconColor: c.blue,
    },
    {
      id: "water",
      title: "Log water",
      sub: `${(waterTodayMl / 1000).toFixed(1)} L today`,
      Icon: GlassWater,
      // Stay blue in dark mode, where `blue` is grey-violet.
      chipBg: c.waterSoft,
      iconColor: c.water,
    },
    {
      id: "weigh",
      title: "Weigh in",
      sub: weights[0] ? `Last: ${weights[0].kg} kg` : "Start your trend",
      Icon: WeightIcon,
      chipBg: c.redSoft,
      iconColor: c.red,
    },
    { id: "scan", title: "Scan barcode", sub: "Find the food", Icon: Camera, chipBg: c.amberSoft, iconColor: c.amber },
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
                  // Dark sheets show shadows as smudges; lift the tile with fill and hairline.
                  backgroundColor: isLight ? c.surface : c.backgroundSelected,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: c.separator,
                  boxShadow: isLight ? c.shadow : undefined,
                  opacity: pressed ? 0.75 : 1,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              <View style={[styles.tileIcon, { backgroundColor: a.chipBg }]}>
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
  tileTitle: { fontSize: 15, fontWeight: "700" },
  tileSub: { fontSize: 12, fontWeight: "500" },
});
