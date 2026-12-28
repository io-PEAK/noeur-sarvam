import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated as RNAnimated,
  BackHandler,
  Easing as RNEasing,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text, type TextInputRef } from "@/components/ui/app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import {
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Droplets,
  Dumbbell,
  FileText,
  ImageIcon,
  Languages,
  LogOut,
  Moon,
  Pencil,
  PhoneCall,
  SquarePen,
  Target,
  Trash2,
  Undo2,
  User,
  UtensilsCrossed,
  Volume2,
  X,
} from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { Image } from "expo-image";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LogFoodSheet, type LogTarget } from "@/components/log-food-sheet";
import { GlowCloud, type GlowCloudHandle } from "@/components/ui/glow-cloud";
import { CheckIcon } from "@/components/ui/check-icon";
import { PAGE_RADIUS } from "@/components/ui/clip-viewport";
import { MenuItem, MenuPanel } from "@/components/ui/menu-panel";
import { MenuToggleIcon } from "@/components/ui/menu-toggle-icon";
import { useAppTheme } from "@/theme/theme-context";
import { HEADER_BUTTON_SIZE, HEADER_ICON_SIZE } from "@/constants/theme";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useSwipeDown } from "@/hooks/use-swipe-down";
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type AudioPlayer,
} from "expo-audio";
import { VOICE_CONVERSATION_OPTIONS } from "@/lib/voice-recording";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeOut,
  Keyframe,
  interpolateColor,
  FadeInDown,
  runOnJS,
  SlideInDown,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useBackClose, usePortal } from "@/components/ui/overlay-host";
import { useOverlayLifecycle } from "@/components/ui/use-overlay-lifecycle";
import { useToast } from "@/components/ui/toast-provider";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { withMinDelay } from "@/lib/min-delay";
import { friendlyErrorMessage } from "@/lib/errors";
import { useAuth } from "@/auth/AuthContext";
import { todayKey, useNutrition, type PlannedMeal } from "@/data/nutrition-context";
import { slotForNow } from "@/data/meals";
import { searchIndianFoods, type IndianFood } from "@/data/indian-foods";
import {
  bonesFromMessages,
  clearChat,
  loadChat,
  loadChatBones,
  peekChatBones,
  saveChat,
  type ChatBone,
  type ChatMessage,
} from "@/data/chat-store";
import {
  AiError,
  actionSummary,
  actionTitle,
  aiConfigured,
  askAssistantStreamed,
  hintFor,
  matchItems,
  extractNutritionDocument,
  fetchWorkerFeatures,
  prepareImage,
  speakText,
  spokenSummary,
  transcribeVoice,
  type AgentAction,
  type AiItem,
} from "@/lib/ai";
import { VoiceAgentCall } from "@/components/voice-agent-call";
import { loadVoiceAgentSdk, voiceUserContext } from "@/lib/voice-agent";
import {
  executeApprovedAction,
  undoExecutedAction,
  type ExecutorPorts,
  type UndoToken,
} from "@/lib/chat-action-executor";
import { buildAssistantContext, shiftDateKey } from "@/lib/assistant-context";
import { loadQuotaReset, saveQuotaReset, secondsToUtcMidnight } from "@/data/quota-store";
import { GeneratingOrb } from "@/components/ui/generating-orb";
import { Markdown } from "@/components/ui/markdown";
import { PromptInput } from "@/components/ui/prompt-input";
import { QuotaNotice } from "@/components/ui/quota-notice";
import { PhotoPreview } from "@/components/ui/photo-preview";
import { CameraCapture } from "@/components/ui/camera-capture";
import { AiStatus, laterStage, useReduceMotion, type AiStage } from "@/components/ui/ai-status";
import { Skeleton, useSkeletonSweep } from "@/components/ui/skeleton";
import {
  ApprovalCard,
  planAppliedSummary,
  planApplySteps,
  type ApprovalStatus,
  type ApprovalStep,
} from "@/components/ui/approval-card";
import { useSleep } from "@/data/sleep-context";
import { usePlan } from "@/data/plan-context";
import { router } from "expo-router";
import { HOUSEHOLD_UNITS, macrosFor, parseQuery } from "@/lib/portion";
import { haptics } from "@/lib/haptics";
import {
  DEFAULT_VOICE_LANGUAGE,
  VOICE_LANGUAGES,
  VOICE_LANGUAGE_KEY,
  prepareLanguage,
  voiceLanguage,
} from "@/lib/voice-languages";

import { TYPE } from "@/constants/typography";
interface Props {
  visible: boolean;
  onClose: () => void;
  /** Open the camera as soon as the chat appears. */
  launchCamera?: boolean;
}

/** A stable key for one proposed action inside one reply. */
const actionKey = (messageId: string, index: number) => `${messageId}:${index}`;

/** Spoken or typed undo that should reverse the last applied proposal, not `undo_last_meal`. */
const UNDO_PHRASE =
  /^\s*undo(\s+((that|it|this)|the\s+last(\s+action)?|last(\s+action)?|the\s+last\s+meal|last\s+meal))?[.!]?\s*$/i;

function isUndoPhrase(text: string): boolean {
  return UNDO_PHRASE.test(text.trim());
}

/** Newest applied action in the thread that still has an undo token. */
function lastUndoKey(messages: ChatMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.role !== "assistant") continue;
    const acts = actionsFor(m);
    for (let j = acts.length - 1; j >= 0; j -= 1) {
      const state = m.actionStates?.[j] ?? (j === 0 ? m.actionState : undefined);
      if (state === "applied" && m.actionUndos?.[j]) return actionKey(m.id, j);
    }
  }
  return null;
}

/** Every action on a reply, with the legacy single field as the fallback. */
const actionsFor = (m: ChatMessage): AgentAction[] =>
  m.actions?.length ? m.actions : m.action ? [m.action] : [];

/** Only the newest prompt stays editable; older prompts are fixed history. */
function latestPromptId(messages: ChatMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === "user") return messages[i].id;
  }
  return null;
}

/** Drops state entries belonging to one message's action keys. */
function dropActionKeys<T>(
  record: Record<string, T>,
  messageId: string,
): Record<string, T> {
  const prefix = `${messageId}:`;
  const next: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!key.startsWith(prefix)) next[key] = value;
  }
  return next;
}

// Opening prompts phrased the way someone actually types a log, not clipped database rows.
const SUGGESTIONS = [
  "2 rotis and a bowl of dal",
  "had chole bhature for dinner",
  "1 glass of milk and 2 bananas",
];

const HIDDEN_JUMP = { showUp: false, showDown: false };

/** A picked photo on its way into a message: preview file, upload bytes, and card shape. */
interface Shot {
  /** Stable while the photo is being prepared, so a late result can find its thumbnail. */
  id: string;
  uri: string;
  /** Base64 JPEG; empty until `prepareImage` finishes. */
  b64: string;
  aspect: number;
  /** Pixel size of the file behind `uri`; the viewer's header and the crop tool use it. */
  width?: number;
  height?: number;
  /** True while the photo is still being shrunk; the thumbnail shows a spinner. */
  pending?: boolean;
}

/** The vision model reads three photos per question; the composer enforces the same cap. */
const MAX_SHOTS = 3;
/** 64px thumb plus the row's 10 + 8 padding; the row animates between 0 and this. */
const SHOT_ROW_HEIGHT = 82;

/** Hands-free turn end: sustained speech above threshold, then quiet, sends the turn. */
const VOICE_SPEECH_DB = -40;
/** dB must stay at or above this long enough before background counts as speech. */
const VOICE_SPEECH_HOLD_MS = 320;
/** After speech, level must stay under the gate this long to auto-send. */
const VOICE_SILENCE_MS = 1000;
/** Once speaking, the gate tracks the peak so distant noise is ignored. */
const VOICE_PEAK_MARGIN_DB = 14;
const VOICE_POLL_MS = 100;
/** Ends the turn after 15 s with no detected speech. */
const VOICE_NO_SPEECH_MS = 15000;
/** Caps one spoken turn at 60 s. */
const VOICE_MAX_TURN_MS = 60000;
/** Sustained speech during TTS ends playback and keeps the same recording as the next turn. */
const VOICE_BARGE_HOLD_MS = 200;
/** dB above the frozen playback echo a voice must reach to barge in. */
const VOICE_BARGE_MARGIN_DB = 8;
/** Playback echo is learned only this long, then the barge gate freezes. */
const VOICE_BARGE_LEARN_MS = 250;

/** A theme hex with the alpha a fading background needs; theme colors are solid hex here. */
function withAlpha(hex: string, alpha: number): string {
  const raw = hex.replace("#", "");
  const full = raw.length === 3 ? raw.split("").map((ch) => ch + ch).join("") : raw;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Rotates spoken openers so every voice session starts with a fresh line. */
const VOICE_GREETINGS = {
  hi: [
    (name: string) => `नमस्ते${name ? ` ${name}` : ""}, आज आपने क्या खाया?`,
    (name: string) => `हाय${name ? ` ${name}` : ""}, बताइए आज क्या खाया?`,
    (name: string) => `आज खाने में क्या था?`,
    (name: string) => `${name ? `${name}, ` : ""}आज क्या खाया, बताइए?`,
  ],
  en: [
    (name: string) => `Hi${name ? ` ${name}` : ""}, tell me what you ate today.`,
    (name: string) => `Hey${name ? ` ${name}` : ""}, what’s on your plate today?`,
    (name: string) => `What did you have today?`,
    (name: string) => `Hi${name ? ` ${name}` : ""}, what did you eat today?`,
  ],
};
let greetingSequence = -1;
function nextGreetingVariant(): number {
  greetingSequence += 1;
  return greetingSequence;
}

/** The spoken greeting for the active language, user and rotation step. */
function greetingFor(languageCode: string, displayName?: string | null, variant = 0): string {
  const first = (displayName ?? "").trim().split(/\s+/)[0] ?? "";
  const lines = languageCode === "hi" ? VOICE_GREETINGS.hi : VOICE_GREETINGS.en;
  return lines[variant % lines.length](first);
}

/** Shares one greeting TTS request so opening voice starts from cached audio. */
const greetingAudio = new Map<string, Promise<string>>();
function loadGreetingAudio(
  phrase: string,
  languageCode: string,
  getToken: () => Promise<string | null>,
): Promise<string> {
  const key = `${languageCode}:${phrase}`;
  const cached = greetingAudio.get(key);
  if (cached) return cached;
  const request = speakText(phrase, getToken, languageCode);
  greetingAudio.set(key, request);
  request.catch(() => {
    if (greetingAudio.get(key) === request) greetingAudio.delete(key);
  });
  return request;
}

/** How much of a dropped plan file the assistant is given; past this the chip warns. */
const PLAN_TEXT_LIMIT = 20000;

/** The clear wipe: the history drifts up and dissolves, then the empty greet rises back in. */
const CLEAR_OUT = { duration: 280, easing: Easing.in(Easing.quad) };
const CLEAR_IN = { duration: 320, easing: Easing.out(Easing.cubic) };

/** Header menu width: room for "Language" beside its current value, then two columns. */
const MENU_WIDTH = 200;
const MENU_WIDTH_LANGUAGE = 296;
/** Sits below the 46 px header buttons (top + 10 + 46) with an 8 px gap. */
const MENU_TOP_GAP = 64;

/** Formats a message's timestamp as a local clock time. */
const fmtTime = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
/**
 * Probe a native module without importing its JS: those modules throw at import scope when the
 * native side is missing (a LogBox red screen); requireOptionalNativeModule returns null.
 */
async function nativeReady(name: string): Promise<boolean> {
  try {
    const { requireOptionalNativeModule } = await import("expo-modules-core");
    return !!requireOptionalNativeModule(name);
  } catch {
    return false;
  }
}
/** Built outside components so event handlers stay free of impure calls (React Compiler purity rule). */
function msg(
  role: ChatMessage["role"],
  text: string,
  extra: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    role,
    at: Date.now(),
    text,
    ...extra,
  };

}

export function ChatModal({ visible, onClose, launchCamera }: Props) {
  const { mounted, closing, opened, exited } = useOverlayLifecycle(visible);
  usePortal(
    mounted ? (
      <ChatOverlay
        onClose={onClose}
        launchCamera={launchCamera}
        closing={closing}
        onOpened={opened}
        onExited={exited}
      />
    ) : null,
    { toastsAbove: true },
  );
  return null;
}

function ChatOverlay({
  onClose,
  launchCamera,
  closing,
  onOpened,
  onExited,
}: {
  onClose: () => void;
  launchCamera?: boolean;
  closing: boolean;
  onOpened: () => void;
  onExited: () => void;
}) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const { height: winH } = useWindowDimensions();
  useBackClose(onClose);
  // Same dismissal as the sheets: pull the chat down by its top bar and it leaves the way it came.
  const { pan, dragStyle, onDragLayout, reset } = useSwipeDown(() => {
    haptics.light();
    onClose();
  }, 700);

  // The exit mirrors the 320 ms SlideInDown entrance: same travel, same in-out curve, reversed.
  const exit = useSharedValue(1);
  const scrimIn = useSharedValue(0);
  useEffect(() => {
    scrimIn.value = withTiming(1, { duration: 220 });
  }, [scrimIn]);
  useEffect(() => {
    if (!closing) {
      cancelAnimation(exit);
      exit.value = 1;
      reset();
      return;
    }
    if (reduce) {
      exit.value = 0;
      onExited();
      return;
    }
    exit.value = withTiming(0, { duration: 320, easing: Easing.inOut(Easing.quad) }, (finished) => {
      if (finished) runOnJS(onExited)();
    });
  }, [closing, exit, onExited, reduce, reset]);
  const exitStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - exit.value) * winH }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrimIn.value * exit.value }));

  return (
    <>
      {/* Backdrop so the panel's corner curve reads against the page. */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, scrimStyle, { backgroundColor: c.scrim }]}
      />
      <Animated.View style={[StyleSheet.absoluteFill, dragStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, exitStyle]}>
          <Animated.View
            entering={SlideInDown.duration(320)}
            onLayout={(e) => {
              onDragLayout(e);
              onOpened();
            }}
          style={[StyleSheet.absoluteFill, styles.panel, { backgroundColor: c.chatBackground }]}
            accessibilityViewIsModal
            role="dialog"
            aria-label="Chat with Noeur"
          >
            <Body onClose={onClose} swipePan={pan} launchCamera={launchCamera} />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </>
  );
}

function Body({
  onClose,
  swipePan,
  launchCamera,
}: {
  onClose: () => void;
  swipePan: ReturnType<typeof Gesture.Pan>;
  launchCamera?: boolean;
}) {
  const { colors: c } = useAppTheme();
  const toast = useToast();
  const reduce = useReduceMotion();
  const kb = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  const { getIdToken, user, demoMode } = useAuth();
  const {
    logCustomFood,
    logWater,
    removeWater,
    logWeight,
    removeWeightToday,
    saveProfile,
    profile,
    meals,
    mealsFor,
    waterFor,
    today,
    waterTodayMl,
    history: dayHistory,
    historyDays,
    streak,
    weights,
    removeLoggedMeal,
    restoreLoggedMeal,
    updateLoggedMeal,
    moveLoggedMeals,
  } = useNutrition();
  const { logSleep, sleepFor, removeSleep } = useSleep();
  const { plan, savePlan, clearPlan, ticks } = usePlan();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /** The thread belongs to an account, so a shared phone never mixes two people's chats. */
  const chatUid = demoMode ? null : user?.uid ?? null;
  const [loaded, setLoaded] = useState(false);
  /** Silhouette of the last thread, shown until storage hydrates. */
  const [bones, setBones] = useState<ChatBone[] | undefined>(() => peekChatBones(chatUid));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  /** Epoch ms when the daily chat allowance returns; the composer stays locked until then. */
  const [quotaResetAt, setQuotaResetAt] = useState<number | null>(null);
  const [target, setTarget] = useState<LogTarget | null>(null);
  const targetItemRef = useRef<{ msgId: string; index: number } | null>(null);
  const scroller = useRef<ScrollView>(null);
  /** The composer input, focused after a prompt is pulled back for editing. */
  const inputRef = useRef<TextInputRef | null>(null);
  /**
   * Open a long chat at the newest message and stay there while markdown bubbles and cards lay
   * out. Follow logic takes over after 400 ms of quiet or when the reader drags.
   */
  const opening = useRef(true);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A just-sent bubble must land in view as soon as it measures, not when the reply starts. */
  const jumpToLatest = useRef(false);
  /** Keep the growing reply and its action card in view until the exchange settles. */
  const followReply = useRef(false);
  const followTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiOn = aiConfigured();
  /** Proposed actions awaiting the user, keyed by message; rehydrated from the chat store on load. */
  const [pending, setPending] = useState<Record<string, AgentAction[]>>({});
  const [cardState, setCardState] = useState<Record<string, ApprovalStatus>>({});
  /** The apply checklist per message, ticked as each piece of work really finishes. */
  const [actionSteps, setActionSteps] = useState<Record<string, ApprovalStep[]>>({});
  /** Why an apply failed, kept beside the card so it can be retried. */
  const [actionError, setActionError] = useState<Record<string, string>>({});
  /** Applies in flight, so a double tap can't run the same proposal twice. */
  const applyingRef = useRef<Set<string>>(new Set());
  /** The latest messages, readable from async continuations even after the modal closes. */
  const messagesRef = useRef<ChatMessage[]>([]);
  /** Live stage for the status line: reviewing an attached plan, thinking, then responding. */
  const [stage, setStage] = useState<AiStage>("thinking");
  /** Moves "Reviewing your plan" on to "Thinking" after a beat; the reply is not held for it. */
  const reviewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The assistant entry currently being typed out; renders a caret at the end of its text. */
  const [typingId, setTypingId] = useState<string | null>(null);
  /** Set for a beat after a reply is copied, so its icon answers with a check. */
  const [copiedId, setCopiedId] = useState<string | null>(null);
  /** The reply currently being spoken aloud through Bulbul; null when silent. */
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const speechPlayer = useRef<AudioPlayer | null>(null);
  /** Resolves the playback wait when speech is cut short by closing voice mode. */
  const speechDone = useRef<(() => void) | null>(null);
  /** Hands-free voice conversation overlay state; the loop lives in voiceAlive. */
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voicePhase, setVoicePhase] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const voiceAlive = useRef(false);
  /** Invalidates async voice work when the orb closes or a new session starts. */
  const voiceSession = useRef(0);
  /** Blocks a second open while the microphone permission dialog is up. */
  const voiceOpening = useRef(false);
  /** True while this turn is recording and allowed to auto-finish on a pause. */
  const voiceRecording = useRef(false);
  /** Incremented per turn so a stale silence timer can't finish a newer one. */
  const voiceTurn = useRef(0);
  /** Consecutive empty turns; the third closes voice mode. */
  const voiceEmptyTurns = useRef(0);
  const voiceSilenceTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** Polls mic metering during playback so talking over the reply can interrupt it. */
  const voiceBargeTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** True once the user talks over the current utterance. */
  const voiceBargeHeard = useRef(false);
  /** Incremented per utterance so a late player cannot speak over a newer turn. */
  const voiceUtterance = useRef(0);
  /** True while a listening-turn watcher owns the live recording. */
  const voiceTurnLive = useRef(false);
  /** True while an utterance is being spoken in voice mode. */
  const voiceSaying = useRef(false);
  /** Latest send for voice-loop closures pinned to the render that started the loop. */
  const sendRef = useRef<((text: string, shots: Shot[], attachedText: string | undefined, fromComposer: boolean, voiceTurn: boolean) => Promise<{ id: string; text: string; actions: AgentAction[] } | null>) | null>(null);
  const voiceRecorder = useAudioRecorder(VOICE_CONVERSATION_OPTIONS);
  /** Live mic level 0–1 while listening; drives the voice-bar bars. */
  const voiceLevel = useSharedValue(0);
  /** The header's morphing menu: hamburger ⇄ X, holding New chat / Clear chat. */
  const [chatMenu, setChatMenu] = useState(false);
  /** Which page the small header menu shows; the language list opens over the actions. */
  const [menuPage, setMenuPage] = useState<"main" | "language">("main");
  /** Dictation language for the composer. PromptInput snapshots it when the mic opens. */
  const [voiceLanguageCode, setVoiceLanguageCode] = useState(DEFAULT_VOICE_LANGUAGE);
  const [languagePreparing, setLanguagePreparing] = useState(false);
  /** The language whose model is downloading now, so a slow older request can't clear it. */
  const languageRequest = useRef<string | null>(null);

  const greetingPhrase = greetingFor(voiceLanguageCode, user?.displayName);
  /** Warms the greeting while chat is open so voice mode speaks without a TTS wait. */
  useEffect(() => {
    if (!aiOn || voiceLanguageCode === "ur") return;
    void loadGreetingAudio(greetingPhrase, voiceLanguageCode, getIdToken).catch(() => undefined);
  }, [aiOn, getIdToken, greetingPhrase, voiceLanguageCode]);

  // Restore the last language dictated in, and warm its model while the chat opens so the
  // first phrase never waits on a ~30 MB download.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(VOICE_LANGUAGE_KEY)
      .then((saved) => {
        if (!alive || !saved) return;
        const language = voiceLanguage(saved);
        if (language.code !== saved) return;
        setVoiceLanguageCode(language.code);
        if (language.engine !== "on-device") return;
        languageRequest.current = language.code;
        setLanguagePreparing(true);
        void prepareLanguage(language.code).finally(() => {
          if (!alive || languageRequest.current !== language.code) return;
          languageRequest.current = null;
          setLanguagePreparing(false);
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  /** Header menu selection: remember it and start its model download while the menu closes. */
  const chooseVoiceLanguage = (code: string) => {
    const language = voiceLanguage(code);
    if (language.code === voiceLanguageCode) {
      setChatMenu(false);
      return;
    }
    haptics.select();
    setVoiceLanguageCode(language.code);
    setChatMenu(false);
    void AsyncStorage.setItem(VOICE_LANGUAGE_KEY, language.code).catch(() => undefined);
    if (language.engine !== "on-device") {
      languageRequest.current = null;
      setLanguagePreparing(false);
      return;
    }
    languageRequest.current = language.code;
    setLanguagePreparing(true);
    void prepareLanguage(language.code).finally(() => {
      if (languageRequest.current !== language.code) return;
      languageRequest.current = null;
      setLanguagePreparing(false);
    });
  };

  const [clearConfirm, setClearConfirm] = useState(false);
  /** While clearing runs, the dialog's button shows the spinner instead of the label alone. */
  const [clearBusy, setClearBusy] = useState(false);
  /** The clear wipe: 1 = the list has dispersed (invisible), driving out and in. */
  const clearAnim = useSharedValue(0);
  /** The header popover widens for the language grid and narrows back for the actions. */
  const menuWidth = useSharedValue(MENU_WIDTH);
  useEffect(() => {
    const next = menuPage === "language" ? MENU_WIDTH_LANGUAGE : MENU_WIDTH;
    menuWidth.value = reduce
      ? next
      : withTiming(next, { duration: 260, easing: Easing.inOut(Easing.cubic) });
  }, [menuPage, reduce, menuWidth]);
  const menuWidthStyle = useAnimatedStyle(() => ({ width: menuWidth.value }));
  /** Android's back gesture leaves the language page before it closes the menu. */
  useEffect(() => {
    if (!chatMenu) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (menuPage === "language") setMenuPage("main");
      else setChatMenu(false);
      return true;
    });
    return () => sub.remove();
  }, [chatMenu, menuPage]);
  /** Out: the history drifts up and dissolves; in: the empty greet rises back from below. */
  const clearListStyle = useAnimatedStyle(() => ({
    opacity: 1 - clearAnim.value,
    transform: [{ translateY: -18 * clearAnim.value }],
  }));
  /** Photos picked but not sent yet; they ride in the composer as thumbnails. */
  const [shots, setShots] = useState<Shot[]>([]);
  const [document, setDocument] = useState<{ name: string; text: string; truncated?: boolean; loading?: boolean } | null>(null);
  /** In-flight plan extraction a send can await instead of racing the chip. */
  const documentLoad = useRef<{ promise: Promise<string>; resolve: (t: string) => void; reject: (e: unknown) => void } | null>(null);
  const documentSeq = useRef(0);
  /** Chip fill 0→1 while a plan extracts; holds near-full until the text lands. */
  const docProgress = useRef(new RNAnimated.Value(0)).current;
  const docFillOpacity = useRef(new RNAnimated.Value(0)).current;
  const docAnim = useRef<ReturnType<typeof RNAnimated.timing> | null>(null);
  /** Shrinks still running, keyed by shot id. A send during a thumbnail spin waits here for the bytes. */
  const prepares = useRef(new Map<string, Promise<string>>());
  /** Shot ids already handed to a send, so a late prepare failure doesn't add a second error. */
  const consumed = useRef(new Set<string>());
  /** Attachment row stays mounted at height 0 so previews settle while closing. */
  const shotRowIn = useRef(new RNAnimated.Value(0)).current;
  const attachmentsOpen = shots.length > 0 || !!document;
  useEffect(() => {
    if (reduce) {
      shotRowIn.setValue(attachmentsOpen ? SHOT_ROW_HEIGHT : 0);
      return;
    }
    RNAnimated.timing(shotRowIn, {
      toValue: attachmentsOpen ? SHOT_ROW_HEIGHT : 0,
      duration: attachmentsOpen ? 210 : 180,
      easing: RNEasing.out(RNEasing.cubic),
      useNativeDriver: false,
    }).start();
  }, [reduce, attachmentsOpen, shotRowIn]);
  const shotRowStyle = React.useMemo(
    () => ({
      height: shotRowIn,
      opacity: shotRowIn.interpolate({
        inputRange: [0, SHOT_ROW_HEIGHT],
        outputRange: [0, 1],
      }),
      transform: [
        {
          translateY: shotRowIn.interpolate({
            inputRange: [0, SHOT_ROW_HEIGHT],
            outputRange: [-6, 0],
          }),
        },
      ],
    }),
    [shotRowIn],
  );
  /** Composer photo opened full screen; index points at the page to show. */
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  /** The custom camera overlay. */
  const [cameraOpen, setCameraOpen] = useState(false);
  /** A sent photo opened full screen, with its sibling photos available to swipe. */
  const [sentViewer, setSentViewer] = useState<{ uris: string[]; index: number } | null>(null);
  const abortRef = useRef<(() => void) | null>(null);
  /** Guards re-entry into send() across the same frame; `busy` alone lags a render behind. */
  const busyRef = useRef(false);
  /** The whole-meal camera opens once per visit. Closing the chat remounts this body. */
  const cameraStarted = useRef(false);
  /** The typing-pace reveal loop from send(); cancelled if a stream outlives the modal. */
  const revealRaf = useRef(0);
  /**
   * Hold the typing reply's footer for a beat after the stream ends so the "Responding" row
   * dissolves before the footer fades in.
   */
  const metaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(revealRaf.current);
      if (metaTimer.current) clearTimeout(metaTimer.current);
    };
  }, []);

  // Jump control state. Only one button is shown, chosen by scroll position; it is hidden
  // while the list moves and returns shortly after scrolling stops.
  const [jump, setJump] = useState(HIDDEN_JUMP);
  const nav = useRef<{ y: number; contentH: number; viewH: number; dir: "up" | "down" | null; idle: ReturnType<typeof setTimeout> | null }>({
    y: 0,
    contentH: 0,
    viewH: 0,
    dir: null,
    idle: null,
  });
  const [composerH, setComposerH] = useState(96);
  /** User rows keyed here play the short send entrance once; rehydrated history does not. */
  const enterSend = useRef(new Set<string>());

  useEffect(() => {
    let alive = true;
    setLoaded(false);
    const peeked = peekChatBones(chatUid);
    if (peeked) setBones(peeked);
    else void loadChatBones(chatUid).then((next) => {
      if (alive && next) setBones(next);
    });
    loadChat(chatUid).then((m) => {
      if (!alive) return;
      setMessages(m);
      setBones(bonesFromMessages(m));
      // Rehydrate the reply chrome saved with each message: every still-open approval and its
      // terminal state. Without this a restart re-opens resolved approvals as raw item cards.
      const p: Record<string, AgentAction[]> = {};
      const s: Record<string, ApprovalStatus> = {};
      for (const it of m) {
        if (it.role !== "assistant") continue;
        const acts = actionsFor(it);
        if (!acts.length) continue;
        p[it.id] = acts;
        acts.forEach((_, i) => {
          const state = it.actionStates?.[i] ?? (i === 0 ? it.actionState : undefined);
          if (state) s[actionKey(it.id, i)] = state;
        });
      }
      setPending(p);
      setCardState(s);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [chatUid]);

  // A used-up allowance is still used up after a restart; the notice comes back with it.
  useEffect(() => {
    let alive = true;
    void loadQuotaReset(chatUid).then((at) => {
      if (alive && at) setQuotaResetAt(at);
    });
    return () => {
      alive = false;
    };
  }, [chatUid]);

  const expireQuota = useCallback(() => setQuotaResetAt(null), []);

  // Catch up once the capsule has grown the composer.
  useEffect(() => {
    if (quotaResetAt === null) return;
    const id = setTimeout(() => {
      if (opening.current || followReply.current) {
        scroller.current?.scrollToEnd({ animated: true });
      }
    }, 260);
    return () => clearTimeout(id);
  }, [quotaResetAt]);

  const openUpgrade = useCallback(async () => {
    await withMinDelay(Promise.resolve(), 600);
    toast.show({
      title: "Pro is coming",
      body: "Payments aren’t ready yet. Pro and Max will arrive later.",
    });
  }, [toast]);

  // A pointer to the newest list for code that runs after an await — by then the state may be
  // gone (the user closed the chat) while the write still has to happen.
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const push = useCallback((m: ChatMessage) => {
    setMessages((prev) => {
      const next = [...prev, m];
      saveChat(next, chatUid);
      return next;
    });
    return m;
  }, [chatUid]);

  /**
   * Log each food in a multi-item reply as its own entry so it can be edited or removed alone.
   */
  const logAllItems = (entries: LogEntry[]) => {
    const slot = slotForNow();
    for (const entry of entries) logCustomFood({ ...entry, slot });
    haptics.success();
  };

  /** Marks the combined card as logged; the state persists across restarts. */
  const markItemsLogged = (id: string, count: number) => {
    setMessages((prev) => {
      const next = prev.map((m) => (m.id === id ? { ...m, itemsLogged: count } : m));
      saveChat(next, chatUid);
      return next;
    });
  };

  /** Marks a single item row as logged; once every item is logged, flips the whole card. */
  const markItemLogged = (id: string, index: number) => {
    setMessages((prev) => {
      const next = prev.map((m) => {
        if (m.id !== id) return m;
        const done = m.loggedItemIndexes ?? [];
        if (done.includes(index)) return m;
        const loggedItemIndexes = [...done, index];
        const total = m.items?.length ?? 0;
        return {
          ...m,
          loggedItemIndexes,
          itemsLogged: total > 1 && loggedItemIndexes.length >= total ? total : m.itemsLogged,
        };
      });
      saveChat(next, chatUid);
      return next;
    });
  };

  /** No AI configured: match the typed words against the on-device table. */
  const answerLocally = useCallback(
    (text: string) => {
      // "2 roti and dal, 1 katori rice" → one lookup per dish, best match for each.
      const parts = text
        .split(/\s*(?:,|\+|&|\n|\band\b|\bwith\b)\s*/i)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 6);
      const single = parts.length <= 1;
      const items: AiItem[] = [];
      const missed: string[] = [];
      for (const part of parts) {
        const parsed = parseQuery(part);
        const hits = searchIndianFoods(parsed.text, single ? 4 : 1);
        if (!hits.length) missed.push(part);
        for (const f of hits) {
          items.push({
            name: f.name,
            unit:
              parsed.unit === "g"
                ? "g"
                : parsed.unit === "katori"
                  ? "katori"
                  : "piece",
            qty: parsed.qty ?? 1,
            confidence: 1,
            est_kcal: null,
          });
        }
      }
      const text2 = items.length
        ? `Here’s what I found in the Indian food table. Tap one to pick a portion.${missed.length ? ` I couldn’t find: ${missed.join(", ")}.` : ""}`
        : "I couldn’t find that in the table. You can log it yourself with your own numbers.";
      return push(msg("assistant", text2, { local: true, items }));
    },
    [push],
  );

  /**
   * Record a terminal approval state on the message so it survives restarts. Read from the ref:
   * the chat may have closed by the time this runs, and a pending card could be run twice.
   */
  const settleAction = useCallback(
    (
      key: string,
      messageId: string,
      index: number,
      actionState: "applied" | "dismissed",
      appliedSummary?: string,
      undo?: UndoToken,
    ) => {
      setCardState((p) => ({ ...p, [key]: actionState }));
      const next = messagesRef.current.map((m) => {
        if (m.id !== messageId) return m;
        const actionStates = [...(m.actionStates ?? [])];
        actionStates[index] = actionState;
        const appliedSummaries = [...(m.appliedSummaries ?? [])];
        if (appliedSummary) appliedSummaries[index] = appliedSummary;
        let actionUndos = m.actionUndos;
        if (undo) {
          actionUndos = [...(m.actionUndos ?? [])];
          actionUndos[index] = undo;
        }
        return {
          ...m,
          actionStates,
          ...(appliedSummary ? { appliedSummaries } : {}),
          ...(actionUndos ? { actionUndos } : {}),
          // Older threads and the item-card guard still read the single fields for action 0.
          ...(index === 0
            ? { actionState, ...(appliedSummary ? { appliedSummary } : {}) }
            : {}),
        };
      });
      messagesRef.current = next;
      setMessages(next);
      saveChat(next, chatUid);
    },
    [chatUid],
  );

  /** After voice auto-applies, the bubble should show what happened, not "Tap Apply". */
  const patchAssistantText = useCallback(
    (messageId: string, text: string) => {
      const trimmed = text.trim().slice(0, 600);
      if (!trimmed) return;
      const next = messagesRef.current.map((m) =>
        m.id === messageId ? { ...m, text: trimmed } : m,
      );
      messagesRef.current = next;
      setMessages(next);
      saveChat(next, chatUid);
    },
    [chatUid],
  );

  /** Resolves an action's id to the meal and the day it is filed under. */
  const findMeal = useCallback(
    (id: string): { meal: PlannedMeal; date: string } | null => {
      for (const day of dayHistory) {
        const meal = mealsFor(day.date).find((m) => (m.logId ?? m.id) === id);
        if (meal) return { meal, date: day.date };
      }
      const todayMeal = meals.find((m) => (m.logId ?? m.id) === id);
      return todayMeal ? { meal: todayMeal, date: today } : null;
    },
    [dayHistory, mealsFor, meals, today],
  );

  /** Names the meal a correction targets, not just the verb, before the card is applied. */
  const describeAction = useCallback(
    (a: AgentAction): string => {
      if (a.type === "remove_meal" || a.type === "update_meal" || a.type === "move_meal") {
        const found = findMeal(a.id);
        if (found) {
          const { meal } = found;
          if (a.type === "remove_meal") {
            return `Remove ${meal.title}: ${Math.round(meal.kcal)} kcal (${meal.label}).`;
          }
          if (a.type === "update_meal") {
            const title = a.title ?? meal.title;
            const kcal = a.kcal ?? meal.kcal;
            return `Update ${meal.title}${title === meal.title ? "" : ` to ${title}`}: ${Math.round(
              kcal,
            )} kcal.`;
          }
          return `Move ${meal.title} to ${a.slot ?? meal.label}, ${a.date ?? found.date}.`;
        }
      }
      return actionSummary(a);
    },
    [findMeal],
  );

  /** The mark a proposal carries, so the card reads by its action at a glance. */
  const actionIcon = (a: AgentAction): React.ReactNode => {
    switch (a.type) {
      case "log_meal":
        return <UtensilsCrossed size={17} color={c.accent} strokeWidth={2.2} />;
      case "log_water":
        return <Droplets size={17} color={c.accent} strokeWidth={2.2} />;
      case "log_weight":
        return <Dumbbell size={17} color={c.accent} strokeWidth={2.2} />;
      case "log_sleep":
        return <Moon size={17} color={c.accent} strokeWidth={2.2} />;
      case "set_profile":
        return <User size={17} color={c.accent} strokeWidth={2.2} />;
      case "set_targets":
        return <Target size={17} color={c.accent} strokeWidth={2.2} />;
      case "plan":
        return <CalendarDays size={17} color={c.accent} strokeWidth={2.2} />;
      case "remove_meal":
        return <Trash2 size={17} color={c.accent} strokeWidth={2.2} />;
      case "update_meal":
        return <Pencil size={17} color={c.accent} strokeWidth={2.2} />;
      case "move_meal":
        return <ArrowLeftRight size={17} color={c.accent} strokeWidth={2.2} />;
      case "undo_last_meal":
        return <Undo2 size={17} color={c.accent} strokeWidth={2.2} />;
    }
  };

  /** The diary and plan writes an approved proposal runs through. */
  const executorPorts = useCallback(
    (): ExecutorPorts => ({
      logWater,
      removeWater,
      logWeight,
      todayWeight: weights.find((w) => w.date === today)?.kg ?? null,
      removeWeightToday,
      logSleep,
      sleepFor,
      removeSleepToday: () => removeSleep(todayKey()),
      todayKey,
      today,
      logCustomFood,
      removeLoggedMeal,
      restoreLoggedMeal,
      updateLoggedMeal,
      moveLoggedMeals,
      saveProfile,
      savePlan,
      clearPlan,
      findMeal,
      mealsFor,
      profile,
      plan,
      planSteps: planApplySteps,
      planSummary: planAppliedSummary,
    }),
    [
      logWater,
      removeWater,
      logWeight,
      removeWeightToday,
      logSleep,
      sleepFor,
      removeSleep,
      weights,
      today,
      logCustomFood,
      removeLoggedMeal,
      restoreLoggedMeal,
      updateLoggedMeal,
      moveLoggedMeals,
      saveProfile,
      savePlan,
      clearPlan,
      findMeal,
      mealsFor,
      profile,
      plan,
    ],
  );

  /** Runs a proposal the user approved. This is the only path that writes on the assistant's behalf. */
  const runAction = useCallback(
    async (key: string, messageId: string, index: number, a: AgentAction) => {
      // Two taps in the same frame would otherwise start two runs; the second must be a no-op.
      if (applyingRef.current.has(key)) return;
      applyingRef.current.add(key);
      setCardState((p) => ({ ...p, [key]: "applying" }));
      setActionError((p) => {
        const n = { ...p };
        delete n[key];
        return n;
      });
      try {
        const result = await executeApprovedAction(a, executorPorts(), {
          success: () => haptics.success(),
          tick: () => haptics.light(),
          paceMs: reduce ? 250 : 600,
          onPlanSteps: (steps) => {
            setActionSteps((p) => {
              const list = p[key];
              if (!list && steps[0]?.state !== "active") return p;
              return { ...p, [key]: steps };
            });
          },
        });
        settleAction(key, messageId, index, "applied", result.summary, result.undo);
        if (a.type === "plan") {
          // Remove the checklist once the summary is shown.
          setTimeout(() => {
            setActionSteps((p) => {
              const next = { ...p };
              delete next[key];
              return next;
            });
          }, 1000);
        }
      } catch (e) {
        // Stay actionable and say why, rather than snapping back as if nothing happened.
        setCardState((p) => ({ ...p, [key]: "pending" }));
        setActionSteps((p) => {
          const n = { ...p };
          delete n[key];
          return n;
        });
        setActionError((p) => ({
          ...p,
          [key]: friendlyErrorMessage(e, "The change could not be saved. Try again."),
        }));
      } finally {
        applyingRef.current.delete(key);
      }
    },
    [executorPorts, settleAction, reduce],
  );

  /** Puts back whatever that applied card replaced, using the token saved on the message. */
  const undoApply = useCallback(
    (key: string) => {
      const split = key.lastIndexOf(":");
      if (split < 0) return;
      const messageId = key.slice(0, split);
      const index = Number(key.slice(split + 1));
      const row = messagesRef.current.find((m) => m.id === messageId);
      const token = row?.actionUndos?.[index];
      if (!token) return;
      undoExecutedAction(token, executorPorts());
      setCardState((p) => ({ ...p, [key]: "pending" }));
      const next = messagesRef.current.map((m) => {
        if (m.id !== messageId) return m;
        const actionStates = [...(m.actionStates ?? [])];
        actionStates[index] = undefined;
        const appliedSummaries = [...(m.appliedSummaries ?? [])];
        appliedSummaries[index] = undefined;
        const actionUndos = [...(m.actionUndos ?? [])];
        actionUndos[index] = undefined;
        return {
          ...m,
          actionStates,
          appliedSummaries,
          actionUndos,
          ...(index === 0 ? { actionState: undefined, appliedSummary: undefined } : {}),
        };
      });
      messagesRef.current = next;
      setMessages(next);
      saveChat(next, chatUid);
      haptics.light();
    },
    [executorPorts, chatUid],
  );

  /** Copies a reply to the system clipboard; the icon answers with a check for a beat. */
  const copyReply = async (id: string, text: string) => {
    try {
      // A build made before expo-clipboard was added can't write, but the check still acks the tap.
      if (await nativeReady("ExpoClipboard")) {
        const Clipboard = await import("expo-clipboard");
        await Clipboard.setStringAsync(text);
      }
    } catch {
      // Copy is best-effort; the tick below is the tap's acknowledgement either way.
    }
    haptics.light();
    setCopiedId(id);
    setTimeout(() => setCopiedId((v) => (v === id ? null : v)), 2000);
  };

  /** Fetches and plays one phrase through Bulbul; a new phrase replaces the player. */
  const playSpeech = async (id: string, phrase: string, quiet = false, preloaded?: Promise<string>) => {
    setSpeakingId(id);
    const session = voiceSession.current;
    const utterance = voiceUtterance.current;
    const isOrb = id === "voice-orb";
    const live = () => voiceAlive.current && voiceSession.current === session;
    try {
      const audio = await (preloaded ?? speakText(phrase, getIdToken, voiceLanguageCode));
      if (isOrb && (!live() || utterance !== voiceUtterance.current || voiceBargeHeard.current)) {
        setSpeakingId((v) => (v === id ? null : v));
        return;
      }
      const { File, Paths } = await import("expo-file-system");
      const file = new File(Paths.cache, `noeur-speech-${id}.mp3`);
      file.create({ overwrite: true });
      file.write(audio, { encoding: "base64" });
      if (isOrb && !live()) return;
      const { createAudioPlayer } = await import("expo-audio");
      const previous = speechPlayer.current;
      speechPlayer.current = null;
      previous?.release();
      const player = createAudioPlayer(file.uri);
      if (isOrb && !live()) {
        player.release();
        return;
      }
      speechPlayer.current = player;
      if (isOrb && live()) setVoicePhase("speaking");
      await new Promise<void>((resolve) => {
        let settled = false;
        let subscription: { remove(): void } | null = null;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          subscription?.remove();
          if (speechDone.current === finish) speechDone.current = null;
          resolve();
        };
        speechDone.current = finish;
        subscription = player.addListener("playbackStatusUpdate", (status) => {
          if (status.didJustFinish) finish();
        });
        timer = setTimeout(finish, Math.min(30000, Math.max(6000, phrase.length * 150)));
        if (isOrb && (utterance !== voiceUtterance.current || voiceBargeHeard.current)) {
          if (speechPlayer.current === player) speechPlayer.current = null;
          player.release();
          finish();
          return;
        }
        player.play();
      });
      if (isOrb && !live()) return;
      setSpeakingId((v) => (v === id ? null : v));
    } catch (error) {
      if (!quiet && error instanceof AiError) push(msg("assistant", error.message));
      setSpeakingId((v) => (v === id ? null : v));
    }
  };

  /** Manual listen button: tapping the speaking reply again pauses it. */
  const listenToReply = async (id: string, text: string) => {
    if (speakingId === id) {
      speechPlayer.current?.pause();
      speechDone.current?.();
      setSpeakingId(null);
      return;
    }
    void playSpeech(id, text);
  };

  /** Speaks one phrase in voice mode while the mic stays live for interruptions. */
  const sayInVoice = async (phrase: string, preloaded?: Promise<string>) => {
    const session = voiceSession.current;
    const live = () => voiceAlive.current && voiceSession.current === session;
    voiceUtterance.current += 1;
    const utterance = voiceUtterance.current;
    voiceBargeHeard.current = false;
    voiceSaying.current = true;
    try {
      const listening = await startBargeRecording(session);
      if (!live()) return;
      if (listening) beginBargeWatch(session);
      await playSpeech("voice-orb", phrase, true, preloaded);
      if (!live() || utterance !== voiceUtterance.current) return;
      stopBargeWatch();
      if (voiceBargeHeard.current || voiceTurnLive.current) return;
      voiceRecording.current = false;
      await voiceRecorder.stop().catch(() => undefined);
    } finally {
      if (utterance === voiceUtterance.current) voiceSaying.current = false;
    }
  };

  const stopSilenceWatch = () => {
    if (voiceSilenceTimer.current) {
      clearInterval(voiceSilenceTimer.current);
      voiceSilenceTimer.current = null;
    }
  };

  const stopBargeWatch = () => {
    if (voiceBargeTimer.current) {
      clearInterval(voiceBargeTimer.current);
      voiceBargeTimer.current = null;
    }
  };

  /** Prepares the recorder, retrying once after a stop left by an interrupted turn. */
  const prepareVoiceRecorder = async (session: number): Promise<boolean> => {
    const live = () => voiceAlive.current && voiceSession.current === session;
    try {
      await voiceRecorder.prepareToRecordAsync();
    } catch {
      // A prepared recorder left by an interrupted turn rejects the next prepare.
      await voiceRecorder.stop().catch(() => undefined);
      if (!live()) return false;
      try {
        await voiceRecorder.prepareToRecordAsync();
      } catch {
        return false;
      }
    }
    return live();
  };

  /** Watches one live recording and ends the turn on a pause, silence, or the cap. */
  const beginVoiceTurnWatch = (session: number, heard = false, peakIn: number | null = null) => {
    const live = () => voiceAlive.current && voiceSession.current === session;
    stopSilenceWatch();
    voiceTurnLive.current = true;
    const turn = ++voiceTurn.current;
    let heardSpeech = heard;
    let quietSince: number | null = null;
    let loudSince: number | null = null;
    let peak: number | null = peakIn;
    const startedAt = Date.now();
    voiceSilenceTimer.current = setInterval(() => {
      if (!live() || turn !== voiceTurn.current || !voiceRecording.current) {
        stopSilenceWatch();
        return;
      }
      let db: number | undefined;
      try {
        const status = voiceRecorder.getStatus();
        if (!status.isRecording) return;
        db = status.metering;
      } catch {
        return;
      }
      if (typeof db !== "number") return;
      const now = Date.now();
      const gate =
        heardSpeech && peak !== null
          ? Math.max(VOICE_SPEECH_DB, peak - VOICE_PEAK_MARGIN_DB)
          : VOICE_SPEECH_DB;
      const level = Math.min(1, Math.max(0, (db + 60) / 35));
      voiceLevel.value = withTiming(db >= gate ? level : level * 0.35, { duration: 140 });
      if (db >= gate) {
        loudSince = loudSince ?? now;
        if (!heardSpeech && now - loudSince >= VOICE_SPEECH_HOLD_MS) heardSpeech = true;
        if (heardSpeech) {
          quietSince = null;
          peak = peak === null ? db : Math.max(peak, db);
        }
      } else {
        loudSince = null;
        if (heardSpeech && quietSince === null) quietSince = now;
      }
      const paused = heardSpeech && quietSince !== null && now - quietSince >= VOICE_SILENCE_MS;
      const noSpeech = !heardSpeech && now - startedAt >= VOICE_NO_SPEECH_MS;
      const overlong = heardSpeech && now - startedAt >= VOICE_MAX_TURN_MS;
      if (!paused && !noSpeech && !overlong) return;
      if (__DEV__) {
        const reason = paused ? "pause" : noSpeech ? "no-speech" : "max-turn";
        console.warn("[voice] turn end", reason, "peakDb", peak === null ? "none" : peak.toFixed(1));
      }
      stopSilenceWatch();
      void finishVoiceTurn();
    }, VOICE_POLL_MS);
  };

  /** Hands the live recording to the user, cutting playback without restarting the mic. */
  const takeOverVoiceTurn = (session: number, heard: boolean, peak: number | null) => {
    if (!voiceAlive.current || voiceSession.current !== session || voiceTurnLive.current || !voiceRecording.current) return;
    voiceBargeHeard.current = true;
    stopBargeWatch();
    stopSilenceWatch();
    speechPlayer.current?.pause();
    const finishSpeech = speechDone.current;
    speechDone.current = null;
    finishSpeech?.();
    setVoicePhase("listening");
    haptics.light();
    beginVoiceTurnWatch(session, heard, peak);
  };

  /** Starts recording silently under the reply so the user can talk over it. */
  const startBargeRecording = async (session: number): Promise<boolean> => {
    const live = () => voiceAlive.current && voiceSession.current === session;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!live() || !permission.granted) return false;
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        interruptionMode: "doNotMix",
      });
      if (!live()) return false;
      if (!(await prepareVoiceRecorder(session))) return false;
      speechPlayer.current?.pause();
      voiceRecorder.record();
      voiceRecording.current = true;
      return true;
    } catch {
      return false;
    }
  };

  /** Tapping while the agent speaks cuts playback and hands the turn to the user. */
  const interruptSpeechForUser = (session: number) => {
    if (!voiceAlive.current || voiceSession.current !== session) return;
    if (voiceRecording.current && !voiceTurnLive.current) {
      takeOverVoiceTurn(session, false, null);
      return;
    }
    voiceBargeHeard.current = true;
    stopBargeWatch();
    stopSilenceWatch();
    speechPlayer.current?.pause();
    const finishSpeech = speechDone.current;
    speechDone.current = null;
    finishSpeech?.();
    setVoicePhase("listening");
    haptics.light();
    if (voiceRecording.current) return;
    voiceTurnLive.current = true;
    void (async () => {
      const listening = await startBargeRecording(session);
      if (!voiceAlive.current || voiceSession.current !== session) return;
      if (listening) {
        beginVoiceTurnWatch(session, false, null);
      } else {
        voiceTurnLive.current = false;
        void startVoiceTurn();
      }
    })();
  };

  /** Polls metering during playback and interrupts on sustained speech above the echo. */
  const beginBargeWatch = (session: number) => {
    stopBargeWatch();
    let loudSince: number | null = null;
    let echoBase: number | null = null;
    let playingSince: number | null = null;
    let peak: number | null = null;
    const startedAt = Date.now();
    voiceBargeTimer.current = setInterval(() => {
      if (!voiceAlive.current || voiceSession.current !== session || !voiceRecording.current || voiceTurnLive.current) {
        stopBargeWatch();
        return;
      }
      let db: number | undefined;
      try {
        const status = voiceRecorder.getStatus();
        if (!status.isRecording) return;
        db = status.metering;
      } catch {
        return;
      }
      if (typeof db !== "number" || Date.now() - startedAt < 150) return;
      const now = Date.now();
      let gate = VOICE_SPEECH_DB;
      if (speechPlayer.current?.playing === true) {
        playingSince = playingSince ?? now;
        if (now - playingSince < VOICE_BARGE_LEARN_MS) {
          echoBase = echoBase === null ? db : echoBase * 0.7 + db * 0.3;
          loudSince = null;
          return;
        }
        if (echoBase === null) echoBase = db;
        gate = Math.min(-6, Math.max(VOICE_SPEECH_DB, echoBase + VOICE_BARGE_MARGIN_DB));
      }
      if (db >= gate) {
        loudSince = loudSince ?? now;
        peak = peak === null ? db : Math.max(peak, db);
        if (now - loudSince >= VOICE_BARGE_HOLD_MS) {
          stopBargeWatch();
          takeOverVoiceTurn(session, true, peak);
        }
      } else {
        loudSince = null;
      }
    }, VOICE_POLL_MS);
  };

  /** Ends the current recording, asks the assistant, speaks the summary, then listens again. */
  /** Past-tense spoken line for an applied action whose executor returns no summary. */
  const voiceDoneLine = (a: AgentAction): string => {
    switch (a.type) {
      case "log_water":
        return `Added ${a.ml} ml of water.`;
      case "log_weight":
        return `Saved ${a.kg} kg.`;
      case "log_sleep":
        return `Saved ${a.hours} hours of sleep.`;
      default:
        return actionSummary(a);
    }
  };

  /** Applies a voice turn's proposals at once and returns the words to speak back. */
  const applyVoiceResult = async (result: {
    id: string;
    text: string;
    actions: AgentAction[];
  }): Promise<{ spoken: string; audio: Promise<string> }> => {
    const lines: string[] = [];
    let planWaiting = false;
    for (let i = 0; i < result.actions.length; i++) {
      if (!voiceAlive.current) break;
      const a = result.actions[i];
      if (a.type === "plan") {
        planWaiting = true;
        continue;
      }
      const key = actionKey(result.id, i);
      try {
        const done = await executeApprovedAction(a, executorPorts(), {
          success: () => haptics.success(),
          tick: () => haptics.light(),
          paceMs: reduce ? 250 : 600,
        });
        settleAction(key, result.id, i, "applied", done.summary, done.undo);
        lines.push(done.summary ?? voiceDoneLine(a));
      } catch (error) {
        if (__DEV__) console.warn("[voice] auto-apply failed", error);
        lines.push("I couldn’t save that one.");
      }
    }
    if (planWaiting) lines.push("I’ve prepared a plan. Open the chat to review and apply it.");
    const spoken = lines.join(" ").trim();
    const audio = spoken
      ? speakText(spoken, getIdToken, voiceLanguageCode)
      : Promise.reject(new Error("empty"));
    if (spoken) patchAssistantText(result.id, spoken);
    return { spoken, audio };
  };

  const finishVoiceTurn = async () => {
    if (!voiceAlive.current || !voiceRecording.current) return;
    const session = voiceSession.current;
    const live = () => voiceAlive.current && voiceSession.current === session;
    voiceRecording.current = false;
    voiceTurnLive.current = false;
    stopSilenceWatch();
    setVoicePhase("thinking");
    voiceLevel.value = withTiming(0, { duration: 180 });
    let uri: string | null = null;
    try {
      await voiceRecorder.stop();
      uri = voiceRecorder.uri;
    } catch {
      uri = null;
    }
    const transcript = uri ? await handleVoiceTranscript(uri) : null;
    if (!live()) return;
    if (!transcript?.trim()) {
      voiceEmptyTurns.current += 1;
      if (voiceEmptyTurns.current >= 3) {
        closeVoiceMode();
        push(msg("assistant", "I still can’t hear the microphone. Check that no other app is using it, then try again."));
        return;
      }
      await sayInVoice("I couldn’t hear that. Try again.");
      if (live()) void startVoiceTurn();
      return;
    }
    voiceEmptyTurns.current = 0;
    if (isUndoPhrase(transcript)) {
      push(msg("user", transcript.trim()));
      const undoKey = lastUndoKey(messagesRef.current);
      if (undoKey) {
        undoApply(undoKey);
        push(msg("assistant", "That change was undone."));
        await sayInVoice("Undone.");
      } else {
        push(msg("assistant", "There’s nothing recent to undo."));
        await sayInVoice("There’s nothing recent to undo.");
      }
      if (live()) void startVoiceTurn();
      return;
    }
    const result = sendRef.current ? await sendRef.current(transcript.trim(), [], undefined, false, true) : null;
    if (!live()) return;
    let summary = "I couldn’t reach the assistant. Try again.";
    let speech: Promise<string> | undefined;
    if (result) {
      if (result.actions.length) {
        const applied = await applyVoiceResult(result);
        summary = applied.spoken;
        speech = applied.audio;
      } else {
        summary = spokenSummary(result.text, []);
        speech = speakText(summary, getIdToken, voiceLanguageCode);
      }
    }
    await sayInVoice(summary, speech);
    if (live()) void startVoiceTurn();
  };

  /** Records one spoken turn and auto-sends it once the user has paused. */
  const startVoiceTurn = async () => {
    if (!voiceAlive.current || voiceTurnLive.current || voiceSaying.current) return;
    const session = voiceSession.current;
    const live = () => voiceAlive.current && voiceSession.current === session;
    stopSilenceWatch();
    voiceRecording.current = false;
    setVoicePhase("listening");
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!live()) return;
      if (!permission.granted) {
        voiceAlive.current = false;
        voiceSession.current += 1;
        setVoiceOpen(false);
        setVoicePhase("idle");
        push(msg("assistant", "Microphone access is needed for voice conversations."));
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        interruptionMode: "doNotMix",
      });
      if (!live()) return;
      if (!(await prepareVoiceRecorder(session))) throw new Error("recorder prepare failed");
      if (!live()) {
        await voiceRecorder.stop().catch(() => undefined);
        return;
      }
      speechPlayer.current?.pause();
      voiceLevel.value = 0;
      voiceRecorder.record();
      voiceRecording.current = true;
      beginVoiceTurnWatch(session);
    } catch (error) {
      console.warn("[voice] startVoiceTurn failed", error);
      stopSilenceWatch();
      await voiceRecorder.stop().catch(() => undefined);
      if (!live()) return;
      voiceAlive.current = false;
      voiceSession.current += 1;
      setVoiceOpen(false);
      setVoicePhase("idle");
      push(msg("assistant", "Couldn’t start the microphone. Check that no other app is using it, then try again."));
    }
  };

  /** Normal composer submit; in voice mode the settled reply is spoken back, then listening resumes. */
  const submitFromComposer = async () => {
    const session = voiceSession.current;
    const live = () => voiceAlive.current && voiceSession.current === session;
    if (voiceAlive.current) setVoicePhase("thinking");
    const result = sendRef.current ? await sendRef.current(input, shots, document?.text, true, true) : null;
    if (!live() || !result) return;
    let summary: string;
    let speech: Promise<string>;
    if (result.actions.length) {
      const applied = await applyVoiceResult(result);
      summary = applied.spoken;
      speech = applied.audio;
    } else {
      summary = spokenSummary(result.text, []);
      speech = speakText(summary, getIdToken, voiceLanguageCode);
    }
    await sayInVoice(summary, speech);
    if (live()) void startVoiceTurn();
  };

  /** Opens the voice conversation with a spoken greeting in the chosen language. */
  const openVoiceMode = async () => {
    if (voiceOpen || busy || voiceOpening.current) return;
    voiceOpening.current = true;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        push(msg("assistant", "Microphone access is needed for voice conversations."));
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        interruptionMode: "doNotMix",
      });
      const session = ++voiceSession.current;
      voiceAlive.current = true;
      voiceTurnLive.current = false;
      voiceBargeHeard.current = false;
      voiceEmptyTurns.current = 0;
      speechPlayer.current?.pause();
      setVoiceOpen(true);
      setVoicePhase("thinking");
      const greeting = greetingFor(voiceLanguageCode, user?.displayName, nextGreetingVariant());
      const audio = loadGreetingAudio(greeting, voiceLanguageCode, getIdToken);
      await sayInVoice(greeting, audio);
      if (voiceAlive.current && voiceSession.current === session) void startVoiceTurn();
    } finally {
      voiceOpening.current = false;
    }
  };

  /** Closes the voice conversation, stopping any recording or speech in flight. */
  const closeVoiceMode = () => {
    voiceAlive.current = false;
    voiceSession.current += 1;
    voiceOpening.current = false;
    voiceRecording.current = false;
    voiceTurn.current += 1;
    voiceUtterance.current += 1;
    voiceTurnLive.current = false;
    voiceSaying.current = false;
    voiceBargeHeard.current = false;
    stopBargeWatch();
    stopSilenceWatch();
    voiceLevel.value = 0;
    const finishSpeech = speechDone.current;
    speechDone.current = null;
    finishSpeech?.();
    speechPlayer.current?.pause();
    speechPlayer.current?.release();
    speechPlayer.current = null;
    setSpeakingId(null);
    if (voiceRecorder.isRecording) void voiceRecorder.stop().catch(() => undefined);
    setVoiceOpen(false);
    setVoicePhase("idle");
  };

  useEffect(
    () => () => {
      voiceAlive.current = false;
      voiceSession.current += 1;
      if (voiceSilenceTimer.current) clearInterval(voiceSilenceTimer.current);
      stopBargeWatch();
      speechDone.current?.();
      speechPlayer.current?.release();
      speechPlayer.current = null;
      // The recorder hook releases its own recorder on unmount; touching it here throws.
    },
    [],
  );

  /** Starts the chip fill creeping toward full while extraction runs. */
  const startDocFill = () => {
    docAnim.current?.stop();
    docProgress.setValue(0);
    docFillOpacity.setValue(0.22);
    if (reduce) return;
    docAnim.current = RNAnimated.timing(docProgress, {
      toValue: 0.85,
      duration: 9000,
      easing: RNEasing.out(RNEasing.cubic),
      useNativeDriver: false,
    });
    docAnim.current.start();
  };

  /** Fills the chip to full and fades the fill out; resolves when the settle ends. */
  const finishDocFill = () =>
    new Promise<void>((resolve) => {
      docAnim.current?.stop();
      if (reduce) {
        resolve();
        return;
      }
      RNAnimated.parallel([
        RNAnimated.timing(docProgress, {
          toValue: 1,
          duration: 220,
          easing: RNEasing.out(RNEasing.cubic),
          useNativeDriver: false,
        }),
        RNAnimated.timing(docFillOpacity, { toValue: 0, duration: 320, useNativeDriver: false }),
      ]).start(() => resolve());
    });

  const cancelDocFill = () => {
    docAnim.current?.stop();
    docProgress.setValue(0);
    docFillOpacity.setValue(0);
  };

  /** Drops the chip and any send waiting on its extraction. */
  const discardDocument = () => {
    documentSeq.current += 1;
    documentLoad.current?.reject(new Error("removed"));
    documentLoad.current = null;
    cancelDocFill();
    setDocument(null);
  };

  const pickPlanFile = async () => {
    let seq = -1;
    try {
      const DocumentPicker = await import("expo-document-picker");
      const result = await DocumentPicker.getDocumentAsync({
        type: ["text/plain", "text/markdown", "text/*", "application/pdf"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const lowerName = asset.name.toLowerCase();
      const isPdf = lowerName.endsWith(".pdf");
      if (!isPdf && !lowerName.endsWith(".txt") && !lowerName.endsWith(".md")) {
        push(msg("assistant", "Choose a .txt, .md, or .pdf plan file."));
        return;
      }
      // Show the chip now; the fill tracks extraction instead of a blank wait.
      seq = ++documentSeq.current;
      let resolveLoad!: (t: string) => void;
      let rejectLoad!: (e: unknown) => void;
      const promise = new Promise<string>((res, rej) => {
        resolveLoad = res;
        rejectLoad = rej;
      });
      promise.catch(() => undefined);
      documentLoad.current = { promise, resolve: resolveLoad, reject: rejectLoad };
      setDocument({ name: asset.name, text: "", loading: true });
      startDocFill();
      let text = "";
      if (isPdf) {
        const res = await fetch(asset.uri);
        const blob = await res.blob();
        const extracted = await extractNutritionDocument(blob, asset.name, "diet_plan", (await getIdToken()) ?? undefined);
        text = (extracted.rawText ?? "").trim();
      } else {
        const { File } = await import("expo-file-system");
        text = await new File(asset.uri).text();
      }
      if (documentSeq.current !== seq) return;
      if (!text.trim()) {
        discardDocument();
        push(msg("assistant", "That file is empty. Choose a plan with meals or workouts in it."));
        return;
      }
      // Long plans are cut to what the model can take in one go.
      const sliced = text.slice(0, PLAN_TEXT_LIMIT);
      await finishDocFill();
      if (documentSeq.current !== seq) return;
      setDocument({
        name: asset.name,
        text: sliced,
        truncated: text.length > PLAN_TEXT_LIMIT,
      });
      documentLoad.current?.resolve(sliced);
      documentLoad.current = null;
      setShots([]);
      haptics.light();
    } catch {
      if (seq >= 0 && documentSeq.current !== seq) return;
      documentLoad.current?.reject(new Error("open failed"));
      documentLoad.current = null;
      cancelDocFill();
      setDocument(null);
      push(msg("assistant", "I couldn’t open that file. Choose a plain text, Markdown, or PDF plan."));
    }
  };

  /** Extracts a packaged food nutrition label via Sarvam Document AI. */
  const extractLabelFromShot = async (shot: Shot) => {
    const res = await fetch(shot.uri);
    const blob = await res.blob();
    return extractNutritionDocument(blob, "nutrition-label.jpg", "nutrition_label", (await getIdToken()) ?? undefined);
  };

  /** Classifies a Document AI result as a label, uncertain, or not a label. */
  const classifyLabelResult = (extracted: {
    calories?: number;
    proteinG?: number;
    carbsG?: number;
    fatG?: number;
    fiberG?: number;
    sugarG?: number;
    sodiumMg?: number;
    rawText?: string;
  }): "label" | "uncertain" | "food" => {
    const macroCount = [
      extracted.proteinG,
      extracted.carbsG,
      extracted.fatG,
      extracted.fiberG,
      extracted.sugarG,
      extracted.sodiumMg,
    ].filter((v) => v != null).length;
    if (extracted.calories != null || macroCount >= 2) return "label";
    const raw = (extracted.rawText ?? "").toLowerCase();
    if (/\b(nutrition|kcal|energy|protein|carbohydrate|total fat|serving|sodium)\b/.test(raw)) {
      return "uncertain";
    }
    return "food";
  };

  /** Base64 for each shot, waiting on any whose shrink is still running. Failed shots drop out. */
  const shotsToImages = async (list: Shot[]): Promise<string[]> => {
    // Preparation starts one frame after the thumbnails paint, so a send in that same frame
    // can find a pending shot with no promise yet. Wait briefly for the work to be registered.
    const bytesOf = (s: Shot) =>
      new Promise<string>((resolve) => {
        let tries = 0;
        const look = () => {
          const prep = prepares.current.get(s.id);
          if (prep) {
            prep.then(resolve).catch(() => resolve(""));
            return;
          }
          if (++tries > 20) {
            resolve("");
            return;
          }
          requestAnimationFrame(look);
        };
        look();
      });
    const out = await Promise.all(
      list.map(async (s) => (s.b64 ? s.b64 : bytesOf(s))),
    );
    return out.filter(Boolean);
  };

  const send = async (
    text: string,
    shots: Shot[] = [],
    attachedText?: string,
    fromComposer = false,
    voiceTurn = false,
  ): Promise<{ id: string; text: string; actions: AgentAction[] } | null> => {
    let liveId: string | null = null;
    const clean = text.trim();
    // A ref, not just the busy state: Enter can fire two submit events in one frame, and both
    // would read the same stale `busy` and send the message twice.
    if (busyRef.current) return null;
    if (quotaResetAt !== null) return null;
    if (!clean && !shots.length && !attachedText && !documentLoad.current) return null;
    busyRef.current = true;
    const pendingDoc = documentLoad.current;
    if (pendingDoc) {
      try {
        attachedText = await pendingDoc.promise;
      } catch {
        attachedText = undefined;
      }
      if (documentLoad.current === pendingDoc) documentLoad.current = null;
    }
    if (!clean && !shots.length && !attachedText) {
      busyRef.current = false;
      return null;
    }
    haptics.light();
    // Photos without text are sent without a caption; a generated caption would look
    // user-authored.
    const planDoc = attachedText
      ? {
          name: document?.name ?? "plan file",
          text: attachedText,
          truncated: document?.truncated,
        }
      : undefined;
    const userMsg = msg("user", clean || (planDoc ? `Attached plan: ${planDoc.name}` : ""), {
      imageUris: shots.map((s) => s.uri),
      imageAspects: shots.map((s) => s.aspect),
      ...(planDoc ? { doc: planDoc } : {}),
    });
    setInput("");
    if (fromComposer && !reduce && clean && !shots.length && !planDoc) {
      enterSend.current.add(userMsg.id);
    }
    push(userMsg);
    if (isUndoPhrase(clean) && !shots.length && !attachedText) {
      const undoKey = lastUndoKey(messagesRef.current);
      jumpToLatest.current = true;
      requestAnimationFrame(() => {
        if (jumpToLatest.current) scroller.current?.scrollToEnd({ animated: false });
      });
      if (undoKey) undoApply(undoKey);
      push(
        msg(
          "assistant",
          undoKey ? "That change was undone." : "There’s nothing recent to undo.",
        ),
      );
      busyRef.current = false;
      return null;
    }
    // The sent bubble is below the fold until it measures. Jump on that size change, and already
    // now for the common case where it has, so the reply wait never looks frozen above the input.
    jumpToLatest.current = true;
    requestAnimationFrame(() => {
      if (jumpToLatest.current) scroller.current?.scrollToEnd({ animated: false });
    });
    setBusy(true);
    // A pasted plan or a long request is read, not thought about: the line says what is happening.
    const reading = !!(attachedText || clean.length > 600);
    setStage(reading ? "reviewing" : "thinking");
    // The model reads the plan during the same wait as thinking, so the split is approximate:
    // reviewing gets a couple of seconds, then the row moves on (never back) as the answer comes.
    // The reply itself is never held for the label.
    if (reviewTimer.current) clearTimeout(reviewTimer.current);
    reviewTimer.current = reading
      ? setTimeout(() => setStage((s) => laterStage(s, "thinking")), 2500)
      : shots.length === 0
        ? setTimeout(() => setStage((s) => laterStage(s, "clarifying")), 950)
        : null;
    setShots([]);
    setPreviewOpen(false);
    setDocument(null);
    // A thumbnail can still be shrinking when the message leaves (the photo shows instantly).
    // The bubble already carries the preview, so the wait only delays the ask, never the send.
    for (const s of shots) consumed.current.add(s.id);
    const images = await shotsToImages(shots);
    try {
      // Without a worker URL, match against the on-device table instead of issuing a request
      // that cannot succeed.
      if (!aiOn) {
        answerLocally(clean);
        return null;
      }
      // Detected label values ride along in the request; the assistant answers in-flow.
      let labelContext = "";
      if (!attachedText && shots.length === 1) {
        const lower = clean.toLowerCase();
        const labelHint =
          /\b(label|nutrition facts|nutrition info|ingredients|per 100|barcode|packet|pack|carton|wrapper)\b/.test(
            lower,
          );
        const foodHint = /\b(plate|meal|dish|bowl|thali|lunch|dinner|breakfast|ate|eating)\b/.test(
          lower,
        );
        if (labelHint || !foodHint) {
          try {
            const extracted = await extractLabelFromShot(shots[0]);
            if (classifyLabelResult(extracted) === "label") {
              const bits = [
                extracted.productName ? `product: ${extracted.productName}` : null,
                extracted.servingSize ? `serving: ${extracted.servingSize}` : null,
                extracted.calories != null ? `${Math.round(extracted.calories)} kcal` : null,
                extracted.proteinG != null ? `protein ${extracted.proteinG}g` : null,
                extracted.carbsG != null ? `carbs ${extracted.carbsG}g` : null,
                extracted.fatG != null ? `fat ${extracted.fatG}g` : null,
                extracted.fiberG != null ? `fiber ${extracted.fiberG}g` : null,
                extracted.sugarG != null ? `sugar ${extracted.sugarG}g` : null,
                extracted.sodiumMg != null ? `sodium ${extracted.sodiumMg}mg` : null,
              ].filter(Boolean);
              if (bits.length) {
                labelContext = `\n\n[The attached photo is a nutrition label. Extracted values: ${bits.join(", ")}. Use these exact numbers in your answer and any log proposal.]`;
              }
            }
          } catch {
            // Vision lane still sees the photo; a failed scan never blocks the reply.
          }
        }
      }
      // The Worker never sees the user's log, so put the day in the question. Read the three
      // previous days from the diary source so corrections are visible to the next question.
      const recent = [1, 2, 3]
        .map((daysAgo) => {
          const date = shiftDateKey(today, -daysAgo);
          const dayMeals = mealsFor(date);
          return {
            date,
            meals: dayMeals,
            waterMl: waterFor(date),
            sleepHours: sleepFor(date),
            totals: {
              kcal: dayMeals.reduce((total, meal) => total + meal.kcal, 0),
              protein: dayMeals.reduce((total, meal) => total + meal.protein, 0),
              carbs: dayMeals.reduce((total, meal) => total + meal.carbs, 0),
              fat: dayMeals.reduce((total, meal) => total + meal.fat, 0),
            },
          };
        })
        .reverse();
      const dayContext = buildAssistantContext({
        now: new Date(),
        today,
        meals,
        profile,
        waterMl: waterTodayMl,
        sleepHours: sleepFor(today),
        plan,
        donePlanMealIds: ticks[today]?.meals ?? [],
        history: dayHistory,
        historyDays,
        streak,
        weights,
        recent,
      });
      // A photo-only follow-up continues the previous plate. The model sees the earlier reply
      // but not its photos, so say that the new shots belong to the same meal.
      const prevUser = [...messages].reverse().find((m) => m.role === "user");
      const addingToPlate =
        !attachedText && images.length > 0 && (prevUser?.imageUris?.length ?? 0) > 0;
      const plateNote = addingToPlate
        ? "\n\nThe user is adding more photos of the meal they already sent. Treat every photo as one meal: combine the new dishes with the ones you identified earlier and give one combined answer, not a separate meal."
        : "";
      const requestText = attachedText
        ? `${dayContext}\n\n${clean || "Please read and import this plan."}\n\nAttached file: plan text\n\nThe plan is pasted below as plain text in this message, not a file you need to open. Import it exactly as written using the plan action and never say you cannot read files.\n\n${attachedText}`
        : `${dayContext}\n\n${clean || "What’s in this photo? Tell me what I’m eating and how it fits today."}${plateNote}${labelContext}`;
      const history = [...messages.slice(-11), { ...userMsg, text: requestText }].map((m) => {
        if (m.role !== "assistant") return { role: m.role, text: m.text };
        // A marker only when every proposal on the message settled the same way; a mixed
        // message would otherwise claim a state for changes that never happened.
        const acts = actionsFor(m);
        const states = acts.map(
          (_, i) => m.actionStates?.[i] ?? (i === 0 ? m.actionState : undefined),
        );
        const settled =
          states.length > 0 && states.every((s) => s === states[0]) ? states[0] : undefined;
        return { role: m.role, text: settled ? `${m.text}\n[${settled}]` : m.text };
      });
      // Push the reply first and fill it as text streams in. The id is hoisted so the failure
      // path can remove it again; an empty assistant bubble would otherwise persist.
      const live = msg("assistant", "");
      liveId = live.id;
      push(live);
      // A fast re-send must cancel any pending footer-release from the previous reply.
      if (metaTimer.current) clearTimeout(metaTimer.current);
      metaTimer.current = null;
      setTypingId(live.id);
      // Follow this reply through its final layout, including the action card that lands after
      // the text. A drag hands the list back to the reader.
      followReply.current = true;
      if (followTimer.current) clearTimeout(followTimer.current);
      followTimer.current = null;
      // Scroll to the live edge even if the user had scrolled up; the near-bottom guard keeps
      // the stream in view as it types.
      requestAnimationFrame(() => scroller.current?.scrollToEnd({ animated: true }));
      // The model streams faster than the text is rendered, so incoming text is buffered and
      // revealed at a typing pace instead of appearing all at once.
      let streamed = "";
      let shown = 0;
      let streamDone = false;
      let lastFrame = 0;
      let revealAt = 0;
      let pauseUntil = 0;
      let lastVisible = 0;
      let finishReveal: () => void = () => undefined;
      const revealFinished = new Promise<void>((r) => {
        finishReveal = r;
      });
      const paintReveal = (t: number) => {
        const dt = lastFrame ? t - lastFrame : 16;
        lastFrame = t;
        const lag = streamed.length - shown;
        if (lag > 0) {
          if (!revealAt) revealAt = t + 900;
          if (t < revealAt || t < pauseUntil) {
            revealRaf.current = requestAnimationFrame(paintReveal);
            return;
          }
          // Person-paced typing while the model writes; past the end of the stream it keeps
          // flowing at a readable clip instead of snapping. The small pauses after punctuation
          // keep short greetings from feeling like one instant text replacement.
          const rate = streamDone ? Math.min(64, 36 + lag * 0.35) : Math.min(44, 26 + lag * 0.25);
          shown = Math.min(streamed.length, shown + (dt * rate) / 1000);
          const visible = Math.floor(shown);
          const text = streamed.slice(0, visible);
          setMessages((prev) => prev.map((m) => (m.id === live.id ? { ...m, text } : m)));
          const last = text[text.length - 1];
          if (visible > lastVisible && /[.!?,:;]/.test(last ?? "")) {
            pauseUntil = t + (last === "," || last === ";" ? 70 : 120);
          }
          lastVisible = visible;
        }
        if (!streamDone || shown < streamed.length) {
          revealRaf.current = requestAnimationFrame(paintReveal);
        } else {
          finishReveal();
        }
      };

      if (!voiceTurn) revealRaf.current = requestAnimationFrame(paintReveal);
      const ans = await askAssistantStreamed({
        messages: history,
        images,
        getToken: getIdToken,
        onAbort: (abort) => {
          abortRef.current = abort;
        },
        onText: (partial) => {
          // The first chunk means the answer is arriving: the row moves to "Responding" and stays
          // until the stream ends. The row paces its own words; this only reports the event.
          streamed = partial;
          if (voiceTurn) {
            setMessages((prev) =>
              prev.map((m) => (m.id === live.id ? { ...m, text: partial } : m)),
            );
          }
          setStage((s) => laterStage(s, "responding"));
        },
      });
      abortRef.current = null;
      // Seed the reveal from a non-streamed fallback answer.
      if (!streamed && ans.reply) {
        streamed = ans.reply;
        setStage((s) => laterStage(s, "responding"));
      }
      streamDone = true;
      if (voiceTurn) {
        finishReveal();
      } else {
        // Finalize actions/items only once the text has finished typing, like ChatGPT's tool
        // cards appearing after the message lands. The timeout races the reveal so a backgrounded
        // app (rAF paused) can never wedge the send loop.
        await Promise.race([revealFinished, new Promise((r) => setTimeout(r, 20000))]);
        cancelAnimationFrame(revealRaf.current);
      }
      // `notes` is the model's private caveat field; keep it out of the reply so meta-chatter
      // never reaches the chat.
      const body = ans.reply;
      const actions = ans.actions?.length ? ans.actions : ans.action ? [ans.action] : [];
      setMessages((prev) => {
        const next = prev.map((m) =>
          m.id === live.id
            ? {
                ...m,
                text: body || streamed,
                items: ans.items,
                action: actions[0] ?? null,
                actions,
              }
            : m,
        );
        saveChat(next, chatUid);
        return next;
      });
      if (actions.length) setPending((prev) => ({ ...prev, [live.id]: actions }));
      return { id: live.id, text: body || streamed, actions };
    } catch (e) {
      cancelAnimationFrame(revealRaf.current);
      // Drop the empty placeholder so a failed send leaves no trace.
      if (liveId) {
        setMessages((prev) => {
          const next = prev.filter((m) => m.id !== liveId);
          saveChat(next, chatUid);
          return next;
        });
      }
      const err = e instanceof AiError ? e : null;
      // A used-up day is composer state, not a chat message: no bubble, just the countdown.
      if (err?.kind === "quota") {
        const resetAt = Date.now() + (err.retryAfter ?? secondsToUtcMidnight()) * 1000;
        setQuotaResetAt(resetAt);
        void saveQuotaReset(chatUid, resetAt);
        return null;
      }
      if (shots.length || attachedText) {
        push(
          msg(
            "assistant",
            err?.message ?? "Couldn’t read that photo. Try typing what you ate.",
          ),
        );
      } else {
        push(
          msg(
            "assistant",
            err?.message ?? "Couldn’t reach the assistant. Check your connection.",
          ),
        );
      }
    } finally {
      if (reviewTimer.current) clearTimeout(reviewTimer.current);
      reviewTimer.current = null;
      busyRef.current = false;
      setBusy(false);
      // The status row dissolves (its FadeOut is 120 ms); only after it's gone does the
      // reply's time + copy fade in — "Responding" never overlaps the footer.
      if (metaTimer.current) clearTimeout(metaTimer.current);
      metaTimer.current = setTimeout(() => {
        metaTimer.current = null;
        setTypingId(null);
        requestAnimationFrame(() => {
          if (followReply.current) scroller.current?.scrollToEnd({ animated: true });
          else followIfNearBottom(true);
        });
        // The action card can measure a beat after the text; keep following briefly, then
        // release the list so opening a card later never moves the reader.
        if (followTimer.current) clearTimeout(followTimer.current);
        followTimer.current = setTimeout(() => {
          followTimer.current = null;
          followReply.current = false;
        }, 1200);
      }, 160);
    }
    return null;
  };

  /** Keeps sendRef on the latest render so voice turns never send a stale day context. */
  useEffect(() => {
    sendRef.current = send;
  });

  /** Send a recorded utterance to the model and return its transcript. Returns null on failure so
   *  the live words stand; only actionable errors (sign in, quota, setup) are surfaced. */
  const [voiceAgentOpen, setVoiceAgentOpen] = useState(false);
  const [voiceAgentAvailable, setVoiceAgentAvailable] = useState(false);
  const voiceAgentSummary =
    `Today so far: ${Math.round(meals.reduce((sum, m) => sum + m.kcal, 0))} kcal logged, ` +
    `${waterTodayMl} ml water. Answer nutrition, workout and progress questions from this summary; ` +
    `for logging, tell the user to use the chat below and tap Apply on any proposal.`;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [features, sdk] = await Promise.all([fetchWorkerFeatures(), loadVoiceAgentSdk()]);
      if (!cancelled && features.voiceAgent && sdk) setVoiceAgentAvailable(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleVoiceTranscript = async (uri: string): Promise<string | null> => {
    try {
      // Chat keeps Saaras as its speech-to-text provider; Dictate is for the editor fields.
      const spoken = await transcribeVoice(uri, getIdToken, voiceLanguageCode);
      if (spoken) haptics.light();
      return spoken;
    } catch (error) {
      if (!(error instanceof AiError)) return null;
      // The transcript is now the whole answer: unlike the old live-preview flow, there is no
      // platform text to fall back on, so every failure needs to say what happened.
      push(msg("assistant", error.message));
      return null;
    }
  };

  /** Turns picked files into composer tiles and starts their upload-size copies. */
  const addShots = (
    assets: { uri: string; width?: number | null; height?: number | null }[],
    tapped = true,
    replace = false,
  ) => {
    // Retry replaces the row so a restored photo is never appended to an older draft.
    const room = MAX_SHOTS - (replace ? 0 : shots.length);
    if (replace && !assets.length) {
      setShots([]);
      return;
    }
    if (room <= 0) return;
    const stamp = Date.now();
    const added: Shot[] = assets.slice(0, room).map((asset, i) => {
      const rawAspect =
        asset.width && asset.height ? asset.width / asset.height : 1;
      return {
        id: `${stamp}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        uri: asset.uri,
        b64: "",
        aspect: Math.min(1.5, Math.max(0.66, rawAspect)),
        width: asset.width ?? undefined,
        height: asset.height ?? undefined,
        pending: true,
      };
    });
    if (!added.length) return;
    setShots((prev) => (replace ? added : [...prev, ...added]).slice(0, MAX_SHOTS));
    if (tapped) haptics.light();
    // Every tile shrinks in parallel; each clears its own spinner as its bytes arrive, so
    // the row settles one photo at a time instead of snapping once at the end.
    // 448 px keeps three photos under Groq's 7k input-token/minute vision budget; larger
    // images were rejected before the request ever ran.
    const edge = 448;
    const startPreparing = () => {
      for (const shot of added) {
        const prep = prepareImage(shot.uri, edge, 0.5);
        prepares.current.set(shot.id, prep);
        prep
          .then((b64) => {
            setShots((prev) =>
              prev.map((s) => (s.id === shot.id ? { ...s, b64, pending: false } : s)),
            );
          })
          .catch(() => {
            setShots((prev) => prev.filter((s) => s.id !== shot.id));
            // A photo that fails after the message left is covered by the send's own error.
            if (!consumed.current.has(shot.id)) {
              push(
                msg(
                  "assistant",
                  "Couldn’t open that photo. Try again or type what you ate.",
                ),
              );
            }
          })
          .finally(() => {
            prepares.current.delete(shot.id);
            consumed.current.delete(shot.id);
          });
      }
    };
    // Paint the row first: the module import and native shrink calls would otherwise hold
    // the first frame that shows the photo.
    requestAnimationFrame(startPreparing);
  };

  /** Pulls the newest prompt back into the composer and drops its reply, so a resend replaces it. */
  const editPrompt = (m: ChatMessage) => {
    if (busyRef.current) return;
    const at = messages.findIndex((x) => x.id === m.id);
    if (at < 0) return;
    const dropped = messages.slice(at).map((x) => x.id);
    const next = messages.slice(0, at);

    const dropAll = <T,>(record: Record<string, T>) =>
      dropped.reduce((out, id) => dropActionKeys(out, id), record);

    messagesRef.current = next;
    setMessages(next);
    saveChat(next, chatUid);
    setPending((prev) => {
      const out = { ...prev };
      for (const id of dropped) delete out[id];
      return out;
    });
    setCardState(dropAll);
    setActionSteps(dropAll);
    setActionError(dropAll);

    // A plan-only send displays a generated caption; the composer gets the empty text back.
    const caption = m.doc ? `Attached plan: ${m.doc.name}` : null;
    setInput(caption && m.text === caption ? "" : m.text);
    setDocument(m.doc ?? null);
    const uris = m.imageUris?.length ? m.imageUris : m.imageUri ? [m.imageUri] : [];
    addShots(
      uris.map((uri, i) => {
        const aspect = m.imageAspects?.[i] ?? (i === 0 ? m.imageAspect : undefined) ?? 1;
        return { uri, width: 1000, height: 1000 / aspect };
      }),
      false,
      true,
    );
    haptics.light();
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const pickPhoto = async (fromCamera: boolean) => {
    if (!aiOn || busy) return;
    const room = MAX_SHOTS - shots.length;
    if (room <= 0) {
      push(
        msg(
          "assistant",
          "You can attach up to three photos to one message. Send these, then add the rest in your next message and I’ll combine them.",
        ),
      );
      return;
    }
    // The camera is an in-app overlay, so it needs no external picker module.
    if (fromCamera) {
      // Warm the manipulator while the user frames the shot; the tile shrinks the moment it lands.
      void import("expo-image-manipulator").catch(() => {});
      setCameraOpen(true);
      return;
    }
    // On a build made before the photo modules were added, answer with the same hint as a failed
    // import would, but probe first so the missing module doesn't trip LogBox.
    if (!(await nativeReady("ExponentImagePicker"))) {
      push(
        msg(
          "assistant",
          "Photo scanning isn’t available in this version. Update the app and try again, or just type what you ate.",
        ),
      );
      return;
    }
    let ImagePicker: typeof import("expo-image-picker");
    try {
      ImagePicker = await import("expo-image-picker");
    } catch {
      push(
        msg(
          "assistant",
          "Photo scanning isn’t available in this version. Update the app and try again, or just type what you ate.",
        ),
      );
      return;
    }
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        push(
          msg(
            "assistant",
            "Photo access is off. Allow it in Settings, or just type what you ate.",
          ),
        );
        return;
      }
      // The manipulator module is slow to evaluate the first time. Load it while the user is
      // still choosing, so the tiles don't wait on it after the picker closes.
      void import("expo-image-manipulator").catch(() => {});
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.7,
        // Pick as many as the message still has room for; one slot keeps the familiar
        // single-tap flow instead of a selection sheet.
        allowsMultipleSelection: room > 1,
        selectionLimit: room,
        orderedSelection: true,
      });
      if (res.canceled || !res.assets.length) return;
      // Each tile carries the picked file and a spinner while its upload copy is made, so tiles
      // land the instant the picker closes; waiting for every shrink leaves the composer empty.
      addShots(res.assets);
    } catch {
      push(
        msg(
          "assistant",
          "Couldn’t open that photo. Try again or type what you ate.",
        ),
      );
    }
  };

  // The launch effect below is a one-shot (it runs when the chat opens); keep it pointed at the
  // latest pickPhoto without re-arming its 450 ms delay on every render.
  const pickPhotoRef = useRef(pickPhoto);
  useEffect(() => {
    pickPhotoRef.current = pickPhoto;
  });


  useEffect(() => {
    if (!launchCamera) return;
    // Let the chat finish sliding in first; closing the camera then lands on a settled composer
    // instead of the entrance still playing underneath it.
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || cameraStarted.current) return;
      cameraStarted.current = true;
      void pickPhotoRef.current(true);
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [launchCamera]);

  /** Opens the viewer on one composer photo. */
  const openPreview = (index: number) => {
    setPreviewIndex(index);
    setPreviewOpen(true);
  };

  /** Drops one composer photo; the viewer closes or steps back if it was showing that page. */
  const removeShot = (index: number) => {
    const next = shots.filter((_, i) => i !== index);
    setShots(next);
    if (!next.length) setPreviewOpen(false);
    else setPreviewIndex((i) => Math.min(i > index ? i - 1 : i, next.length - 1));
  };

  /** Swaps a cropped photo in place and makes a fresh upload copy for it. The new id keeps an
   *  in-flight copy of the old file from landing on the new thumbnail. */
  const editShot = (index: number, photo: { uri: string; width: number; height: number }) => {
    if (!shots[index]) return;
    const id = `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
    const edited: Shot = {
      id,
      uri: photo.uri,
      b64: "",
      aspect: Math.min(1.5, Math.max(0.66, photo.width / photo.height)),
      width: photo.width,
      height: photo.height,
      pending: true,
    };
    const prep = prepareImage(photo.uri);
    prepares.current.set(id, prep);
    prep
      .then((b64) => {
        setShots((prev) => prev.map((s) => (s.id === id ? { ...s, b64, pending: false } : s)));
      })
      .catch(() => {
        setShots((prev) => prev.filter((s) => s.id !== id));
        if (!consumed.current.has(id)) {
          push(
            msg("assistant", "Couldn’t use that crop. Try again or type what you ate."),
          );
        }
      })
      .finally(() => {
        prepares.current.delete(id);
        consumed.current.delete(id);
      });
    setShots((prev) => prev.map((s, i) => (i === index ? edited : s)));
  };

  const resetChat = () => {
    setClearConfirm(true);
  };

  const confirmClearChat = async () => {
    if (clearBusy) return;
    setClearBusy(true);
    // The messages disperse upward while the storage clears; the empty greet then
    // rises back in. A minimum hold keeps the dialog's spinner visible at all.
    clearAnim.value = withTiming(1, CLEAR_OUT);
    await withMinDelay(clearChat(chatUid), 600);
    setMessages([]);
    setPending({});
    setCardState({});
    setInput("");
    setShots([]);
    setPreviewOpen(false);
    setDocument(null);
    clearAnim.value = withTiming(0, CLEAR_IN);
    setClearBusy(false);
    setClearConfirm(false);
  };

  // Chooses between the jump-to-top and jump-to-bottom button. Near the top it offers "down";
  // otherwise it points along the last scroll direction.
  const refreshJump = () => {
    const { y, contentH, viewH, dir } = nav.current;
    const hasOverflow = contentH > viewH + 40;
    const distBottom = contentH - y - viewH;
    let next = HIDDEN_JUMP;
    if (hasOverflow && distBottom > 120) {
      next =
        y <= 40 || dir === "down"
          ? { showUp: false, showDown: true }
          : { showUp: true, showDown: false };
    }
    setJump((prev) =>
      prev.showUp === next.showUp && prev.showDown === next.showDown ? prev : next,
    );
  };

  const onListScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const n = nav.current;
    if (contentOffset.y > n.y + 1) n.dir = "down";
    else if (contentOffset.y < n.y - 1) n.dir = "up";
    n.y = contentOffset.y;
    n.contentH = contentSize.height;
    n.viewH = layoutMeasurement.height;
    // Step aside while the list is moving; come back a beat after it settles.
    setJump((prev) => (prev.showUp || prev.showDown ? HIDDEN_JUMP : prev));
    if (n.idle) clearTimeout(n.idle);
    n.idle = setTimeout(() => {
      // Keep the last scroll direction through settling so the action points with the user's
      // movement instead of defaulting to the top action after every gesture.
      refreshJump();
    }, 160);
  };

  useEffect(
    () => () => {
      if (nav.current.idle) clearTimeout(nav.current.idle);
      if (settleTimer.current) clearTimeout(settleTimer.current);
      if (followTimer.current) clearTimeout(followTimer.current);
    },
    [],
  );

  /** Auto-follow the stream only while the reader is near the bottom; never yank them out of history. */
  const followIfNearBottom = (animated: boolean) => {
    const n = nav.current;
    const distBottom = n.contentH - n.y - n.viewH;
    // A reader scrolling upward is deliberately leaving the live edge; let them be.
    if (n.dir === "up") return;
    if (distBottom < 120) scroller.current?.scrollToEnd({ animated });
  };

  // Only the newest prompt stays editable, and only once its reply has settled.
  const editablePrompt = busy ? null : latestPromptId(messages);
  const composerBottom = kb > 0 ? 12 : Math.max(insets.bottom, 12);

  return (
    <View style={{ flex: 1, paddingBottom: kb ? kb + insets.bottom : kb }}>
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + 10 },
        ]}
      >
        <GlassButton tone="clear"
          onPress={() => {
            haptics.light();
            setChatMenu(false);
            onClose();
          }}
          accessibilityRole="button"
          accessibilityLabel="Close chat"
          hitSlop={10}
          style={({ pressed }) => [
            styles.close,
            {
              backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement,
              transform: [{ scale: pressed ? 0.92 : 1 }],
            },
          ]}
        >
          <View style={styles.exitFlip}>
            <LogOut size={HEADER_ICON_SIZE} color={c.red} strokeWidth={2.6} />
          </View>
        </GlassButton>
        <View style={styles.headerDrag}>
          <Text style={[styles.title, { color: c.text }]}>Ask Noeur</Text>
          <GestureDetector gesture={swipePan}>
            <View style={StyleSheet.absoluteFill} />
          </GestureDetector>
        </View>
        <GlassButton tone="clear"
          onPress={() => {
            haptics.light();
            if (!chatMenu) {
              // Always open on the actions at the narrow width, even after closing on languages.
              setMenuPage("main");
              menuWidth.value = MENU_WIDTH;
            }
            setChatMenu((v) => !v);
          }}
          accessibilityRole="button"
          accessibilityLabel={chatMenu ? "Close chat menu" : "Chat menu"}
          accessibilityState={{ expanded: chatMenu }}
          hitSlop={10}
          style={({ pressed }) => [
            styles.close,
            {
              backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement,
              transform: [{ scale: pressed ? 0.92 : 1 }],
            },
          ]}
        >
          {/* The menu mark draws inside a 32-unit box with 7 units of padding, so it needs a
              larger size than the other header glyphs to read at the same weight. */}
          <MenuToggleIcon open={chatMenu} color={c.text} size={HEADER_ICON_SIZE + 4} />
        </GlassButton>
      </View>

      {chatMenu && (
        <Pressable
          style={[StyleSheet.absoluteFill, styles.menuScrim]}
          onPress={() => setChatMenu(false)}
          accessibilityRole="button"
          accessibilityLabel="Close chat menu"
        />
      )}
      {chatMenu && (
        <Animated.View
          entering={
            reduce
              ? undefined
              : new Keyframe({
                  0: {
                    opacity: 0,
                    transform: [{ translateY: -6 }, { scale: 0.95 }],
                  },
                  100: {
                    opacity: 1,
                    transform: [{ translateY: 0 }, { scale: 1 }],
                    easing: Easing.out(Easing.cubic),
                  },
                }).duration(220)
          }
          exiting={
            reduce
              ? undefined
              : new Keyframe({
                  0: {
                    opacity: 1,
                    transform: [{ translateY: 0 }, { scale: 1 }],
                  },
                  100: {
                    opacity: 0,
                    transform: [{ translateY: -4 }, { scale: 0.97 }],
                    easing: Easing.in(Easing.quad),
                  },
                }).duration(160)
          }
          style={[
            styles.chatMenuLayer,
            menuWidthStyle,
            {
              top: insets.top + MENU_TOP_GAP,
              transformOrigin: "right top",
            },
          ]}
        >
          <MenuPanel
            accessibilityLabel={menuPage === "language" ? "Voice language" : "Chat options"}
            onEscape={() => {
              if (menuPage === "language") setMenuPage("main");
              else setChatMenu(false);
            }}
            style={menuPage === "language" ? styles.languagePanel : undefined}
          >
            {menuPage === "language" ? (
              <Animated.View
                entering={
                  reduce ? undefined : FadeIn.duration(200).easing(Easing.out(Easing.cubic))
                }
              >
                <Pressable
                  onPress={() => setMenuPage("main")}
                  accessibilityRole="button"
                  accessibilityLabel="Back to chat options"
                  style={({ pressed }) => [
                    styles.languageHead,
                    pressed && { backgroundColor: c.backgroundElement },
                  ]}
                >
                  <View style={styles.languageBack}>
                    <ChevronLeft size={18} color={c.textSecondary} strokeWidth={2.1} />
                  </View>
                  <Text style={[styles.languageTitle, { color: c.text }]}>Voice language</Text>
                </Pressable>
                <ScrollView
                  style={styles.languageScroll}
                  contentContainerStyle={styles.languageGrid}
                  showsVerticalScrollIndicator={false}
                >
                  {VOICE_LANGUAGES.map((language) => {
                    const active = language.code === voiceLanguageCode;
                    return (
                      <Pressable
                        key={language.code}
                        onPress={() => chooseVoiceLanguage(language.code)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active, busy: active && languagePreparing }}
                        accessibilityLabel={active ? `${language.hint}, selected` : language.hint}
                        style={({ pressed }) => [
                          styles.languageCell,
                          {
                            backgroundColor: active ? c.accentSoft : c.backgroundElement,
                            borderColor: active ? c.accent : "transparent",
                          },
                          pressed && styles.languageCellPressed,
                        ]}
                      >
                        <View style={styles.languageCellText}>
                          <Text
                            style={[styles.languageNative, { color: c.text }]}
                            numberOfLines={1}
                          >
                            {language.label}
                          </Text>
                          <Text
                            style={[styles.languageCellHint, { color: c.textTertiary }]}
                            numberOfLines={1}
                          >
                            {language.hint}
                          </Text>
                        </View>
                        {active ? (
                          languagePreparing ? (
                            <ActivityIndicator size={11} color={c.accent} />
                          ) : (
                            <Check size={13} color={c.accent} strokeWidth={2.6} />
                          )
                        ) : null}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </Animated.View>
            ) : (
              <Animated.View
                entering={
                  reduce ? undefined : FadeIn.duration(200).easing(Easing.out(Easing.cubic))
                }
              >
                <MenuItem
                  icon={SquarePen}
                  label="New chat"
                  onPress={() => {
                    setChatMenu(false);
                    resetChat();
                  }}
                />
                <MenuItem
                  icon={Languages}
                  label="Language"
                  hint={languagePreparing ? "…" : voiceLanguage(voiceLanguageCode).chip}
                  chevron
                  onPress={() => setMenuPage("language")}
                />
                {voiceAgentAvailable ? (
                  <MenuItem
                    icon={PhoneCall}
                    label="Talk live"
                    onPress={() => {
                      setChatMenu(false);
                      haptics.light();
                      setVoiceAgentOpen(true);
                    }}
                  />
                ) : null}
                <MenuItem
                  icon={Trash2}
                  label="Clear chat"
                  destructive
                  disabled={messages.length === 0}
                  onPress={() => {
                    setChatMenu(false);
                    resetChat();
                  }}
                />
              </Animated.View>
            )}
          </MenuPanel>
        </Animated.View>
      )}

      <Animated.ScrollView
        ref={scroller}
        style={[{ flex: 1 }, clearListStyle]}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
          onScroll={onListScroll}
          scrollEventThrottle={16}
          onContentSizeChange={() => {
            // A sent bubble jumps before the typing row or a long reply builds; this is the
            // frame its final height is known.
            if (jumpToLatest.current) {
              jumpToLatest.current = false;
              scroller.current?.scrollToEnd({ animated: false });
              return;
            }
            // Reopening a long history lands at the newest message and keeps tracking while
            // bubbles below finish measuring. Content is settled after 400 ms without size
            // changes; until then the first change is not the last one.
            if (opening.current && messages.length > 0) {
              scroller.current?.scrollToEnd({ animated: false });
              if (settleTimer.current) clearTimeout(settleTimer.current);
              settleTimer.current = setTimeout(() => {
                settleTimer.current = null;
                opening.current = false;
              }, 400);
              return;
            }
            // While a reply streams, glide to the growing edge; when idle, a card opening or closing
            // must not move the reader. The settle window catches the final text and action card.
            if (typingId || followReply.current) {
              if (followReply.current) scroller.current?.scrollToEnd({ animated: true });
              else followIfNearBottom(true);
            }
          }}
          onScrollBeginDrag={() => {
            // The reader takes the list from here: the opening jump stops chasing the layout.
            opening.current = false;
            jumpToLatest.current = false;
            followReply.current = false;
            if (settleTimer.current) clearTimeout(settleTimer.current);
            if (followTimer.current) clearTimeout(followTimer.current);
            followTimer.current = null;
          }}
        >
        {!loaded ? (
          <ChatThreadSkeleton bones={bones} />
        ) : (
          <>
        {messages.length === 0 && (
          <Animated.View
            entering={reduce ? undefined : FadeIn.duration(220)}
            style={{ gap: 10 }}
          >
            <Text style={[styles.helloSub, { color: c.textSecondary }]}>
              {aiOn
                ? "Tell me what you ate, or ask me anything."
                : "The assistant isn’t available in this version. You can still look up foods."}
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.suggRow}
              contentContainerStyle={styles.sugg}
            >
              {SUGGESTIONS.map((s) => (
                <Pressable
                  key={s}
                  onPress={() => send(s)}
                  accessibilityRole="button"
                  accessibilityLabel={`Ask Noeur: ${s}`}
                  hitSlop={4}
                  style={({ pressed }) => [
                    styles.suggChip,
                    { backgroundColor: c.backgroundElement, opacity: pressed ? 0.7 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
                  ]}
                >
                  <ArrowUpRight size={14} color={c.accent} strokeWidth={2.4} />
                  <Text numberOfLines={1} style={[styles.suggText, { color: c.text }]}>
                    {s}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </Animated.View>
        )}

        {messages.map((m) => {
          // The empty assistant entry is the streaming placeholder; the status row stands in
          // for it until the first characters arrive.
          if (m.role === "assistant" && !m.text) return null;
          const bubble = (
            <Animated.View
              entering={
                reduce
                  ? undefined
                  : m.role === "user" && enterSend.current.has(m.id)
                    ? FadeInDown.duration(280).easing(Easing.out(Easing.cubic))
                    : m.role === "assistant"
                      ? FadeIn.duration(200).easing(Easing.out(Easing.cubic))
                      : undefined
              }
              style={[
                styles.bubble,
                m.role === "user"
                  ? // User messages use the light blue bubble; replies use the neutral surface,
                    // keeping the two distinct. The width cap lives on the message group so the
                    // bubble and its attached edit badge share the same right-aligned bounds.
                    { backgroundColor: c.chatUser, borderColor: c.chatUser, borderWidth: StyleSheet.hairlineWidth, maxWidth: "100%" }
                  : // Replies use the neutral surface without a border, so they read as messages
                    // rather than cards.
                    { backgroundColor: c.chatAssistant },
              ]}
            >
              {m.role === "user" ? (
                <Text style={[styles.bubbleText, { color: c.onChatUser }]}>{m.text}</Text>
              ) : (
                <Markdown size={15} color={c.text}>
                  {m.text}
                </Markdown>
              )}
            </Animated.View>
          );
          // Sent photos render above the caption, which is secondary to the image. A multi-photo
          // message gets a square grid so four shots stay readable instead of shrinking a row.
          const sentUris = m.imageUris?.length
            ? m.imageUris
            : m.imageUri
              ? [m.imageUri]
              : [];
          const sentPhoto = sentUris.length ? (
            <Animated.View entering={FadeIn.duration(200)}>
              {sentUris.length === 1 ? (
                <Pressable
                  onPress={() => setSentViewer({ uris: sentUris, index: 0 })}
                  accessibilityRole="imagebutton"
                  accessibilityLabel="Photo sent with this message. Tap to preview."
                  style={({ pressed }) => pressed && styles.shotPressed}
                >
                  <Image
                    source={{ uri: sentUris[0] }}
                    style={[
                      styles.sentImage,
                      {
                        aspectRatio: m.imageAspect ?? m.imageAspects?.[0] ?? 1,
                        backgroundColor: c.backgroundElement,
                      },
                    ]}
                    contentFit="cover"
                    transition={120}
                  />
                </Pressable>
              ) : (
                <View style={styles.sentGrid}>
                  {sentUris.map((uri, i) => (
                    <Pressable
                      key={`${uri}-${i}`}
                      onPress={() => setSentViewer({ uris: sentUris, index: i })}
                      accessibilityRole="imagebutton"
                      accessibilityLabel={`Photo ${i + 1} of ${sentUris.length} with this message. Tap to preview.`}
                      style={({ pressed }) => [
                        styles.sentGridCell,
                        { backgroundColor: c.backgroundElement },
                        pressed && styles.shotPressed,
                      ]}
                    >
                      <Image
                        source={{ uri }}
                        style={styles.sentGridImage}
                        contentFit="cover"
                        transition={120}
                      />
                    </Pressable>
                  ))}
                </View>
              )}
            </Animated.View>
          ) : null;
          if (m.role === "user") {
            const editButton =
              m.id === editablePrompt ? (
                <Animated.View
                  entering={reduce ? undefined : FadeIn.duration(180)}
                  style={[styles.editPromptWrap, { backgroundColor: c.chatBackground }]}
                >
                  <Pressable
                    onPress={() => editPrompt(m)}
                    accessibilityRole="button"
                    accessibilityLabel="Edit this prompt and send it again"
                    hitSlop={10}
                    style={({ pressed }) => [
                      styles.editPrompt,
                      {
                        opacity: pressed ? 0.45 : 1,
                        transform: [{ scale: pressed ? 0.9 : 1 }],
                      },
                    ]}
                  >
                    <Undo2 size={13} color={c.textTertiary} strokeWidth={2.25} />
                  </Pressable>
                </Animated.View>
              ) : null;
            return (
              <View key={m.id} style={styles.userRow}>
                <View style={styles.userCol}>
                  {m.text ? sentPhoto : null}
                  {m.text || sentPhoto ? (
                    <View style={styles.bubbleAnchor}>
                      {m.text ? bubble : sentPhoto}
                      {editButton}
                    </View>
                  ) : null}
                  <View
                    style={[
                      styles.userMeta,
                      m.id === editablePrompt && styles.userMetaWithEdit,
                    ]}
                  >
                    <Text style={[styles.metaTime, { color: c.textTertiary }]}>
                      {fmtTime(m.at)}
                    </Text>
                  </View>
                </View>
              </View>
            );
          }
          // One card per proposed action; a resolved card stays visible with its receipt.
          const acts = pending[m.id] ?? actionsFor(m);
          const hasMealProposal = acts.some((a) => a.type === "log_meal");
          // Item cards duplicate the foods a settled proposal already covered.
          const hasResolvedAction = acts.some(
            (_, i) =>
              (cardState[actionKey(m.id, i)] ??
                m.actionStates?.[i] ??
                (i === 0 ? m.actionState : undefined)) !== undefined,
          );
          return (
            <View key={m.id} style={styles.aiRow}>
              {/* Assistant avatar. The status row stands in while the reply is being prepared,
                  so the cloud never appears before the answer starts. */}
              <AvatarCloud />
              <View style={styles.aiCol}>
                {bubble}
                {acts.length > 0 ? (
                  <View style={{ alignSelf: "stretch", gap: 8 }}>
                    {acts.map((a, index) => {
                      const key = actionKey(m.id, index);
                      const state =
                        cardState[key] ??
                        m.actionStates?.[index] ??
                        (index === 0 ? m.actionState : undefined);
                      const receipt =
                        m.appliedSummaries?.[index] ??
                        (index === 0 ? m.appliedSummary : undefined);
                      const planCard = a.type === "plan" ? a : undefined;
                      return (
                        <ApprovalCard
                          key={key}
                          icon={actionIcon(a)}
                          title={actionTitle(a)}
                          summary={
                            state === "applied" && receipt ? receipt : describeAction(a)
                          }
                          status={state}
                          steps={actionSteps[key]}
                          error={actionError[key]}
                          planText={planCard?.text}
                          planTargetKcal={profile.targetCalories}
                          /* The two ways out of a plan that misses the goal. Neither one happens
                             on its own: one sets the goal the user keeps, the other asks the
                             assistant. */
                          onAdjustTarget={
                            planCard
                              ? (kcal) => {
                                  saveProfile({
                                    ...profile,
                                    targetCalories: Math.round(kcal / 10) * 10,
                                  });
                                  haptics.success();
                                }
                              : undefined
                          }
                          onFitTarget={
                            planCard
                              ? () => {
                                  // The request carries no chat memory of its own: the plan goes
                                  // back with the ask, or the model has nothing to rescale. The
                                  // bubble shows only the ask.
                                  void send(
                                    `Make this plan fit my ${profile.targetCalories.toLocaleString()} kcal target, keep the same meals and adjust the portions.`,
                                    undefined,
                                    planCard.text.slice(0, 8000),
                                  );
                                }
                              : undefined
                          }
                          onUndo={
                            state === "applied" && m.actionUndos?.[index]
                              ? () => undoApply(key)
                              : undefined
                          }
                          onViewPlan={
                            a.type === "plan"
                              ? () => {
                                  onClose();
                                  router.push("/plans");
                                }
                              : undefined
                          }
                          onApply={() => runAction(key, m.id, index, a)}
                          onDismiss={() => {
                            settleAction(key, m.id, index, "dismissed");
                            setActionSteps((prev) => {
                              const next = { ...prev };
                              delete next[key];
                              return next;
                            });
                            setActionError((prev) => {
                              const next = { ...prev };
                              delete next[key];
                              return next;
                            });
                          }}
                        />
                      );
                    })}
                  </View>
                ) : null}
                {/* When the reply already offers "log this meal", the item cards would repeat the
                    same foods in more boxes; if that proposal was ever shown, applied, or
                    dismissed, the item cards stay away for good. */}
                {m.items &&
                  m.items.length > 0 &&
                  !hasMealProposal &&
                  !hasResolvedAction && (
                  <ItemCards
                    items={m.items}
                    local={!!m.local}
                    logged={m.itemsLogged}
                    loggedIndexes={m.loggedItemIndexes}
                    onPick={(t, index) => {
                      targetItemRef.current = { msgId: m.id, index };
                      setTarget(t);
                    }}
                    onLogAll={logAllItems}
                    onLogged={() => markItemsLogged(m.id, m.items?.length ?? 0)}
                  />
                )}
                {m.id !== typingId && (
                  <Animated.View
                    style={styles.meta}
                    entering={reduce ? undefined : FadeIn.duration(220)}
                  >
                    {/* Message timestamp, next to the copy action. It mounts when the
                        "Responding" row disappears and fades in. */}
                    <Text style={[styles.metaTime, { color: c.textTertiary }]}>
                      {fmtTime(m.at)}
                    </Text>
                    <Pressable
                      onPress={() => copyReply(m.id, m.text)}
                      accessibilityRole="button"
                      accessibilityLabel={copiedId === m.id ? "Reply copied" : "Copy reply"}
                      hitSlop={15}
                      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 0.8 })}
                    >
                      <CopyTick copied={copiedId === m.id} />
                    </Pressable>
                    {voiceLanguageCode !== "ur" ? (
                      <Pressable
                        onPress={() => void listenToReply(m.id, m.text)}
                        accessibilityRole="button"
                        accessibilityLabel={speakingId === m.id ? "Stop listening" : "Listen to reply"}
                        hitSlop={15}
                        style={({ pressed }) => ({ opacity: pressed ? 0.5 : speakingId === m.id ? 1 : 0.8 })}
                      >
                        <Volume2 size={15} color={c.textTertiary} strokeWidth={2.2} />
                      </Pressable>
                    ) : null}
                  </Animated.View>
                )}
              </View>
            </View>
          );
        })}
        {busy && (
          <Animated.View
            entering={reduce ? undefined : FadeIn.duration(160)}
            // The stream ending takes the row away on a fade instead of a hard cut. It stays for
            // the whole reply — "Responding" is part of the answer's timeline, not a placeholder.
            exiting={reduce ? undefined : FadeOut.duration(120)}
            style={{ alignSelf: "stretch", marginLeft: 12, marginRight: 12 }}
          >
            <AiStatus state={stage} />
          </Animated.View>
        )}
          </>
        )}
      </Animated.ScrollView>

      {voiceOpen ? (
        <Animated.View
          entering={reduce ? undefined : FadeIn.duration(220)}
          exiting={reduce ? undefined : FadeOut.duration(160)}
          style={[
            styles.voiceDim,
            { backgroundColor: c.mode === "light" ? "rgba(18, 21, 27, 0.2)" : "rgba(8, 9, 12, 0.55)" },
          ]}
        />
      ) : null}

      <Animated.View
        style={[
          styles.composer,
          { paddingBottom: composerBottom },
          voiceOpen
            ? styles.composerVoice
            : { backgroundColor: c.chatBackground },
        ]}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          // The jump pill can trail the animated composer by a few pixels.
          setComposerH((prev) => (Math.abs(prev - h) >= 6 ? h : prev));
        }}
      >
        {quotaResetAt !== null && !voiceOpen && (
          <QuotaNotice
            resetAt={quotaResetAt}
            uid={chatUid}
            onExpired={expireQuota}
            onUpgrade={openUpgrade}
          />
        )}
        <PromptInput
          value={input}
          onChange={setInput}
          onSubmit={() => void submitFromComposer()}
          onStop={busy ? () => abortRef.current?.() : undefined}
          loading={busy}
          disabled={quotaResetAt !== null}
          hasAttachment={shots.length > 0 || !!document}
          attachment={
            aiOn ? (
              <RNAnimated.View
                style={[styles.shotClip, shotRowStyle]}
                pointerEvents={attachmentsOpen ? "auto" : "none"}
              >
                <View style={styles.shotRow}>
                  {shots.map((s, i) => (
                    <Animated.View
                      key={s.id}
                      entering={reduce ? undefined : FadeIn.duration(140)}
                    >
                      <ShotThumb
                        shot={s}
                        index={i}
                        count={shots.length}
                        background={c.backgroundElement}
                        onOpen={() => openPreview(i)}
                        onRemove={() => removeShot(i)}
                      />
                    </Animated.View>
                  ))}
                  {document ? (
                    <Animated.View
                      key="document"
                      entering={reduce ? undefined : FadeIn.duration(140)}
                      style={styles.chipWrap}
                    >
                      <View style={[styles.chip, { backgroundColor: c.backgroundElement }]}>
                        {document.loading && !reduce ? (
                          <RNAnimated.View
                            style={[
                              styles.chipFill,
                              {
                                backgroundColor: c.blue,
                                opacity: docFillOpacity,
                                width: docProgress.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: ["0%", "100%"],
                                }),
                              },
                            ]}
                          />
                        ) : null}
                        <FileText size={16} color={c.blue} />
                        <View style={styles.chipTexts}>
                          <Text style={[styles.chipName, { color: c.text }]} numberOfLines={1}>
                            {document.name}
                          </Text>
                          {document.truncated ? (
                            <Text
                              style={[styles.chipNote, { color: c.textSecondary }]}
                              numberOfLines={1}
                            >
                              Long plan, only the first part was read.
                            </Text>
                          ) : null}
                        </View>
                        <Pressable
                          onPress={discardDocument}
                          hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
                          accessibilityRole="button"
                          accessibilityLabel="Remove file"
                          style={styles.chipX}
                        >
                          <X size={13} color={c.textTertiary} />
                        </Pressable>
                      </View>
                    </Animated.View>
                  ) : null}
                </View>
              </RNAnimated.View>
            ) : undefined
          }
          inputRef={inputRef}
          placeholder="e.g. 2 roti, 1 katori dal"
          actions={
            aiOn
              ? [
                  {
                    value: "camera",
                    label: "Take a photo",
                    icon: Camera,
                    iconColor: c.glass ? (c.mode === "light" ? "#1266B2" : "#86CFFF") : c.blue,
                    disabled: shots.length >= MAX_SHOTS,
                  },
                  {
                    value: "photo",
                    label: "Choose a photo",
                    icon: ImageIcon,
                    iconColor: c.glass ? (c.mode === "light" ? "#116B54" : "#79E7C4") : c.green,
                    disabled: shots.length >= MAX_SHOTS,
                  },
                  { value: "file", label: "Add a plan file", icon: FileText, iconColor: c.amber },
                ]
              : []
          }
          onAction={(v) => (v === "file" ? pickPlanFile() : pickPhoto(v === "camera"))}
          showVoice={aiOn}
          voiceLanguage={voiceLanguageCode}
          onVoiceTranscript={aiOn ? handleVoiceTranscript : undefined}
          onVoiceMode={aiOn && voiceLanguageCode !== "ur" ? () => void openVoiceMode() : undefined}
          voiceActive={voiceOpen}
          onVoiceClose={closeVoiceMode}
          voicePhase={voicePhase}
          voiceLevel={voiceLevel}
          onVoiceError={aiOn ? (message) => push(msg("assistant", message)) : undefined}
        />
      </Animated.View>

      {!voiceOpen && jump.showUp && (
        <Animated.View
          entering={reduce ? undefined : FadeIn.duration(180)}
          style={[styles.jumpWrap, { bottom: composerH + 14 }]}
        >
          <JumpButton
            direction="up"
            onPress={() => {
              scroller.current?.scrollTo({ y: 0, animated: true });
              setJump(HIDDEN_JUMP);
            }}
          />
        </Animated.View>
      )}
      {!voiceOpen && jump.showDown && (
        <Animated.View
          entering={reduce ? undefined : FadeIn.duration(180)}
          style={[styles.jumpWrap, { bottom: composerH + 14 }]}
        >
          <JumpButton
            direction="down"
            onPress={() => {
              scroller.current?.scrollToEnd({ animated: true });
              setJump(HIDDEN_JUMP);
            }}
          />
        </Animated.View>
      )}

      {voiceOpen ? (
        <Animated.View
          pointerEvents="box-none"
          entering={
            reduce
              ? undefined
              : FadeIn.duration(320).easing(Easing.out(Easing.cubic))
          }
          exiting={reduce ? undefined : FadeOut.duration(200)}
          style={[styles.voiceStage, { bottom: composerH }]}
        >
          <Pressable
            onPress={() => {
              if (voicePhase === "listening" && voiceRecording.current) {
                stopSilenceWatch();
                void finishVoiceTurn();
              } else if (voicePhase === "speaking") {
                interruptSpeechForUser(voiceSession.current);
              }
            }}
            disabled={!(voicePhase === "listening" || voicePhase === "speaking")}
            accessibilityRole="button"
            accessibilityLabel={
              voicePhase === "listening"
                ? "Tap when you have finished speaking"
                : voicePhase === "speaking"
                  ? "Tap to interrupt and speak"
                  : "Voice conversation"
            }
            accessibilityState={{
              disabled: !(voicePhase === "listening" || voicePhase === "speaking"),
            }}
            style={({ pressed }) => [{ opacity: pressed && (voicePhase === "listening" || voicePhase === "speaking") ? 0.88 : 1 }]}
          >
            <Animated.View
              entering={
                reduce
                  ? undefined
                  : new Keyframe({
                      0: { opacity: 0, transform: [{ scale: 0.88 }] },
                      100: {
                        opacity: 1,
                        transform: [{ scale: 1 }],
                        easing: Easing.out(Easing.cubic),
                      },
                    }).duration(420)
              }
            >
              <GeneratingOrb
                size={176}
                state={voicePhase}
                showText={false}
                inputVolume={voiceLevel}
              />
            </Animated.View>
          </Pressable>
        </Animated.View>
      ) : null}

      {voiceAgentOpen && user ? (
        <VoiceAgentCall
          getToken={getIdToken}
          userId={user.uid}
          languageCode={voiceLanguageCode}
          contextSummary={voiceAgentSummary}
          variables={{
            operating_mode: "general_assistant",
            editor_context: voiceAgentSummary,
            user_context: voiceUserContext(profile),
            user_name: user.displayName ?? "",
          }}
          onClose={() => setVoiceAgentOpen(false)}
        />
      ) : null}

      <LogFoodSheet
        target={target}
        onClose={() => setTarget(null)}
        onLogged={() => {
          const item = targetItemRef.current;
          targetItemRef.current = null;
          if (item) markItemLogged(item.msgId, item.index);
        }}
      />
      <ConfirmDialog
        open={clearConfirm}
        title="Clear this chat?"
        body="The messages will be gone for good."
        confirmLabel="Clear chat"
        busy={clearBusy}
        onCancel={() => setClearConfirm(false)}
        onConfirm={confirmClearChat}
        accessibilityLabel="Clear chat"
      />

      {/* Our own camera: flash top-left, zoom over the shutter, close / shoot / flip below. */}
      <CameraCapture
        visible={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(shot) => {
          setCameraOpen(false);
          // The shutter already gave its haptic; the tile row shouldn't add a second one.
          addShots([shot], false);
        }}
      />

      {/* Composer photos open here: swipe between them, share, save, crop, or remove one. */}
      {previewOpen && shots.length ? (
        <PhotoPreview
          photos={shots.map((s) => ({
            uri: s.uri,
            width: s.width,
            height: s.height,
          }))}
          index={previewIndex}
          onClose={() => setPreviewOpen(false)}
          onRemove={removeShot}
          onEdit={editShot}
        />
      ) : null}
      {/* Sent photos open read-only; they are already part of the message. */}
      {sentViewer ? (
        <PhotoPreview
          photos={sentViewer.uris.map((uri) => ({ uri }))}
          index={sentViewer.index}
          onClose={() => setSentViewer(null)}
        />
      ) : null}
    </View>
  );
}

/** A composer thumbnail. While the upload copy is being prepared, a blurred copy of the
 *  photo sits on top and thins out as the work finishes, so the tile reads as "loading" rather
 *  than as a dark placeholder. */
function ShotThumb({
  shot,
  index,
  count,
  background,
  onOpen,
  onRemove,
}: {
  shot: Shot;
  index: number;
  count: number;
  background: string;
  onOpen: () => void;
  onRemove: () => void;
}) {
  // 1 = fully frosted. A pending photo eases down but keeps a little frost until the bytes
  // land, then the last of it clears in the same beat as the spinner disappearing.
  const frosting = useSharedValue(shot.pending ? 1 : 0);
  useEffect(() => {
    frosting.value = withTiming(shot.pending ? 0.22 : 0, {
      duration: shot.pending ? 1400 : 260,
      easing: Easing.out(Easing.quad),
    });
  }, [shot.pending, frosting]);
  const frostStyle = useAnimatedStyle(() => ({ opacity: frosting.value }));
  return (
    <View style={styles.shotThumbWrap}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="imagebutton"
        accessibilityLabel={
          shot.pending
            ? `Photo ${index + 1} of ${count}, still loading. Tap to preview.`
            : `Photo ${index + 1} of ${count}. Tap to preview.`
        }
        style={({ pressed }) => [
          styles.shotPress,
          { backgroundColor: background },
          pressed && styles.shotPressed,
        ]}
      >
        <Image
          source={{ uri: shot.uri }}
          style={styles.shotThumb}
          contentFit="cover"
          transition={100}
        />
        {/* The tint lives on the overlay itself, so a dimmed tile shows even before the blurred
            copy has decoded. The blur then takes over and thins out as the upload copy lands. */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.shotDim, frostStyle]}
        >
          <Image
            source={{ uri: shot.uri }}
            style={styles.shotThumb}
            contentFit="cover"
            blurRadius={10}
          />
        </Animated.View>
      </Pressable>
      {shot.pending ? (
        <View style={styles.shotLoading} pointerEvents="none">
          <View style={styles.shotSpinner}>
            <ActivityIndicator size="small" color="#FFFFFF" />
          </View>
        </View>
      ) : null}
      <Pressable
        onPress={onRemove}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Remove photo ${index + 1}`}
        style={styles.photoChipX}
      >
        <X size={13} color="#FFFFFF" strokeWidth={2.8} />
      </Pressable>
    </View>
  );
}

/** Last-resort silhouette when this account has never opened chat in this session. */
const FALLBACK_BONES: ChatBone[] = [
  { role: "user", width: 0.58, height: 44 },
  { role: "assistant", width: 0.82, height: 78 },
  { role: "user", width: 0.4, height: 44 },
];

/** Placeholder thread while the on-device chat store hydrates. */
function ChatThreadSkeleton({ bones }: { bones: ChatBone[] | undefined }) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const { sweep } = useSkeletonSweep();
  const light = c.mode === "light";
  const userFill = withAlpha(c.chatUser, light ? 0.34 : 0.16);
  const aiFill = light ? "rgba(30, 32, 48, 0.07)" : "rgba(255, 255, 255, 0.08)";
  const rows = bones === undefined ? FALLBACK_BONES : bones;
  if (rows.length === 0) return null;
  return (
    <Animated.View
      entering={reduce ? undefined : FadeIn.duration(160)}
      exiting={reduce ? undefined : FadeOut.duration(140)}
      style={styles.threadSkeleton}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {rows.map((row, i) => {
        const fill = row.role === "user" ? userFill : aiFill;
        const bubble = (
          <Skeleton
            sweep={sweep}
            color={fill}
            style={[
              styles.skBubble,
              {
                width: `${Math.round(row.width * 100)}%` as `${number}%`,
                height: row.height,
              },
            ]}
          />
        );
        const photo = row.photo ? (
          <Skeleton
            sweep={sweep}
            color={fill}
            style={[styles.skPhoto, { width: row.role === "user" ? 168 : 188 }]}
          />
        ) : null;
        if (row.role === "user") {
          return (
            <View key={i} style={styles.userRow}>
              <View style={styles.userCol}>
                {photo}
                {bubble}
              </View>
            </View>
          );
        }
        return (
          <View key={i} style={styles.aiRow}>
            <Skeleton sweep={sweep} color={aiFill} style={styles.skAvatar} />
            <View style={styles.aiCol}>
              {photo}
              {bubble}
            </View>
          </View>
        );
      })}
    </Animated.View>
  );
}

/** Poke it for a wink, a pop, confetti, a rainbow rim, or the current season, never twice in a row. */
function AvatarCloud() {
  const cloud = useRef<GlowCloudHandle>(null);
  return (
    <Pressable
      onPressIn={() => cloud.current?.react()}
      onPress={() => haptics.light()}
      accessible={false}
      hitSlop={6}
      collapsable={false}
      style={styles.aiAvatar}
    >
      <GlowCloud ref={cloud} size={46} playful />
    </Pressable>
  );
}

/** A food parsed from a reply, priced the same way as an individual card. */
interface ItemRow {
  item: AiItem;
  best?: IndianFood;
  hint: ReturnType<typeof hintFor>;
  grams?: number;
  kcal: number | null;
  macros?: ReturnType<typeof macrosFor>;
}

/** One entry per food for the "Log all" action, before the parent assigns the meal slot. */
interface LogEntry {
  title: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  source: "search" | "manual";
}

/** Last-resort kcal for a food the model would not price and the table does not know. */
function roughKcal(item: AiItem): number {
  const perUnit: Record<AiItem["unit"], number> = {
    g: 1.5,
    katori: 130,
    piece: 100,
    cup: 160,
    plate: 350,
    glass: 90,
  };
  return Math.max(1, Math.round(perUnit[item.unit] * Math.max(item.qty || 1, 0.25)));
}

function itemRows(items: AiItem[]): ItemRow[] {
  return matchItems(items).map(({ item, matches }) => {
    const best = matches[0];
    const hint = hintFor(item);
    // A visible number is always better than "no estimate"; it is labelled ≈ everywhere.
    if (!best) return { item, hint, kcal: item.est_kcal ?? roughKcal(item) };
    const grams =
      hint.unit === "g"
        ? (hint.qty ?? 100)
        : (hint.qty ?? 1) *
          (hint.unit === "katori" ? HOUSEHOLD_UNITS.katori.grams : best.unitGrams);
    const macros = macrosFor(best, grams);
    return { item, best, hint, grams, kcal: Math.round(macros.kcal), macros };
  });
}

function logEntryFor(row: ItemRow): LogEntry {
  const best = row.best;
  if (best && row.macros && row.grams != null) {
    return {
      title: `${best.name}, ≈${Math.round(row.grams)} g`,
      kcal: row.kcal ?? 0,
      protein: Math.round(row.macros.protein * 10) / 10,
      carbs: Math.round(row.macros.carbs * 10) / 10,
      fat: Math.round(row.macros.fat * 10) / 10,
      source: "search",
    };
  }
  // Without a table match, keep the model's estimate; a zero defers pricing to the local
  // estimator at log time instead of storing a 0 kcal entry.
  return {
    title: row.kcal ? `${row.item.name} (AI estimate)` : row.item.name,
    kcal: row.kcal ?? 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    source: "manual",
  };
}

/** Opens the portion sheet for a matched food, or the manual sheet prefilled for a guess. */
function targetFor(row: ItemRow): LogTarget {
  if (row.best) return { kind: "indian", food: row.best, hint: row.hint };
  return {
    kind: "manual",
    initialTitle: row.item.name,
    initialKcal: row.kcal ?? undefined,
  };
}

function ItemCards({
  items,
  local,
  logged,
  loggedIndexes,
  onPick,
  onLogAll,
  onLogged,
}: {
  items: AiItem[];
  local: boolean;
  logged?: number;
  loggedIndexes?: number[];
  onPick: (t: LogTarget, index: number) => void;
  onLogAll: (entries: LogEntry[]) => void;
  onLogged: () => void;
}) {
  const { colors: c } = useAppTheme();
  const rows = itemRows(items);
  const loggedSet = new Set(loggedIndexes ?? []);
  // A meal photo can return several foods; one card totals them and each row taps straight into
  // its log sheet. On-device results are alternatives, so they remain separate.
  const combined = !local && items.length > 1;

  if (combined && logged) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: c.surface, borderColor: c.separator },
        ]}
      >
        <View style={styles.mealLogged}>
          <CheckIcon size={16} color={c.green} />
          <Text style={[styles.cardName, { color: c.text }]}>
            Logged {logged} {logged === 1 ? "item" : "items"}
          </Text>
        </View>
        <Text style={[styles.cardLine, { color: c.textSecondary }]}>
          They’re in today’s meals.
        </Text>
      </View>
    );
  }

  if (combined) {
    const total = rows.reduce((sum, row) => sum + (row.kcal ?? 0), 0);
    const remaining = rows.filter((_, i) => !loggedSet.has(i));
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: c.surface, borderColor: c.separator },
        ]}
      >
        <View style={styles.mealHead}>
          <Text style={[styles.cardName, { color: c.text }]}>
            This meal
          </Text>
          <Text style={[styles.mealTotal, { color: c.text }]}>
            {`≈${total} kcal`}
          </Text>
        </View>
        <Text style={[styles.mealHint, { color: c.textTertiary }]}>
          Tap any food to adjust and log it on its own
        </Text>
        <View style={styles.mealRows}>
          {rows.map((row, i) => {
            const best = row.best;
            const name = best?.name ?? row.item.name;
            const isLogged = loggedSet.has(i);
            const detail = best
              ? `${Math.round(row.grams ?? 0)} g · ${row.kcal ?? 0} kcal`
              : `≈${row.kcal ?? roughKcal(row.item)} kcal`;
            return (
              <View key={i}>
                {i > 0 && (
                  <View
                    style={[styles.mealDivider, { backgroundColor: c.separator }]}
                  />
                )}
                <Pressable
                  disabled={isLogged}
                  onPress={() => onPick(targetFor(row), i)}
                  accessibilityRole="button"
                  accessibilityLabel={isLogged ? `${name}, logged` : `Adjust and log ${name}`}
                  accessibilityState={{ disabled: isLogged }}
                  style={({ pressed }) => [
                    styles.mealRow,
                    pressed && !isLogged && { opacity: 0.6 },
                  ]}
                >
                  <View style={styles.mealLeft}>
                    {isLogged ? <CheckIcon size={15} color={c.green} /> : null}
                    <Text
                      style={[
                        styles.mealName,
                        { color: isLogged ? c.textSecondary : c.text },
                      ]}
                      numberOfLines={2}
                    >
                      {name}
                    </Text>
                  </View>
                  <View style={styles.mealRight}>
                    <Text
                      style={[
                        styles.mealKcal,
                        { color: isLogged ? c.greenText : c.textSecondary },
                      ]}
                    >
                      {isLogged ? "Logged" : detail}
                    </Text>
                    {!isLogged ? (
                      <ChevronRight size={15} color={c.textTertiary} strokeWidth={2.2} />
                    ) : null}
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
        <View style={styles.mealActions}>
          <GlassButton
            onPress={() => {
              onLogAll(remaining.map(logEntryFor));
              onLogged();
            }}
            accessibilityRole="button"
            accessibilityLabel={
              loggedSet.size > 0
                ? `Log remaining ${remaining.length} foods to today`
                : `Log all ${rows.length} foods to today`
            }
            style={[styles.mealLog, { backgroundColor: c.blue }]}
          >
            <Text style={[styles.mealLogText, { color: c.onAccentBlue }]}>
              {loggedSet.size > 0
                ? `Log remaining ${remaining.length}`
                : `Log all ${rows.length}`}
            </Text>
          </GlassButton>
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 8, alignSelf: "stretch" }}>
      {rows.map((row, i) => {
        const best = row.best;
        const name = best ? best.name : row.item.name;
        const isLogged = loggedSet.has(i);
        return (
          <View
            key={i}
            style={[
              styles.card,
              { backgroundColor: c.surface, borderColor: c.separator },
            ]}
          >
            <View style={styles.mealLeft}>
              {isLogged ? <CheckIcon size={15} color={c.green} /> : null}
              <Text style={[styles.cardName, { color: c.text }]}>
                {name}
              </Text>
            </View>
            <Text style={[styles.cardLine, { color: c.textSecondary }]}>
              {isLogged ? (
                "Logged to today’s meals."
              ) : best ? (
                <>
                  {local ? "" : `${row.item.name}, `}≈{Math.round(row.grams ?? 0)} g, about{" "}
                  {row.kcal ?? 0} kcal
                  {!local && row.item.confidence < 0.6
                    ? " (not sure about this one)"
                    : ""}
                </>
              ) : (
                <>
                  {`≈${row.kcal ?? roughKcal(row.item)} kcal, estimated from the portion.`}
                  {!local && row.item.confidence < 0.6 ? " (not sure about this one)" : ""}
                </>
              )}
            </Text>
            {!isLogged ? (
              <View style={styles.cardActions}>
                <GlassButton
                  onPress={() => onPick(targetFor(row), i)}
                  accessibilityRole="button"
                  accessibilityLabel={`Adjust and log ${name}`}
                  style={[styles.cardBtn, { backgroundColor: c.blue }]}
                >
                  <Text style={[styles.cardBtnText, { color: c.onAccentBlue }]}>
                    Adjust and log
                  </Text>
                </GlassButton>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  /** Top corners curve like a sheet over the dimmed page; the bottom stays flush. */
  panel: {
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  headerDrag: { flex: 1, justifyContent: "center" },
  title: { fontSize: 20, fontWeight: "600", textAlign: "center" },
  menuScrim: { zIndex: 20 },
  chatMenuLayer: {
    position: "absolute",
    right: 16,
    zIndex: 21,
  },
  /** The language page keeps the same popover, just wide enough for two compact columns. */
  languagePanel: { width: "100%" },
  languageHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingTop: 11,
    paddingBottom: 16,
  },
  languageBack: {
    width: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  languageTitle: { fontSize: 14.5, fontWeight: "700" },
  languageScroll: { maxHeight: 342 },
  languageGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: 5,
    paddingBottom: 5,
  },
  languageCell: {
    width: "48%",
    flexGrow: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  languageCellPressed: { opacity: 0.82 },
  languageCellText: { flex: 1, gap: 1 },
  languageNative: { fontSize: 13.5, fontWeight: "600" },
  languageCellHint: { fontSize: 9.5, fontWeight: "500" },
  close: {
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    borderRadius: HEADER_BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  exitFlip: { transform: [{ rotate: "180deg" }] },
  list: { padding: 20, gap: 12, flexGrow: 1 },
  hello: { fontSize: 22, fontWeight: "600", marginTop: 8 },
  helloSub: { fontSize: 14, fontWeight: "500", lineHeight: 21 },
  threadSkeleton: { gap: 16, paddingTop: 8, paddingBottom: 12 },
  skAvatar: { width: 46, height: 46, borderRadius: 23, marginTop: -3 },
  skBubble: { borderRadius: 18, maxWidth: "100%" },
  skPhoto: { height: 132, borderRadius: 18 },
  // The opening prompts ride one swipable line: the row bleeds to the screen's edges so the
  // first chip still lines up with the text above it, and the rest scroll in under the edge.
  suggRow: { marginHorizontal: -20, marginTop: 4 },
  sugg: { flexDirection: "row", gap: 8, paddingHorizontal: 20 },
  suggChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 999,
  },
  suggText: { ...TYPE.action },
  bubble: {
    maxWidth: "88%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    gap: 8,
  },
  sentImage: {
    width: 220,
    borderRadius: 18,
  },
  // Right-aligned message group; the width cap lives here so the bubble and attached edit
  // badge stay aligned inside the thread padding.
  userRow: { alignItems: "flex-end" },
  userCol: { alignItems: "flex-end", gap: 8, maxWidth: "88%" },
  bubbleAnchor: { maxWidth: "100%" },
  userMeta: {
    alignSelf: "flex-end",
    marginTop: -2,
  },
  userMetaWithEdit: {
    marginTop: 5,
  },
  editPromptWrap: {
    position: "absolute",
    right: -8,
    bottom: -8,
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  editPrompt: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  bubbleText: { fontSize: 14.5, fontWeight: "500", lineHeight: 21 },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    padding: 14,
    gap: 4,
  },
  cardName: { fontSize: 15, fontWeight: "700" },
  cardLine: { fontSize: 14, fontWeight: "500", lineHeight: 20 },
  cardActions: { flexDirection: "row", gap: 8, marginTop: 8 },
  cardBtn: {
    paddingHorizontal: 14,
    minHeight: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  cardBtnText: { fontSize: 13, lineHeight: 17, fontWeight: "600" },
  // Multi-food summary: one card with compact rows and a total; individual log buttons appear
  // when expanded.
  mealHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  mealTotal: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  mealHint: { fontSize: 12.5, fontWeight: "500", marginTop: 2 },
  mealRows: { marginTop: 6 },
  mealRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 10,
  },
  mealLeft: { flexDirection: "row", alignItems: "center", gap: 6, flex: 1 },
  mealRight: { flexDirection: "row", alignItems: "center", gap: 4 },
  mealName: { fontSize: 14.5, fontWeight: "600", lineHeight: 19, flexShrink: 1 },
  mealKcal: {
    fontSize: 13,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  mealDivider: { height: StyleSheet.hairlineWidth },
  mealActions: { gap: 10, marginTop: 10 },
  mealLog: {
    alignSelf: "stretch",
    minHeight: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  mealLogText: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  mealLinkText: { fontSize: 14, lineHeight: 18, fontWeight: "600" },
  mealLogged: { flexDirection: "row", alignItems: "center", gap: 8 },
  /** Footer bar: curved where it meets the thread, flush at the bottom;
   *  overflow stays visible for the + menu. */
  composer: {
    flexDirection: "column",
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopLeftRadius: PAGE_RADIUS,
    borderTopRightRadius: PAGE_RADIUS,
    zIndex: 12,
    elevation: 12,
  },
  /** Voice mode: only the morphing pill shows — no footer tray behind it. */
  composerVoice: {
    backgroundColor: "transparent",
    paddingTop: 0,
    paddingHorizontal: 14,
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    elevation: 0,
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  aiRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  aiAvatar: { marginTop: -3, zIndex: 2, overflow: "visible" },
  aiCol: { flex: 1, gap: 8, alignItems: "flex-start" },
  meta: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 3 },
  metaTime: { fontSize: 12, fontVariant: ["tabular-nums"] },
  voiceDim: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 10 },
  voiceStage: {
    position: "absolute",
    top: 0,
    right: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 14,
    elevation: 14,
  },
  chipNote: { fontSize: 11.5, fontWeight: "600", flexShrink: 1 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderRadius: 999,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 3,
    maxWidth: 220,
    overflow: "hidden",
  },
  shotClip: { overflow: "hidden" },
  shotRow: {
    flexDirection: "row",
    gap: 8,
    // The remove badge hangs 7px above its tile; this keeps the row's clip from cutting it.
    paddingTop: 10,
    paddingBottom: 8,
    paddingHorizontal: 2,
  },
  shotThumbWrap: { width: 64, height: 64, borderRadius: 14 },
  shotPress: { width: 64, height: 64, borderRadius: 14, overflow: "hidden" },
  shotThumb: { width: 64, height: 64, borderRadius: 14 },
  shotDim: { backgroundColor: "rgba(0,0,0,0.10)" },
  shotLoading: {
    position: "absolute",
    top: 0,
    left: 0,
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
  },
  shotSpinner: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(20,20,24,0.42)",
  },
  shotPressed: { opacity: 0.72 },
  sentGrid: { width: 220, flexDirection: "row", flexWrap: "wrap", gap: 4 },
  sentGridCell: { width: 108, height: 108, borderRadius: 14, overflow: "hidden" },
  sentGridImage: { width: "100%", height: "100%" },
  photoChipX: {
    position: "absolute",
    top: -7,
    right: -7,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(20,20,24,0.72)",
  },
  chipName: { fontSize: 12, fontWeight: "500", flexShrink: 1 },
  chipX: { width: 30, height: 40, alignItems: "center", justifyContent: "center" },
  chipWrap: { alignSelf: "center" },
  chipTexts: { flexShrink: 1 },
  chipFill: { position: "absolute", left: 0, top: 0, bottom: 0 },
  jumpWrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  jumpBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  jumpGlow: { borderRadius: 20 },
  tick: { width: 15, height: 15 },
});

/**
 * Jump-to-latest icon: an arrow above a short dash; pressing moves the arrow toward the dash.
 */
const JUMP_ARROW_UP =
  "M9 13a1 1 0 0 0-1-1H5.061a1 1 0 0 1-.75-1.811l6.836-6.835a1.207 1.207 0 0 1 1.707 0l6.835 6.835a1 1 0 0 1-.75 1.811H16a1 1 0 0 0-1 1v2a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z";
const JUMP_DASH_UP = "M9 20h6";
const JUMP_ARROW_DOWN =
  "M15 11a1 1 0 0 0 1 1h2.939a1 1 0 0 1 .75 1.811l-6.835 6.836a1.207 1.207 0 0 1-1.707 0L4.31 13.81a1 1 0 0 1 .75-1.811H8a1 1 0 0 0 1-1V9a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1z";
const JUMP_DASH_DOWN = "M9 4h6";
const JUMP_SHADOW = "0px 1px 2px rgba(0,0,0,0.08), 0px 4px 10px -3px rgba(0,0,0,0.16)";
const JUMP_FLASH_SHADOW =
  "0px 0px 0px 1px rgba(147,51,234,0.22), 0px 0px 10px rgba(147,51,234,0.32), 0px 0px 20px rgba(236,72,153,0.20)";
const JUMP_PRESS_SHADOW =
  "0px 0px 0px 1px rgba(147,51,234,0.18), 0px 0px 8px rgba(147,51,234,0.28), 0px 0px 16px rgba(236,72,153,0.18), 0px 0px 24px rgba(59,130,246,0.12)";
const DARK_JUMP_FLASH_SHADOW =
  "0px 0px 0px 1px rgba(236,232,244,0.08), 0px 0px 8px rgba(236,232,244,0.10)";
const DARK_JUMP_PRESS_SHADOW =
  "0px 0px 0px 1px rgba(236,232,244,0.06), 0px 0px 8px rgba(236,232,244,0.08)";

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The press animation triad, kept out of the component so the compiler lint sees no
 * direct mutation of hook results (a known false positive with reanimated shared values). */
function jumpPress(
  press: SharedValue<number>,
  glow: SharedValue<number>,
  lift: SharedValue<number>,
  towardDash: number,
  reduce: boolean,
) {
  const held = towardDash === 1;
  press.value = withTiming(towardDash, { duration: held ? 90 : 140 });
  glow.value = withTiming(towardDash, { duration: held ? 110 : 180 });
  if (reduce) return;
  lift.value = withTiming(towardDash, {
    duration: held ? 300 : 220,
    easing: held ? Easing.out(Easing.quad) : Easing.inOut(Easing.quad),
  });
}

function JumpButton({ direction, onPress }: { direction: "up" | "down"; onPress: () => void }) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const press = useSharedValue(0);
  const glow = useSharedValue(0);
  const lift = useSharedValue(0);
  const enter = useSharedValue(reduce ? 1 : 0.8);
  const flash = useSharedValue(reduce ? 0 : 1);
  const flashShadow = c.mode === "dark" ? DARK_JUMP_FLASH_SHADOW : JUMP_FLASH_SHADOW;
  const pressShadow = c.mode === "dark" ? DARK_JUMP_PRESS_SHADOW : JUMP_PRESS_SHADOW;

  useEffect(() => {
    if (reduce) return;
    // Enter at 0.8 then settle at 1; the glow fades after about 1.5s.
    enter.value = withTiming(1, { duration: 180, easing: Easing.out(Easing.quad) });
    flash.value = withDelay(1450, withTiming(0, { duration: 550, easing: Easing.out(Easing.quad) }));
  }, [enter, flash, reduce]);

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: enter.value * (1 - press.value * 0.05) }],
  }));
  const pressGlowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  const arrowProps = useAnimatedProps(() => ({
    transform: `translate(0 ${(direction === "up" ? -4 : 4) * lift.value})`,
  }));
  const dashProps = useAnimatedProps(() => ({
    opacity: 1 - (direction === "up" ? 0.3 : 0.5) * lift.value,
  }));

  return (
    <GlassButton tone="clear"
      onPress={onPress}
      onPressIn={() => jumpPress(press, glow, lift, 1, reduce)}
      onPressOut={() => jumpPress(press, glow, lift, 0, reduce)}
      accessibilityRole="button"
      accessibilityLabel={
        direction === "up" ? "Jump to the top of the chat" : "Jump to the newest messages"
      }
      style={[styles.jumpBtn, { backgroundColor: c.surface, borderColor: c.separator, boxShadow: JUMP_SHADOW }]}
    >
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.jumpGlow, pressGlowStyle, { boxShadow: pressShadow }]}
      />
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.jumpGlow, flashStyle, { boxShadow: flashShadow }]}
      />
      <Animated.View style={pressStyle}>
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" style={{ overflow: "visible" }}>
          <AnimatedPath
            d={direction === "up" ? JUMP_ARROW_UP : JUMP_ARROW_DOWN}
            stroke={c.textSecondary}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            animatedProps={arrowProps}
          />
          <AnimatedPath
            d={direction === "up" ? JUMP_DASH_UP : JUMP_DASH_DOWN}
            stroke={c.textSecondary}
            strokeWidth={2}
            strokeLinecap="round"
            animatedProps={dashProps}
          />
        </Svg>
      </Animated.View>
    </GlassButton>
  );
}

/** Copy flips to a check while the "copied" state holds; both marks crossfade so nothing snaps. */
function CopyTick({ copied }: { copied: boolean }) {
  const { colors: c } = useAppTheme();
  const reduce = useReduceMotion();
  const o = useSharedValue(copied ? 1 : 0);
  useEffect(() => {
    if (reduce) {
      o.value = copied ? 1 : 0;
      return;
    }
    o.value = withTiming(copied ? 1 : 0, {
      duration: copied ? 200 : 240,
      easing: copied ? Easing.out(Easing.quad) : Easing.inOut(Easing.quad),
    });
  }, [copied, o, reduce]);
  const copy = useAnimatedStyle(() => ({
    opacity: 1 - o.value,
    transform: [{ scale: 1 - o.value * 0.18 }],
  }));
  const tick = useAnimatedStyle(() => ({
    opacity: o.value,
    transform: [{ scale: 0.6 + o.value * 0.4 }],
  }));
  return (
    <View style={styles.tick}>
      <Animated.View style={[StyleSheet.absoluteFill, copy]}>
        <Copy size={15} color={c.textSecondary} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, tick]}>
        <CheckIcon size={15} color={c.green} />
      </Animated.View>
    </View>
  );
}
