import type { SharedValue } from "react-native-reanimated";
import { Orb, type AgentState } from "@/components/ui/orb";
import { useAppTheme } from "@/theme/theme-context";

export type GeneratingOrbState = "idle" | "listening" | "thinking" | "speaking";
export type OrbColors = readonly [string, string];

export interface GeneratingOrbProps {
  size?: number;
  state?: GeneratingOrbState;
  colors?: OrbColors;
  inverted?: boolean;
  text?: string;
  showText?: boolean;
  textColor?: string;
  /** Live mic level 0..1 while listening. */
  inputVolume?: SharedValue<number>;
}

const DEFAULT_COLORS: OrbColors = ["#CADCFC", "#A0B9D1"];
/** Warm cream palette for Voice Agents orbs (editor orb and Talk live). */
export const VOICE_AGENT_ORB_COLORS: OrbColors = ["#F6E7D8", "#E0CFC2"];

const AGENT_STATE: Record<GeneratingOrbState, AgentState> = {
  idle: null,
  listening: "listening",
  thinking: "thinking",
  speaking: "talking",
};

export function GeneratingOrb({
  size = 216,
  state = "thinking",
  colors = DEFAULT_COLORS,
  inverted,
  inputVolume,
}: GeneratingOrbProps) {
  const { colors: theme } = useAppTheme();
  return (
    <Orb
      size={size}
      colors={[colors[0], colors[1]]}
      agentState={AGENT_STATE[state]}
      inverted={inverted ?? theme.mode === "dark"}
      inputVolume={inputVolume}
    />
  );
}