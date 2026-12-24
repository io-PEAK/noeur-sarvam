import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import Animated, { FadeIn, LinearTransition, ZoomIn } from "react-native-reanimated";
import { Mail } from "lucide-react-native";
import { useDialogMotion } from "@/components/ui/dialog-motion";
import { useBackClose, usePortal } from "@/components/ui/overlay-host";
import { Spinner } from "@/components/ui/spinner";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { haptics } from "@/lib/haptics";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/typography";
import type { EmailRefreshOutcome } from "@/auth/AuthContext";

interface Props {
  open: boolean;
  /** The address the link was sent to; also the address that becomes the sign-in email. */
  email: string;
  /** True once the account actually carries that verified address. */
  verified: boolean;
  /** Ask the server again. The same reload the rest of the app uses. */
  onCheck: () => Promise<EmailRefreshOutcome>;
  onClose: () => void;
}

/** How often the card asks again while it is on screen. */
const POLL_MS = 5000;
/** Enough to sit through a slow mail delivery without polling forever. */
const MAX_POLLS = 120;

/**
 * The email-change status card. While the link is out it says where the link went and polls the
 * server, so a browser confirmation flips it without a touch; the verified state swaps in place
 * with a short cross-fade. Same shape as ConfirmDialog: width, radius, header and pill buttons.
 */
export function EmailVerificationDialog({ open, ...rest }: Props) {
  const motion = useDialogMotion(open);
  usePortal(motion.mounted ? <Surface {...rest} open={open} motion={motion} /> : null);
  return null;
}

function Surface({
  open,
  motion,
  email,
  verified,
  onCheck,
  onClose,
}: Omit<Props, "open"> & { open: boolean; motion: ReturnType<typeof useDialogMotion> }) {
  useBackClose(onClose, open);
  const { colors: c } = useAppTheme();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const check = useCallback(
    async (manual: boolean) => {
      if (inFlight.current) return;
      inFlight.current = true;
      if (manual) {
        haptics.light();
        setChecking(true);
        setError(null);
      }
      try {
        const outcome = await onCheck();
        // A quiet check only reports a new error.
        if (outcome === "unreachable") setError("Couldn’t check. You might be offline.");
        else setError(null);
      } catch {
        setError("Couldn’t check. You might be offline.");
      } finally {
        inFlight.current = false;
        setChecking(false);
      }
    },
    [onCheck],
  );

  // Only while this card is visible: a closed card leaves the work to the app's
  // foreground and startup reloads instead of ticking in the background.
  useEffect(() => {
    if (verified) return;
    let polls = 0;
    const timer = setInterval(() => {
      polls += 1;
      if (polls > MAX_POLLS) {
        clearInterval(timer);
        return;
      }
      void check(false);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [verified, check]);

  // One confirmation touch when the answer lands, not once per poll or render.
  const announced = useRef(false);
  useEffect(() => {
    if (!verified || announced.current) return;
    announced.current = true;
    haptics.success();
  }, [verified]);

  return (
    <View style={styles.overlay} pointerEvents={open ? "auto" : "none"} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, motion.scrimStyle]}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}
          accessibilityRole="button"
          accessibilityLabel="Close email verification"
          onPress={onClose}
        />
      </Animated.View>

      <Animated.View style={[{ width: "100%", maxWidth: 340 }, motion.cardStyle]}>
      <Animated.View
        layout={LinearTransition.duration(260)}
        style={[
          styles.card,
          { backgroundColor: c.surfaceElevated, borderColor: c.separator, boxShadow: c.shadow },
        ]}
      >
        <Animated.View
          key={verified ? "verified" : "waiting"}
          entering={FadeIn.duration(verified ? 260 : 200)}
        >
          <View style={styles.head}>
            <Animated.View
              entering={verified ? ZoomIn.duration(280) : undefined}
              style={[
                styles.headIcon,
                { backgroundColor: verified ? c.greenSoft : c.blueSoft },
              ]}
            >
              {verified ? (
                <VerifiedBadge size={22} color={c.green} />
              ) : (
                <Mail size={19} color={c.blue} strokeWidth={2} />
              )}
            </Animated.View>
            <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
              {verified ? "Email verified" : "Check your email"}
            </Text>
          </View>

          {verified ? (
            <>
              <Text style={[styles.body, { color: c.textSecondary }]}>
                <Text style={{ color: c.text, fontWeight: "600" }}>{email}</Text>
                {" is now your sign-in email. Your next sign-in should use this address."}
              </Text>
              <View style={styles.btns}>
                <GlassButton
                  onPress={onClose}
                  accessibilityRole="button"
                  accessibilityLabel="Done"
                  style={({ pressed }) => [
                    styles.primary,
                    { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={[styles.primaryText, { color: c.onAccentBlue }]}>Done</Text>
                </GlassButton>
              </View>
            </>
          ) : (
            <>
              <Text style={[styles.body, { color: c.textSecondary }]}>
                We sent a verification link to{" "}
                <Text style={{ color: c.text, fontWeight: "600" }}>{email}</Text>.
              </Text>

              <View style={styles.statusRow} accessibilityLiveRegion="polite">
                <ActivityIndicator size="small" color={c.textTertiary} />
                <Text style={[styles.status, { color: c.textTertiary }]}>
                  Checking for verification…
                </Text>
              </View>

              <Text style={[styles.hint, { color: c.textTertiary }]}>
                {error ??
                  "Can’t find it? Check spam. Your current address keeps working until then."}
              </Text>

              <View style={styles.btns}>
                <GlassButton tone="clear"
                  onPress={onClose}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  style={({ pressed }) => [
                    styles.secondary,
                    {
                      backgroundColor: c.backgroundSelected,
                      borderColor: c.separator,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.secondaryText, { color: c.text }]}>Close</Text>
                </GlassButton>
                <GlassButton
                  onPress={() => void check(true)}
                  disabled={checking}
                  accessibilityRole="button"
                  accessibilityLabel="Check verification status again"
                  style={({ pressed }) => [
                    styles.primary,
                    {
                      backgroundColor: c.accent,
                      opacity: checking ? 0.9 : pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  {/* The label stays in flow so the pill keeps its width while the spinner runs. */}
                  <Text
                    style={[
                      styles.primaryText,
                      { color: c.onAccentBlue, opacity: checking ? 0 : 1 },
                    ]}
                  >
                    Check again
                  </Text>
                  {checking && (
                    <View style={styles.btnBusy} pointerEvents="none">
                      <Spinner size="md" color={c.onAccentBlue} />
                    </View>
                  )}
                </GlassButton>
              </View>
            </>
          )}
        </Animated.View>
      </Animated.View>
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
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
  },
  head: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 16 },
  headIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  title: { ...TYPE.dialogTitle, flex: 1 },
  body: { fontSize: 14, fontWeight: "400", lineHeight: 20 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 20 },
  status: { fontSize: 12.5, fontWeight: "500", letterSpacing: 0.1 },
  // The answer to "is it there yet" needs air around it; the hint is its own thought.
  hint: {
    fontSize: 11.5,
    fontWeight: "400",
    lineHeight: 16,
    marginTop: 18,
  },
  btns: { flexDirection: "row", gap: 14, marginTop: 26, justifyContent: "flex-end" },
  primary: {
    minWidth: 96,
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { fontSize: 14, fontWeight: "600", textAlign: "center" },
  btnBusy: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  secondary: {
    minWidth: 82,
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { fontSize: 14, fontWeight: "600", textAlign: "center" },
});
