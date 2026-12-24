import React from "react";
import { Pressable, StyleSheet, type PressableProps } from "react-native";
import { GlassFace } from "@/components/ui/liquid-glass";
import { useAppTheme } from "@/theme/theme-context";

type Props = PressableProps & { tone?: "primary" | "clear" | "danger" };

/** Keep the original hit area, feedback and disabled state under the shared finish. */
export function GlassButton({ tone = "primary", style, children, ...props }: Props) {
  const { colors: c } = useAppTheme();
  if (!c.glass) return <Pressable {...props} style={style}>{children}</Pressable>;
  const blue = tone === "primary";
  return (
    <Pressable
      {...props}
      style={(state) => [
        typeof style === "function" ? style(state) : style,
        styles.shape,
        blue && { backgroundColor: c.accentBlue, borderColor: "transparent" },
        !props.disabled && !state.pressed && tone !== "clear" && (c.mode === "dark" ? { boxShadow: c.pillShadow } : styles.lift),
      ]}
    >
      {(state) => (
        <>
          <GlassFace kind={blue ? "action" : tone === "danger" ? "ink" : "pill"} radius={999} />
          {typeof children === "function" ? children(state) : children}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shape: { borderRadius: 999 },
  lift: { boxShadow: "0 2px 5px rgba(19,29,60,0.14)" },
});
