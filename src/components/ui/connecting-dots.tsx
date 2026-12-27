import React, { useEffect, useState } from "react";
import type { StyleProp, TextStyle } from "react-native";
import { Text } from "@/components/ui/app-text";
import { useReduceMotion } from "@/components/ui/ai-status";

/** "Connecting" with dots that tick one at a time: ., .., ..., ... */
export function ConnectingDots({ label, style }: { label: string; style?: StyleProp<TextStyle> }) {
  const reduce = useReduceMotion();
  const [dots, setDots] = useState(1);

  useEffect(() => {
    if (reduce) return;
    const id = setInterval(() => setDots((n) => (n % 3) + 1), 380);
    return () => clearInterval(id);
  }, [reduce]);

  return (
    <Text style={style} accessibilityLabel={`${label}…`}>
      {`${label}${".".repeat(reduce ? 3 : dots)}`}
    </Text>
  );
}
