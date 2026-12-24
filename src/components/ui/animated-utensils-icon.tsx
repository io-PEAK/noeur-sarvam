import React from "react";
import Svg, { G, Path } from "react-native-svg";

/** Fork + knife icon, static. The tab's own opacity fades it in when active. */
export function AnimatedUtensilsIcon({ size = 13, color = "#fff", active = false }: { size?: number; color?: string; active?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <G>
        <Path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
        <Path d="M7 2v20" />
      </G>
      <G>
        <Path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
      </G>
    </Svg>
  );
}