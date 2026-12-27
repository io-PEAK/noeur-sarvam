/**
 * Session-scoped bridge between Sarvam Voice Agent API tools and the mobile editor.
 * One Durable Object per editor session gives the tool call, the app poll and the result
 * a single consistent store; the model is untrusted and every check here is mechanical.
 */
import { validateEditorAction, editorActionAllowed, type EditorAction, type EditorMode } from "../../src/lib/editor-contract";

export const BRIDGE_SESSION_TTL_MS = 30 * 60_000;
export const BRIDGE_ACTION_TTL_MS = 120_000;
export const BRIDGE_RATE_PER_MINUTE = 30;
const SESSION_RATE_PER_HOUR = 10;
const MAX_KEPT_RESULTS = 100;

export interface BridgeResult {
  ok: boolean;
  message: string;
  needsConfirmation?: boolean;
  confirmationId?: string;
  preview?: string;
}

export interface PendingAction {
  actionId: string;
  dedupeKey: string;
  tool: string;
  args: EditorAction;
  createdAt: number;
}

interface SessionState {
  uid: string;
  mode: EditorMode;
  draftBinding: string;
  createdAt: number;
  expiresAt: number;
  pending: PendingAction[];
  results: Map<string, BridgeResult>;
  dedupe: Map<string, string>;
  waiters: Map<string, (r: BridgeResult) => void>;
  actionStamps: number[];
}

/** JSON-safe snapshot of one session; waiters are in-flight requests and never persisted. */
interface SerializedSession {
  uid: string;
  mode: EditorMode;
  draftBinding: string;
  createdAt: number;
  expiresAt: number;
  pending: PendingAction[];
  results: [string, BridgeResult][];
  dedupe: [string, string][];
  actionStamps: number[];
}

export interface SerializedBridgeState {
  sessions: [string, SerializedSession][];
  createsByUid: [string, number[]][];
}

const sha256 = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

/** Pure bridge logic shared by the Durable Object runtime and the node tests. */
export class EditorBridgeCore {
  private sessions = new Map<string, SessionState>();
  private createsByUid = new Map<string, number[]>();

  createSession(uid: string, mode: EditorMode, draftBinding: string, now: number, requestedId?: string): string | null {
    const window = (this.createsByUid.get(uid) ?? []).filter((t) => now - t < 3_600_000);
    if (window.length >= SESSION_RATE_PER_HOUR) return null;
    window.push(now);
    this.createsByUid.set(uid, window);
    const id = requestedId && !this.sessions.has(requestedId) ? requestedId : crypto.randomUUID();
    this.sessions.set(id, {
      uid,
      mode,
      draftBinding,
      createdAt: now,
      expiresAt: now + BRIDGE_SESSION_TTL_MS,
      pending: [],
      results: new Map(),
      dedupe: new Map(),
      waiters: new Map(),
      actionStamps: [],
    });
    return id;
  }

  private live(id: string, now: number): SessionState | null {
    const s = this.sessions.get(id);
    if (!s) return null;
    if (now > s.expiresAt) {
      this.sessions.delete(id);
      return null;
    }
    return s;
  }

  sessionInfo(id: string, now: number): { uid: string; mode: EditorMode; draftBinding: string } | null {
    const s = this.live(id, now);
    return s ? { uid: s.uid, mode: s.mode, draftBinding: s.draftBinding } : null;
  }

  endSession(id: string): void {
    const s = this.sessions.get(id);
    if (!s) return;
    for (const resolve of s.waiters.values()) resolve({ ok: false, message: "Editor session ended." });
    this.sessions.delete(id);
  }

  /** Enqueues one validated tool call; identical retries reuse the first action id. */
  async enqueue(id: string, tool: string, rawArgs: unknown, now: number): Promise<{ actionId: string } | { error: string; status: number }> {
    const s = this.live(id, now);
    if (!s) return { error: "unknown or expired editor session", status: 404 };
    if (!editorActionAllowed(s.mode, tool)) return { error: `${tool} is not allowed in ${s.mode} mode`, status: 403 };
    const action = validateEditorAction(rawArgs);
    if (!action || action.type !== tool) return { error: "invalid tool arguments", status: 400 };
    // Confirmation is application-controlled: a model-supplied confirm flag is never honoured.
    if (action.confirm === true) return { error: "confirmation must be given in the app", status: 403 };
    s.actionStamps = s.actionStamps.filter((t) => now - t < 60_000);
    if (s.actionStamps.length >= BRIDGE_RATE_PER_MINUTE) return { error: "editor action rate limit", status: 429 };
    const dedupeKey = await sha256(`${id}|${tool}|${JSON.stringify(action)}`);
    const existing = s.dedupe.get(dedupeKey);
    if (existing) return { actionId: existing };
    s.actionStamps.push(now);
    const actionId = crypto.randomUUID();
    s.pending.push({ actionId, dedupeKey, tool, args: action, createdAt: now });
    s.dedupe.set(dedupeKey, actionId);
    if (s.dedupe.size > MAX_KEPT_RESULTS) {
      const oldest = s.dedupe.keys().next().value;
      if (oldest !== undefined) s.dedupe.delete(oldest);
    }
    return { actionId };
  }

  /** The oldest pending action, if any; the app executes and posts the result back. */
  nextAction(id: string, now: number): PendingAction | null {
    const s = this.live(id, now);
    if (!s) return null;
    s.pending = s.pending.filter((p) => now - p.createdAt < BRIDGE_ACTION_TTL_MS);
    return s.pending[0] ?? null;
  }

  postResult(id: string, actionId: string, result: BridgeResult, now: number): boolean {
    const s = this.live(id, now);
    if (!s) return false;
    const pendingAt = s.pending.findIndex((p) => p.actionId === actionId);
    if (pendingAt < 0 && !s.results.has(actionId)) return false;
    if (pendingAt >= 0) s.pending.splice(pendingAt, 1);
    s.results.set(actionId, result);
    if (s.results.size > MAX_KEPT_RESULTS) {
      const oldest = s.results.keys().next().value;
      if (oldest !== undefined) s.results.delete(oldest);
    }
    s.waiters.get(actionId)?.(result);
    s.waiters.delete(actionId);
    return true;
  }

  /** Holds a tool call open until the app posts its result or the wait expires. */
  awaitResult(id: string, actionId: string, timeoutMs: number, now: number): Promise<BridgeResult> {
    const s = this.live(id, now);
    if (!s) return Promise.resolve({ ok: false, message: "unknown or expired editor session" });
    const done = s.results.get(actionId);
    if (done) return Promise.resolve(done);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        s.waiters.delete(actionId);
        resolve({ ok: false, message: "The editor did not respond in time. The change was not made." });
      }, timeoutMs);
      s.waiters.set(actionId, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
    });
  }

  /** Snapshot for Durable Object storage, so an eviction between tool calls loses no session. */
  serialize(): SerializedBridgeState {
    return {
      sessions: [...this.sessions.entries()].map(([id, s]) => [
        id,
        {
          uid: s.uid,
          mode: s.mode,
          draftBinding: s.draftBinding,
          createdAt: s.createdAt,
          expiresAt: s.expiresAt,
          pending: s.pending,
          results: [...s.results.entries()],
          dedupe: [...s.dedupe.entries()],
          actionStamps: s.actionStamps,
        },
      ]),
      createsByUid: [...this.createsByUid.entries()],
    };
  }

  restore(state: SerializedBridgeState): void {
    this.sessions = new Map(
      (state.sessions ?? []).map(([id, s]) => [
        id,
        {
          uid: s.uid,
          mode: s.mode,
          draftBinding: s.draftBinding,
          createdAt: s.createdAt,
          expiresAt: s.expiresAt,
          pending: Array.isArray(s.pending) ? s.pending : [],
          results: new Map(Array.isArray(s.results) ? s.results : []),
          dedupe: new Map(Array.isArray(s.dedupe) ? s.dedupe : []),
          waiters: new Map(),
          actionStamps: Array.isArray(s.actionStamps) ? s.actionStamps : [],
        },
      ]),
    );
    this.createsByUid = new Map(Array.isArray(state.createsByUid) ? state.createsByUid : []);
  }
}

/** Minimal Durable Object runtime shapes; the worker tsconfig carries no Cloudflare ambient types. */
export interface DurableObjectStorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}
export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
}
export interface DurableObjectStubLike {
  fetch(input: string, init?: RequestInit): Promise<Response>;
}
export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

interface BridgeEnvLike {
  EDITOR_BRIDGE?: DurableObjectNamespaceLike;
}

/** Routes one internal bridge request; shared by the DO class and the tests. */
export async function handleBridgeRequest(core: EditorBridgeCore, req: Request): Promise<Response> {
  const url = new URL(req.url);
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  const now = Date.now();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (url.pathname === "/init") {
    const uid = String(body.uid ?? "");
    const mode = body.mode as EditorMode;
    const binding = String(body.draftBinding ?? "");
    if (!uid || (mode !== "diet" && mode !== "workout") || !binding || binding.length > 200) {
      return json({ error: "bad session request" }, 400);
    }
    const id = core.createSession(uid, mode, binding, now, String(body.sessionId ?? "") || undefined);
    if (!id) return json({ error: "session rate limit" }, 429);
    return json({ sessionId: id });
  }
  const sessionId = String(body.sessionId ?? url.searchParams.get("sessionId") ?? "");
  if (!sessionId) return json({ error: "missing session" }, 400);

  if (url.pathname === "/check") {
    const info = core.sessionInfo(sessionId, now);
    return info ? json(info) : json({ error: "unknown or expired editor session" }, 404);
  }
  if (url.pathname === "/enqueue") {
    const out = await core.enqueue(sessionId, String(body.tool ?? ""), body.args, now);
    return "error" in out ? json({ error: out.error }, out.status) : json(out);
  }
  if (url.pathname === "/next") {
    const action = core.nextAction(sessionId, now);
    return json({ action });
  }
  if (url.pathname === "/result") {
    const result = body.result as BridgeResult | undefined;
    if (!result || typeof result.ok !== "boolean" || typeof result.message !== "string") {
      return json({ error: "bad result" }, 400);
    }
    const clean: BridgeResult = {
      ok: result.ok,
      message: result.message.slice(0, 1000),
      ...(result.needsConfirmation ? { needsConfirmation: true } : {}),
      ...(typeof result.confirmationId === "string" ? { confirmationId: result.confirmationId.slice(0, 80) } : {}),
      ...(typeof result.preview === "string" ? { preview: result.preview.slice(0, 400) } : {}),
    };
    return json({ posted: core.postResult(sessionId, String(body.actionId ?? ""), clean, now) });
  }
  if (url.pathname === "/wait") {
    const timeoutMs = Math.min(30_000, Math.max(1_000, Number(body.timeoutMs ?? 25_000) || 25_000));
    const result = await core.awaitResult(sessionId, String(body.actionId ?? ""), timeoutMs, now);
    return json({ result });
  }
  if (url.pathname === "/end") {
    core.endSession(sessionId);
    return json({ ended: true });
  }
  return json({ error: "not found" }, 404);
}

/** One Durable Object per editor session; state is mirrored to storage so eviction is harmless. */
export class EditorBridgeDO {
  private core = new EditorBridgeCore();
  private loaded: Promise<void> | null = null;

  constructor(private ctx?: DurableObjectStateLike) {}

  private async ensureLoaded(): Promise<void> {
    if (!this.ctx) return;
    this.loaded ??= (async () => {
      const saved = await this.ctx!.storage.get<SerializedBridgeState>("state");
      if (saved) this.core.restore(saved);
    })();
    await this.loaded;
  }

  async fetch(req: Request): Promise<Response> {
    await this.ensureLoaded();
    const res = await handleBridgeRequest(this.core, req);
    if (this.ctx) await this.ctx.storage.put("state", this.core.serialize());
    return res;
  }
}

export async function bridgeCall(
  env: BridgeEnvLike,
  sessionId: string,
  path: string,
  body: Record<string, unknown>,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const ns = env.EDITOR_BRIDGE;
  if (!ns) return { status: 503, data: { error: "editor bridge unavailable" } };
  const stub = ns.get(ns.idFromName(sessionId));
  const res = await stub.fetch(`https://bridge${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId, ...body }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}
