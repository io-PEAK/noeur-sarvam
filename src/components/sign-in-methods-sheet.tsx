import { GlassButton } from "@/components/ui/glass-button";
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/components/ui/app-text";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import {
  ChevronRight,
  CircleCheck,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Plus,
  ShieldCheck,
} from "lucide-react-native";
import { BackButton } from "@/components/ui/back-button";
import { Sheet } from "@/components/ui/sheet";
import { GoogleIcon } from "@/components/ui/google-icon";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast-provider";
import { useAuth } from "@/auth/AuthContext";
import { withMinDelay } from "@/lib/min-delay";
import { friendlyErrorMessage } from "@/lib/errors";
import { haptics, systemHaptics } from "@/lib/haptics";
import { useAppTheme } from "@/theme/theme-context";

import { TYPE } from "@/constants/typography";
const PASSWORD_MIN = 6;

type ViewName = "list" | "add-password" | "link-google";
type PaneName = Exclude<ViewName, "list">;

interface SignInMethodsSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Closes the sheet; the toast reports the result, so no callback to Settings is needed. */
  onDone: () => void;
}

/**
 * Connected sign-in methods. Google's address belongs to Google, so its row is read-only; the
 * escape hatch is adding the other method (a password for Google accounts, or Google for
 * password accounts). Both end on the same Firebase user, each keeping its own address.
 */
export function SignInMethodsSheet({
  visible,
  onClose,
  onDone,
}: SignInMethodsSheetProps) {
  const { colors: c } = useAppTheme();
  const { user, linkPassword, linkGoogle } = useAuth();
  const toast = useToast();
  const reduce = useReducedMotion();
  const [view, setView] = useState<ViewName>("list");
  // Stays set while Back plays, so the pushed page can slide out before it leaves the tree.
  const [paneView, setPaneView] = useState<PaneName | null>(null);
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The list stays in flow, so the sheet keeps one height; the pushed page slides over it.
  const shift = useSharedValue(0);
  const headerW = useSharedValue(0);
  const bodyW = useSharedValue(0);

  const listHeaderStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -shift.value * headerW.value }],
  }));
  const paneHeaderStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (1 - shift.value) * headerW.value }],
  }));
  const listBodyStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -shift.value * bodyW.value }],
  }));
  const paneBodyStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (1 - shift.value) * bodyW.value }],
  }));

  const google = user?.signInMethods.find((m) => m.id === "google.com") ?? null;
  const emailMethod = user?.signInMethods.find((m) => m.id === "password") ?? null;
  const accountEmail = user?.email ?? null;

  const go = (next: ViewName) => {
    haptics.select();
    if (next === "list") {
      setView("list");
    } else {
      setPaneView(next);
      setView(next);
      setPassword("");
      setReveal(false);
      setError(null);
    }
    const target = next === "list" ? 0 : 1;
    if (reduce) {
      shift.value = target;
      return;
    }
    shift.value = withTiming(target, {
      duration: 300,
      easing: Easing.out(Easing.cubic),
    });
  };

  const addPassword = async () => {
    if (busy) return;
    if (password.length < PASSWORD_MIN) {
      setError("Use at least 6 characters for your password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await withMinDelay(linkPassword(password), 600);
      systemHaptics.success();
      toast.success({
        title: "Password added",
        body: "You can now sign in with email and password.",
      });
      onDone();
    } catch (e) {
      setError(friendlyErrorMessage(e, "Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const connectGoogle = async () => {
    if (busy) return;
    if (!password) {
      setError("Enter your password to confirm.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await withMinDelay(linkGoogle(password), 600);
      systemHaptics.success();
      toast.success({
        title: "Google connected",
        body: "You can sign in with either method now.",
      });
      onDone();
    } catch (e) {
      setError(friendlyErrorMessage(e, "Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const subHeader = paneView ? (
    <View>
      <BackButton onPress={() => go("list")} label="Back to sign-in methods" size={50} />
      <Text
        style={[
          styles.heroTitle,
          paneView === "add-password" && styles.addPasswordTitle,
          { color: c.text },
        ]}
        accessibilityRole="header"
      >
        {paneView === "add-password" ? "Add a password" : "Connect Google"}
      </Text>
      {paneView === "link-google" ? (
        <Text style={[styles.heroSub, { color: c.textSecondary }]}>
          Sign in with either method
        </Text>
      ) : null}
    </View>
  ) : null;

  /**
   * The list's masthead: a quiet lock in its wash, then the title and its subtitle. It
   * replaces the default title block for the list only; the two form views keep theirs.
   */
  const listHeader = (
    <View>
      <View style={[styles.heroOrb, { backgroundColor: c.backgroundElement }]}>
        <Lock size={22} color={c.text} strokeWidth={2.3} />
      </View>
      <Text style={[styles.heroTitle, { color: c.text }]} accessibilityRole="header">
        Sign-in methods
      </Text>
      <Text style={[styles.heroSub, { color: c.textSecondary }]}>
        Ways to sign in to your Noeur account.
      </Text>
    </View>
  );

  const googleCard = (
    <MethodCard
      icon={<GoogleIcon size={20} />}
      title="Google"
      detail={google ? google.email ?? "Connected" : "Connect your Google account"}
      connected={!!google}
      onPress={google ? undefined : () => go("link-google")}
    />
  );

  const emailCard = (
    <MethodCard
      icon={<Mail size={19} color={c.text} strokeWidth={2.2} />}
      title="Email & password"
      detail={
        emailMethod ? emailMethod.email ?? accountEmail ?? "Connected" : undefined
      }
      note={emailMethod ? undefined : "Add a password so you can sign in without Google"}
      connected={!!emailMethod}
      onPress={emailMethod ? undefined : () => go("add-password")}
    />
  );

  const securityFooter = (
    <View style={styles.securityRuleRow}>
      <View style={[styles.securityRule, { backgroundColor: c.separator }]} />
      <ShieldCheck size={15} color={c.textSecondary} strokeWidth={2.1} />
      <Text style={[styles.securityLabel, { color: c.textSecondary }]}>
        Keep your account secure
      </Text>
      <View style={[styles.securityRule, { backgroundColor: c.separator }]} />
    </View>
  );

  const listBody = (
    <View>
      {/* Connected methods lead; the missing one reads as the next step, not the headline. */}
      {emailMethod && !google ? (
        <>
          {emailCard}
          {googleCard}
        </>
      ) : (
        <>
          {googleCard}
          {emailCard}
        </>
      )}

      {!google || !emailMethod ? (
        <Pressable
          onPress={() => go(google ? "add-password" : "link-google")}
          accessibilityRole="button"
          accessibilityLabel="Link another sign-in method. Add more options for easy access"
          style={({ pressed }) => [
            styles.addMethod,
            {
              backgroundColor: c.surface,
              borderColor: c.fieldBorder,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
        >
          <View style={[styles.addIcon, { backgroundColor: c.accentSoft }]}>
            <Plus size={19} color={c.text} strokeWidth={2.2} />
          </View>
          <View style={styles.addCopy}>
            <Text style={[styles.addText, { color: c.text }]}>
              Link another sign-in method
            </Text>
            <Text style={[styles.addSub, { color: c.textSecondary }]}>
              Add more options for easy access
            </Text>
          </View>
          <ChevronRight size={18} color={c.textTertiary} strokeWidth={2.2} />
        </Pressable>
      ) : null}
    </View>
  );

  const paneBody =
    paneView === "add-password" ? (
      <View>
        <Text style={[styles.lead, { color: c.textSecondary }]}>
          Add a password to sign in with{" "}
          <Text style={{ color: c.text, fontWeight: "600" }}>
            {accountEmail ?? "this account"}
          </Text>{" "}
          instead of Google. Google stays connected.
        </Text>

        <Text style={[styles.label, styles.addPasswordLabel, { color: c.textTertiary }]}>
          New Password
        </Text>
        <PasswordField
          value={password}
          onChange={(v) => {
            setPassword(v);
            setError(null);
          }}
          placeholder="At least 6 characters"
          accessibilityLabel="New password"
          reveal={reveal}
          onToggleReveal={() => setReveal((r) => !r)}
        />

        {!!error && (
          <Text style={[styles.error, { color: c.red }]} accessibilityRole="alert">
            {error}
          </Text>
        )}

        <GlassButton
          onPress={addPassword}
          disabled={busy || password.length < PASSWORD_MIN}
          accessibilityRole="button"
          accessibilityLabel="Add password"
          style={({ pressed }) => [
            styles.primary,
            styles.addPasswordButton,
            {
              backgroundColor: c.accent,
              opacity: busy || password.length < PASSWORD_MIN ? 0.5 : pressed ? 0.85 : 1,
            },
          ]}
        >
          {busy ? (
            <Spinner size="md" color={c.onAccentBlue} />
          ) : (
            <Text style={[styles.primaryText, { color: c.onAccentBlue }]}>Add password</Text>
          )}
        </GlassButton>
      </View>
    ) : paneView === "link-google" ? (
      <View>
        <Text style={[styles.lead, { color: c.textSecondary }]}>
          Confirm your password, then pick the Google account to connect. You can sign in
          with either method afterwards.
        </Text>

        <Text style={[styles.label, { color: c.textTertiary }]}>Current Password</Text>
        <PasswordField
          value={password}
          onChange={(v) => {
            setPassword(v);
            setError(null);
          }}
          placeholder="Your Noeur password"
          accessibilityLabel="Current password"
          reveal={reveal}
          onToggleReveal={() => setReveal((r) => !r)}
        />
        <Text style={[styles.hint, { color: c.textTertiary }]}>
          You’ll choose the Google account next.
        </Text>

        {!!error && (
          <Text style={[styles.error, { color: c.red }]} accessibilityRole="alert">
            {error}
          </Text>
        )}

        <GlassButton
          onPress={connectGoogle}
          disabled={busy || !password}
          accessibilityRole="button"
          accessibilityLabel="Continue with Google"
          style={({ pressed }) => [
            styles.primary,
            styles.googlePrimary,
            {
              backgroundColor: c.accent,
              opacity: busy || !password ? 0.5 : pressed ? 0.85 : 1,
            },
          ]}
        >
          {busy ? (
            <Spinner size="md" color={c.onAccentBlue} />
          ) : (
            <>
              <GoogleIcon size={19} />
              <Text style={[styles.primaryText, { color: c.onAccentBlue }]}>
                Continue with Google
              </Text>
            </>
          )}
        </GlassButton>
      </View>
    ) : null;

  // Resetting before the exit finishes swaps the open page out from under the close.
  const reset = () => {
    setView("list");
    setPaneView(null);
    setPassword("");
    setReveal(false);
    setError(null);
    setBusy(false);
    shift.value = 0;
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onClosed={reset}
      title={view === "add-password" ? "Add a password" : view === "link-google" ? "Connect Google" : "Sign-in methods"}
      header={
        <View
          style={styles.headerClip}
          onLayout={(e) => {
            headerW.value = e.nativeEvent.layout.width;
          }}
        >
          <Animated.View style={listHeaderStyle}>{listHeader}</Animated.View>
          {paneView ? (
            <Animated.View style={[styles.paneHeader, paneHeaderStyle]}>
              {subHeader}
            </Animated.View>
          ) : null}
        </View>
      }
      maxHeight="88%"
      scrollEnabled={view === "list"}
      scrollKey={view}
      footer={securityFooter}
    >
      <View
        style={styles.carousel}
        onLayout={(e) => {
          bodyW.value = e.nativeEvent.layout.width;
        }}
      >
        <Animated.View
          style={listBodyStyle}
          pointerEvents={view === "list" ? "auto" : "none"}
          accessibilityElementsHidden={view !== "list"}
          importantForAccessibility={view !== "list" ? "no-hide-descendants" : "auto"}
        >
          {listBody}
        </Animated.View>
        {paneView ? (
          <Animated.View
            style={[styles.paneBody, paneBodyStyle]}
            pointerEvents={view === "list" ? "none" : "auto"}
            accessibilityElementsHidden={view === "list"}
            importantForAccessibility={view === "list" ? "no-hide-descendants" : "auto"}
          >
            {paneBody}
          </Animated.View>
        ) : null}
      </View>
    </Sheet>
  );
}

function MethodCard({
  icon,
  title,
  detail,
  note,
  connected,
  onPress,
}: {
  icon: React.ReactNode;
  title: string;
  detail?: string;
  note?: string;
  connected: boolean;
  onPress?: () => void;
}) {
  const { colors: c } = useAppTheme();

  const content = (
    <>
      <View style={[styles.iconTile, { backgroundColor: c.accentSoft }]}>
        {icon}
      </View>
      <View style={styles.methodCopy}>
        <View style={styles.methodTitleRow}>
          <Text style={[styles.methodTitle, { color: c.text }]}>{title}</Text>
          <View
            style={[
              styles.badge,
              { backgroundColor: connected ? c.greenSoft : c.redSoft },
            ]}
          >
            {connected ? (
              <CircleCheck size={11} color={c.greenText} strokeWidth={2.6} />
            ) : null}
            <Text
              style={[
                styles.badgeText,
                { color: connected ? c.greenText : c.red },
              ]}
            >
              {connected ? "Connected" : "Not connected"}
            </Text>
          </View>
        </View>
        {detail ? (
          <Text
            style={[styles.methodDetail, { color: c.textSecondary }]}
            numberOfLines={2}
          >
            {detail}
          </Text>
        ) : null}
        {note ? (
          <Text style={[styles.methodNote, { color: c.textTertiary }]}>{note}</Text>
        ) : null}
      </View>
      {onPress ? (
        <ChevronRight
          size={18}
          color={c.textTertiary}
          strokeWidth={2.2}
          style={styles.chevron}
        />
      ) : null}
    </>
  );

  const cardStyle = [
    styles.method,
    {
      backgroundColor: connected ? c.greenSoft : c.surface,
      borderColor: connected ? "transparent" : c.separator,
    },
  ];

  if (!onPress) {
    return <View style={cardStyle}>{content}</View>;
  }

  return (
    <Pressable
      onPress={() => {
        haptics.light();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={
        note ? `${title}, not connected. ${note}` : `${title}, not connected`
      }
      style={({ pressed }) => [cardStyle, { opacity: pressed ? 0.75 : 1 }]}
    >
      {content}
    </Pressable>
  );
}

function PasswordField({
  value,
  onChange,
  placeholder,
  accessibilityLabel,
  reveal,
  onToggleReveal,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  accessibilityLabel: string;
  reveal: boolean;
  onToggleReveal: () => void;
}) {
  const { colors: c } = useAppTheme();
  return (
    <View
      style={[
        styles.field,
        { backgroundColor: c.background, borderColor: c.fieldBorder },
      ]}
    >
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={c.textTertiary}
        secureTextEntry={!reveal}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={accessibilityLabel}
        style={[styles.input, { color: c.text }]}
      />
      <Pressable
        onPress={onToggleReveal}
        accessibilityRole="button"
        accessibilityLabel={reveal ? "Hide password" : "Show password"}
        hitSlop={8}
        style={({ pressed }) => [styles.eye, { opacity: pressed ? 0.6 : 1 }]}
      >
        {reveal ? (
          <EyeOff size={18} color={c.textSecondary} strokeWidth={2.2} />
        ) : (
          <Eye size={18} color={c.textSecondary} strokeWidth={2.2} />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  heroOrb: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: -0.4,
    lineHeight: 27,
    marginTop: 14,
  },
  heroSub: { fontSize: 13, fontWeight: "500", marginTop: 3 },
  // The pane header is absolute; the clip's height comes from the list header, so this only shifts the title.
  addPasswordTitle: { marginTop: 26 },
  method: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    padding: 14,
    marginTop: 10,
  },
  iconTile: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  methodCopy: { flex: 1, minWidth: 0 },
  methodTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  methodTitle: { flex: 1, fontSize: 15, fontWeight: "600" },
  chevron: { alignSelf: "center", flexShrink: 0 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    flexShrink: 0,
  },
  badgeText: { fontSize: 11, fontWeight: "600" },
  methodDetail: { fontSize: 13, fontWeight: "500", marginTop: 3 },
  methodNote: {
    fontSize: 11.5,
    fontWeight: "400",
    marginTop: 2,
    lineHeight: 16,
  },
  addMethod: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 22,
    padding: 14,
    marginTop: 12,
  },
  addIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  addCopy: { flex: 1, minWidth: 0 },
  addText: { ...TYPE.action },
  addSub: { fontSize: 11.5, fontWeight: "400", marginTop: 2 },
  securityRuleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  securityRule: { flex: 1, height: StyleSheet.hairlineWidth },
  securityLabel: { fontSize: 12.5, fontWeight: "500" },
  headerClip: { overflow: "hidden" },
  paneHeader: { position: "absolute", top: 0, left: 0, right: 0 },
  carousel: { overflow: "hidden" },
  paneBody: { position: "absolute", top: 0, left: 0, right: 0 },
  lead: { fontSize: 13.5, fontWeight: "400", lineHeight: 20 },
  label: {
    fontSize: 11.5,
    fontWeight: "600",
    letterSpacing: 0.6,
    marginTop: 18,
    marginBottom: 8,
  },
  addPasswordLabel: { marginTop: 30 },
  addPasswordButton: { marginTop: 28 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 16,
    overflow: "hidden",
  },
  input: {
    flex: 1,
    height: 50,
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: "500",
  },
  eye: { width: 46, height: 50, alignItems: "center", justifyContent: "center" },
  hint: { fontSize: 11.5, fontWeight: "400", lineHeight: 16, marginTop: 8 },
  error: { fontSize: 12.5, fontWeight: "500", lineHeight: 18, marginTop: 12 },
  primary: {
    flexDirection: "row",
    gap: 8,
    marginTop: 18,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
  },
  googlePrimary: { gap: 10 },
  primaryText: { fontSize: 15, fontWeight: "600" },
});
