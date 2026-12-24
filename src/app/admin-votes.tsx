import StandardScreen from "@/components/standard/admin-votes";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { GlassFace } from "@/components/ui/liquid-glass";
import { PageWash } from "@/components/ui/screen";
import { CircleAlert, RefreshCw, WifiOff } from "lucide-react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useAuth } from "@/auth/AuthContext";
import { useReduceMotion } from "@/components/ui/ai-status";
import { BackButton } from "@/components/ui/back-button";
import { ClipViewport, useClipInset } from "@/components/ui/clip-viewport";
import { RingedCard } from "@/components/ui/ringed-card";
import { Spinner } from "@/components/ui/spinner";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";
import { HELP_ARTICLES, HELP_TOPIC_LABEL } from "@/data/help-articles";
import { isAdminEmail } from "@/lib/admin";
import { fetchHelpfulVotes, type HelpfulVoteReport } from "@/lib/feedback";
import { haptics } from "@/lib/haptics";
import { useAppTheme } from "@/theme/theme-context";
import { TYPE } from "@/constants/typography";

/** The FAQ report: Yes/No per help article, read only by the admin email. */
function AdminVotesScreen() {
  const { colors: c } = useAppTheme();
  const { user, getIdToken } = useAuth();
  const clipInset = useClipInset();
  const scrollRef = useRef<ScrollView>(null);
  const [tab, setTab] = useState<"votes" | "people">("votes");
  const [report, setReport] = useState<HelpfulVoteReport | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const admin = isAdminEmail(user?.email);
  const reduce = useReduceMotion();
  const at = useSharedValue(0);

  useEffect(() => {
    const index = tab === "votes" ? 0 : 1;
    at.value = reduce
      ? index
      : withTiming(index, { duration: 220, easing: Easing.out(Easing.cubic) });
  }, [at, reduce, tab]);

  const pillStyle = useAnimatedStyle(() => ({
    left: `${at.value * 50}%`,
    width: "50%",
  }));

  // A tab navigator has no back stack, so router.back() opens Home.
  const close = useCallback(() => {
    router.replace("/settings");
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [close]);

  const readVotes = useCallback(async () => {
    const token = await getIdToken();
    return fetchHelpfulVotes(token);
  }, [getIdToken]);

  const load = useCallback(async () => {
    try {
      const data = await readVotes();
      setReport(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t load the votes. Try again.");
    }
  }, [readVotes]);

  useEffect(() => {
    if (!admin) return;
    let active = true;
    void readVotes()
      .then((data) => {
        if (!active) return;
        setReport(data);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Couldn’t load the votes. Try again.");
      });
    return () => {
      active = false;
    };
  }, [admin, readVotes]);

  const refresh = () => {
    haptics.light();
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  };

  const rows = useMemo(() => {
    const counts = new Map((report?.votes ?? []).map((vote) => [vote.articleId, vote]));
    return HELP_ARTICLES.map((article) => {
      const count = counts.get(article.id);
      const up = count?.up ?? 0;
      const down = count?.down ?? 0;
      return { article, up, down, net: up - down, volume: up + down };
    }).sort(
      (a, b) =>
        b.net - a.net ||
        b.volume - a.volume ||
        a.article.title.localeCompare(b.article.title),
    );
  }, [report]);

  const voters = useMemo(() => {
    const byId = new Map(HELP_ARTICLES.map((article) => [article.id, article]));
    return (report?.voters ?? [])
      .map((voter) => ({
        ...voter,
        votes: voter.votes
          .filter((vote) => byId.has(vote.articleId))
          .sort((a, b) =>
            (byId.get(a.articleId)?.title ?? "").localeCompare(
              byId.get(b.articleId)?.title ?? "",
            ),
          )
          .map((vote) => ({
            ...vote,
            title: byId.get(vote.articleId)?.title ?? vote.articleId,
          })),
      }))
      .filter((voter) => voter.votes.length > 0);
  }, [report]);

  /** Network-level failures share one icon and headline; server messages keep their own copy. */
  const offlineError =
    !!error && (error.startsWith("No connection") || error.startsWith("That took too long"));

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      <PageWash />
      <SafeAreaView style={styles.flex} edges={["top", "left", "right"]}>
        <View style={styles.topBar}>
          <BackButton
            onPress={close}
          />
          <Text style={[styles.topTitle, { color: c.text }]} accessibilityRole="header">
            FAQ votes
          </Text>
          <View style={styles.circle} />
        </View>

        <ClipViewport style={[styles.flex, { marginHorizontal: clipInset }]}>
          <ScrollView
            ref={scrollRef}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.scroll, !report && styles.scrollCenter]}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refresh}
                tintColor={c.textSecondary}
                colors={[c.text]}
                progressBackgroundColor={c.surface}
              />
            }
          >
            {!admin ? (
              <RingedCard
                radius={22}
                color={c.hairline}
                style={[styles.card, styles.gate, { backgroundColor: c.surface }]}
              >
                <GlassFace radius={22} />
                <Text style={[styles.gateTitle, { color: c.text }]}>Admins only</Text>
                <Text style={[styles.gateBody, { color: c.textSecondary }]}>
                  {"This report isn’t available for this account."}
                </Text>
              </RingedCard>
            ) : error && !report ? (
              <View style={styles.errorState}>
                <View style={[styles.errorArt, { backgroundColor: c.redSoft }]}>
                  {offlineError ? (
                    <WifiOff size={38} color={c.red} strokeWidth={2} />
                  ) : (
                    <CircleAlert size={38} color={c.red} strokeWidth={2} />
                  )}
                </View>
                <Text
                  style={[styles.errorTitle, { color: c.text }]}
                  accessibilityRole="header"
                >
                  {offlineError ? "No connection" : "Couldn’t load votes"}
                </Text>
                <Text
                  style={[styles.errorBody, { color: c.textSecondary }]}
                  accessibilityRole="alert"
                >
                  {offlineError
                    ? "Check your internet connection and try again."
                    : error}
                </Text>
                <GlassButton
                  onPress={() => {
                    haptics.light();
                    setError(null);
                    void load();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Try again"
                  style={({ pressed }) => [
                    styles.errorBtn,
                    { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <RefreshCw size={17} color={c.onAccentBlue} strokeWidth={2.4} />
                  <Text style={[styles.errorBtnText, { color: c.onAccentBlue }]}>Try again</Text>
                </GlassButton>
              </View>
            ) : !report ? (
              <View style={styles.loading}>
                <Spinner size="xl" color={c.textSecondary} />
              </View>
            ) : (
              <>
                <View
                  accessibilityRole="tablist"
                  style={[
                    styles.segments,
                    { backgroundColor: c.iconGlass, boxShadow: c.cardShadow },
                  ]}
                >
                  <GlassFace kind="pill" radius={21} />
                  <View pointerEvents="none" style={styles.segmentRail}>
                    <Animated.View
                      style={[styles.segmentPill, { backgroundColor: c.accentBlue, boxShadow: c.pillShadow }, pillStyle]}
                    >
                      <GlassFace kind="action" radius={999} />
                    </Animated.View>
                  </View>
                  {(["votes", "people"] as const).map((key) => {
                    const selected = tab === key;
                    return (
                      <Pressable
                        key={key}
                        onPress={() => {
                          if (selected) return;
                          haptics.select();
                          setTab(key);
                          scrollRef.current?.scrollTo({ y: 0, animated: false });
                        }}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                        style={styles.segment}
                      >
                        <Text
                          style={[
                            styles.segmentLabel,
                            {
                              color: selected ? c.onAccentBlue : c.textSecondary,
                            },
                          ]}
                        >
                          {key === "votes" ? "Votes" : "People"}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {error ? (
                  <Text style={[styles.banner, { color: c.red }]}>{error}</Text>
                ) : null}

                {tab === "votes" ? (
                  <>
                    <View style={styles.sectionHead}>
                      <Text style={[styles.sectionTitle, { color: c.text }]}>Articles</Text>
                      <Text style={[styles.sectionMeta, { color: c.textSecondary }]}>
                        {rows.length} articles · {report.total} votes
                      </Text>
                    </View>

                    <RingedCard
                      radius={22}
                      color={c.hairline}
                      style={[styles.card, { backgroundColor: c.surface }]}
                    >
                      <GlassFace radius={22} />
                      {rows.map((row, index) => {
                        const netColor =
                          row.net > 0 ? c.greenText : row.net < 0 ? c.red : c.textTertiary;
                        return (
                          <View key={row.article.id}>
                            {index > 0 ? (
                              <View style={[styles.divider, { backgroundColor: c.separator }]} />
                            ) : null}
                            <View
                              style={styles.articleRow}
                              accessible
                              accessibilityLabel={`${row.article.title}: ${row.up} yes, ${row.down} no, net ${row.net}`}
                            >
                              <View style={styles.articleText}>
                                <Text style={[styles.articleTitle, { color: c.text }]}>
                                  {row.article.title}
                                </Text>
                                <Text style={[styles.articleMeta, { color: c.textSecondary }]}>
                                  {HELP_TOPIC_LABEL[row.article.topic]} · {row.up} yes · {row.down} no
                                </Text>
                              </View>
                              <Text style={[styles.net, { color: netColor }]}>
                                {row.net > 0 ? `+${row.net}` : row.net}
                              </Text>
                            </View>
                          </View>
                        );
                      })}
                    </RingedCard>
                  </>
                ) : (
                  <>
                    <View style={styles.sectionHead}>
                      <Text style={[styles.sectionTitle, { color: c.text }]}>People</Text>
                      <Text style={[styles.sectionMeta, { color: c.textSecondary }]}>
                        {report.people} {report.people === 1 ? "person" : "people"}
                      </Text>
                    </View>

                    {voters.length === 0 ? (
                      <RingedCard
                        radius={22}
                        color={c.hairline}
                        style={[styles.card, styles.gate, { backgroundColor: c.surface }]}
                      >
                        <GlassFace radius={22} />
                        <Text style={[styles.gateTitle, { color: c.text }]}>No votes yet</Text>
                        <Text style={[styles.gateBody, { color: c.textSecondary }]}>
                          Votes appear here after someone taps Yes or No while signed in.
                        </Text>
                      </RingedCard>
                    ) : (
                      voters.map((voter) => (
                        <RingedCard
                          key={voter.uid}
                          radius={22}
                          color={c.hairline}
                          style={[styles.card, styles.voterCard, { backgroundColor: c.surface }]}
                        >
                          <GlassFace radius={22} />
                          <View style={styles.voterHead}>
                            <Text
                              numberOfLines={1}
                              ellipsizeMode="middle"
                              style={[styles.voterEmail, { color: c.text }]}
                            >
                              {voter.email || "Signed-in account"}
                            </Text>
                            <Text style={[styles.voterMeta, { color: c.textSecondary }]}>
                              {voter.votes.length} {voter.votes.length === 1 ? "vote" : "votes"}
                            </Text>
                          </View>
                          {voter.votes.map((vote, index) => (
                            <View
                              key={vote.articleId}
                              style={[
                                styles.voteRow,
                                index > 0 && {
                                  borderTopWidth: StyleSheet.hairlineWidth,
                                  borderTopColor: c.separator,
                                },
                              ]}
                            >
                              <Text
                                numberOfLines={2}
                                style={[styles.voteTitle, { color: c.text }]}
                              >
                                {vote.title}
                              </Text>
                              <Text
                                style={[
                                  styles.voteValue,
                                  { color: vote.vote === "up" ? c.greenText : c.red },
                                ]}
                              >
                                {vote.vote === "up" ? "Yes" : "No"}
                              </Text>
                            </View>
                          ))}
                        </RingedCard>
                      ))
                    )}
                  </>
                )}
              </>
            )}
          </ScrollView>
        </ClipViewport>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 12,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  topTitle: { ...TYPE.topBarTitle },
  circle: { width: HEADER_BUTTON_SIZE, height: HEADER_BUTTON_SIZE },
  scroll: {
    paddingTop: 10,
    paddingBottom: 48,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  scrollCenter: { flexGrow: 1, justifyContent: "center" },
  card: { borderRadius: 22, overflow: "hidden" },
  segments: {
    flexDirection: "row",
    padding: 3,
    minHeight: 42,
    borderRadius: 22,
    marginBottom: 24,
  },
  segmentRail: { position: "absolute", left: 3, right: 3, top: 3, bottom: 3 },
  segmentPill: { position: "absolute", top: 0, bottom: 0, borderRadius: 19 },
  segment: {
    flex: 1,
    minHeight: 36,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
    zIndex: 1,
  },
  segmentLabel: { fontSize: 13.5, fontWeight: "600", letterSpacing: -0.15 },
  sectionHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
  sectionMeta: { ...TYPE.meta },
  articleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  articleText: { flex: 1, minWidth: 0, gap: 3 },
  articleTitle: { fontSize: 14.5, fontWeight: "600", letterSpacing: -0.15 },
  articleMeta: { fontSize: 12, fontWeight: "500" },
  net: {
    minWidth: 36,
    textAlign: "right",
    fontSize: 17,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 16 },
  voterCard: { paddingVertical: 6, marginBottom: 12 },
  voterHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  voterEmail: { flex: 1, fontSize: 14, fontWeight: "700", letterSpacing: -0.15 },
  voterMeta: { fontSize: 11.5, fontWeight: "600" },
  voteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 9,
    paddingHorizontal: 16,
  },
  voteTitle: { flex: 1, fontSize: 13.5, lineHeight: 18 },
  voteValue: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  banner: { marginBottom: 14, paddingHorizontal: 4, fontSize: 12.5, lineHeight: 18 },
  loading: { alignItems: "center", justifyContent: "center" },
  gate: { padding: 22, gap: 8 },
  gateTitle: { ...TYPE.dialogTitle },
  gateBody: { fontSize: 14, lineHeight: 20 },
  errorState: {
    width: "100%",
    maxWidth: 400,
    alignSelf: "center",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  errorArt: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  errorTitle: { ...TYPE.emptyTitle, fontSize: 20 },
  errorBody: { ...TYPE.emptyBody, marginTop: 8, maxWidth: 280 },
  errorBtn: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 52,
    borderRadius: 26,
    marginTop: 24,
  },
  errorBtnText: { fontSize: 15.5, fontWeight: "700" },
});

export default function ThemedScreen() {
  const { colors } = useAppTheme();
  return colors.glass ? <AdminVotesScreen /> : <StandardScreen />;
}
