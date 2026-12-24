import { ConfirmDialog as StandardConfirmDialog } from "./confirm-dialog.standard";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassFace } from "@/components/ui/liquid-glass";
import React, { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated from "react-native-reanimated";
import { CloseButton } from "@/components/ui/close-button";
import { useDialogMotion } from "@/components/ui/dialog-motion";
import { useBackClose, usePortal } from "@/components/ui/overlay-host";
import { dismissKeyboard } from "@/hooks/use-keyboard-height";
import { Spinner } from "@/components/ui/spinner";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/typography";

interface ConfirmDialogProps {
  title: string;
  body: string;
  /** The primary action label. */
  confirmLabel: string;
  /** The primary fill. Danger by default; accent for neutral confirmations like an email change. */
  tone?: "danger" | "accent";
  onCancel: () => void;
  onConfirm: () => void;
  /** Pass null for single-action dialogs (Delete account's shape). */
  cancelLabel?: string | null;
  /** While true every control is inert; pass the working label yourself. */
  busy?: boolean;
  /** Keeps the action inert without freezing the rest of the dialog (e.g. before a password is typed). */
  confirmDisabled?: boolean;
  /** A red alert line under the body, for failed attempts (Delete account's error). */
  error?: string | null;
  /** Extra fields between the body and the actions, such as a password confirmation. */
  children?: React.ReactNode;
  accessibilityLabel: string;
}

/**
 * Confirmation dialog: scrim, card, muted X, Cancel plus the destructive action.
 *
 * Portals onto the overlay layer so it centres in the visible viewport; a page scroll view is
 * not a valid coordinate space.
 */
function GlassConfirmDialog({ open, ...rest }: ConfirmDialogProps & { open: boolean }) {
  const motion = useDialogMotion(open);
  usePortal(motion.mounted ? <ConfirmDialogSurface {...rest} open={open} motion={motion} /> : null);
  return null;
}

function ConfirmDialogSurface({
  open,
  motion,
  title,
  body,
  confirmLabel,
  tone = "danger",
  onCancel,
  onConfirm,
  cancelLabel = "Cancel",
  busy = false,
  confirmDisabled = false,
  error = null,
  children,
  accessibilityLabel,
}: ConfirmDialogProps & { open: boolean; motion: ReturnType<typeof useDialogMotion> }) {
  useBackClose(onCancel, open);
  useEffect(() => {
    if (!open) dismissKeyboard();
  }, [open]);
  const { colors: c } = useAppTheme();
  const fill = tone === "accent" ? c.accent : c.danger;
  const ink = tone === "accent" ? c.onAccentBlue : c.onDanger;

  return (
    <View style={styles.overlay} pointerEvents={open ? "auto" : "none"} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, motion.scrimStyle]}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}
          accessibilityRole="button"
          accessibilityLabel={`Dismiss ${title}`}
          onPress={busy ? undefined : onCancel}
        />
      </Animated.View>
      <Animated.View
        style={[
          styles.card,
          { backgroundColor: c.surfaceElevated, borderColor: c.hairline, boxShadow: c.shadow },
          motion.cardStyle,
        ]}
      >
        <GlassFace radius={28} floating />
        <View style={styles.head}>
          <Text style={[styles.title, { color: c.text }]}>{title}</Text>
          <CloseButton
            onPress={onCancel}
            disabled={busy}
            label={`Close ${title}`}
          />
        </View>

        <Text style={[styles.body, { color: c.textSecondary }]}>{body}</Text>
        {children ? <View style={styles.extra}>{children}</View> : null}
        {!!error && (
          <Text style={[styles.body, styles.error, { color: c.red }]} accessibilityRole="alert">
            {error}
          </Text>
        )}

        <View style={styles.btns}>
          {cancelLabel ? (
            <GlassButton tone="clear"
              onPress={onCancel}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              style={({ pressed }) => [
                styles.secondary,
                {
                  backgroundColor: c.track,
                  borderWidth: 1,
                  borderColor: c.separator,
                  opacity: busy ? 0.5 : pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text style={[styles.secondaryText, { color: c.text }]}>{cancelLabel}</Text>
            </GlassButton>
          ) : null}
          <GlassButton tone={tone === "accent" ? "primary" : "danger"}
            onPress={onConfirm}
            disabled={busy || confirmDisabled}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ disabled: busy || confirmDisabled }}
            style={({ pressed }) => [
              styles.primary,
              {
                backgroundColor: fill,
                opacity: busy ? 0.9 : confirmDisabled ? 0.5 : pressed ? 0.85 : 1,
              },
            ]}
          >
            {busy ? (
              <Spinner size="md" color={ink} />
            ) : (
              <Text style={[styles.primaryText, { color: ink }]}>
                {confirmLabel}
              </Text>
            )}
          </GlassButton>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  card: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
  },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 18 },
  title: { ...TYPE.dialogTitle },
  body: { fontSize: 14, lineHeight: 20 },
  extra: { marginTop: 16 },
  error: { marginTop: 8 },
  btns: { flexDirection: "row", gap: 14, marginTop: 26, justifyContent: "flex-end" },
  // The same 20-radius pill every action button in the app wears, so dialogs match the app.
  primary: {
    minWidth: 92,
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { fontSize: 14, fontWeight: "600", textAlign: "center" },
  secondary: {
    minWidth: 82,
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { fontSize: 14, fontWeight: "600", textAlign: "center" },
});

export function ConfirmDialog(props: React.ComponentProps<typeof GlassConfirmDialog>) {
  const { colors } = useAppTheme();
  return colors.glass ? <GlassConfirmDialog {...props} /> : <StandardConfirmDialog {...props} />;
}
