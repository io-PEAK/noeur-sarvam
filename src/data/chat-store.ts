import AsyncStorage from "@react-native-async-storage/async-storage";
import type { AgentAction, AiItem } from "@/lib/ai";
import type { UndoToken } from "@/lib/chat-action-executor";
import { LOCAL_KEYS } from "@/data/local-data";

/**
 * The chat stays on-device: a write on every streamed token would throttle a cloud store, and the
 * thread is short-lived, not account data. Each account gets its own key so a shared phone never
 * shows one person's words to the next.
 */
const keyFor = (uid: string | null) => (uid ? `${LOCAL_KEYS.chat}.${uid}` : LOCAL_KEYS.chat);

export const CHAT_TTL_MS = 24 * 60 * 60 * 1000;

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: number;
  /** Local file URI of a photo sent with the message; the bytes never enter storage.
   *  Older threads hold a single photo here; new messages use `imageUris`. */
  imageUri?: string;
  /** Aspect ratio of the photo, so the card can keep its shape without reading the file. */
  imageAspect?: number;
  /** Local file URIs of the photos sent with the message, in pick order (up to three). */
  imageUris?: string[];
  /** Aspect ratio of each photo, matched by index to `imageUris`. */
  imageAspects?: number[];
  /** Plan attached to this prompt, kept so the newest prompt can be pulled back into composer. */
  doc?: { name: string; text: string; truncated?: boolean };
  /** Number of foods logged from a multi-item reply in one action. */
  itemsLogged?: number;
  /** Indexes of foods logged one by one from a reply, so each row stays marked logged. */
  loggedItemIndexes?: number[];
  items?: AiItem[];
  /** True for answers produced without the AI (offline / not configured). */
  local?: boolean;
  /** The first action this reply proposed; kept so older threads still reopen their card. */
  action?: AgentAction | null;
  /** Every action this reply proposed, in order; reopens one card per action on load. */
  actions?: AgentAction[];
  /** Terminal state per action index, so an applied card stays applied across restarts. */
  actionStates?: (("applied" | "dismissed") | undefined)[];
  /** Receipt per action index — the card's summary after a restart ("28 meals added…"). */
  appliedSummaries?: (string | undefined)[];
  /** Undo payload per applied action; stays until the user undoes or the thread prunes. */
  actionUndos?: (UndoToken | undefined)[];
  /** Legacy single-action terminal state, read when `actionStates` is absent. */
  actionState?: "applied" | "dismissed";
  /** Legacy single-action receipt, read when `appliedSummaries` is absent. */
  appliedSummary?: string;
}

/** Drops entries older than 24 hours and empty streaming assistant messages; photos stay local
 *  URIs, never base64. */
export const prune = (msgs: ChatMessage[], now = Date.now()) =>
  msgs.filter((m) => now - m.at < CHAT_TTL_MS && (m.role !== "assistant" || !!m.text));

/** Compact silhouette of a bubble, used to paint a matching skeleton on the next open. */
export interface ChatBone {
  role: "user" | "assistant";
  /** Share of the row the bubble occupies, 0–1. */
  width: number;
  /** Bubble height in dp, matching the last painted message. */
  height: number;
  photo?: boolean;
}

const boneKeyFor = (uid: string | null) => `${keyFor(uid)}.bones`;
const boneMemory = new Map<string, ChatBone[]>();
const memoryKey = (uid: string | null) => uid ?? "";

/** Last 6 visible bubbles, sized from their text so the skeleton follows this thread. */
export function bonesFromMessages(msgs: ChatMessage[]): ChatBone[] {
  return prune(msgs)
    .slice(-6)
    .map((m) => {
      const n = (m.text ?? "").trim().length;
      const lines = Math.min(6, Math.max(1, Math.round(n / 36) || 1));
      const width = Math.min(0.9, Math.max(0.28, n / (m.role === "user" ? 48 : 60)));
      return {
        role: m.role,
        width,
        height: 20 + lines * 19,
        photo: !!(m.imageUri || m.imageUris?.length),
      };
    });
}

function rememberBones(uid: string | null, bones: ChatBone[]) {
  boneMemory.set(memoryKey(uid), bones);
}

/** Instant outline from the last load/save in this session; undefined on a cold start. */
export function peekChatBones(uid: string | null): ChatBone[] | undefined {
  return boneMemory.get(memoryKey(uid));
}

async function persistBones(uid: string | null, bones: ChatBone[]) {
  rememberBones(uid, bones);
  try {
    await AsyncStorage.setItem(boneKeyFor(uid), JSON.stringify(bones));
  } catch {
    // Outline is only a loading hint.
  }
}

export async function loadChatBones(uid: string | null): Promise<ChatBone[] | undefined> {
  const cached = peekChatBones(uid);
  if (cached) return cached;
  try {
    const raw = await AsyncStorage.getItem(boneKeyFor(uid));
    if (!raw) return undefined;
    const bones = JSON.parse(raw) as ChatBone[];
    if (!Array.isArray(bones)) return undefined;
    rememberBones(uid, bones);
    return bones;
  } catch {
    return undefined;
  }
}

export async function loadChat(uid: string | null): Promise<ChatMessage[]> {
  try {
    const key = keyFor(uid);
    const raw = await AsyncStorage.getItem(key);
    // Same ceiling as saveChat, so memory never exceeds what storage keeps.
    const kept = prune(raw ? (JSON.parse(raw) as ChatMessage[]) : []).slice(-60);
    if (raw) await AsyncStorage.setItem(key, JSON.stringify(kept));
    rememberBones(uid, bonesFromMessages(kept));
    return kept;
  } catch {
    return [];
  }
}

export async function saveChat(msgs: ChatMessage[], uid: string | null): Promise<void> {
  try {
    const kept = prune(msgs).slice(-60);
    await AsyncStorage.setItem(keyFor(uid), JSON.stringify(kept));
    await persistBones(uid, bonesFromMessages(kept));
  } catch {
    // Storage full or unavailable: the chat just won't persist.
  }
}

export async function clearChat(uid: string | null): Promise<void> {
  rememberBones(uid, []);
  try {
    await AsyncStorage.removeItem(keyFor(uid));
    await AsyncStorage.removeItem(boneKeyFor(uid));
  } catch {
    // ignore
  }
}
