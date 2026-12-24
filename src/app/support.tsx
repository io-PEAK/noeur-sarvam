import StandardScreen from "@/components/standard/support";
import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text, TextInput } from "@/components/ui/app-text";
import { router } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ChevronRight,
  Clock,
  CreditCard,
  FileText,
  Info,
  Lightbulb,
  Search,
  ThumbsDown,
  ThumbsUp,
  User,
  Utensils,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react-native";
import Animated, {
  Easing,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useAuth } from "@/auth/AuthContext";
import { BackButton } from "@/components/ui/back-button";
import { FoodImage } from "@/components/ui/food-image";
import { PickSurface } from "@/components/ui/pick-surface";
import { RingedCard } from "@/components/ui/ringed-card";
import { ClipViewport, PAGE_RADIUS, useClipInset } from "@/components/ui/clip-viewport";
import { PageWash } from "@/components/ui/screen";
import { Toggle } from "@/components/ui/toggle";
import { useToast } from "@/components/ui/toast-provider";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";
import { TYPE } from "@/constants/typography";
import { dismissKeyboard, useKeyboardHeight } from "@/hooks/use-keyboard-height";
import {
  HELP_ARTICLES,
  HELP_SHORTCUTS,
  HELP_TOPIC_LABEL,
  POPULAR_IDS,
  articlePlain,
  helpArticle,
  topicCount,
  type HelpArticle,
  type HelpTopic,
} from "@/data/help-articles";
import { LOCAL_KEYS } from "@/data/local-data";
import { SUPPORT_TOPICS, sendHelpfulVote, sendSupport } from "@/lib/feedback";
import { haptics } from "@/lib/haptics";
import { useAppTheme } from "@/theme/theme-context";

/** Help articles stay on this screen, and the note still mails the support inbox. */
const VERSION = Constants.expoConfig?.version ?? "1.2.0";

const BUG_WHERE = ["Chat", "Logging", "Plans", "Settings"] as const;
const ACCOUNT_REASONS = ["Can’t sign in", "Change email", "Delete account", "Other"] as const;
const BILLING_ASKS = ["I want to pay", "Ask about Pro", "Other"] as const;

const TOPIC_LEAD: Record<Exclude<(typeof SUPPORT_TOPICS)[number], "Account">, string> = {
  Bug: "Where it broke, and what you saw.",
  "Missing food": "The dish name is enough to start.",
  Billing: "Pro and Max are not for sale yet.",
};

const ARTICLE_ICON: Record<string, LucideIcon> = {
  portions: FileText,
  limits: Clock,
  missing: Search,
  pro: CreditCard,
};

const TOPIC_ICON: Record<HelpTopic, LucideIcon> = {
  Logging: Utensils,
  Limits: Zap,
  Account: User,
  Billing: CreditCard,
};

type Page = "form" | "library" | "topic" | "article";

const PAGE_MS = 320;

function pageEnter(width: number) {
  "worklet";
  return {
    initialValues: { transform: [{ translateX: width }] },
    animations: {
      transform: [{ translateX: withTiming(0, { duration: PAGE_MS, easing: Easing.out(Easing.cubic) }) }],
    },
  };
}

const SEND_LABEL: Record<(typeof SUPPORT_TOPICS)[number], string> = {
  Bug: "Send bug report",
  "Missing food": "Report this food",
  Account: "Send account note",
  Billing: "Send billing note",
};

function composeNote(input: {
  topic: (typeof SUPPORT_TOPICS)[number] | null;
  where: string | null;
  what: string;
  steps: string;
  foodName: string;
  foodWrote: string;
  accountReason: string | null;
  accountNote: string;
  billingAsk: string | null;
  billingNote: string;
}): string {
  const line = (label: string, value: string) => (value.trim() ? `${label}: ${value.trim()}` : "");
  if (input.topic === "Bug") {
    if (!input.what.trim()) return "";
    return [line("Where", input.where ?? ""), line("What went wrong", input.what), line("Steps", input.steps)]
      .filter(Boolean)
      .join("\n");
  }
  if (input.topic === "Missing food") {
    if (!input.foodName.trim()) return "";
    return [line("Dish", input.foodName), line("Typed as", input.foodWrote)].filter(Boolean).join("\n");
  }
  if (input.topic === "Account") {
    if (!input.accountReason || !input.accountNote.trim()) return "";
    return [line("Reason", input.accountReason), line("Note", input.accountNote)].filter(Boolean).join("\n");
  }
  if (input.topic === "Billing") {
    if (!input.billingAsk || !input.billingNote.trim()) return "";
    return [line("Ask", input.billingAsk), line("Note", input.billingNote)].filter(Boolean).join("\n");
  }
  return "";
}

function deviceFacts(): { version: string; os: string; model: string } {
  if (Platform.OS === "ios") {
    const ios = Constants.platform?.ios;
    return {
      version: VERSION,
      os: `iOS ${ios?.systemVersion ?? Platform.Version}`,
      model: ios?.model ?? "iPhone",
    };
  }
  if (Platform.OS === "android") {
    const info = Platform.constants as { Manufacturer?: string; Model?: string };
    const model = [info.Manufacturer, info.Model].filter(Boolean).join(" ");
    return { version: VERSION, os: `Android ${Platform.Version}`, model: model || "Android" };
  }
  return { version: VERSION, os: Platform.OS, model: Platform.OS };
}

function ChoiceRow({
  options,
  value,
  onChange,
}: {
  options: readonly string[];
  value: string | null;
  onChange: (next: string) => void;
}) {
  const { colors: c } = useAppTheme();
  return (
    <View style={styles.choiceRow}>
      {options.map((item) => {
        const on = value === item;
        return (
          <PickSurface
            key={item}
            selected={on}
            onPress={() => {
              haptics.light();
              onChange(item);
            }}
            accessibilityLabel={item}
            style={styles.chip}
            idleColor={c.background}
            checkSize={18}
            checkTop={-4}
            checkRight={-4}
          >
            <Text style={[styles.chipText, { color: on ? c.onAccent : c.text }]}>{item}</Text>
          </PickSurface>
        );
      })}
    </View>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  onClearError,
  single = false,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  onClearError: () => void;
  single?: boolean;
}) {
  const { colors: c } = useAppTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: c.text }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={(next) => {
          onChange(next);
          onClearError();
        }}
        placeholder={placeholder}
        placeholderTextColor={c.textTertiary}
        multiline={!single}
        maxLength={500}
        style={[
          styles.input,
          single && styles.inputSingle,
          { color: c.text, backgroundColor: c.fieldFill },
        ]}
      />
    </View>
  );
}

function HelpSearch({
  value,
  onChange,
  placeholder,
  boxed = false,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  boxed?: boolean;
}) {
  const { colors: c } = useAppTheme();
  return (
    <View
      style={[
        styles.search,
        boxed && styles.searchBoxed,
        { backgroundColor: boxed ? c.background : c.surface, borderColor: c.separator },
      ]}
    >
      <Search size={18} color={c.textTertiary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={c.textTertiary}
        accessibilityLabel={placeholder}
        autoCorrect={false}
        returnKeyType="search"
        style={[styles.searchInput, { color: c.text }]}
      />
      {value ? (
        <GlassButton
          onPress={() => onChange("")}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={10}
          style={({ pressed }) => [
            styles.clearBtn,
            { backgroundColor: c.accent, opacity: pressed ? 0.75 : 1 },
          ]}
        >
          <X size={11} color={c.onAccentBlue} strokeWidth={3} />
        </GlassButton>
      ) : null}
    </View>
  );
}

function articleIcon(article: HelpArticle): LucideIcon {
  return ARTICLE_ICON[article.id] ?? TOPIC_ICON[article.topic];
}

function ArticleRows({
  items,
  onOpen,
  timeOnly = false,
}: {
  items: HelpArticle[];
  onOpen: (id: string) => void;
  /** Inside one topic the row only needs the read time. */
  timeOnly?: boolean;
}) {
  const { colors: c } = useAppTheme();
  return (
    <RingedCard radius={24} color={c.separator} style={[styles.card, { backgroundColor: c.surface }]}>
      {items.map((item, index) => {
        const Icon = timeOnly ? FileText : articleIcon(item);
        return (
          <View key={item.id}>
            {index > 0 ? <View style={[styles.hairline, { backgroundColor: c.separator }]} /> : null}
            <Pressable
              onPress={() => {
                haptics.light();
                onOpen(item.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={item.title}
              style={styles.articleRow}
            >
              <View style={[styles.iconWell, { backgroundColor: c.backgroundElement }]}>
                <Icon size={18} color={c.textSecondary} strokeWidth={2} />
              </View>
              <View style={styles.articleCopy}>
                <Text style={[styles.articleTitle, { color: c.text }]} numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={[styles.articleMeta, { color: c.textSecondary }]} numberOfLines={1}>
                  {timeOnly ? `${item.minutes} min read` : `${item.topic} · ${item.minutes} min read`}
                </Text>
              </View>
              <ChevronRight size={16} color={c.textTertiary} strokeWidth={2.2} />
            </Pressable>
          </View>
        );
      })}
    </RingedCard>
  );
}

function ArticleBody({
  article,
  vote,
  onVote,
  onLibrary,
  onTopic,
}: {
  article: HelpArticle;
  vote: "up" | "down" | null;
  onVote: (next: "up" | "down") => void;
  onLibrary: () => void;
  onTopic: () => void;
}) {
  const { colors: c } = useAppTheme();
  const up = vote === "up";
  const down = vote === "down";
  return (
    <View>
      <View style={styles.crumb}>
        <Pressable onPress={onLibrary} accessibilityRole="button" accessibilityLabel="Help articles" hitSlop={8}>
          <Text style={[styles.crumbLink, { color: c.text }]}>Help articles</Text>
        </Pressable>
        <ChevronRight size={14} color={c.textTertiary} strokeWidth={2.2} />
        <Pressable onPress={onTopic} accessibilityRole="button" accessibilityLabel={HELP_TOPIC_LABEL[article.topic]} hitSlop={8}>
          <Text style={[styles.crumbLink, { color: c.text }]} numberOfLines={1}>
            {HELP_TOPIC_LABEL[article.topic]}
          </Text>
        </Pressable>
      </View>
      <Text style={[styles.topicHead, { color: c.text }]} accessibilityRole="header">
        {article.title}
      </Text>
      <View style={styles.articleByline}>
        <View style={styles.articleMetaGroup}>
          <FileText size={14} color={c.textSecondary} strokeWidth={2} />
          <Text style={[styles.articleMetaText, { color: c.textSecondary }]} numberOfLines={1}>
            {HELP_TOPIC_LABEL[article.topic]}
          </Text>
        </View>
        <View style={styles.articleMetaGroup}>
          <Clock size={14} color={c.textSecondary} strokeWidth={2} />
          <Text style={[styles.articleMetaText, { color: c.textSecondary }]}>{article.minutes} min read</Text>
        </View>
      </View>
      <View style={[styles.summaryCard, { backgroundColor: c.backgroundSelected, borderColor: c.trackStrong }]}>
        <Info size={18} color={c.accent} strokeWidth={2} />
        <View style={styles.summaryCopy}>
          <Text style={[styles.summaryLabel, { color: c.accent }]}>Quick Answer</Text>
          <Text style={[styles.summaryText, { color: c.text }]}>{article.summary}</Text>
        </View>
      </View>
      {article.blocks.map((block, index) => {
        if (block.kind === "h") return null;
        const previous = article.blocks[index - 1];
        const heading = previous?.kind === "h" ? previous.text : null;
        if (block.kind === "foods") {
          const foodColumns = block.items.length === 3 ? 3 : 2;
          return (
            <RingedCard
              key={index}
              radius={20}
              color={c.separator}
              style={[styles.foodCard, { backgroundColor: c.surface }]}
              containerStyle={styles.foodCardWrap}
            >
              <Text style={[styles.foodTitle, { color: c.text }]}>{block.title}</Text>
              <View style={styles.foodGrid}>
                {block.items.map((item, itemIndex) => (
                  <View
                    key={item.name}
                    style={[
                      styles.foodCell,
                      { width: `${100 / foodColumns}%` },
                      itemIndex % foodColumns < foodColumns - 1
                        ? [styles.foodEdge, { borderRightColor: c.separator }]
                        : null,
                      Math.floor(itemIndex / foodColumns) < Math.floor((block.items.length - 1) / foodColumns)
                        ? [styles.foodFloor, { borderBottomColor: c.separator }]
                        : null,
                    ]}
                  >
                    <FoodImage name={item.name} size={foodColumns === 3 ? 52 : 64} radius={16} />
                    <Text style={[styles.foodLabel, { color: c.text }]}>{item.label}</Text>
                    <View
                      style={[styles.foodNote, foodColumns === 3 && styles.foodNoteCompact]}
                      accessible
                      accessibilityLabel={`${item.amount}, ${item.estimate}`}
                    >
                      <Text style={[styles.foodNoteText, { color: c.textSecondary }]}>{item.amount}</Text>
                      <View style={[styles.foodNoteDot, { backgroundColor: c.textSecondary }]} />
                      <Text style={[styles.foodNoteText, { color: c.textSecondary }]}>{item.estimate}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </RingedCard>
          );
        }
        if (block.kind === "stats") {
          return (
            <View key={index} style={[styles.articleSection, { backgroundColor: c.surface, borderColor: c.separator }]}>
              <Text style={[styles.sectionTitle, { color: c.text }]}>{block.title}</Text>
              <View style={styles.statsRow}>
                {block.items.map((item, itemIndex) => (
                  <View
                    key={item.label}
                    style={[
                      styles.statItem,
                      itemIndex > 0 && [styles.statDivider, { borderLeftColor: c.separator }],
                    ]}
                  >
                    <Text style={[styles.statValue, { color: c.accent }]}>{item.value}</Text>
                    <Text style={[styles.statLabel, { color: c.textSecondary }]}>{item.label}</Text>
                  </View>
                ))}
              </View>
              {block.footnote ? (
                <Text style={[styles.sectionFootnote, { color: c.textSecondary }]}>{block.footnote}</Text>
              ) : null}
            </View>
          );
        }
        if (block.kind === "tip") {
          return (
            <View key={index} style={[styles.tipCard, { backgroundColor: c.accentSoft, borderColor: c.separator }]}>
              <Lightbulb size={18} color={c.accent} strokeWidth={2} />
              <View style={styles.tipCopy}>
                <Text style={[styles.tipLabel, { color: c.accent }]}>Quick Tip</Text>
                <Text style={[styles.tipText, { color: c.text }]}>{block.text}</Text>
              </View>
            </View>
          );
        }
        return (
          <View key={index} style={[styles.articleSection, { backgroundColor: c.surface, borderColor: c.separator }]}>
            {heading ? <Text style={[styles.sectionTitle, { color: c.text }]}>{heading}</Text> : null}
            {block.kind === "p" ? (
              <Text style={[styles.sectionBody, { color: c.textSecondary }]}>{block.text}</Text>
            ) : (
              <View style={styles.sectionList}>
                {block.items.map((item, itemIndex) => (
                  <View key={item} style={styles.sectionListItem}>
                    {block.kind === "ol" ? (
                      <View style={[styles.stepBadge, { backgroundColor: c.backgroundElement }]}>
                        <Text style={[styles.stepNumber, { color: c.accent }]}>{itemIndex + 1}</Text>
                      </View>
                    ) : (
                      <View style={styles.listDotWrap}>
                        <View style={[styles.listDot, { backgroundColor: c.accent }]} />
                      </View>
                    )}
                    <Text style={[styles.sectionBody, styles.sectionItemText, { color: c.textSecondary }]}>
                      {item}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        );
      })}
      <View style={[styles.helpful, { borderTopColor: c.separator }]}>
        <Text style={[styles.helpfulAsk, { color: c.text }]}>Was this article helpful?</Text>
        <View style={styles.helpfulRow}>
          <Pressable
            onPress={() => onVote("up")}
            accessibilityRole="button"
            accessibilityLabel="Thumbs up"
            accessibilityState={{ selected: vote === "up" }}
            style={[
              styles.helpfulBtn,
              { borderColor: up ? c.green : c.separator, backgroundColor: up ? c.green : c.surface },
            ]}
          >
            <ThumbsUp size={15} color={up ? c.onAccent : c.greenText} strokeWidth={2.2} />
            <Text style={[styles.helpfulText, { color: up ? c.onAccent : c.greenText }]}>Yes</Text>
          </Pressable>
          <Pressable
            onPress={() => onVote("down")}
            accessibilityRole="button"
            accessibilityLabel="Thumbs down"
            accessibilityState={{ selected: vote === "down" }}
            style={[
              styles.helpfulBtn,
              { borderColor: down ? c.red : c.separator, backgroundColor: down ? c.red : c.surface },
            ]}
          >
            <ThumbsDown size={15} color={down ? c.onAccent : c.red} strokeWidth={2.2} />
            <Text style={[styles.helpfulText, { color: down ? c.onAccent : c.red }]}>No</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function SupportScreen() {
  const { colors: c, isLight } = useAppTheme();
  const { user, getIdToken } = useAuth();
  const toast = useToast();
  const clipInset = useClipInset();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardHeight();
  const reduce = useReducedMotion();
  const { width: windowW } = useWindowDimensions();
  const [query, setQuery] = useState("");
  const [topicQuery, setTopicQuery] = useState("");
  const [page, setPage] = useState<Page>("form");
  const [articleId, setArticleId] = useState<string | null>(null);
  const [articleFrom, setArticleFrom] = useState<Exclude<Page, "article">>("form");
  const [helpTopic, setHelpTopic] = useState<HelpTopic | null>(null);
  const [topic, setTopic] = useState<(typeof SUPPORT_TOPICS)[number] | null>(null);
  const [where, setWhere] = useState<string | null>(null);
  const [what, setWhat] = useState("");
  const [steps, setSteps] = useState("");
  const [foodName, setFoodName] = useState("");
  const [foodWrote, setFoodWrote] = useState("");
  const [accountReason, setAccountReason] = useState<string | null>(null);
  const [accountNote, setAccountNote] = useState("");
  const [billingAsk, setBillingAsk] = useState<string | null>(null);
  const [billingNote, setBillingNote] = useState("");
  const [diag, setDiag] = useState(true);
  const [sending, setSending] = useState(false);
  const [votes, setVotes] = useState<Record<string, "up" | "down">>({});
  const [error, setError] = useState<string | null>(null);

  const [hasNavigated, setHasNavigated] = useState(false);
  const span = useSharedValue(windowW);
  const pageNavigation = useRef("form");

  useEffect(() => {
    span.value = windowW;
  }, [span, windowW]);

  const navigatePage = useCallback(
    (nextPage: Page, nextKey: string = nextPage) => {
      if (pageNavigation.current === nextKey) return;
      dismissKeyboard();
      setHasNavigated(true);
      pageNavigation.current = nextKey;
      setPage(nextPage);
    },
    []
  );

  const needle = query.trim().toLowerCase();
  const topicNeedle = topicQuery.trim().toLowerCase();
  const article = articleId ? helpArticle(articleId) : undefined;
  const topicName = helpTopic ? HELP_TOPIC_LABEL[helpTopic] : "";
  const topicArticles = helpTopic
    ? HELP_ARTICLES.filter((item) => {
        if (item.topic !== helpTopic) return false;
        if (!topicNeedle) return true;
        return `${item.title} ${articlePlain(item)}`.toLowerCase().includes(topicNeedle);
      })
    : [];
  const quickMatches = needle
    ? HELP_ARTICLES.filter((item) => `${item.title} ${articlePlain(item)}`.toLowerCase().includes(needle)).slice(0, 4)
    : [];
  const libraryMatches = needle
    ? HELP_ARTICLES.filter((item) => `${item.title} ${articlePlain(item)}`.toLowerCase().includes(needle))
    : [];

  const openArticle = (id: string, from: Exclude<Page, "article">) => {
    setArticleId(id);
    setArticleFrom(from);
    navigatePage("article", `article-${id}`);
  };

  const openTopic = (id: HelpTopic) => {
    setHelpTopic(id);
    setTopicQuery("");
    navigatePage("topic", `topic-${id}`);
  };

  // A tab navigator has no back stack, so router.back() opens Home.
  const leave = useCallback(() => {
    router.replace("/settings");
  }, []);

  const close = useCallback(() => {
    if (page === "article") {
      navigatePage(articleFrom, articleFrom === "topic" ? `topic-${helpTopic}` : articleFrom);
      return;
    }
    if (page === "topic") {
      navigatePage("library");
      return;
    }
    if (page === "library") {
      navigatePage("form");
      return;
    }
    leave();
  }, [articleFrom, helpTopic, leave, navigatePage, page]);

  // Restores this device's votes; pills stay lit across visits.
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(LOCAL_KEYS.helpVotes)
      .then((raw) => {
        if (!active || !raw) return;
        const saved = JSON.parse(raw) as unknown;
        if (saved && typeof saved === "object" && !Array.isArray(saved)) {
          setVotes(saved as Record<string, "up" | "down">);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [close]);

  const note = composeNote({
    topic,
    where,
    what,
    steps,
    foodName,
    foodWrote,
    accountReason,
    accountNote,
    billingAsk,
    billingNote,
  });
  const ready = !!topic && note.length > 0 && !sending;

  const send = async () => {
    if (!topic || !note || sending) return;
    setSending(true);
    setError(null);
    try {
      await sendSupport({
        topic,
        note,
        from: user?.email,
        diagnostics: diag ? deviceFacts() : null,
      });
      haptics.light();
      toast.success({ title: "Sent", body: "It went to the support inbox." });
      leave();
    } catch (e) {
      setSending(false);
      setError(e instanceof Error ? e.message : "Couldn’t send that. Try again.");
    }
  };

  const enterPage =
    reduce || !hasNavigated
      ? undefined
      : () => {
          "worklet";
          return pageEnter(span.value);
        };
  const pageKey = page === "article" ? articleId ?? "article" : page === "topic" ? `topic-${helpTopic}` : page;

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      <PageWash />
      {!c.glass && !isLight && (
        <LinearGradient
          colors={[c.wash, c.background, c.background]}
          locations={[0, 0.45, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      )}
      <SafeAreaView style={styles.flex} edges={["top", "left", "right"]}>
        <View style={styles.topBar}>
          <BackButton
            onPress={close}
          />
          <View style={styles.topCopy}>
            {page === "topic" ? null : (
              <Text style={[styles.topTitle, { color: c.text }]} accessibilityRole="header">
                {page === "form" ? "Contact support" : "Help articles"}
              </Text>
            )}
          </View>
          <View style={styles.circle} />
        </View>

        <ClipViewport style={[styles.flex, styles.supportViewport, { marginHorizontal: clipInset }]}>
          <Animated.View key={pageKey} entering={enterPage} style={styles.page}>
          <ScrollView
            style={styles.flex}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.scroll,
              page !== "form" && styles.libraryScroll,
              { paddingBottom: (page === "form" ? 36 : 20) + kb },
            ]}
          >
            {page === "library" ? (
              <>
                <HelpSearch
                  value={query}
                  onChange={setQuery}
                  placeholder={`Search ${HELP_ARTICLES.length} help articles...`}
                />
                {!needle ? (
                  <>
                    <Text style={[styles.kicker, { color: c.textSecondary }]}>Popular articles</Text>
                    <ArticleRows
                      items={POPULAR_IDS.map((id) => helpArticle(id)).filter((item): item is HelpArticle => !!item)}
                      onOpen={(id) => openArticle(id, "library")}
                    />
                    <Text style={[styles.kicker, { color: c.textSecondary }]}>Browse by topic</Text>
                    {[
                      ["Logging", "Limits"],
                      ["Account", "Billing"],
                    ].map((pair) => (
                      <View key={pair.join()} style={styles.topicRow}>
                        {pair.map((id) => {
                          const topicId = id as HelpTopic;
                          const Icon = TOPIC_ICON[topicId];
                          const count = topicCount(topicId);
                          return (
                            <Pressable
                              key={topicId}
                              onPress={() => {
                                haptics.light();
                                openTopic(topicId);
                              }}
                              accessibilityRole="button"
                              accessibilityLabel={HELP_TOPIC_LABEL[topicId]}
                              style={[styles.topicCard, { backgroundColor: c.surface, borderColor: c.separator }]}
                            >
                              <View style={styles.topicCardTop}>
                                <View style={[styles.iconWell, { backgroundColor: c.backgroundElement }]}>
                                  <Icon size={18} color={c.textSecondary} strokeWidth={2} />
                                </View>
                                <ChevronRight size={16} color={c.textTertiary} strokeWidth={2.2} />
                              </View>
                              <View style={styles.articleCopy}>
                                <Text style={[styles.topicTitle, { color: c.text }]} numberOfLines={1}>
                                  {HELP_TOPIC_LABEL[topicId]}
                                </Text>
                                <Text style={[styles.articleMeta, { color: c.textSecondary }]}>
                                  {count} article{count === 1 ? "" : "s"}
                                </Text>
                              </View>
                            </Pressable>
                          );
                        })}
                      </View>
                    ))}
                  </>
                ) : libraryMatches.length === 0 ? (
                  <Text style={[styles.emptyHelp, { color: c.textSecondary }]}>
                    Nothing matches. Try another word, or write to support.
                  </Text>
                ) : (
                  <>
                    <Text style={[styles.kicker, { color: c.textSecondary }]}>Articles</Text>
                    <ArticleRows items={libraryMatches} onOpen={(id) => openArticle(id, "library")} />
                  </>
                )}
              </>
            ) : page === "topic" && helpTopic ? (
              <>
                <View style={styles.crumb}>
                  <Pressable
                    onPress={() => {
                      haptics.light();
                      navigatePage("library");
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Help articles"
                    hitSlop={8}
                  >
                    <Text style={[styles.crumbLink, { color: c.text }]}>Help articles</Text>
                  </Pressable>
                  <ChevronRight size={14} color={c.textTertiary} strokeWidth={2.2} />
                  <Text style={[styles.crumbLink, { color: c.textSecondary }]} numberOfLines={1}>
                    {topicName}
                  </Text>
                </View>
                <Text style={[styles.topicHead, { color: c.text }]} accessibilityRole="header">
                  {topicName}
                </Text>
                <Text style={[styles.topicCount, { color: c.textSecondary }]}>
                  {topicCount(helpTopic)} article{topicCount(helpTopic) === 1 ? "" : "s"}
                </Text>
                <Text style={[styles.kicker, { color: c.textSecondary }]}>Search topic</Text>
                <HelpSearch
                  value={topicQuery}
                  onChange={setTopicQuery}
                  placeholder={`Search in ${topicName}...`}
                />
                <Text style={[styles.kicker, { color: c.textSecondary }]}>
                  Articles ({topicArticles.length})
                </Text>
                {topicArticles.length === 0 ? (
                  <Text style={[styles.emptyHelp, { color: c.textSecondary, marginTop: 0 }]}>
                    Nothing in {topicName} matches that.
                  </Text>
                ) : (
                  <ArticleRows
                    items={topicArticles}
                    timeOnly
                    onOpen={(id) => openArticle(id, "topic")}
                  />
                )}
              </>
            ) : page === "article" && article ? (
              <ArticleBody
                article={article}
                vote={votes[article.id] ?? null}
                onVote={(next) => {
                  haptics.light();
                  const value = { ...votes, [article.id]: next };
                  setVotes(value);
                  void AsyncStorage.setItem(
                    LOCAL_KEYS.helpVotes,
                    JSON.stringify(value),
                  ).catch(() => undefined);
                  void getIdToken()
                    .then((token) => sendHelpfulVote(article.id, next, token))
                    .catch(() => undefined);
                }}
                onLibrary={() => {
                  haptics.light();
                  navigatePage("library");
                }}
                onTopic={() => {
                  haptics.light();
                  openTopic(article.topic);
                }}
              />
            ) : page === "article" ? null : (
              <>
            <Text style={[styles.section, { color: c.textSecondary }]}>Quick help</Text>
            <RingedCard radius={24} color={c.separator} style={[styles.card, { backgroundColor: c.surface }]}>
              <HelpSearch
                value={query}
                onChange={setQuery}
                placeholder="Search help and FAQs..."
                boxed
              />
              {needle ? (
                quickMatches.length === 0 ? (
                  <Text style={[styles.emptyHelp, styles.quickEmpty, { color: c.textSecondary }]}>
                    Nothing in these answers.
                  </Text>
                ) : (
                  quickMatches.map((item) => (
                    <Pressable
                      key={item.id}
                      onPress={() => {
                        haptics.light();
                        openArticle(item.id, "form");
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={item.title}
                      style={styles.quickHit}
                    >
                      <Text style={[styles.quickHitText, { color: c.text }]} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <ChevronRight size={16} color={c.textTertiary} strokeWidth={2.2} />
                    </Pressable>
                  ))
                )
              ) : (
                <View style={styles.shortcuts}>
                  {HELP_SHORTCUTS.map((item) => (
                    <Pressable
                      key={item.id}
                      onPress={() => {
                        haptics.light();
                        openArticle(item.id, "form");
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={item.label}
                      style={[
                        styles.shortcut,
                        { backgroundColor: c.background },
                      ]}
                    >
                      <Text style={[styles.chipText, { color: c.text }]}>{item.label}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <View style={[styles.hairline, styles.browseLine, { backgroundColor: c.separator }]} />
              <Pressable
                onPress={() => {
                  haptics.light();
                  navigatePage("library");
                }}
                accessibilityRole="button"
                accessibilityLabel={`Browse all ${HELP_ARTICLES.length} help articles`}
                style={styles.browse}
              >
                <Text style={[styles.browseText, { color: c.text }]}>
                  Browse all {HELP_ARTICLES.length} help articles
                </Text>
                <ChevronRight size={16} color={c.textSecondary} strokeWidth={2.2} />
              </Pressable>
            </RingedCard>

            <Text style={[styles.section, { color: c.textSecondary }]}>Send a message</Text>
            <View style={[styles.card, styles.formCard, { backgroundColor: c.surface, borderColor: c.separator }]}>
              <View style={styles.chips}>
                {SUPPORT_TOPICS.map((item) => {
                  const on = topic === item;
                  return (
                    <PickSurface
                      key={item}
                      selected={on}
                      onPress={() => {
                        haptics.light();
                        setTopic(item);
                        setError(null);
                      }}
                      accessibilityLabel={item}
                      style={styles.chip}
                      idleColor={c.background}
                      checkSize={20}
                      checkTop={-5}
                      checkRight={-6}
                    >
                      <Text style={[styles.chipText, { color: on ? c.onAccent : c.text }]}>
                        {item}
                      </Text>
                    </PickSurface>
                  );
                })}
              </View>
              {topic !== "Account" ? (
                <Text style={[styles.lead, { color: c.textSecondary }]} numberOfLines={1}>
                  {topic ? TOPIC_LEAD[topic] : "Pick a topic so the questions match."}
                </Text>
              ) : null}
              {topic === "Bug" ? (
                <View style={styles.fields}>
                  <Text style={[styles.fieldLabel, { color: c.text }]}>Where in the app?</Text>
                  <ChoiceRow
                    options={BUG_WHERE}
                    value={where}
                    onChange={(value) => {
                      setWhere(value);
                      setError(null);
                    }}
                  />
                  <Field
                    label="What went wrong?"
                    value={what}
                    onChange={setWhat}
                    placeholder="The chat froze after I sent a photo"
                    onClearError={() => setError(null)}
                  />
                  <Field
                    label="Steps, if you can"
                    value={steps}
                    onChange={setSteps}
                    placeholder="1. Opened chat  2. Took a photo"
                    onClearError={() => setError(null)}
                  />
                </View>
              ) : null}
              {topic === "Missing food" ? (
                <View style={styles.fields}>
                  <Field
                    label="Dish name"
                    value={foodName}
                    onChange={setFoodName}
                    placeholder="Palak paneer"
                    onClearError={() => setError(null)}
                    single
                  />
                  <Field
                    label="How you wrote it"
                    value={foodWrote}
                    onChange={setFoodWrote}
                    placeholder="2 katori palak paneer"
                    onClearError={() => setError(null)}
                    single
                  />
                </View>
              ) : null}
              {topic === "Account" ? (
                <View style={styles.fields}>
                  {user?.email ? (
                    <Text style={[styles.lead, styles.leadTight, { color: c.textSecondary }]}>
                      Signed in as {user.email}
                    </Text>
                  ) : null}
                  <Text style={[styles.fieldLabel, { color: c.text }]}>What’s going on?</Text>
                  <ChoiceRow
                    options={ACCOUNT_REASONS}
                    value={accountReason}
                    onChange={(value) => {
                      setAccountReason(value);
                      setError(null);
                    }}
                  />
                  <Field
                    label="What happened?"
                    value={accountNote}
                    onChange={setAccountNote}
                    placeholder="I can’t sign in after changing my email"
                    onClearError={() => setError(null)}
                  />
                </View>
              ) : null}
              {topic === "Billing" ? (
                <View style={styles.fields}>
                  <Text style={[styles.fieldLabel, { color: c.text }]}>What is this about?</Text>
                  <ChoiceRow
                    options={BILLING_ASKS}
                    value={billingAsk}
                    onChange={(value) => {
                      setBillingAsk(value);
                      setError(null);
                    }}
                  />
                  <Field
                    label="Your note"
                    value={billingNote}
                    onChange={setBillingNote}
                    placeholder="I want Pro when payments open"
                    onClearError={() => setError(null)}
                  />
                </View>
              ) : null}
              <Pressable
                onPress={() => {
                  haptics.select();
                  setDiag((value) => !value);
                }}
                accessibilityRole="switch"
                accessibilityLabel={`Include diagnostics, version ${VERSION}`}
                accessibilityState={{ checked: diag }}
                style={styles.diagRow}
              >
                <Text style={[styles.diagText, { color: c.text }]}>
                  Include diagnostics (v{VERSION})
                </Text>
                <View pointerEvents="none">
                  <Toggle value={diag} onChange={setDiag} />
                </View>
              </Pressable>
            </View>

            {error ? (
              <Text style={[styles.error, { color: c.red }]} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}

            <GlassButton
              onPress={() => void send()}
              disabled={!ready}
              accessibilityRole="button"
              accessibilityLabel={topic ? SEND_LABEL[topic] : "Send message"}
              style={({ pressed }) => [
                styles.send,
                {
                  backgroundColor: c.accent,
                  opacity: !ready ? 0.4 : pressed ? 0.86 : 1,
                },
              ]}
            >
              <Text style={[styles.sendText, { color: c.onAccentBlue }]}>
                {sending ? "Sending" : topic ? SEND_LABEL[topic] : "Send message"}
              </Text>
            </GlassButton>
              </>
            )}
          </ScrollView>
          </Animated.View>
        </ClipViewport>
        {page !== "form" && kb === 0 ? (
          <View style={[styles.askBar, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
            <Text style={[styles.askCopy, { color: c.textSecondary }]} numberOfLines={1}>
              Can’t find what you need?
            </Text>
            <GlassButton
              onPress={() => {
                haptics.light();
                navigatePage("form");
              }}
              accessibilityRole="button"
              accessibilityLabel="Contact support"
              style={[styles.askBtn, { backgroundColor: c.accent, borderColor: c.accent }]}
            >
              <Text style={[styles.askBtnText, { color: c.onAccentBlue }]}>Contact support</Text>
              <ChevronRight size={15} color={c.onAccentBlue} strokeWidth={2.2} />
            </GlassButton>
          </View>
        ) : null}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  supportViewport: { borderBottomLeftRadius: PAGE_RADIUS, borderBottomRightRadius: PAGE_RADIUS },
  page: { ...StyleSheet.absoluteFill },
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
  topCopy: { flex: 1, alignItems: "center" },
  topTitle: {
    textAlign: "center",
    fontSize: 20,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  circle: { width: HEADER_BUTTON_SIZE, height: HEADER_BUTTON_SIZE },
  scroll: { paddingTop: 6 },
  libraryScroll: { paddingTop: 12 },
  section: {
    fontSize: 13,
    fontWeight: "500",
    letterSpacing: 0.3,
    marginTop: 22,
    marginBottom: 10,
    marginLeft: 4,
  },
  kicker: {
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.6,
    marginTop: 22,
    marginBottom: 10,
    marginLeft: 4,
  },
  card: { borderRadius: 24, overflow: "hidden" },
  formCard: { overflow: "visible", paddingBottom: 6, borderWidth: StyleSheet.hairlineWidth },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    minHeight: 52,
  },
  searchBoxed: { marginHorizontal: 12, marginTop: 12 },
  clearBtn: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  searchInput: {
    ...TYPE.field,
    flex: 1,
    paddingVertical: 0,
    textAlignVertical: "center",
  },
  shortcuts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 4,
  },
  shortcut: {
    height: 36,
    borderRadius: 18,
    borderWidth: 0,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  quickHit: {
    minHeight: 48,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  quickHitText: { flex: 1, fontSize: 15, fontWeight: "600", letterSpacing: -0.2 },
  quickEmpty: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 },
  hairline: { height: StyleSheet.hairlineWidth },
  browseLine: { marginTop: 10 },
  browse: {
    minHeight: 52,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  browseText: { flex: 1, fontSize: 15, fontWeight: "600", letterSpacing: -0.2 },
  crumb: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 16 },
  crumbLink: { fontSize: 14, fontWeight: "500", flexShrink: 1 },
  topicHead: { ...TYPE.pageTitle },
  topicCount: { marginTop: 4, fontSize: 15, fontWeight: "400" },
  articleByline: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 8 },
  articleMetaGroup: { flexDirection: "row", alignItems: "center", gap: 6 },
  articleMetaText: { fontSize: 13, fontWeight: "400" },
  summaryCard: {
    marginTop: 18,
    padding: 16,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  summaryCopy: { flex: 1, gap: 7 },
  summaryLabel: { fontSize: 11, fontWeight: "600", letterSpacing: 0.2 },
  summaryText: { fontSize: 16, fontWeight: "500", lineHeight: 23 },
  articleSection: {
    marginTop: 14,
    padding: 16,
    gap: 10,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: { ...TYPE.sectionTitle },
  sectionBody: { fontSize: 14, fontWeight: "500", lineHeight: 21 },
  sectionList: { gap: 10 },
  sectionListItem: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  sectionItemText: { flex: 1 },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumber: { fontSize: 12, fontWeight: "600" },
  listDotWrap: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  listDot: { width: 5, height: 5, borderRadius: 3 },
  foodCard: {
    borderRadius: 20,
    overflow: "hidden",
  },
  foodCardWrap: { marginTop: 14 },
  foodTitle: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, fontSize: 16, fontWeight: "600" },
  foodGrid: { flexDirection: "row", flexWrap: "wrap" },
  foodCell: { width: "50%", alignItems: "center", paddingVertical: 16, paddingHorizontal: 10, gap: 6 },
  foodEdge: { borderRightWidth: StyleSheet.hairlineWidth },
  foodFloor: { borderBottomWidth: StyleSheet.hairlineWidth },
  foodLabel: { fontSize: 15, fontWeight: "600" },
  foodNote: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  foodNoteCompact: { width: "100%", flexWrap: "wrap" },
  foodNoteText: { fontSize: 12, fontWeight: "400" },
  foodNoteDot: { width: 3, height: 3, borderRadius: 2 },
  statsRow: { flexDirection: "row", marginTop: 2 },
  statItem: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, paddingVertical: 8 },
  statDivider: { borderLeftWidth: StyleSheet.hairlineWidth },
  statValue: { fontSize: 24, fontWeight: "700", lineHeight: 28 },
  statLabel: { marginTop: 2, fontSize: 11, fontWeight: "500", textAlign: "center" },
  sectionFootnote: { marginTop: 4, fontSize: 12, fontWeight: "400" },
  tipCard: {
    marginTop: 14,
    padding: 14,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tipCopy: { flex: 1, gap: 4 },
  tipLabel: { fontSize: 10, fontWeight: "600", letterSpacing: 0.2 },
  tipText: { fontSize: 14, fontWeight: "400", lineHeight: 21 },
  helpful: { marginTop: 24, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, gap: 12 },
  helpfulAsk: { fontSize: 15, fontWeight: "600" },
  helpfulRow: { flexDirection: "row", gap: 8 },
  helpfulBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  helpfulText: { ...TYPE.action },
  articleRow: {
    minHeight: 68,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  articleCopy: { flex: 1, gap: 2 },
  articleTitle: { fontSize: 15, fontWeight: "600", letterSpacing: -0.2 },
  articleMeta: { fontSize: 13, fontWeight: "400" },
  iconWell: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  topicRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
  topicCardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  topicCard: {
    flex: 1,
    minHeight: 100,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
  },
  topicTitle: { ...TYPE.label, letterSpacing: -0.2 },
  emptyHelp: { marginTop: 18, fontSize: 14, fontWeight: "400", lineHeight: 20 },
  askBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingTop: 10,
    paddingHorizontal: 20,
  },
  askCopy: { flex: 1, fontSize: 13, fontWeight: "500" },
  askBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 36,
    paddingLeft: 14,
    paddingRight: 10,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  askBtnText: { ...TYPE.label },
  lead: {
    paddingHorizontal: 16,
    paddingTop: 16,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 18,
  },
  leadTight: { paddingTop: 0, paddingBottom: 2 },
  fields: { paddingTop: 18, gap: 16 },
  field: { gap: 8 },
  fieldLabel: {
    paddingHorizontal: 16,
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: -0.1,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 16,
    overflow: "visible",
  },
  choiceRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 14,
    overflow: "visible",
  },
  chip: {
    height: 36,
    borderRadius: 18,
    borderWidth: 0,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: { fontSize: 13, fontWeight: "500" },
  input: {
    marginHorizontal: 14,
    minHeight: 84,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 15,
    fontWeight: "400",
    textAlignVertical: "top",
  },
  inputSingle: { minHeight: 48, paddingTop: 12, paddingBottom: 12 },
  diagRow: {
    marginTop: 6,
    minHeight: 52,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  diagText: { flex: 1, fontSize: 14, fontWeight: "500", letterSpacing: -0.1 },
  error: { marginTop: 10, fontSize: 13, fontWeight: "500" },
  send: {
    marginTop: 16,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  sendText: { fontSize: 16, fontWeight: "600" },
});

export default function ThemedScreen() {
  const { colors } = useAppTheme();
  return colors.glass ? <SupportScreen /> : <StandardScreen />;
}
