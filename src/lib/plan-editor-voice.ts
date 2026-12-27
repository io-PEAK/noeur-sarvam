import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { PlanDay } from "@/data/plan";
import type { Slot } from "@/data/slots";
import { WEEKDAYS } from "@/data/plan";
import { searchIndianFoods } from "@/data/indian-foods";
import { searchExercises } from "@/data/exercise-library";
import { splitFoods } from "@/lib/foods";
import { mealItemId } from "@/lib/meal-items";
import {
  createEditorBridgeSession,
  endEditorBridgeSession,
  fetchWorkerFeatures,
  pollEditorActions,
  postEditorActionResult,
  type BridgePendingAction,
} from "@/lib/ai";
import {
  editorActionAllowed,
  validateEditorAction,
  type EditorAction,
  type EditorMode,
} from "@/lib/editor-contract";
import { applyEditorAction, planSummaryForDay } from "@/lib/editor-actions";
import { loadVoiceAgentSdk, startNoeurVoiceAgent, type VoiceAgentSession } from "@/lib/voice-agent";
import { DEFAULT_VOICE_LANGUAGE, VOICE_LANGUAGE_KEY } from "@/lib/voice-languages";

export interface VoiceConfirmation {
  id: string;
  preview: string;
}

export type VoiceStatusKind = "working" | "done" | "error";

interface PendingConfirmation {
  action: EditorAction;
  approved: boolean | null;
  result: { ok: boolean; message: string } | null;
  expiresAt: number;
}

/** Related actions from one spoken instruction land within a few seconds; one undo step covers them. */
const COALESCE_MS = 6000;
const CONFIRM_TTL_MS = 3 * 60_000;
const STATUS_HOLD_MS = 3600;
const ERROR_HOLD_MS = 6500;
const POLL_MS = 700;
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function statusFor(action: EditorAction): string {
  const day = action.day !== undefined || action.fromDay !== undefined
    ? WEEKDAYS[action.day ?? action.fromDay ?? 0]
    : null;
  switch (action.type) {
    case "search_food": return `Searching for ${action.query}…`;
    case "search_exercises": return `Searching for ${action.query}…`;
    case "select_food_result": return "Adding the selected food…";
    case "select_exercise_result": return "Adding the selected exercise…";
    case "add_food": return `Adding ${action.name}…`;
    case "update_food": return `Updating ${action.name ?? "food"}…`;
    case "remove_food": return `Removing ${action.name ?? "food"}…`;
    case "move_food": return `Moving ${action.name ?? "food"}…`;
    case "add_exercise": return `Adding ${action.name}…`;
    case "update_exercise": return `Updating ${action.name ?? "exercise"}…`;
    case "remove_exercise": return `Removing ${action.name ?? "exercise"}…`;
    case "reorder_exercise": return "Reordering exercises…";
    case "navigate_day": return day ? `Switching to ${day}…` : "Switching day…";
    case "navigate_meal": return action.slot ? `Showing ${action.slot.toLowerCase()}…` : "Switching meal…";
    case "copy_day": return "Copying the day…";
    case "copy_meal": return "Copying the meal…";
    case "copy_workout": return "Copying the workout…";
    case "set_workout_rest": return action.rest ? "Making it a rest day…" : "Starting a workout…";
    case "rename_workout": return "Renaming the workout…";
    case "get_plan_summary": return "Recalculating nutrition…";
    case "undo": return "Undoing…";
    case "redo": return "Redoing…";
    default: return "Editing your plan…";
  }
}

/**
 * Voice control for one plan-editor screen. The bridge session is bound to this editor
 * instance; closing the editor ends it. Actions run through the same draft state and
 * rules as manual edits, and nothing saves until the page's own Save button is tapped.
 */
export function usePlanEditorVoice(args: {
  mode: "diet" | "workout";
  planId: string;
  drafts: PlanDay[] | null;
  setDrafts: Dispatch<SetStateAction<PlanDay[] | null>>;
  index: number;
  setIndex: (i: number) => void;
  getToken: () => Promise<string | null>;
  userId: string;
}) {
  const [available, setAvailable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [userMinimized, setUserMinimized] = useState(false);
  const [agentState, setAgentState] = useState("idle");
  /** True once the agent has spoken in this session; "listening" before that is still connecting. */
  const [hasSpoken, setHasSpoken] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [statusKind, setStatusKind] = useState<VoiceStatusKind | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [confirmation, setConfirmation] = useState<VoiceConfirmation | null>(null);
  const [activeSession, setActiveSession] = useState(false);
  const [slotRequest, setSlotRequest] = useState<{ slot: Slot; nonce: number } | null>(null);
  const [foodQuery, setFoodQuery] = useState<{ text: string; slot: Slot; nonce: number } | null>(null);
  const [exerciseQuery, setExerciseQuery] = useState<{ text: string; nonce: number } | null>(null);
  const [highlight, setHighlight] = useState<{ day: number; slot?: Slot; text: string; nonce: number } | null>(null);

  const draftsRef = useRef(args.drafts);
  const indexRef = useRef(args.index);
  const getTokenRef = useRef(args.getToken);
  const languageRef = useRef(DEFAULT_VOICE_LANGUAGE);
  const slotRef = useRef<Slot>("Breakfast");
  const sessionRef = useRef<VoiceAgentSession | null>(null);
  const bridgeRef = useRef<string | null>(null);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoStack = useRef<PlanDay[][]>([]);
  const redoStack = useRef<PlanDay[][]>([]);
  const lastSnapshotAt = useRef(0);
  const lastVoiceDrafts = useRef<PlanDay[] | null>(null);
  const lastActionRef = useRef<string | null>(null);
  const executedIds = useRef(new Set<string>());
  const confirmations = useRef(new Map<string, PendingConfirmation>());
  const foodResultsRef = useRef<string[]>([]);
  const exerciseResultsRef = useRef<string[]>([]);
  const instanceId = useRef(newId());
  const nonceRef = useRef(0);
  const userMinimizedRef = useRef(false);
  const agentStateRef = useRef("idle");
  const activeRef = useRef(false);
  const runPollRef = useRef<() => void>(() => undefined);
  const mode: EditorMode = args.mode;

  const nextNonce = () => ++nonceRef.current;

  useEffect(() => {
    draftsRef.current = args.drafts;
    indexRef.current = args.index;
    getTokenRef.current = args.getToken;
  });

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadVoiceAgentSdk(), fetchWorkerFeatures()]).then(([sdk, features]) => {
      if (!cancelled) setAvailable(Boolean(sdk && features.editorVoice && features.voiceAgent && args.userId));
    });
    return () => {
      cancelled = true;
    };
  }, [args.userId]);

  useEffect(() => {
    void AsyncStorage.getItem(VOICE_LANGUAGE_KEY)
      .then((saved) => {
        if (saved) languageRef.current = saved;
      })
      .catch(() => undefined);
  }, []);

  // A manual edit between voice actions starts a new undo group, so voice Undo never eats it.
  useEffect(() => {
    if (args.drafts !== lastVoiceDrafts.current) {
      lastSnapshotAt.current = 0;
      lastVoiceDrafts.current = null;
    }
  }, [args.drafts]);

  const showStatus = useCallback((text: string | null, kind: VoiceStatusKind | null, hold = true) => {
    if (statusTimer.current) clearTimeout(statusTimer.current);
    statusTimer.current = null;
    setStatusText(text);
    setStatusKind(kind);
    if (text && hold) {
      statusTimer.current = setTimeout(() => {
        setStatusText((v) => (v === text ? null : v));
        setStatusKind((v) => (v === kind ? null : v));
      }, STATUS_HOLD_MS);
    }
  }, []);

  const showError = useCallback((message: string | null) => {
    if (errorTimer.current) clearTimeout(errorTimer.current);
    errorTimer.current = null;
    setError(message);
    if (message) {
      errorTimer.current = setTimeout(() => setError((v) => (v === message ? null : v)), ERROR_HOLD_MS);
    }
  }, []);

  const editorContext = useCallback((): string => {
    const drafts = draftsRef.current ?? [];
    const i = indexRef.current;
    const day = drafts[i] ?? { meals: [] };
    const s = planSummaryForDay(day);
    const meals = day.meals
      .map((m) => {
        const items = splitFoods(m.text).slice(0, 8).map((text, index) => `[${mealItemId(m.id, index, text)}] ${text}`);
        return `${m.slot}: ${items.join(", ") || "empty"}`;
      })
      .join("; ");
    const exercises = day.workout?.exercises ?? [];
    const workout = exercises.length
      ? `Workout "${day.workout?.title || "Workout"}": ${exercises.slice(0, 10).map((e) => `[${e.id}] ${e.text}`).join(", ")}`
      : "Rest day (no workout)";
    return [
      `Editor: ${mode} plan, ${WEEKDAYS[i]} selected, meal ${slotRef.current}.`,
      `Draft totals today: ~${s.kcal} kcal, ${s.protein} g protein.`,
      meals ? `Meals: ${meals}.` : "No meals planned.",
      workout + ".",
      foodResultsRef.current.length ? `Food search showing: ${foodResultsRef.current.slice(0, 8).map((n, k) => `${k + 1}. ${n}`).join(", ")}.` : "",
      exerciseResultsRef.current.length ? `Exercise search showing: ${exerciseResultsRef.current.slice(0, 8).map((n, k) => `${k + 1}. ${n}`).join(", ")}.` : "",
      lastActionRef.current ? `Last action: ${lastActionRef.current}.` : "",
      `Undo steps available: ${undoStack.current.length}.`,
      `The user is already inside the ${mode === "diet" ? "meal" : "workout"} editor with the assistant open — make changes with the editor tools; never tell them to open the editor.`,
      "Draft only: nothing is saved until the user taps Save.",
    ].filter(Boolean).join(" ");
  }, [mode]);

  const pushUndo = useCallback((before: PlanDay[]) => {
    const now = Date.now();
    if (now - lastSnapshotAt.current < COALESCE_MS && undoStack.current.length) return;
    lastSnapshotAt.current = now;
    undoStack.current.push(JSON.parse(JSON.stringify(before)) as PlanDay[]);
    if (undoStack.current.length > 40) undoStack.current.shift();
    redoStack.current = [];
  }, []);

  /** Applies one validated, mode-allowed action to the draft and syncs navigation/highlights. */
  const runAction = useCallback((action: EditorAction, drafts: PlanDay[]): { ok: boolean; message: string; needsConfirmation?: { id: string; preview: string } } => {
    const before = JSON.parse(JSON.stringify(drafts)) as PlanDay[];
    const result = applyEditorAction(action, {
      mode,
      drafts,
      index: indexRef.current,
      slot: slotRef.current,
      foodResults: foodResultsRef.current,
      exerciseResults: exerciseResultsRef.current,
    });
    if (result.needsConfirmation) {
      const id = newId();
      confirmations.current.set(id, { action, approved: null, result: null, expiresAt: Date.now() + CONFIRM_TTL_MS });
      setConfirmation({ id, preview: result.needsConfirmation.preview });
      return { ok: false, message: result.needsConfirmation.preview, needsConfirmation: { id, preview: result.needsConfirmation.preview } };
    }
    if (result.stateChanged && result.drafts) {
      pushUndo(before);
      lastVoiceDrafts.current = result.drafts;
      args.setDrafts(result.drafts);
      if (result.navigate?.day !== undefined && result.navigate.day !== indexRef.current) {
        args.setIndex(result.navigate.day);
      }
      if (result.navigate?.slot) {
        slotRef.current = result.navigate.slot;
        setSlotRequest({ slot: result.navigate.slot, nonce: nextNonce() });
      }
      if (result.highlight) setHighlight({ ...result.highlight, nonce: nextNonce() });
    } else if (result.navigate) {
      if (result.navigate.day !== undefined && result.navigate.day !== indexRef.current) args.setIndex(result.navigate.day);
      if (result.navigate.slot) {
        slotRef.current = result.navigate.slot;
        setSlotRequest({ slot: result.navigate.slot, nonce: nextNonce() });
      }
    }
    lastActionRef.current = `${action.type}${result.ok ? "" : " (failed)"}`;
    return { ok: result.ok, message: result.message };
  }, [args, mode, pushUndo]);

  const executeAction = useCallback((raw: unknown): { ok: boolean; message: string; needsConfirmation?: { id: string; preview: string } } => {
    const action = validateEditorAction(raw);
    if (!action) return { ok: false, message: "That action was not understood, so nothing changed." };
    if (!editorActionAllowed(mode, action.type)) {
      return { ok: false, message: `${action.type} is not available while editing ${mode === "diet" ? "meals" : "workouts"}.` };
    }
    const drafts = draftsRef.current;
    if (!drafts) return { ok: false, message: "The plan is still loading." };

    if (action.type === "undo") {
      const prev = undoStack.current.pop();
      if (!prev) return { ok: false, message: "Nothing to undo." };
      redoStack.current.push(JSON.parse(JSON.stringify(drafts)) as PlanDay[]);
      lastVoiceDrafts.current = prev;
      args.setDrafts(prev);
      lastActionRef.current = "undo";
      return { ok: true, message: "Undone." };
    }
    if (action.type === "redo") {
      const next = redoStack.current.pop();
      if (!next) return { ok: false, message: "Nothing to redo." };
      undoStack.current.push(JSON.parse(JSON.stringify(drafts)) as PlanDay[]);
      lastVoiceDrafts.current = next;
      args.setDrafts(next);
      lastActionRef.current = "redo";
      return { ok: true, message: "Redone." };
    }
    if (action.type === "get_editor_context") {
      return { ok: true, message: editorContext() };
    }
    if (action.type === "confirm_action") {
      const pending = action.confirmationId ? confirmations.current.get(action.confirmationId) : undefined;
      if (!pending || Date.now() > pending.expiresAt) return { ok: false, message: "That confirmation has expired. Ask again." };
      if (pending.result) return pending.result;
      if (!pending.approved) return { ok: false, message: "Waiting for the user to tap Allow in the app. Call confirm_action again in a few seconds to check." };
      const confirmed = runAction({ ...pending.action, confirm: true }, drafts);
      pending.result = { ok: confirmed.ok, message: confirmed.message };
      return pending.result;
    }
    if (action.type === "search_food") {
      const query = action.query ?? "";
      const results = searchIndianFoods(query, 8).map((f) => f.name);
      foodResultsRef.current = results;
      const slot = action.slot ?? slotRef.current;
      slotRef.current = slot;
      setFoodQuery({ text: query, slot, nonce: nextNonce() });
      setSlotRequest({ slot, nonce: nextNonce() });
      if (action.day !== undefined && action.day !== indexRef.current) args.setIndex(action.day);
      const nav = applyEditorAction(action, {
        mode,
        drafts,
        index: indexRef.current,
        slot,
        foodResults: results,
        exerciseResults: exerciseResultsRef.current,
      });
      lastActionRef.current = `search_food ${query}`;
      return { ok: nav.ok, message: nav.message };
    }
    if (action.type === "search_exercises") {
      const query = action.query ?? "";
      const results = searchExercises(query, 8).map((e) => e.name);
      exerciseResultsRef.current = results;
      setExerciseQuery({ text: query, nonce: nextNonce() });
      const nav = applyEditorAction(action, {
        mode,
        drafts,
        index: indexRef.current,
        slot: slotRef.current,
        foodResults: foodResultsRef.current,
        exerciseResults: results,
      });
      lastActionRef.current = `search_exercises ${query}`;
      return { ok: nav.ok, message: nav.message };
    }

    return runAction(action, drafts);
  }, [args, editorContext, mode, runAction]);

  const decideConfirmation = useCallback((approved: boolean) => {
    const pending = confirmation ? confirmations.current.get(confirmation.id) : undefined;
    setConfirmation(null);
    if (!pending) return;
    pending.approved = approved;
    if (approved && !pending.result) {
      const executed = executeAction({ ...pending.action, confirm: true });
      pending.result = { ok: executed.ok, message: executed.message };
      showStatus(executed.message, executed.ok ? "done" : "error");
    } else if (!approved) {
      pending.result = { ok: false, message: "The user did not allow that change in the app." };
      showStatus("Change cancelled.", "done");
    }
  }, [confirmation, executeAction, showStatus]);

  const runPoll = useCallback(async () => {
    const sessionId = bridgeRef.current;
    if (!sessionId) return;
    const action: BridgePendingAction | null = await pollEditorActions(sessionId, getTokenRef.current);
    if (action && !executedIds.current.has(action.actionId)) {
      executedIds.current.add(action.actionId);
      // Confirmation is app-controlled: never honour a confirm flag that arrived from the model.
      const { confirm: _modelConfirm, ...modelArgs } = action.args;
      const parsed = validateEditorAction({ type: action.tool, ...modelArgs });
      if (!parsed) {
        await postEditorActionResult(sessionId, action.actionId, { ok: false, message: "That action was not understood, so nothing changed." }, getTokenRef.current);
        showStatus("That action wasn’t understood.", "error");
      } else {
        showStatus(statusFor(parsed), "working", false);
        if (!userMinimizedRef.current) setExpanded(false);
        const outcome = executeAction({ type: action.tool, ...modelArgs });
        await postEditorActionResult(sessionId, action.actionId, {
          ok: outcome.ok,
          message: outcome.message,
          ...(outcome.needsConfirmation ? { needsConfirmation: true, confirmationId: outcome.needsConfirmation.id, preview: outcome.needsConfirmation.preview } : {}),
        }, getTokenRef.current);
        if (outcome.needsConfirmation) {
          showStatus("Waiting for your confirmation…", "working", false);
        } else {
          showStatus(outcome.message, outcome.ok ? "done" : "error");
        }
      }
    }
    if (bridgeRef.current === sessionId) {
      pollTimer.current = setTimeout(() => runPollRef.current(), POLL_MS);
    }
  }, [executeAction, showStatus]);

  useEffect(() => {
    runPollRef.current = () => {
      void runPoll();
    };
  }, [runPoll]);

  const stop = useCallback(async () => {
    if (pollTimer.current) clearTimeout(pollTimer.current);
    pollTimer.current = null;
    if (statusTimer.current) clearTimeout(statusTimer.current);
    statusTimer.current = null;
    if (errorTimer.current) clearTimeout(errorTimer.current);
    errorTimer.current = null;
    const session = sessionRef.current;
    sessionRef.current = null;
    await session?.stop().catch(() => undefined);
    const bridgeId = bridgeRef.current;
    bridgeRef.current = null;
    if (bridgeId) await endEditorBridgeSession(bridgeId, getTokenRef.current).catch(() => undefined);
    confirmations.current.clear();
    executedIds.current.clear();
    activeRef.current = false;
    userMinimizedRef.current = false;
    agentStateRef.current = "idle";
    setActiveSession(false);
    setAgentState("idle");
    setHasSpoken(false);
    setStatusText(null);
    setStatusKind(null);
    setConfirmation(null);
    setExpanded(false);
    setUserMinimized(false);
    setMuted(false);
    setTranscript(null);
  }, []);

  const start = useCallback(async () => {
    if (sessionRef.current || bridgeRef.current) return;
    showError(null);
    setHasSpoken(false);
    setExpanded(true);
    setUserMinimized(false);
    userMinimizedRef.current = false;
    showStatus("Connecting…", "working", false);
    let bridgeId: string | null = null;
    try {
      const binding = `${args.planId}:${instanceId.current}`;
      bridgeId = await createEditorBridgeSession(mode === "diet" ? "diet" : "workout", binding, getTokenRef.current);
      bridgeRef.current = bridgeId;
      void runPollRef.current();
      const session = await startNoeurVoiceAgent({
        getToken: getTokenRef.current,
        userId: args.userId,
        languageCode: languageRef.current,
        contextSummary: editorContext(),
        editor: { sessionId: bridgeId, kind: mode === "diet" ? "diet" : "workout" },
        onState: (s) => {
          agentStateRef.current = s;
          setAgentState(s);
          if (s === "speaking") setHasSpoken(true);
          else if (s === "connecting" || s === "idle") setHasSpoken(false);
          if (s === "error") {
            showError("Voice hit a problem. Try again.");
            showStatus(null, null, false);
          } else if (s === "idle" && activeRef.current && sessionRef.current) {
            // The SDK reports idle once the call drops; end the session so the orb can start afresh.
            void stop();
          } else if (s === "listening" && activeRef.current && !userMinimizedRef.current && !confirmations.current.size) {
            setExpanded(true);
          }
        },
        onTranscript: (role, content) => setTranscript(`${role === "user" ? "You" : "Noeur"}: ${content}`),
        onError: (message) => {
          showError(message);
          showStatus(null, null, false);
        },
      });
      if (!session) {
        if (pollTimer.current) clearTimeout(pollTimer.current);
        pollTimer.current = null;
        bridgeRef.current = null;
        await endEditorBridgeSession(bridgeId, getTokenRef.current).catch(() => undefined);
        showStatus(null, null, false);
        setExpanded(false);
        return;
      }
      sessionRef.current = session;
      activeRef.current = true;
      setActiveSession(true);
      showStatus(null, null, false);
    } catch (e) {
      if (pollTimer.current) clearTimeout(pollTimer.current);
      pollTimer.current = null;
      if (bridgeId && bridgeRef.current === bridgeId) {
        bridgeRef.current = null;
        await endEditorBridgeSession(bridgeId, getTokenRef.current).catch(() => undefined);
      }
      showError(e instanceof Error ? e.message : "Couldn’t start voice editing.");
      showStatus(null, null, false);
      setExpanded(false);
    }
  }, [args.planId, args.userId, editorContext, mode, showError, showStatus, stop]);

  useEffect(() => () => {
    void stop();
  }, [stop]);

  // Backgrounding releases the microphone and ends the session; the draft stays as it was.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next !== "active" && (sessionRef.current || bridgeRef.current)) void stop();
    });
    return () => sub.remove();
  }, [stop]);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      sessionRef.current?.setMuted(!m);
      return !m;
    });
  }, []);

  const minimize = useCallback(() => {
    userMinimizedRef.current = true;
    setUserMinimized(true);
    setExpanded(false);
  }, []);

  const expand = useCallback(() => {
    userMinimizedRef.current = false;
    setUserMinimized(false);
    setExpanded(true);
  }, []);

  return {
    available,
    active: activeSession,
    expanded,
    userMinimized,
    agentState,
    hasSpoken,
    statusText,
    statusKind,
    transcript,
    error,
    muted,
    confirmation,
    slotRequest,
    foodQuery,
    exerciseQuery,
    highlight,
    start,
    stop,
    minimize,
    expand,
    toggleMute,
    decideConfirmation,
    noteSlot: useCallback((slot: Slot) => {
      slotRef.current = slot;
    }, []),
    noteFoodResults: useCallback((names: string[]) => {
      foodResultsRef.current = names.slice(0, 24);
    }, []),
    noteExerciseResults: useCallback((names: string[]) => {
      exerciseResultsRef.current = names.slice(0, 24);
    }, []),
  };
}
