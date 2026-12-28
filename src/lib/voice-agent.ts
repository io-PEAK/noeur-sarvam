import { TurboModuleRegistry } from "react-native";
import { voiceAgentProxyBase } from "@/lib/ai";

/** Agent language names keyed by the app's voice-language codes. */
const AGENT_LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  bn: "Bengali",
  ta: "Tamil",
  te: "Telugu",
  mr: "Marathi",
  gu: "Gujarati",
  kn: "Kannada",
  ml: "Malayalam",
  pa: "Punjabi",
};

export function agentLanguageName(code: string): string | undefined {
  return AGENT_LANGUAGE_NAMES[code];
}

type SdkModule = typeof import("@sarvam/voice-agents-sdk/react-native");

let sdkPromise: Promise<SdkModule | null> | null = null;

/** True when the installed binary links react-native-audio-api's native module. */
function hasAudioNativeModule(): boolean {
  try {
    return Boolean(TurboModuleRegistry.get("AudioAPIModule"));
  } catch {
    return false;
  }
}

/** Loads the Voice Agents SDK when the installed build carries its native audio peer. */
export function loadVoiceAgentSdk(): Promise<SdkModule | null> {
  if (!hasAudioNativeModule()) return Promise.resolve(null);
  sdkPromise ??= import("@sarvam/voice-agents-sdk/react-native").catch(() => null);
  return sdkPromise;
}

/** Turns SDK/worker error text into something a person can act on. */
export function voiceAgentErrorMessage(raw: string): string {
  const message = raw.toLowerCase();
  if (message.includes("react-native-audio-api") || message.includes("native module")) {
    return "Voice isn’t available in this build.";
  }
  if (message.includes("rate limit")) return "Too many tries. Wait a minute.";
  if (message.includes("unauthorized")) return "Sign in to talk live.";
  if (message.includes("authentication failed") || message.includes("voice agent unavailable") || message.includes("voice agent not configured") || message.includes("server error")) {
    return "Voice unavailable. Try again.";
  }
  if (message.includes("timed out")) return "Voice timed out. Check connection.";
  return raw;
}

export interface VoiceAgentSession {
  stop: () => Promise<void>;
  setMuted: (muted: boolean) => void;
  /** Cuts the agent's voice mid-sentence and hands the turn back to the mic (tap on the orb). */
  interrupt: () => void;
}

export interface StartVoiceAgentArgs {
  getToken: () => Promise<string | null>;
  userId: string;
  languageCode: string;
  /** Grounded one-line summary (today's totals and targets) seeded as an agent variable. */
  contextSummary: string;
  /** Editor mode: when set, the session carries the bridge id the agent passes to its tools. */
  editor?: { sessionId: string; kind: "diet" | "workout" };
  /** Extra agent variables (operating_mode, editor_context, user_context, user_name). */
  variables?: Record<string, string>;
  onState: (state: string) => void;
  onTranscript: (role: "user" | "bot", content: string) => void;
  onError: (message: string) => void;
}

/** One-line profile summary for the agent's user_context variable. */
export function voiceUserContext(profile: {
  goal?: string;
  diet?: string;
  cuisine?: string;
  targetCalories?: number;
  targetProtein?: number;
}): string {
  return [
    profile.goal ? `goal ${profile.goal}` : "",
    profile.diet ? `${profile.diet} diet` : "",
    profile.cuisine ? `${profile.cuisine} cooking` : "",
    profile.targetCalories ? `${Math.round(profile.targetCalories)} kcal/day` : "",
    profile.targetProtein ? `${Math.round(profile.targetProtein)} g protein/day` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** Starts one live Voice Agents (Samvaad) call through the worker's signed-URL proxy. */
export async function startNoeurVoiceAgent(args: StartVoiceAgentArgs): Promise<VoiceAgentSession | null> {
  const sdk = await loadVoiceAgentSdk();
  if (!sdk) {
    args.onError("Voice unavailable in this version.");
    return null;
  }
  let agent: InstanceType<typeof sdk.ConversationAgent> | null = null;
  try {
    const token = await args.getToken();
    if (!token) {
      args.onError("Sign in to talk live.");
      return null;
    }
    // Placeholder ids only shape the proxy path; the worker substitutes its configured app.
    const languageName = agentLanguageName(args.languageCode);
    type SdkConfig = ConstructorParameters<typeof sdk.ConversationAgent>[0]["config"];
    const config = {
      org_id: "noeur",
      workspace_id: "noeur",
      app_id: "noeur",
      user_identifier: args.userId,
      user_identifier_type: "custom",
      interaction_type: sdk.InteractionType.CALL,
      input_sample_rate: 16000,
      output_sample_rate: 16000,
      ...(languageName ? { initial_language_name: languageName } : {}),
      agent_variables: {
        ...(args.contextSummary ? { today_summary: args.contextSummary } : {}),
        ...(args.editor
          ? {
              editor_session_id: args.editor.sessionId,
              editor_kind: args.editor.kind,
              operating_mode: args.editor.kind === "diet" ? "diet_plan_editor" : "workout_plan_editor",
            }
          : {}),
        ...(args.variables ?? {}),
      },
    } as SdkConfig;
    agent = new sdk.ConversationAgent({
      apiKey: "",
      baseUrl: voiceAgentProxyBase(),
      customHeaders: { authorization: `Bearer ${token}` },
      platform: "react-native",
      audioInterface: new sdk.RNAudioInterface(),
      config,
      stateCallback: (state) => args.onState(String(state)),
      transcriptCallback: async (msg) => {
        const role = String(msg.role).toLowerCase();
        if (msg.content?.trim()) args.onTranscript(role === "user" ? "user" : "bot", msg.content.trim());
      },
    });
    // The SDK has no public "stop talking" call; when the server reports a user interrupt it
    // clears this same queue and interface, so a tap can cut playback the same way.
    type AgentInternals = {
      audioQueue?: { clear?: () => void; enqueue?: (msg: unknown) => void };
      audioInterface?: { interrupt?: () => void | Promise<void> };
      setState?: (state: string) => void;
    };
    const internals = (agent as unknown as { agent?: AgentInternals }).agent;
    let dropping = false;
    let dropTimer: ReturnType<typeof setTimeout> | null = null;
    const queue = internals?.audioQueue;
    if (queue?.enqueue) {
      const enqueue = queue.enqueue.bind(queue);
      queue.enqueue = (msg: unknown) => {
        if (dropping) {
          if ((msg as { status?: string } | null)?.status === "completed") dropping = false;
          internals?.setState?.("listening");
          return;
        }
        enqueue(msg);
      };
    }
    await agent.start();
    const connected = await agent.waitForConnect(15);
    if (!connected) throw new Error("Voice timed out. Check connection.");
    return {
      stop: async () => {
        if (dropTimer) clearTimeout(dropTimer);
        dropTimer = null;
        dropping = false;
        await agent?.stop().catch(() => undefined);
      },
      setMuted: (muted: boolean) => {
        if (muted) agent?.mute();
        else agent?.unmute();
      },
      interrupt: () => {
        if (!internals) return;
        dropping = true;
        if (dropTimer) clearTimeout(dropTimer);
        dropTimer = setTimeout(() => {
          dropping = false;
        }, 8000);
        queue?.clear?.();
        void internals.audioInterface?.interrupt?.();
        internals.setState?.("listening");
      },
    };
  } catch (error) {
    await agent?.stop().catch(() => undefined);
    args.onError(error instanceof Error ? voiceAgentErrorMessage(error.message) : "Voice call failed. Try a voice note.");
    return null;
  }
}
