import React, { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { Text } from "@/components/ui/app-text";
import { router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { ArrowRight } from "lucide-react-native";
import {
  ArtNumerals,
  FallingFood,
  type ArtScene,
  type ArtSlot,
} from "@/components/not-found-art";

/** Matches the web /404 canvas; the error page stays light in every app theme. */
const PAPER = "#DFE7F5";
const INK = "#14171C";
const SLATE = "#606B7D";
const BLUE = "#2474E0";

/** Shown for unknown deep links and stale share URLs. */
export function NotFoundView() {
  const [scene, setScene] = useState<ArtScene | null>(null);
  const [slot, setSlot] = useState<ArtSlot | null>(null);
  const [run, setRun] = useState(0);
  const [complete, setComplete] = useState(false);

  // Each visit rolls a new fall, as the web page does.
  useFocusEffect(
    useCallback(() => {
      setRun((n) => n + 1);
      setComplete(false);
    }, []),
  );

  const onAllHome = useCallback((all: boolean) => setComplete(all), []);

  // A completed zero falls again after a pause.
  useEffect(() => {
    if (!complete) return;
    const id = setTimeout(() => {
      setRun((n) => n + 1);
      setComplete(false);
    }, 10000);
    return () => clearTimeout(id);
  }, [complete]);

  const onScene = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setScene((prev) =>
      prev && prev.width === width && prev.height === height ? prev : { width, height },
    );
  };

  const onSlot = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    if (width <= 0) return;
    setSlot((prev) =>
      prev && prev.x === x && prev.y === y && prev.width === width
        ? prev
        : { x, y, width, height },
    );
  };

  return (
    <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
      <StatusBar style="dark" />
      <View style={styles.inner} onLayout={onScene}>
        <View style={styles.art} onLayout={onSlot}>
          <ArtNumerals complete={complete} />
        </View>
        {slot && scene ? (
          <FallingFood slot={slot} scene={scene} run={run} onAllHome={onAllHome} />
        ) : null}
        <Text accessibilityRole="header" style={styles.title}>
          Page not found
        </Text>
        <Text style={styles.body}>
          Noeur couldn&apos;t find that page. Let&apos;s get you back to
          today&apos;s food log.
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to home"
          onPress={() => router.replace("/")}
          style={({ pressed }) => [styles.cta, { opacity: pressed ? 0.86 : 1 }]}
        >
          <Text style={styles.ctaText}>Back to home</Text>
          <ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: PAPER },
  inner: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  art: { width: "100%", maxWidth: 440 },
  title: {
    marginTop: 28,
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: -0.9,
    textAlign: "center",
    color: INK,
    zIndex: 1,
  },
  body: {
    marginTop: 10,
    maxWidth: 330,
    fontSize: 16,
    lineHeight: 24,
    textAlign: "center",
    color: SLATE,
    zIndex: 1,
  },
  cta: {
    marginTop: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 999,
    backgroundColor: BLUE,
    zIndex: 1,
  },
  ctaText: {
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: -0.15,
    color: "#FFFFFF",
  },
});
