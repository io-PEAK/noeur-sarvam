import React from "react";
import Svg, { Path } from "react-native-svg";

/** Calendar + heart icon, static. The tab's own opacity fades it in when active. */
export function AnimatedCalendarHeartIcon({ size = 13, color = "#fff", active = false }: { size?: number; color?: string; active?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M8 2v3" />
      <Path d="M16 2v3" />
      <Path d="M12.127 21H5a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v5.125" />
      <Path d="M3 9h18" />
      <Path d="M14.62 17.8A2.25 2.25 0 1118 14.836a2.25 2.25 0 113.38 2.966l-2.626 2.856a.998.998 0 01-1.507 0z" />
    </Svg>
  );
}