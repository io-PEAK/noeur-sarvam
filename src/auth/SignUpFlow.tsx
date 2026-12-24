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
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { ChevronsLeft, Eye, EyeOff } from "lucide-react-native";
import { useAuth } from "@/auth/AuthContext";
import {
  AUTH_T as FG,
  STEP_WASH,
  SERIF,
  BODY,
  BODY_MED,
  BODY_SEMI,
  type Values,
} from "@/auth/auth-tokens";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";
import { withMinDelay } from "@/lib/min-delay";
import { friendlyErrorMessage } from "@/lib/errors";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { Spinner } from "@/components/ui/spinner";
import NameIllustration from "../../assets/illustrations/01-name.svg";
import EmailIllustration from "../../assets/illustrations/03-email.svg";
import PasswordIllustration from "../../assets/illustrations/04-password.svg";

/** Only the supplied Name, Email and Password artwork; no birthday, birth year or age in this flow. */
const SUPPLIED_ART: Record<
  keyof Values,
  { Illustration: React.ComponentType<{ width: number; height: number }>; w: number; h: number }
> = {
  name: { Illustration: NameIllustration, w: 268, h: 255 },
  email: { Illustration: EmailIllustration, w: 250, h: 241 },
  password: { Illustration: PasswordIllustration, w: 266, h: 257 },
};

/** The real policy lives in AuthContext (Firebase enforces the same floor). */
const PASSWORD_MIN = 6;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface StepDef {
  field: keyof Values;
  question: string;
  label: string;
  placeholder: string;
  helper?: string;
  secret?: boolean;
  /** A sentence the person can act on, or nothing when the answer is fine. */
  validate: (value: string) => string | null;
  input: {
    keyboardType?: KeyboardTypeOptions;
    returnKeyType: ReturnKeyTypeOptions;
    autoCapitalize?: "none" | "words";
    autoCorrect?: boolean;
    autoComplete?: TextInputProps["autoComplete"];
    textContentType?: TextInputProps["textContentType"];
  };
}

const STEPS: StepDef[] = [
  {
    field: "name",
    question: "What’s your name?",
    label: "Your name",
    placeholder: "Enter your name",
    helper: "What would you like us to call you?",
    validate: (v) => (v.trim().length > 0 ? null : "Enter your name to continue."),
    input: {
      returnKeyType: "next",
      autoCapitalize: "words",
      autoCorrect: false,
      autoComplete: "name",
      textContentType: "name",
    },
  },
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
    question: "Choose your password",
    label: "Password",
    placeholder: "Create a password",
    helper: `Use at least ${PASSWORD_MIN} characters.`,
    secret: true,
    validate: (v) =>
      v.length >= PASSWORD_MIN ? null : "Use at least 6 characters for your password.",
    input: {
      returnKeyType: "go",
      autoCapitalize: "none",
      autoCorrect: false,
      autoComplete: "new-password",
      textContentType: "newPassword",
    },
  },
];

/** Every step ranks its art at the same display height so the layout holds position. */
const ART_HEIGHT = 208;
const ART_FRAME = 216;

export function SignUpFlow({ onExit }: { onExit: () => void }) {
  const { signUpWithEmail } = useAuth();
  const kb = useKeyboardHeight();
  // One value store for the whole flow: moving between steps never drops an answer.
  const [values, setValues] = useState<Values>({ name: "", email: "", password: "" });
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
    // A message that already showed stops pestering the moment editing resumes.
    if (error) setError(null);
  };

  const validateCurrent = () => current.validate(value);

  /** After leaving a field with something in it: one quiet check, never per keystroke. */
  const onBlur = () => {
    setFocused(false);
    if (value.trim().length > 0) {
      const message = validateCurrent();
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
    const message = validateCurrent();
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
    // The last step creates the account; the root then flips to the app and onboarding takes over.
    setBusy(true);
    try {
      await withMinDelay(
        signUpWithEmail(values.name.trim(), values.email.trim(), values.password),
        600,
      );
    } catch (e) {
      setError(friendlyErrorMessage(e, "Sign-up failed. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const art = SUPPLIED_ART[current.field];
  const artWidth = Math.round((art.w / art.h) * ART_HEIGHT);
  const lastStep = step === STEPS.length - 1;

  return (
    <View style={[styles.root, { paddingBottom: kb }]}>
      {/* Each step melts into its illustration's own palette. */}
      <Animated.View
        key={`wash-${step}`}
        entering={FadeIn.duration(320)}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      >
        <LinearGradient
          colors={STEP_WASH[current.field].colors}
          locations={STEP_WASH[current.field].locations}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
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
              <Text style={[styles.kicker, { color: FG.soft }]}>Create account</Text>
            </View>

            <View style={[styles.spacer, styles.topSpacer]} />

            {/* One keyed stage per question: the next step rises in, same position every time. */}
            <Animated.View key={step} entering={FadeInDown.duration(300)} style={styles.stage}>
              <Text style={[styles.question, { color: FG.ink }]} accessibilityRole="header">
                {current.question}
              </Text>

              <View style={styles.artFrame}>
                <art.Illustration width={artWidth} height={ART_HEIGHT} />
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
                  secureTextEntry={current.secret && !showPw}
                  editable={!busy}
                  accessibilityLabelledBy={`label-${current.field}`}
                  accessibilityHint={current.helper}
                  style={[styles.input, { color: FG.ink }]}
                  {...current.input}
                />
                {current.secret && (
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
              {error ? (
                <Text style={[styles.note, { color: FG.red }]} accessibilityRole="alert">
                  {error}
                </Text>
              ) : (
                current.helper && (
                  <Text style={[styles.note, { color: FG.soft }]}>{current.helper}</Text>
                )
              )}

              <View style={styles.dots}>
                {STEPS.map((s, i) => (
                  <View
                    key={s.field}
                    style={[styles.dot, { backgroundColor: i === step ? FG.ink : FG.dotMuted }]}
                  />
                ))}
              </View>
            </Animated.View>

            <View style={[styles.spacer, styles.bottomSpacer]} />

            <Pressable
              onPress={advance}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={lastStep ? "Create account" : "Next"}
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
                  {lastStep ? "Create account" : "Next"}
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
