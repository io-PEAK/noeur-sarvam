import React from "react";
import Svg, { Path } from "react-native-svg";
import { Footprints, Moon } from "lucide-react-native";
import type { StyleProp, ViewStyle } from "react-native";

/**
 * Glyphs for the four Home tiles, sized and weighted to sit next to the heading titles and
 * match Analyze.
 */

interface IconProps {
  size?: number;
  color: string;
  style?: StyleProp<ViewStyle>;
}

export function CaloriesIcon({ size = 18, color, style }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>
      <Path
        fill={color}
        fillRule="evenodd"
        d="M12 2.3c.95 2.25 2.45 3.65 3.85 5.25 1.7 1.95 2.9 3.6 2.9 5.95A6.75 6.75 0 0 1 12 20.25a6.75 6.75 0 0 1-6.75-6.75c0-1.9.7-3.3 1.7-4.6.6 1 1.4 1.7 2.3 2 .4-2.35 1.4-5.25 2.75-8.6Zm0 8.15c1.3 1.5 2.15 2.65 2.15 3.65a2.15 2.15 0 0 1-4.3 0c0-1 .85-2.15 2.15-3.65Z"
      />
    </Svg>
  );
}

export function WaterIcon({ size = 18, color, style }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>
      <Path
        fill={color}
        fillRule="evenodd"
        d="M12 2.2c-.4 0-.75.2-.95.53C9.3 5.5 5.4 10.7 5.4 14.9A6.6 6.6 0 0 0 12 21.5a6.6 6.6 0 0 0 6.6-6.6c0-4.2-3.9-9.4-5.65-12.17-.2-.33-.55-.53-.95-.53ZM9.55 9.6a1.65 1.65 0 1 1 0 3.3 1.65 1.65 0 0 1 0-3.3Z"
      />
    </Svg>
  );
}

export function SleepIcon({ size = 16.5, color, style }: IconProps) {
  return <Moon size={size} color={color} fill={color} style={style} />;
}

export function WalkIcon({ size = 17, color, style }: IconProps) {
  return <Footprints size={size} color={color} style={style} />;
}

export function WeightIcon({ size = 18, color, style }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>
      <Path
        fill={color}
        fillRule="evenodd"
        d="M12 2.2a3.6 3.6 0 0 1 3.6 3.6c0 .6-.2 1.2-.5 1.7l1 .3c.7.2 1.2.8 1.2 1.5l2.6 8.3c.4 1.3-.6 2.4-1.9 2.4H6c-1.3 0-2.3-1.1-1.9-2.4l2.6-8.3c0-.7.5-1.3 1.2-1.5l1-.3c-.3-.5-.5-1.1-.5-1.7A3.6 3.6 0 0 1 12 2.2Zm0 1.6a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"
      />
    </Svg>
  );
}
