import React, { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type KeyboardTypeOptions,
  type ReturnKeyTypeOptions,
  type TextInputProps,
} from "react-native";
import { Text, TextInput, type TextInputRef } from "@/components/ui/app-text";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { FadeInDown } from "react-native-reanimated";
import { ChevronsLeft, Eye, EyeOff } from "lucide-react-native";
import { useAuth } from "@/auth/AuthContext";
import { AUTH_T as FG, LOGIN_WASH, SERIF, BODY, BODY_MED, BODY_SEMI } from "@/auth/auth-tokens";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";
import { withMinDelay } from "@/lib/min-delay";
import { friendlyErrorMessage } from "@/lib/errors";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { Spinner } from "@/components/ui/spinner";
import LoginIllustration from "../../assets/illustrations/05-login.svg";

/** Only the supplied artwork; a returning user needs just two steps to get back to their data. */

type LoginValues = { email: string; password: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface StepDef {
  field: keyof LoginValues;
  question: string;
  label: string;
  placeholder: string;
  /** A sentence the person can act on, or nothing when the answer is fine. */
  validate: (value: string) => string | null;
  input: {
    keyboardType?: KeyboardTypeOptions;
    returnKeyType: ReturnKeyTypeOptions;
    autoCapitalize?: "none";
    autoCorrect?: boolean;
    autoComplete?: TextInputProps["autoComplete"];
    textContentType?: TextInputProps["textContentType"];
  };
}

const STEPS: StepDef[] = [
  {
    field: "email",
    question: "What’s your email?",
    label: "Email address",
    placeholder: "you@example.com",
    validate: (v) => (EMAIL_RE.test(v.trim()) ? null : "Enter a valid email address."),
    input: {
      keyboardType: "email-address",
      returnKeyType: "next",
      autoCapitalize: "none",
      autoCorrect: false,
      autoComplete: "email",
      textContentType: "emailAddress",
    },
  },
  {
    field: "password",
    question: "Enter your password",
    label: "Password",
    placeholder: "Enter your password",
    validate: (v) => (v.length > 0 ? null : "Enter your password to continue."),
    input: {
      returnKeyType: "go",
      autoCapitalize: "none",
      autoCorrect: false,
      autoComplete: "current-password",
      textContentType: "password",
    },
  },
];

/** The illustration ranks at the same height on both steps so nothing jumps. */
const ART_HEIGHT = 208;
const ART_FRAME = 216;
const ART_SOURCE = { w: 268, h: 257 };

export function LoginFlow({
  initialEmail,
  onExit,
  onForgotPassword,
}: {
  /** Prefilled after a completed email change: the address the account now carries. */
  initialEmail?: string | null;
  onExit: () => void;
  /** Opens the code-then-new-password flow for the address already typed. */
  onForgotPassword?: (email: string) => void;
}) {
  const { signInWithEmail } = useAuth();
  const kb = useKeyboardHeight();
  const [values, setValues] = useState<LoginValues>(() => ({
    email: initialEmail ?? "",
    password: "",
  }));
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<TextInputRef>(null);
  const focusNext = useRef(false);

  const current = STEPS[step];
  const value = values[current.field];

  useEffect(() => {
    if (focusNext.current) {
      focusNext.current = false;
      inputRef.current?.focus();
    }
  }, [step]);

  const setValue = (text: string) => {
    setValues((v) => ({ ...v, [current.field]: text }));
    // A shown message stops pestering the moment editing resumes.
    if (error) setError(null);
  };

  const onBlur = () => {
    setFocused(false);
    if (value.trim().length > 0) {
      const message = current.validate(value);
      if (message) setError(message);
    }
  };

  const goBack = () => {
    if (busy) return;
    Keyboard.dismiss();
    if (step === 0) return onExit();
    setError(null);
    setStep(step - 1);
  };

  const advance = async () => {
    if (busy) return;
    const message = current.validate(value);
    if (message) {
      setError(message);
      return;
    }
    if (step < STEPS.length - 1) {
      setError(null);
      focusNext.current = true;
      setStep(step + 1);
      return;
    }
    // On success the root flips to the app; onboarding is skipped since this profile is already onboarded.
    setBusy(true);
    try {
      await withMinDelay(signInWithEmail(values.email.trim(), values.password), 600);
    } catch (e) {
      setError(friendlyErrorMessage(e, "Sign-in failed. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const onForgot = () => {
    if (busy || !onForgotPassword) return;
    const email = values.email.trim();
    // Going back can leave the address stale, so validate it before starting recovery.
    if (!EMAIL_RE.test(email)) {
      setError("Enter a valid email address.");
      setStep(0);
      return;
    }
    Keyboard.dismiss();
    onForgotPassword(email);
  };

  const artWidth = Math.round((ART_SOURCE.w / ART_SOURCE.h) * ART_HEIGHT);
  const lastStep = step === STEPS.length - 1;

  return (
    <View style={[styles.root, { paddingBottom: kb }]}>
      <LinearGradient colors={LOGIN_WASH.colors} locations={LOGIN_WASH.locations} style={StyleSheet.absoluteFill} />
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
              <Text style={[styles.kicker, { color: FG.soft }]}>Log in</Text>
            </View>

            <View style={[styles.spacer, styles.topSpacer]} />

            {/* One keyed stage per question: the next step rises in, same position every time. */}
            <Animated.View key={step} entering={FadeInDown.duration(300)} style={styles.stage}>
              <Text style={[styles.question, { color: FG.ink }]} accessibilityRole="header">
                {current.question}
              </Text>

              <View style={styles.artFrame}>
                <LoginIllustration width={artWidth} height={ART_HEIGHT} />
              </View>

              <Text nativeID={`label-${current.field}`} style={[styles.label, { color: FG.slate }]}>
                {current.label}
              </Text>
              <View
                style={[
                  styles.field,
                  {
                    backgroundColor: busy ? FG.pressedFill : FG.fieldFill,
                    borderColor: error ? FG.red : focused ? FG.borderFocus : FG.border,
                  },
                ]}
              >
                <TextInput
                  ref={inputRef}
                  key={current.field}
                  value={value}
                  onChangeText={setValue}
                  onFocus={() => setFocused(true)}
                  onBlur={onBlur}
                  onSubmitEditing={advance}
                  blurOnSubmit={false}
                  placeholder={current.placeholder}
                  placeholderTextColor={FG.soft}
                  secureTextEntry={current.field === "password" && !showPw}
                  editable={!busy}
                  accessibilityLabelledBy={`label-${current.field}`}
                  style={[styles.input, { color: FG.ink }]}
                  {...current.input}
                />
                {current.field === "password" && (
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
                )}
              </View>
              {error && (
                <Text style={[styles.note, { color: FG.red }]} accessibilityRole="alert">
                  {error}
                </Text>
              )}

              {lastStep && onForgotPassword && (
                <Pressable
                  onPress={onForgot}
                  disabled={busy}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Forgot password"
                  style={({ pressed }) => [
                    styles.forgot,
                    { opacity: pressed || busy ? 0.55 : 1 },
                  ]}
                >
                  <Text style={[styles.forgotText, { color: FG.slate }]}>Forgot password?</Text>
                </Pressable>
              )}

              <View style={styles.dots}>
                {STEPS.map((s) => (
                  <View
                    key={s.field}
                    style={[
                      styles.dot,
                      { backgroundColor: s.field === current.field ? FG.ink : FG.dotMuted },
                    ]}
                  />
                ))}
              </View>
            </Animated.View>

            <View style={[styles.spacer, styles.bottomSpacer]} />

            <Pressable
              onPress={advance}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={lastStep ? "Log in" : "Next"}
              accessibilityState={{ busy }}
              style={({ pressed }) => [
                styles.primary,
                {
                  backgroundColor: pressed && !busy ? FG.inkHover : FG.ink,
                  transform: [{ scale: pressed && !busy ? 0.97 : 1 }],
                },
              ]}
            >
              {busy ? (
                <Spinner size="md" color="#FFFFFF" />
              ) : (
                <Text style={[styles.primaryText, { color: "#FFFFFF" }]}>
                  {lastStep ? "Log in" : "Next"}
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
  label: {
    fontFamily: BODY_SEMI,
    fontSize: 13,
    alignSelf: "stretch",
    marginTop: 24,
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
  note: {
    fontFamily: BODY_MED,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 9,
  },
  forgot: {
    alignSelf: "flex-start",
    marginTop: 12,
    paddingVertical: 2,
  },
  forgotText: {
    fontFamily: BODY_MED,
    fontSize: 13,
  },
  dots: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 26,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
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
