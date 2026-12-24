import React, { useEffect } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { Image } from "expo-image";
import { Check } from "lucide-react-native";
import { APP_ICON_OPTIONS, type AppIconId } from "@/lib/app-icons";
import { useAppTheme } from "@/theme/theme-context";

/** Preview circles at launcher size, three per row. */
const CIRCLE = 72;

export function AppIconCards({
  value,
  pending,
  onSelect,
}: {
  /** The icon the launcher is currently showing. */
  value: AppIconId;
  /** The icon being handed to the system right now, if any. */
  pending: AppIconId | null;
  onSelect: (id: AppIconId) => void;
}) {
  const { colors: c } = useAppTheme();
  // Prefetch previews so the fold does not stall.
  useEffect(() => {
    for (const option of APP_ICON_OPTIONS) {
      if (typeof option.preview === "number") {
        void Image.loadAsync(option.preview).catch(() => undefined);
      }
    }
  }, []);

  return (
    <View style={styles.grid}>
      {APP_ICON_OPTIONS.map((option) => {
        const selected = option.id === value;
        const changing = option.id === pending;
        return (
          <Pressable
            key={option.id}
            onPress={() => onSelect(option.id)}
            disabled={pending !== null}
            accessibilityRole="radio"
            accessibilityLabel={`${option.title} app icon`}
            accessibilityState={{ selected, disabled: pending !== null }}
            style={({ pressed }) => [
              styles.item,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <View style={styles.circleBox}>
              <View style={[styles.circle, { boxShadow: c.shadow }]}>
                <Image
                  source={option.preview}
                  style={styles.image}
                  contentFit="cover"
                  transition={0}
                  accessible={false}
                />
                {changing && (
                  <View style={[StyleSheet.absoluteFill, styles.busy]}>
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  </View>
                )}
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
                    <Check size={12} color={c.background} strokeWidth={3.2} />
                  </View>
                </>
              )}
            </View>
            <Text numberOfLines={1} style={[styles.label, { color: c.text }]}>
              {option.title}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 8, rowGap: 18 },
  item: { width: "33.333%", alignItems: "center" },
  // The badge hangs off the circle, so this box must not clip.
  circleBox: {
    width: CIRCLE,
    height: CIRCLE,
    alignItems: "center",
    justifyContent: "center",
  },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    overflow: "hidden",
  },
  image: { width: "100%", height: "100%" },
  ring: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: CIRCLE / 2,
    borderWidth: 2.5,
  },
  check: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
  },
  busy: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  label: {
    marginTop: 8,
    maxWidth: CIRCLE + 26,
    textAlign: "center",
    fontSize: 12.5,
    fontWeight: "600",
    letterSpacing: -0.1,
  },
});
