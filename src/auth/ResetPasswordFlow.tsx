import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text, TextInput, type TextInputRef } from "@/components/ui/app-text";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { FadeIn, FadeInDown, FadeOut } from "react-native-reanimated";
import { Check, ChevronsLeft, Eye, EyeOff } from "lucide-react-native";
import { useAuth } from "@/auth/AuthContext";
import { AUTH_T as FG, RESET_WASH, SERIF, BODY, BODY_MED, BODY_SEMI } from "@/auth/auth-tokens";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { Spinner } from "@/components/ui/spinner";
import { systemHaptics } from "@/lib/haptics";
import { friendlyErrorMessage } from "@/lib/errors";
import {
  PasswordResetError,
  requestPasswordResetOtp,
  setPasswordWithResetToken,
  verifyPasswordResetOtp,
} from "@/auth/password-reset-api";
import CodeIllustration from "../../assets/illustrations/06-otp-email.svg";
import PasswordIllustration from "../../assets/illustrations/07-new-password.svg";

/** Each stage's art, in source pixels. The height is pinned, so the width follows. */
const ART = [
  { w: 268, h: 257 },
  { w: 268, h: 260 },
] as const;

const ART_HEIGHT = 208;
const ART_FRAME = 216;
const PASSWORD_MIN = 6;
const CODE_LENGTH = 6;
const RESEND_SECONDS = 60;
/** The code row is replaced by a "Verifying" pill while the server checks it. */
const MIN_VERIFY_MS = 900;
/** How long the green "Verified" pill stays before the password page takes over. */
const VERIFIED_HOLD_MS = 520;

type Stage = 0 | 1;
type Field = "password" | "confirm";
type CodePhase = "input" | "verifying" | "verified";

function resetError(e: unknown): string {
  if (e instanceof PasswordResetError) return e.message;
  return friendlyErrorMessage(e, "Something went wrong. Try again.");
}

/**
 * Signed-out recovery path: a six-digit code, then a new password.
 *
 * Mirrors LoginFlow (same wash, serif question, fixed art frame, one keyed stage per answer) so
 * recovery reads as part of the same flow.
 */
export function ResetPasswordFlow({
  email,
  onExit,
}: {
  /** The address typed on the login screen; the code goes here. */
  email: string;
  /** Back to the login password step, keeping the address for a retry. */
  onExit: (email?: string) => void;
}) {
  const { signInWithEmail } = useAuth();
  const kb = useKeyboardHeight();
  const [stage, setStage] = useState<Stage>(0);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<Field | null>(null);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [otpFocused, setOtpFocused] = useState(false);
  const [focusedField, setFocusedField] = useState<Field | null>(null);
  const [codePhase, setCodePhase] = useState<CodePhase>("input");

  const otpRef = useRef<TextInputRef>(null);
  const passwordRef = useRef<TextInputRef>(null);
  const sentOnMount = useRef(false);
  const sendingRef = useRef(false);
  const verifyingRef = useRef(false);
  const lastTried = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const sendCode = useCallback(async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    try {
      await requestPasswordResetOtp(email);
      setSecondsLeft(RESEND_SECONDS);
      lastTried.current = null;
    } catch (e) {
      setSecondsLeft(0);
      setError(resetError(e));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }, [email]);

  // One request as the page appears. The ref survives the double effect that
  // development builds can run, so a code is never sent twice.
  useEffect(() => {
    if (sentOnMount.current) return;
    sentOnMount.current = true;
    void sendCode();
  }, [sendCode]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = setTimeout(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [secondsLeft]);

  // Open the keyboard on the answer that owns this page, after the stage has
  // landed — focusing during the fade makes the whole frame jump.
  useEffect(() => {
    if (done) return;
    const ref = stage === 0 ? otpRef : passwordRef;
    const id = setTimeout(() => ref.current?.focus(), 340);
    return () => clearTimeout(id);
  }, [stage, done]);

  const verify = useCallback(
    async (value: string) => {
      if (verifyingRef.current) return;
      verifyingRef.current = true;
      setBusy(true);
      setCodePhase("verifying");
      setError(null);
      const startedAt = Date.now();
      // Keep the "Verifying" pill on screen long enough to read, even when the
      // server answers almost instantly or refuses the code.
      const settle = async () => {
        const remaining = MIN_VERIFY_MS - (Date.now() - startedAt);
        if (remaining > 0) await new Promise((r) => setTimeout(r, remaining));
      };
      try {
        const token = await verifyPasswordResetOtp(email, value);
        await settle();
        if (!mountedRef.current) return;
        setResetToken(token);
        setCodePhase("verified");
        await new Promise((r) => setTimeout(r, VERIFIED_HOLD_MS));
        if (!mountedRef.current) return;
        setBusy(false);
        Keyboard.dismiss();
        setStage(1);
      } catch (e) {
        await settle();
        if (!mountedRef.current) return;
        setCodePhase("input");
        setError(resetError(e));
        otpRef.current?.focus();
      } finally {
        verifyingRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [email]
  );

  // Six digits is the whole answer: submit without making the person reach for
  // the button. The ref keeps one code from firing twice.
  useEffect(() => {
    if (stage !== 0 || code.length !== CODE_LENGTH) {
      if (code.length < CODE_LENGTH) lastTried.current = null;
      return;
    }
    if (lastTried.current === code) return;
    lastTried.current = code;
    void verify(code);
  }, [code, stage, verify]);

  const onCodeChange = (text: string) => {
    // Frozen while the server checks the six digits; the keyboard stays up, so
    // hiding the input would only make the page jump.
    if (busy) return;
    setCode(text.replace(/\D/g, "").slice(0, CODE_LENGTH));
    if (error) setError(null);
  };

  const onVerify = () => {
    if (busy) return;
    if (code.length !== CODE_LENGTH) {
      setError("Enter the 6-digit code to continue.");
      otpRef.current?.focus();
      return;
    }
    lastTried.current = code;
    void verify(code);
  };

  const onResend = () => {
    if (busy || secondsLeft > 0 || sending) return;
    void sendCode();
  };

  const onSubmit = async () => {
    if (busy) return;
    if (!resetToken) return;
    const message =
      password.length < PASSWORD_MIN
        ? "Use at least 6 characters for your password."
        : confirm !== password
          ? "Passwords don’t match."
          : null;
    if (message) {
      setError(message);
      setErrorField(password.length < PASSWORD_MIN ? "password" : "confirm");
      return;
    }
    setBusy(true);
    setError(null);
    setErrorField(null);
    try {
      await setPasswordWithResetToken(resetToken, password);
      systemHaptics.success();
      try {
        await signInWithEmail(email, password);
        // The auth listener flips the root to the app; this flow unmounts.
      } catch {
        // The password did change; only the automatic sign-in failed.
        setDone(true);
      }
    } catch (e) {
      setError(resetError(e));
    } finally {
      setBusy(false);
    }
  };

  const goBack = () => {
    if (busy) return;
    Keyboard.dismiss();
    onExit(email);
  };

  const onPrimary = () => {
    if (done) {
      onExit(email);
      return;
    }
    if (stage === 0) onVerify();
    else void onSubmit();
  };

  const activeCell = Math.min(code.length, CODE_LENGTH - 1);
  const art = ART[stage];
  const artWidth = Math.round((art.w / art.h) * ART_HEIGHT);
  const canResend = secondsLeft === 0 && !sending && !busy;

  return (
    <View style={[styles.root, { paddingBottom: kb }]}>
      {/* The password page and the done state carry the lavender artwork. The gold
          wash for the emailed code fades over it, so changing pages never flashes. */}
      <LinearGradient
        colors={RESET_WASH.password.colors}
        locations={RESET_WASH.password.locations}
        style={StyleSheet.absoluteFill}
      />
      {!done && stage === 0 && (
        <Animated.View
          pointerEvents="none"
          entering={FadeIn.duration(300)}
          exiting={FadeOut.duration(300)}
          style={StyleSheet.absoluteFill}
        >
          <LinearGradient
            colors={RESET_WASH.code.colors}
            locations={RESET_WASH.code.locations}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
      <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.grow}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.col}>
            <View style={styles.topBar}>
              <Pressable
                onPress={goBack}
                disabled={busy}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Back"
                style={({ pressed }) => [styles.back, { opacity: pressed || busy ? 0.55 : 1 }]}
              >
                <ChevronsLeft size={HEADER_BUTTON_SIZE / 2} color={FG.ink} strokeWidth={2.2} />
              </Pressable>
              <Text style={[styles.kicker, { color: FG.soft }]}>Reset password</Text>
            </View>

            <View style={[styles.spacer, styles.topSpacer]} />

            <Animated.View
              key={done ? "done" : stage}
              entering={FadeInDown.duration(300)}
              style={styles.stage}
            >
              {done ? (
                <>
                  <Text style={[styles.question, { color: FG.ink }]} accessibilityRole="header">
                    Password updated
                  </Text>
                  <View style={styles.artFrame}>
                    <PasswordIllustration width={artWidth} height={ART_HEIGHT} />
                  </View>
                  <Text style={[styles.hint, { color: FG.slate }]}>
                    Log in with your new password.{"\n"}Google sign-in still works too.
                  </Text>
                </>
              ) : stage === 0 ? (
                <>
                  <Text style={[styles.question, { color: FG.ink }]} accessibilityRole="header">
                    Check your email
                  </Text>
                  <View style={styles.artFrame}>
                    <CodeIllustration width={artWidth} height={ART_HEIGHT} />
                  </View>
                  <Text style={[styles.hint, { color: FG.slate }]}>
                    We sent a 6-digit code to
                  </Text>
                  <Text
                    style={[styles.hintEmail, { color: FG.ink }]}
                    numberOfLines={2}
                    ellipsizeMode="middle"
                  >
                    {email}
                  </Text>

                  <Animated.View style={styles.otpRow}>
                    {codePhase === "input" ? (
                      <Animated.View
                        key="cells"
                        entering={FadeIn.duration(160)}
                        exiting={FadeOut.duration(120)}
                        style={styles.otpCells}
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                      >
                        {Array.from({ length: CODE_LENGTH }).map((_, i) => (
                          <View
                            key={i}
                            style={[
                              styles.otpCell,
                              {
                                backgroundColor: FG.fieldFill,
                                borderColor: error
                                  ? FG.red
                                  : otpFocused && i === activeCell
                                    ? FG.borderFocus
                                    : FG.border,
                              },
                            ]}
                          >
                            <Text style={[styles.otpDigit, { color: FG.ink }]}>{code[i] ?? ""}</Text>
                          </View>
                        ))}
                      </Animated.View>
                    ) : null}

                    {/* Absolute layer so the pill can cross-fade over the cells
                        without the row growing for a frame. */}
                    <View style={styles.otpStatusLayer} pointerEvents="none">
                      {codePhase !== "input" && (
                        <Animated.View
                          entering={FadeIn.duration(180)}
                          style={[
                            styles.otpStatus,
                            codePhase === "verified"
                              ? { backgroundColor: FG.green, borderColor: FG.green }
                              : { backgroundColor: FG.fieldFill, borderColor: FG.border },
                          ]}
                          accessible
                          accessibilityRole={codePhase === "verifying" ? "progressbar" : "text"}
                          accessibilityLabel={
                            codePhase === "verifying" ? "Verifying your code" : "Code verified"
                          }
                          accessibilityState={{ busy: codePhase === "verifying" }}
                        >
                          {codePhase === "verifying" ? (
                            <Spinner size="sm" color={FG.slate} />
                          ) : (
                            <Check size={15} color="#FFFFFF" strokeWidth={2.8} />
                          )}
                          <Text
                            style={[
                              styles.otpStatusText,
                              { color: codePhase === "verified" ? "#FFFFFF" : FG.slate },
                            ]}
                          >
                            {codePhase === "verifying" ? "Verifying" : "Verified"}
                          </Text>
                        </Animated.View>
                      )}
                    </View>

                    <TextInput
                      ref={otpRef}
                      value={code}
                      onChangeText={onCodeChange}
                      onFocus={() => setOtpFocused(true)}
                      onBlur={() => setOtpFocused(false)}
                      onSubmitEditing={onVerify}
                      maxLength={CODE_LENGTH}
                      keyboardType="number-pad"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoCorrect={false}
                      spellCheck={false}
                      importantForAutofill="no"
                      caretHidden
                      selectionColor="transparent"
                      pointerEvents={codePhase === "input" ? "auto" : "none"}
                      accessibilityLabel="6-digit code"
                      accessibilityHint="Enter the code we emailed you"
                      style={styles.otpInput}
                    />
                  </Animated.View>

                  {error && (
                    <Text style={[styles.note, { color: FG.red }]} accessibilityRole="alert">
                      {error}
                    </Text>
                  )}

                  <Pressable
                    onPress={onResend}
                    disabled={!canResend}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={canResend ? "Resend code" : undefined}
                    accessibilityState={{ disabled: !canResend, busy: sending }}
                    style={styles.resend}
                  >
                    <Text
                      style={[styles.resendText, { color: canResend ? FG.ink : FG.soft }]}
                    >
                      {sending ? "Sending..." : secondsLeft > 0 ? `Resend in ${secondsLeft}s` : "Resend code"}
                    </Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={[styles.question, { color: FG.ink }]} accessibilityRole="header">
                    Choose a new password
                  </Text>
                  <View style={styles.artFrame}>
                    <PasswordIllustration width={artWidth} height={ART_HEIGHT} />
                  </View>

                  <Text nativeID="reset-password-label" style={[styles.label, { color: FG.slate }]}>
                    New password
                  </Text>
                  <View
                    style={[
                      styles.field,
                      {
                        backgroundColor: busy ? FG.pressedFill : FG.fieldFill,
                        borderColor:
                          errorField === "password"
                            ? FG.red
                            : focusedField === "password"
                              ? FG.borderFocus
                              : FG.border,
                      },
                    ]}
                  >
                    <TextInput
                      ref={passwordRef}
                      value={password}
                      onChangeText={(text) => {
                        setPassword(text);
                        if (error) setError(null);
                        if (errorField) setErrorField(null);
                      }}
                      onFocus={() => setFocusedField("password")}
                      onBlur={() => setFocusedField(null)}
                      placeholder="At least 6 characters"
                      placeholderTextColor={FG.soft}
                      secureTextEntry={!showPw}
                      editable={!busy}
                      accessibilityLabelledBy="reset-password-label"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      style={[styles.input, { color: FG.ink }]}
                    />
                    <Pressable
                      onPress={() => setShowPw((s) => !s)}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel={showPw ? "Hide password" : "Show password"}
                      style={styles.eye}
                    >
                      {showPw ? (
                        <EyeOff size={20} color={FG.slate} />
                      ) : (
                        <Eye size={20} color={FG.slate} />
                      )}
                    </Pressable>
                  </View>

                  <Text nativeID="reset-confirm-label" style={[styles.label, { color: FG.slate }]}>
                    Confirm password
                  </Text>
                  <View
                    style={[
                      styles.field,
                      {
                        backgroundColor: busy ? FG.pressedFill : FG.fieldFill,
                        borderColor:
                          errorField === "confirm"
                            ? FG.red
                            : focusedField === "confirm"
                              ? FG.borderFocus
                              : FG.border,
                      },
                    ]}
                  >
                    <TextInput
                      value={confirm}
                      onChangeText={(text) => {
                        setConfirm(text);
                        if (error) setError(null);
                        if (errorField) setErrorField(null);
                      }}
                      onFocus={() => setFocusedField("confirm")}
                      onBlur={() => setFocusedField(null)}
                      onSubmitEditing={() => void onSubmit()}
                      placeholder="Re-enter your password"
                      placeholderTextColor={FG.soft}
                      secureTextEntry={!showPw}
                      editable={!busy}
                      returnKeyType="go"
                      accessibilityLabelledBy="reset-confirm-label"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      style={[styles.input, { color: FG.ink }]}
                    />
                  </View>

                  {error && (
                    <Text style={[styles.note, { color: FG.red }]} accessibilityRole="alert">
                      {error}
                    </Text>
                  )}
                </>
              )}

            </Animated.View>

            <View style={[styles.spacer, styles.bottomSpacer]} />

            <Pressable
              onPress={onPrimary}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={
                done ? "Back to log in" : stage === 0 ? "Verify code" : "Update password"
              }
              accessibilityState={{ busy }}
              style={({ pressed }) => [
                styles.primary,
                {
                  backgroundColor: pressed && !busy ? FG.inkHover : FG.ink,
                  transform: [{ scale: pressed && !busy ? 0.97 : 1 }],
                  opacity: busy && stage === 0 ? 0.55 : 1,
                },
              ]}
            >
              {busy && stage !== 0 ? (
                <Spinner size="md" color="#FFFFFF" />
              ) : (
                <Text style={[styles.primaryText, { color: "#FFFFFF" }]}>
                  {done ? "Back to log in" : stage === 0 ? "Verify" : "Update password"}
                </Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: FG.pale },
  grow: { flexGrow: 1 },
  col: { flex: 1, paddingHorizontal: 26, alignItems: "stretch" },
  topBar: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  back: {
    position: "absolute",
    left: -8,
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  kicker: { fontFamily: BODY_MED, fontSize: 14 },
  spacer: { alignSelf: "stretch" },
  topSpacer: { flex: 1, minHeight: 26 },
  bottomSpacer: { flex: 1, minHeight: 22 },
  stage: { alignItems: "center", alignSelf: "stretch" },
  question: {
    fontFamily: SERIF,
    fontSize: 34,
    lineHeight: 41,
    textAlign: "center",
  },
  artFrame: {
    height: ART_FRAME,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 20,
    alignSelf: "stretch",
  },
  hint: {
    fontFamily: BODY,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 22,
    paddingHorizontal: 10,
  },
  hintEmail: {
    fontFamily: BODY_SEMI,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 2,
    paddingHorizontal: 10,
  },
  label: {
    fontFamily: BODY_SEMI,
    fontSize: 13,
    alignSelf: "stretch",
    marginTop: 22,
    marginBottom: 8,
  },
  field: {
    alignSelf: "stretch",
    height: 54,
    borderRadius: 15,
    borderWidth: 1.5,
    flexDirection: "row",
    alignItems: "center",
    boxShadow: "0 6px 16px -10px rgba(23, 32, 48, 0.14)",
  },
  input: {
    flex: 1,
    fontFamily: BODY,
    fontSize: 15.5,
    paddingHorizontal: 16,
    paddingVertical: 0,
  },
  eye: {
    width: 52,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
  },
  otpRow: {
    alignSelf: "stretch",
    marginTop: 18,
    height: 56,
    position: "relative",
  },
  otpCells: {
    flexDirection: "row",
    gap: 8,
    alignSelf: "stretch",
  },
  otpCell: {
    flex: 1,
    height: 56,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 6px 16px -10px rgba(23, 32, 48, 0.14)",
  },
  otpDigit: {
    fontFamily: BODY_MED,
    fontSize: 22,
    lineHeight: 26,
  },
  otpStatusLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
  },
  otpStatus: {
    height: 56,
    minWidth: 132,
    borderRadius: 28,
    borderWidth: 1.5,
    paddingHorizontal: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    boxShadow: "0 6px 16px -10px rgba(23, 32, 48, 0.14)",
  },
  otpStatusText: {
    fontFamily: BODY_MED,
    fontSize: 14.5,
  },
  otpInput: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    color: "transparent",
    backgroundColor: "transparent",
    padding: 0,
    textAlign: "center",
    // iOS draws its inline prediction ("1234") inside this field even when the
    // text colour is transparent. 2% alpha makes it invisible while staying above
    // UIKit's 0.01 hit-testing cutoff, so a tap on the boxes still focuses it.
    opacity: 0.02,
  },
  resend: {
    marginTop: 14,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  resendText: {
    fontFamily: BODY_MED,
    fontSize: 13,
    textAlign: "center",
  },
  note: {
    fontFamily: BODY_MED,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 9,
  },
  primary: {
    alignSelf: "stretch",
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  primaryText: { fontFamily: BODY_SEMI, fontSize: 15.5 },
});
