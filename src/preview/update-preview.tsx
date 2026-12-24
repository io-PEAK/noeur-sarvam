import React, { useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  CalendarDays,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  House,
  Info,
  LogOut,
  Plus,
  RefreshCw,
  Sparkles,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { useAppTheme, type ThemePreference } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";
import { OverlayProvider } from "@/components/ui/overlay-host";
import { UpdateReadyChip } from "@/components/ui/update-ready-chip";
import { UpdateProgress } from "@/components/update-progress";
import { BrandScreen } from "@/components/brand-screen";
import { WhatsNewSheet } from "@/components/whats-new-sheet";
import { WHATS_NEW } from "@/data/whats-new";

import { TYPE } from "@/constants/typography";
type Scene = "chip" | "sheet" | "settings" | "updating";

const SCENES: { id: Scene; label: string }[] = [
  { id: "chip", label: "Update chip" },
  { id: "sheet", label: "What’s new" },
  { id: "settings", label: "Settings" },
  { id: "updating", label: "Updating" },
];

/**
 * Dev-only design preview for the update surfaces. It does not import expo-updates: the chip
 * and sheet are pure UI, reviewable before the native updater lands. Never ships in a release.
 */
export function UpdatePreviewScreen() {
  const { colors: c, preference, setPreference } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const [scene, setScene] = useState<Scene>("chip");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [chipVisible, setChipVisible] = useState(true);
  const [chipMode, setChipMode] = useState<"available" | "ready">("available");
  const [progress, setProgress] = useState(0);
  const [restarting, setRestarting] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const dockW = Math.min(screenW - 32, 520);
  const dockLeft = (screenW - dockW) / 2;
  const dockBottom = Math.max(insets.bottom, 8) + 8;

  // Stand-in for expo-updates' downloadProgress events: a download that ends on its own, so
  // the resting state can be reviewed without a real OTA.
  useEffect(() => {
    if (scene !== "updating") return;
    timer.current = setInterval(() => {
      setProgress((p) => Math.min(1, p + 0.014 + Math.random() * 0.02));
    }, 130);
    return () => {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
    };
  }, [scene]);

  useEffect(() => {
    if (progress < 1 || !timer.current) return;
    clearInterval(timer.current);
    timer.current = null;
  }, [progress]);

  const openSheet = () => {
    setScene("sheet");
    setSheetOpen(true);
  };

  const openUpdate = () => {
    haptics.select();
    setSheetOpen(false);
    setProgress(0);
    setScene("updating");
  };

  const restart = () => {
    haptics.medium();
    setChipVisible(false);
    setScene("chip");
    setRestarting(true);
  };

  // Match the real flow: keep the downloaded update and leave the "Update ready" chip in the dock.
  const later = () => {
    haptics.light();
    setProgress(0);
    setChipVisible(true);
    setScene("chip");
  };

  return (
    <OverlayProvider>
      <View style={[styles.root, { backgroundColor: c.background }]}>
        <LinearGradient
          colors={[c.wash, c.background, c.background]}
          locations={[0, 0.42, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        <SafeAreaView style={styles.flex} edges={["top", "left", "right"]}>
          <View style={styles.chrome}>
            <View style={styles.topRow}>
              <View>
                <Text style={[styles.eyebrow, { color: c.textTertiary }]}>DESIGN PREVIEW</Text>
                <Text style={[styles.screenTitle, { color: c.text }]}>Updates</Text>
              </View>
            </View>

            <View style={styles.sceneTabs}>
              {SCENES.map((s) => {
                const active = scene === s.id;
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => {
                      if (s.id === "sheet") {
                        openSheet();
                      } else if (s.id === "updating") {
                        openUpdate();
                      } else {
                        setScene(s.id);
                        if (s.id === "chip") setChipVisible(true);
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Preview ${s.label}`}
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.sceneTab,
                      {
                        backgroundColor: active ? c.accent : c.surface,
                        borderColor: active ? c.accent : c.separator,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.sceneTabText,
                        { color: active ? c.onAccent : c.textSecondary },
                      ]}
                    >
                      {s.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.themeRow}>
              <Text style={[styles.themeLabel, { color: c.textTertiary }]}>THEME</Text>
              <ThemeSwitch preference={preference} onChange={setPreference} />
            </View>

            {scene === "chip" ? (
              <View style={styles.themeRow}>
                <Text style={[styles.themeLabel, { color: c.textTertiary }]}>CHIP</Text>
                <View style={styles.chipRow}>
                  {(["available", "ready"] as const).map((mode) => {
                    const on = chipMode === mode;
                    return (
                      <Pressable
                        key={mode}
                        onPress={() => {
                          haptics.select();
                          setChipMode(mode);
                          setChipVisible(true);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Show ${mode} chip`}
                        style={[
                          styles.chipOption,
                          {
                            backgroundColor: on ? c.text : c.surface,
                            borderColor: on ? c.text : c.separator,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipOptionText,
                            { color: on ? c.background : c.textSecondary },
                          ]}
                        >
                          {mode === "available" ? "Available" : "Ready"}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>

          {scene === "chip" || scene === "sheet" ? (
            <HomeScene />
          ) : (
            <SettingsScene onOpenWhatsNew={openSheet} onCheckForUpdates={openUpdate} />
          )}
        </SafeAreaView>

        {scene === "chip" && chipVisible ? (
          <>
            <UpdateReadyChip
              mode={chipMode}
              onPress={chipMode === "ready" ? restart : openSheet}
              onDismiss={() => setChipVisible(false)}
              style={{
                position: "absolute",
                left: dockLeft,
                width: dockW,
                bottom: dockBottom + 54 + 10,
              }}
            />
            <FakeDock left={dockLeft} width={dockW} bottom={dockBottom} />
          </>
        ) : null}

        <WhatsNewSheet
          visible={sheetOpen}
          onClose={() => setSheetOpen(false)}
          primaryLabel="Update now"
          onPrimary={openUpdate}
          onOpenChangelog={() => {}}
        />

        {scene === "updating" ? (
          <View style={StyleSheet.absoluteFill}>
            <UpdateProgress
              progress={progress}
              version="1.2.0"
              ready={progress >= 1}
              onRestart={restart}
              onLater={progress >= 1 ? later : undefined}
            />
            <Pressable
              onPress={() => setScene("chip")}
              accessibilityRole="button"
              accessibilityLabel="Close update preview"
              hitSlop={10}
              style={({ pressed }) => [
                styles.previewClose,
                {
                  top: insets.top + 10,
                  backgroundColor: c.surface,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <X size={18} color={c.text} strokeWidth={2.4} />
            </Pressable>
          </View>
        ) : null}

        {restarting ? (
          <View style={StyleSheet.absoluteFill}>
            <BrandScreen onDone={() => setRestarting(false)} />
          </View>
        ) : null}
      </View>
    </OverlayProvider>
  );
}

function ThemeSwitch({
  preference,
  onChange,
}: {
  preference: ThemePreference;
  onChange: (p: ThemePreference) => void;
}) {
  const { colors: c } = useAppTheme();
  return (
    <View
      style={[
        styles.themeSwitch,
        { backgroundColor: c.backgroundElement, borderColor: c.separator },
      ]}
    >
      {(["system", "light", "dark"] as const).map((p) => {
        const active = preference === p;
        return (
          <Pressable
            key={p}
            onPress={() => onChange(p)}
            accessibilityRole="button"
            accessibilityLabel={`${p} theme`}
            style={[
              styles.themeBtn,
              active && { backgroundColor: c.surface, boxShadow: c.shadow },
            ]}
          >
            <Text style={[styles.themeText, { color: active ? c.text : c.textTertiary }]}>
              {p === "system" ? "System" : p === "light" ? "Light" : "Dark"}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function HomeScene() {
  const { colors: c } = useAppTheme();
  return (
    <ScrollView
      style={styles.scene}
      contentContainerStyle={styles.homeScroll}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.homeHead}>
        <View>
          <Text style={[styles.homeDate, { color: c.textTertiary }]}>
            MONDAY, 2 NOVEMBER
          </Text>
          <Text style={[styles.homeTitle, { color: c.text }]}>Good evening</Text>
        </View>
        <View style={[styles.avatar, { backgroundColor: c.lime }]}>
          <Text style={[styles.avatarText, { color: c.onLime }]}>P</Text>
        </View>
      </View>

      <View style={[styles.hero, { backgroundColor: c.inkCard }]}>
        <Text style={[styles.heroEyebrow, { color: c.onInkMuted }]}>DAILY TARGET</Text>
        <Text style={[styles.heroValue, { color: c.onInk }]}>
          1,840 <Text style={styles.heroUnit}>kcal</Text>
        </Text>
        <View style={[styles.heroTrack, { backgroundColor: "rgba(255,255,255,0.14)" }]}>
          <View style={[styles.heroFill, { backgroundColor: c.lime }]} />
        </View>
        <View style={styles.heroFoot}>
          <Text style={[styles.heroFootText, { color: c.onInkMuted }]}>620 kcal left</Text>
          <Text style={[styles.heroFootText, { color: c.onInkMuted }]}>104 g protein</Text>
        </View>
      </View>

      <View style={styles.cardRow}>
        <View style={[styles.mealCard, { backgroundColor: c.surface, borderColor: c.separator }]}>
          <Text style={[styles.mealEyebrow, { color: c.textTertiary }]}>LUNCH</Text>
          <Text style={[styles.mealTitle, { color: c.text }]}>Dal & rice</Text>
          <Text style={[styles.mealBody, { color: c.textSecondary }]}>520 kcal · 18 g protein</Text>
        </View>
        <View style={[styles.mealCard, { backgroundColor: c.surface, borderColor: c.separator }]}>
          <Text style={[styles.mealEyebrow, { color: c.textTertiary }]}>SNACK</Text>
          <Text style={[styles.mealTitle, { color: c.text }]}>Not logged</Text>
          <Text style={[styles.mealBody, { color: c.textSecondary }]}>Add something small</Text>
        </View>
      </View>

      <View style={[styles.wideCard, { backgroundColor: c.surface, borderColor: c.separator }]}>
        <Text style={[styles.mealEyebrow, { color: c.textTertiary }]}>DINNER</Text>
        <Text style={[styles.mealTitle, { color: c.text }]}>Still open</Text>
        <Text style={[styles.mealBody, { color: c.textSecondary }]}>Log it while it is fresh.</Text>
      </View>
    </ScrollView>
  );
}

function SettingsScene({
  onOpenWhatsNew,
  onCheckForUpdates,
}: {
  onOpenWhatsNew: () => void;
  onCheckForUpdates: () => void;
}) {
  const { colors: c } = useAppTheme();
  return (
    <ScrollView
      style={styles.scene}
      contentContainerStyle={styles.settingsScroll}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.settingsTop}>
        <View style={[styles.topIcon, { backgroundColor: c.backgroundElement }]}>
          <ChevronLeft size={18} color={c.text} strokeWidth={2.4} />
        </View>
        <Text style={[styles.settingsTitle, { color: c.text }]}>Settings</Text>
        <View style={[styles.topIcon, { backgroundColor: c.backgroundElement }]}>
          <LogOut size={16} color={c.red} strokeWidth={2.4} />
        </View>
      </View>

      <View style={styles.profileHead}>
        <View style={[styles.avatarLarge, { backgroundColor: c.lime }]}>
          <Text style={[styles.avatarLargeText, { color: c.onLime }]}>P</Text>
        </View>
        <View>
          <Text style={[styles.profileName, { color: c.text }]}>Peak</Text>
          <Text style={[styles.profileEmail, { color: c.textSecondary }]}>
            peak@example.com
          </Text>
        </View>
      </View>

      <Text style={[styles.groupLabel, { color: c.textTertiary }]}>ABOUT</Text>
      <AboutCard
        onOpenWhatsNew={onOpenWhatsNew}
        onCheckForUpdates={onCheckForUpdates}
      />
      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

function AboutCard({
  onOpenWhatsNew,
  onCheckForUpdates,
}: {
  onOpenWhatsNew: () => void;
  onCheckForUpdates: () => void;
}) {
  const { colors: c } = useAppTheme();
  return (
    <View
      style={[
        styles.groupCard,
        { backgroundColor: c.surface, borderColor: c.separator, boxShadow: c.shadow },
      ]}
    >
      <AboutRow
        first
        icon={<Info size={19} color={c.text} strokeWidth={2} />}
        label="Version"
        value="1.2.0"
      />
      <AboutRow
        icon={<Sparkles size={19} color={c.text} strokeWidth={2} />}
        label="What’s new"
        value={WHATS_NEW.date || "Notes"}
        chevron
        onPress={onOpenWhatsNew}
      />
      <AboutRow
        icon={<RefreshCw size={19} color={c.text} strokeWidth={2} />}
        label="Check for updates"
        value="Update available"
        chevron
        onPress={onCheckForUpdates}
      />
    </View>
  );
}

function AboutRow({
  icon,
  label,
  value,
  chevron,
  first,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string;
  chevron?: boolean;
  first?: boolean;
  onPress?: () => void;
}) {
  const { colors: c } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [
        styles.aboutRow,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator },
        pressed && onPress ? { opacity: 0.6 } : null,
      ]}
    >
      {icon}
      <Text style={[styles.aboutLabel, { color: c.text }]}>{label}</Text>
      {value ? <Text style={[styles.aboutValue, { color: c.textTertiary }]}>{value}</Text> : null}
      {chevron ? <ChevronRight size={16} color={c.textTertiary} strokeWidth={2.2} /> : null}
    </Pressable>
  );
}

function FakeDock({ left, width, bottom }: { left: number; width: number; bottom: number }) {
  const { colors: c } = useAppTheme();
  return (
    <View
      style={[
        styles.dock,
        {
          left,
          width,
          bottom,
          backgroundColor: c.tabBar,
          borderColor: c.tabBarBorder,
          boxShadow: c.shadow,
        },
      ]}
    >
      <View style={styles.dockTabs}>
        <DockTab icon={House} label="Home" active />
        <DockTab icon={ChartNoAxesColumn} label="Analyze" />
        <DockTab icon={UtensilsCrossed} label="Food" />
        <DockTab icon={CalendarDays} label="Plans" />
      </View>
      <View style={[styles.dockPlus, { backgroundColor: c.accent, boxShadow: c.shadow }]}>
        <Plus size={22} color={c.onAccent} strokeWidth={2.4} />
      </View>
    </View>
  );
}

function DockTab({
  icon: Icon,
  label,
  active,
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
}) {
  const { colors: c } = useAppTheme();
  return (
    <View style={[styles.dockCell, active && { backgroundColor: c.accent }]}>
      <Icon
        size={19}
        color={active ? c.onAccent : c.textSecondary}
        strokeWidth={active ? 2.4 : 1.9}
      />
      {active ? (
        <Text style={[styles.dockLabel, { color: c.onAccent }]}>{label}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scene: { flex: 1 },
  chrome: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: "600",
    letterSpacing: 1.4,
  },
  screenTitle: {
    fontSize: 27,
    fontWeight: "700",
    letterSpacing: -0.6,
    marginTop: 2,
  },
  themeSwitch: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  themeBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  themeText: { fontSize: 11.5, fontWeight: "600" },
  themeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
  },
  themeLabel: {
    fontSize: 10.5,
    fontWeight: "600",
    letterSpacing: 1.4,
    marginLeft: 4,
  },
  sceneTabs: { flexDirection: "row", gap: 7 },
  chipRow: { flexDirection: "row", gap: 6 },
  chipOption: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipOptionText: { fontSize: 11.5, fontWeight: "600" },
  sceneTab: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  sceneTabText: { ...TYPE.meta },

  homeScroll: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 190 },
  homeHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  homeDate: { fontSize: 10.5, fontWeight: "600", letterSpacing: 1.2 },
  homeTitle: {
    fontSize: 26,
    fontWeight: "700",
    letterSpacing: -0.6,
    marginTop: 3,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 17, fontWeight: "700" },
  hero: { borderRadius: 27, padding: 20, marginBottom: 14 },
  heroEyebrow: {
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 1.4,
  },
  heroValue: {
    fontSize: 34,
    fontWeight: "700",
    letterSpacing: -1,
    marginTop: 8,
  },
  heroUnit: { fontSize: 15, fontWeight: "500", letterSpacing: -0.2 },
  heroTrack: {
    height: 7,
    borderRadius: 4,
    overflow: "hidden",
    marginTop: 16,
  },
  heroFill: { width: "62%", height: "100%", borderRadius: 4 },
  heroFoot: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
  },
  heroFootText: { fontSize: 11.5, fontWeight: "500" },
  cardRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
  mealCard: {
    flex: 1,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    minHeight: 118,
  },
  wideCard: {
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    minHeight: 96,
  },
  mealEyebrow: {
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.2,
    marginBottom: 9,
  },
  mealTitle: { fontSize: 15, fontWeight: "600", letterSpacing: -0.2 },
  mealBody: { fontSize: 12, fontWeight: "400", lineHeight: 17, marginTop: 4 },

  settingsScroll: { paddingHorizontal: 20, paddingTop: 2, paddingBottom: 40 },
  settingsTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  topIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  settingsTitle: { fontSize: 17, fontWeight: "700", letterSpacing: -0.3 },
  profileHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    marginBottom: 7,
  },
  avatarLarge: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarLargeText: { fontSize: 24, fontWeight: "700" },
  profileName: { fontSize: 19, fontWeight: "700", letterSpacing: -0.4 },
  profileEmail: { fontSize: 13, fontWeight: "500", marginTop: 3 },
  groupLabel: {
    fontSize: 13,
    fontWeight: "500",
    letterSpacing: 0.3,
    marginTop: 24,
    marginBottom: 10,
    marginLeft: 4,
  },
  groupCard: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  aboutRow: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  aboutLabel: { flex: 1, fontSize: 15, fontWeight: "600" },
  aboutValue: { fontSize: 13, fontWeight: "500", paddingRight: 2 },
  previewClose: {
    position: "absolute",
    right: 16,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },

  dock: {
    position: "absolute",
    height: 54,
    borderRadius: 27,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 6,
    paddingRight: 60,
  },
  dockTabs: { flex: 1, flexDirection: "row", height: 42 },
  dockCell: {
    flex: 1,
    height: 42,
    marginHorizontal: 2,
    borderRadius: 21,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    overflow: "hidden",
  },
  dockLabel: { fontSize: 12.5, fontWeight: "700", letterSpacing: -0.1 },
  dockPlus: {
    position: "absolute",
    right: 0,
    top: 2,
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
  },
});
