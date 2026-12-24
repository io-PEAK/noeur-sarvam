import React, { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/app-text";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { FadeInDown } from "react-native-reanimated";
import { CircleAlert, LogOut } from "lucide-react-native";
import { useAuth, type SignedOutNotice } from "@/auth/AuthContext";
import { AUTH_T as FG, SERIF, SERIF_ITALIC, BODY, BODY_SEMI } from "@/auth/auth-tokens";
import { BrandMark } from "@/components/brand-mark";
import { GoogleIcon } from "@/components/ui/google-icon";
import { Spinner } from "@/components/ui/spinner";
import { useToastInk } from "@/components/ui/toast";
import { useToast } from "@/components/ui/toast-provider";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { withMinDelay } from "@/lib/min-delay";

const LEGAL = "https://noeur.pages.dev";

export function GetStartedScreen({
  signedOutNotice,
  onOpenForm,
}: {
  /** Set when Firebase ended a session the app didn't end; explains the sign-out. */
  signedOutNotice?: SignedOutNotice | null;
  onOpenForm: (tab: "in" | "up") => void;
}) {
  const { signInWithGoogle } = useAuth();
  const { info, success, error: errorInk } = useToastInk();
  const toast = useToast();
  const [googleBusy, setGoogleBusy] = useState(false);
  const noticeShown = useRef(false);

  const showError = useCallback(
    (message: string) => {
      toast.show({
        title: "Couldn’t continue",
        body: message,
        icon: <CircleAlert size={15} color={errorInk} strokeWidth={2.1} />,
        duration: 3900,
        // The welcome screen has no tab dock, so notices appear at the top.
        placement: "top",
      });
    },
    [toast, errorInk],
  );

  // Shows the signed-out notice once per mount; the stored record is kept for the next launch.
  useEffect(() => {
    if (!signedOutNotice || noticeShown.current) return;
    noticeShown.current = true;
    toast.show({
      title: signedOutNotice.email ? "Email updated" : "Signed out",
      body: signedOutNotice.email
        ? "Log in again with your new address."
        : "Log in again to continue.",
      icon: signedOutNotice.email ? (
        <VerifiedBadge size={15} color={success} />
      ) : (
        <LogOut size={15} color={info} strokeWidth={2} />
      ),
      duration: 5200,
      placement: "top",
    });
  }, [signedOutNotice, toast, info, success]);

  const openLegal = (path: string) => {
    void Linking.openURL(`${LEGAL}/${path}`).catch(() => {
      showError("Couldn’t open that link. Check your connection and try again.");
    });
  };

  const runGoogle = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    try {
      await withMinDelay(signInWithGoogle(), 600);
    } catch (e) {
      const code = String((e as { code?: unknown } | null)?.code ?? "");
      const message = e instanceof Error ? e.message : "";
      // Provider codes vary in casing and aren't user-facing; match the combined code + message text.
      const raw = `${code} ${message}`.toLowerCase();
      const cancelled = raw.includes("cancel");
      const offline =
        raw.includes("network") ||
        raw.includes("connection") ||
        raw.includes("offline") ||
        raw.includes("unreachable");
      if (!cancelled) {
        showError(
          offline ? "Check your connection and try again." : "Something went wrong. Try again.",
        );
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      {/* Sky gradient used on the welcome screen. */}
      <LinearGradient colors={[FG.sky, FG.haze, FG.pale]} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
        {/* Grows and scrolls: tall phones get the generous spacing, short ones scroll it. */}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.grow} showsVerticalScrollIndicator={false}>
          {/* Same entrance as login's stage; returning from the form eases in instead of snapping. */}
          <Animated.View entering={FadeInDown.duration(300)} style={styles.col}>
            <View style={[styles.spacer, styles.topSpacer]} />

            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <BrandMark size={72} color="#0B0C10" duration={12000} />
            </View>

            {/* Italic wordmark in the headline's serif family. */}
            <Text style={[styles.brand, { color: FG.ink }]} accessibilityLabel="noeur">
              noeur
            </Text>

            <Text style={[styles.headline, { color: FG.ink }]} accessibilityRole="header">
              Wellbeing,{"\n"}in your rhythm.
            </Text>
            {/* The first sentence fits the narrowest phone (295pt in a 304pt column) so it never wraps. */}
            <Text style={[styles.sub, { color: FG.slate }]}>
              Meals, water and rest in one calm place.{"\n"}Small steps to feeling more like you.
            </Text>

            <View style={[styles.spacer, styles.midSpacer]} />

            <Pressable
              onPress={runGoogle}
              disabled={googleBusy}
              accessibilityRole="button"
              accessibilityState={{ busy: googleBusy }}
              accessibilityLabel="Continue with Google"
              style={({ pressed }) => [
                styles.socialBtn,
                {
                  backgroundColor: googleBusy ? FG.pressedFill : pressed ? FG.pressedFill : "#FFFFFF",
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              {googleBusy ? (
                <Spinner size="md" color={FG.brand} />
              ) : (
                <>
                  <GoogleIcon size={20} />
                  <Text style={[styles.socialText, { color: FG.brand }]}>Continue with Google</Text>
                </>
              )}
            </Pressable>

            <Pressable
              onPress={() => onOpenForm("up")}
              accessibilityRole="button"
              accessibilityLabel="Create account"
              style={({ pressed }) => [
                styles.secondaryBtn,
                {
                  backgroundColor: pressed ? FG.inkHover : FG.ink,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              <Text style={[styles.secondaryText, { color: "#FFFFFF" }]}>Create account</Text>
            </Pressable>

            <Pressable
              onPress={() => onOpenForm("in")}
              accessibilityRole="button"
              accessibilityLabel="Log in to an existing account"
              style={({ pressed }) => [styles.loginRow, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Text style={[styles.loginText, { color: FG.ink }]}>
                Already have an account? <Text style={[styles.loginLink, { color: FG.ink }]}>Log in</Text>
              </Text>
            </Pressable>

            <View style={[styles.spacer, styles.preLegalSpacer]} />

            <View style={styles.footerWrap}>
              <Text style={[styles.legalText, { color: FG.soft }]}>
                By continuing, you agree to our{"\n"}
                <Text
                  onPress={() => openLegal("terms")}
                  style={[styles.legalLink, { color: FG.ink }]}
                >
                  Terms
                </Text>
                {" and "}
                <Text
                  onPress={() => openLegal("privacy")}
                  style={[styles.legalLink, { color: FG.ink }]}
                >
                  Privacy Policy
                </Text>
                .
              </Text>
            </View>

            <View style={[styles.spacer, styles.bottomSpacer]} />
          </Animated.View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: FG.pale },
  grow: { flexGrow: 1 },
  col: { flex: 1, paddingHorizontal: 28, alignItems: "center" },
  spacer: { alignSelf: "stretch" },
  // Flex shares place the screen: most air above the mark, some above the actions, rest below legal.
  topSpacer: { flex: 2.5, minHeight: 28 },
  midSpacer: { flex: 1, minHeight: 40 },
  // The gap between the actions and the legal line.
  preLegalSpacer: { flex: 0.85, minHeight: 0 },
  bottomSpacer: { flex: 0.65, minHeight: 20 },
  brand: {
    fontFamily: SERIF_ITALIC,
    fontSize: 48,
    lineHeight: 55,
    marginTop: 2,
  },
  headline: {
    fontFamily: SERIF,
    fontSize: 33,
    lineHeight: 38,
    textAlign: "center",
    marginTop: 54,
  },
  sub: {
    fontFamily: BODY,
    fontSize: 15.5,
    lineHeight: 24,
    textAlign: "center",
    marginTop: 16,
  },
  socialBtn: {
    alignSelf: "stretch",
    height: 56,
    borderRadius: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    // Shadow lifts the white pill off the gradient.
    boxShadow: "0 10px 24px -10px rgba(23, 32, 48, 0.14)",
  },
  socialText: { fontFamily: BODY_SEMI, fontSize: 15.5 },
  secondaryBtn: {
    alignSelf: "stretch",
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  secondaryText: { fontFamily: BODY_SEMI, fontSize: 15.5 },
  loginRow: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
    paddingHorizontal: 12,
  },
  loginText: { fontFamily: BODY, fontSize: 14.5 },
  loginLink: { fontFamily: BODY_SEMI, fontSize: 14.5 },
  footerWrap: {
    alignSelf: "stretch",
    marginTop: 22,
    paddingTop: 4,
    paddingBottom: 10,
    alignItems: "center",
  },
  legalText: { fontFamily: BODY, fontSize: 13, lineHeight: 19, textAlign: "center" },
  legalLink: { fontFamily: BODY_SEMI },
});
