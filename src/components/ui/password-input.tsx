import React, { forwardRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  type TextInputProps,
} from "react-native";
import { TextInput, type TextInputRef } from "@/components/ui/app-text";
import { Eye, EyeOff } from "lucide-react-native";
import { useAppTheme } from "@/theme/theme-context";

type Props = TextInputProps & {
  /** The same field look the caller uses elsewhere; the eye reserves its own room. */
  style?: TextInputProps["style"];
};

/**
 * Masked field with an eye toggle. The mask is the default, and the toggle is per field, so
 * revealing one password never uncovers a confirmation field. Every password input in Settings
 * shares it.
 */
export const PasswordInput = forwardRef<TextInputRef, Props>(function PasswordInput(
  { style, ...props },
  ref,
) {
  const { colors: c } = useAppTheme();
  const [revealed, setRevealed] = useState(false);

  return (
    <View style={styles.wrap}>
      <TextInput
        ref={ref}
        {...props}
        secureTextEntry={!revealed}
        style={[
          { flex: 0, width: "100%", backgroundColor: c.background, color: c.text },
          style,
          styles.eyeRoom,
        ]}
      />
      <Pressable
        onPress={() => setRevealed((r) => !r)}
        accessibilityRole="button"
        accessibilityLabel={revealed ? "Hide password" : "Show password"}
        hitSlop={8}
        style={({ pressed }) => [styles.eye, { opacity: pressed ? 0.55 : 1 }]}
      >
        {revealed ? (
          <EyeOff size={19} color={c.textSecondary} strokeWidth={2.2} />
        ) : (
          <Eye size={19} color={c.textSecondary} strokeWidth={2.2} />
        )}
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { position: "relative", justifyContent: "center" },
  eyeRoom: { paddingRight: 48 },
  eye: {
    position: "absolute",
    right: 4,
    top: 0,
    bottom: 0,
    width: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
