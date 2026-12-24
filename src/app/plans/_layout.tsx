import React from "react";
import { Platform } from "react-native";
import { Stack } from "expo-router";

/**
 * Plans stack: the week list, then full pages for Paste a plan and Edit day. Headers are off; each
 * page draws its own header with a back button.
 *
 * On Android the push leaves a light seam down the wash, so both pages present as transparent
 * modals over the week list.
 */
const cover =
  Platform.OS === "android"
    ? {
        presentation: "transparentModal" as const,
        contentStyle: { backgroundColor: "transparent" },
      }
    : undefined;

export default function PlansLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, animation: "ios_from_right" }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="paste" options={cover} />
      <Stack.Screen name="edit/[dayIndex]" options={cover} />
    </Stack>
  );
}
