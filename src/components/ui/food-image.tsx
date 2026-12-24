import { FrostedIconTile } from "./frosted-icon-tile";
import React, { createElement, useMemo, useState } from "react";
import { View, type ImageSourcePropType, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { foodIcon } from "@/data/food-icons";
import { entryIconName } from "@/lib/recent-meals";
import { useAppTheme } from "@/theme/theme-context";

interface FoodImageProps {
  source?: ImageSourcePropType | null;
  size: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
  /** Dish name or a raw log title; the portion is stripped before matching. */
  name?: string;
}

/** Plate and cutlery, shown when neither a photo nor a named icon is available. */
const GENERAL_ICON = "other food icon";

/**
 * Dish or product photo; a missing or failed photo falls back to the named icon, then the general one.
 */
export function FoodImage({ source, size, radius = size * 0.28, style, name }: FoodImageProps) {
  const { colors: c } = useAppTheme();
  // Log titles carry their portion ("Poha, 1 medium bowl (≈55 g)"); match the dish alone so a
  // portion word ("bowl") cannot win the lookup and show a different food.
  const iconName = useMemo(() => entryIconName(name ?? ""), [name]);
  const icon = useMemo(
    () => foodIcon(iconName) ?? foodIcon(GENERAL_ICON),
    [iconName],
  );
  // RN accepts a multi-resolution source array; callers pass a single image.
  const one = Array.isArray(source) ? source[0] : source;
  const uri =
    one && typeof one === "object" && "uri" in one ? (one.uri ?? null) : null;
  // Keyed by source: a new product's photo gets a fresh attempt.
  const sourceKey = uri ?? (typeof one === "number" ? `asset:${one}` : null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const failed = sourceKey !== null && failedKey === sourceKey;
  const box = { width: size, height: size, borderRadius: radius, overflow: "hidden" as const };
  if (!one || failed) {
    const art = Math.round(size * 0.84);
    const illustration = icon ? createElement(icon, { width: art, height: art }) : null;
    if (c.glass) {
      return (
        <FrostedIconTile size={size} radius={radius} style={style}>
          {illustration}
        </FrostedIconTile>
      );
    }
    return (
      <View
        style={[
          box,
          { backgroundColor: c.backgroundSelected, alignItems: "center", justifyContent: "center" },
          style,
        ]}
      >
        {illustration}
      </View>
    );
  }
  return (
    <View style={[box, { backgroundColor: c.backgroundElement }, style]}>
      <Image
        source={one}
        style={{ width: size, height: size }}
        contentFit="cover"
        transition={160}
        onError={() => setFailedKey(sourceKey)}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}
