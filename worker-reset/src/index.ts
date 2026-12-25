/**
 * Signed-out password reset on Cloudflare's free plan. Four routes replace Firebase's paid-plan
 * Cloud Functions: email a six-digit code, check it into a single-use token, set the password via
 * the Auth Admin REST API, and mail a confirmation link for signed-in email changes.
 *
 * D1 stores only hashes — no address, code or token; the change-email link carries its claim.
 * Secrets:
 *   npx wrangler secret put BREVO_API_KEY
 *   npx wrangler secret put OTP_PEPPER
 *   npx wrangler secret put EMAIL_LINK_SECRET
 *   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT   (whole JSON, one line)
 */
export interface Env {
  DB: D1;
  BREVO_API_KEY?: string;
  OTP_PEPPER?: string;
  /** Signs the links in email-change messages; separate from the OTP pepper. */
  EMAIL_LINK_SECRET?: string;
  FIREBASE_SERVICE_ACCOUNT?: string;
  FIREBASE_PROJECT_ID?: string;
  /** The Brevo-verified sender. A domain isn't needed; a single address is enough. */
  MAIL_FROM_EMAIL?: string;
  MAIL_FROM_NAME?: string;
  MAIL_REPLY_TO?: string;
  PUBLIC_BASE_URL?: string;
  /** Comma-separated usernames or full emails that may read the FAQ vote report. */
  ADMIN_EMAILS?: string;
  /** Comma-separated domains appended to allowlist usernames written without an @. */
  ADMIN_EMAIL_DOMAINS?: string;
}

/** The slice of D1 this worker uses. Structural so typechecking needs no extra package. */
interface D1 {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<D1Run[]>;
}
interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<D1Run>;
}
interface D1Run {
  success: boolean;
  meta?: { changes?: number };
}

type Body = Record<string, unknown>;

function isRecord(value: unknown): value is Body {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const CODE_TTL_MS = 10 * 60 * 1000;
const TOKEN_TTL_MS = 10 * 60 * 1000;
const SEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_PER_HOUR = 5;
/** How long an email-change link stays valid. */
const LINK_TTL_MS = 60 * 60 * 1000;
/** A signup mail only goes to an account born this recently. Older accounts stay quiet. */
const SIGNUP_WINDOW_MS = 15 * 60 * 1000;
/** A signed-in account may ask for at most this many change links an hour. */
const MAX_CHANGES_PER_HOUR = 5;
/** A change needs a sign-in fresher than this, so a stolen session can't silently move the email. */
const REAUTH_WINDOW_S = 15 * 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, authorization",
};

const INVALID_CODE = {
  error: "invalid-code",
  message: "That code didn't match or has expired. Try again.",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS },
  });
}

const normalize = (email: string) => email.trim().toLowerCase();

function hex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return hex(new Uint8Array(digest));
}

/** The pepper keeps a stolen D1 dump from yielding six-digit guesses. */
async function hmacHex(pepper: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return hex(new Uint8Array(sig));
}

/** Compares two hex digests without an early exit. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Rejection sampling keeps the six digits uniform; the modulo is not. */
function randomCode(): string {
  const buf = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / 1_000_000) * 1_000_000;
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return String(buf[0] % 1_000_000).padStart(6, "0");
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return hex(bytes);
}

function b64url(value: string | Uint8Array): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const base64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function fromB64url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

let cachedJwks: { keys: JsonWebKey[]; at: number } | null = null;
async function firebaseKeys(): Promise<JsonWebKey[]> {
  if (cachedJwks && Date.now() - cachedJwks.at < 3_600_000) return cachedJwks.keys;
  const res = await fetch(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  );
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  if (!Array.isArray(data.keys)) throw new Error("jwks empty");
  cachedJwks = { keys: data.keys, at: Date.now() };
  return data.keys;
}

/**
 * Verifies a Firebase ID token from the app. `authTime` is the last sign-in, which the change-email
 * route checks against the reauthentication the app just asked for.
 */
async function verifyIdToken(
  env: Env,
  token: string,
): Promise<{ uid: string; authTime: number; email: string }> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("bad token");
  const header = JSON.parse(new TextDecoder().decode(fromB64url(parts[0]))) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(new TextDecoder().decode(fromB64url(parts[1]))) as {
    aud?: string;
    iss?: string;
    exp?: number;
    sub?: string;
    auth_time?: number;
    email?: string;
  };
  if (header.alg !== "RS256") throw new Error("bad alg");
  const keys = await firebaseKeys();
  const jwk = keys.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) throw new Error("unknown key");
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    fromB64url(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) throw new Error("bad signature");

  const project = env.FIREBASE_PROJECT_ID || "noeur-55363";
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== project) throw new Error("bad aud");
  if (payload.iss !== `https://securetoken.google.com/${project}`) throw new Error("bad iss");
  if (typeof payload.exp !== "number" || payload.exp < now) throw new Error("expired");
  if (typeof payload.sub !== "string" || !payload.sub) throw new Error("no sub");
  if (typeof payload.auth_time !== "number") throw new Error("no auth time");
  return {
    uid: payload.sub,
    authTime: payload.auth_time,
    email: typeof payload.email === "string" ? payload.email : "",
  };
}

type ServiceAccount = { client_email?: string; private_key?: string };

let cachedToken: { value: string; expiresAt: number } | null = null;

/**
 * Mints a Google access token from the service-account key using WebCrypto, avoiding
 * `firebase-admin`/`jose`: Workers cannot run admin's gRPC stack.
 */
async function googleAccessToken(env: Env): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt - 60 > now) return cachedToken.value;
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error("FIREBASE_SERVICE_ACCOUNT missing");

  let sa: ServiceAccount;
  try {
    sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as ServiceAccount;
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT is not JSON");
  }
  if (!sa.client_email || !sa.private_key) throw new Error("service account incomplete");

  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  )}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );
  const jwt = `${unsigned}.${b64url(new Uint8Array(signature))}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }).toString(),
  });
  const data = (await res.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  } | null;
  if (!res.ok || !data?.access_token) {
    throw new Error(`google token ${res.status}: ${data?.error_description ?? "no token"}`);
  }
  cachedToken = {
    value: data.access_token,
    expiresAt: now + (typeof data.expires_in === "number" ? data.expires_in : 3600),
  };
  return cachedToken.value;
}

function identityBase(env: Env): string {
  return `https://identitytoolkit.googleapis.com/v1/projects/${
    env.FIREBASE_PROJECT_ID || "noeur-55363"
  }`;
}

type Account = { localId: string; email?: string; createdAt?: string };

/** Admin lookup by address or uid. Returns null only when no account matches. */
async function findAccount(
  env: Env,
  query: { email: string } | { localId: string },
): Promise<Account | null> {
  const token = await googleAccessToken(env);
  const res = await fetch(`${identityBase(env)}/accounts:lookup`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify("email" in query ? { email: [query.email] } : { localId: [query.localId] }),
  });
  const data = (await res.json().catch(() => null)) as {
    users?: { localId?: string; email?: string; createdAt?: string }[];
    error?: { message?: string };
  } | null;
  if (!res.ok) {
    const message = data?.error?.message ?? "";
    if (res.status === 404 || message.includes("EMAIL_NOT_FOUND")) return null;
    throw new Error(`lookup ${res.status}: ${message}`);
  }
  const user = data?.users?.[0];
  return user?.localId
    ? { localId: user.localId, email: user.email, createdAt: user.createdAt }
    : null;
}

async function uidByEmail(env: Env, email: string): Promise<string | null> {
  return (await findAccount(env, { email }))?.localId ?? null;
}

/**
 * Sets the password on the same uid and marks the address verified. A Google-only account gains
 * the password provider here; its uid, diary and every document underneath stay untouched.
 */
async function setFirebasePassword(env: Env, uid: string, password: string): Promise<void> {
  const token = await googleAccessToken(env);
  const res = await fetch(`${identityBase(env)}/accounts:update`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ localId: uid, password, emailVerified: true }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message || `update ${res.status}`);
  }
}

/** Moves the account to a new address, already proven by opening the emailed link. */
async function setFirebaseEmail(env: Env, uid: string, email: string): Promise<void> {
  const token = await googleAccessToken(env);
  const res = await fetch(`${identityBase(env)}/accounts:update`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ localId: uid, email, emailVerified: true }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message || `update ${res.status}`);
  }
}

/** Marks the address already on the account as verified; the address itself stays put. */
async function setEmailVerified(env: Env, uid: string): Promise<void> {
  const token = await googleAccessToken(env);
  const res = await fetch(`${identityBase(env)}/accounts:update`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ localId: uid, emailVerified: true }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message || `update ${res.status}`);
  }
}

/** `v` means this link verifies the current address instead of moving to a new one. */
type ChangeClaim = { u: string; e: string; x: number; v?: boolean };

/** Signs a change claim. The link carries the address, so D1 needs no second copy. */
async function signChangeToken(env: Env, claim: ChangeClaim): Promise<string> {
  if (!env.EMAIL_LINK_SECRET) throw new Error("EMAIL_LINK_SECRET missing");
  const body = b64url(JSON.stringify(claim));
  const sig = await hmacHex(env.EMAIL_LINK_SECRET, `email-change:${body}`);
  return `${body}.${sig}`;
}

async function verifyChangeToken(env: Env, token: string): Promise<ChangeClaim> {
  if (!env.EMAIL_LINK_SECRET) throw new Error("EMAIL_LINK_SECRET missing");
  const [body, sig, ...rest] = token.split(".");
  if (!body || !sig || rest.length) throw new Error("bad token");
  const expected = await hmacHex(env.EMAIL_LINK_SECRET, `email-change:${body}`);
  if (!sameHex(expected, sig)) throw new Error("bad signature");
  const claim = JSON.parse(new TextDecoder().decode(fromB64url(body))) as Partial<ChangeClaim>;
  if (typeof claim.u !== "string" || typeof claim.e !== "string" || typeof claim.x !== "number") {
    throw new Error("bad claim");
  }
  if (claim.v !== undefined && typeof claim.v !== "boolean") throw new Error("bad claim");
  if (claim.x < Date.now()) throw new Error("expired");
  return { u: claim.u, e: claim.e, x: claim.x, ...(claim.v ? { v: true } : {}) };
}

function publicBase(env: Env): string {
  return (env.PUBLIC_BASE_URL || "https://noeur-reset.noeur.workers.dev").replace(/\/$/, "");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function htmlPage(title: string, body: string, tone: "warm" | "calm" = "calm"): Response {
  const wash =
    tone === "warm"
      ? "linear-gradient(160deg,#EBD3A0 0%,#F7EBD2 55%,#F7F8F5 100%)"
      : "linear-gradient(160deg,#CFC4E4 0%,#E6DFF0 55%,#F7F7F6 100%)";
  const page =
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>${escapeHtml(title)} — Noeur</title></head>` +
    `<body style="margin:0;min-height:100vh;background:${wash};font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#17191D;display:flex;align-items:center;justify-content:center;padding:24px">` +
    '<main style="width:100%;max-width:420px;background:rgba(255,255,255,.82);border:1px solid rgba(23,25,29,.12);border-radius:22px;padding:30px 26px;box-sizing:border-box">' +
    '<p style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#69727D;margin:0 0 20px">Noeur</p>' +
    `<h1 style="font-family:Georgia,serif;font-weight:400;font-size:27px;line-height:1.2;margin:0 0 12px">${escapeHtml(title)}</h1>` +
    body +
    "</main></body></html>";
  return new Response(page, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * Mail-client version of the landing page, matching noeur.pages.dev's paper, card, icon, wordmark
 * and serif. Fonts are served from this Worker; others fall back to Georgia/Helvetica, which still
 * read as the site rather than the system face.
 */
type Hero = { src: string; width: number; height: number; alt: string };

function emailShell(env: Env, title: string, body: string, hero?: Hero): string {
  const base = publicBase(env);
  const brandRow =
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 18px auto;">' +
    "<tr>" +
    `<td style="padding-right:10px;"><img src="${base}/email/icon.png" width="34" height="34" alt="Noeur" style="display:block;width:34px;height:34px;border-radius:9px;border:0;outline:none;text-decoration:none;"></td>` +
    "<td style=\"font-family:'Instrument Serif','Iowan Old Style',Georgia,serif;font-style:italic;font-size:21px;line-height:1;color:#12151B;\">noeur</td>" +
    "</tr></table>";
  const heroRow = hero
    ? '<tr><td align="center" style="background-color:#E1F5E2;padding:26px 0 20px 0;border-radius:24px 24px 0 0;">' +
      `<img src="${hero.src}" width="${hero.width}" height="${hero.height}" alt="${escapeHtml(
        hero.alt,
      )}" style="display:block;width:${hero.width}px;height:${hero.height}px;border:0;outline:none;text-decoration:none;">` +
      "</td></tr>"
    : "";
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="format-detection" content="telephone=no,address=no,email=no,date=no">' +
    '<meta name="color-scheme" content="light">' +
    '<meta name="supported-color-schemes" content="light">' +
    `<title>${escapeHtml(title)}</title>` +
    "<style>" +
    `@font-face{font-family:'Instrument Serif';font-style:normal;font-weight:400;src:url('${base}/email/instrument-serif.woff2') format('woff2')}` +
    `@font-face{font-family:'Instrument Serif';font-style:italic;font-weight:400;src:url('${base}/email/instrument-serif-italic.woff2') format('woff2')}` +
    `@font-face{font-family:'Outfit';font-style:normal;font-weight:100 900;src:url('${base}/email/outfit.woff2') format('woff2')}` +
    "</style></head>" +
    '<body style="margin:0;padding:0;background-color:#DCE8FB;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#DCE8FB;">' +
    '<tr><td align="center" style="padding:32px 16px;">' +
    brandRow +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" ' +
    "style=\"max-width:520px;background-color:#FFFFFF;border-radius:24px;font-family:Outfit,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;\">" +
    heroRow +
    body +
    '<tr><td style="padding:28px 32px 0 32px;"><div style="height:1px;background-color:#E6ECF5;line-height:1px;font-size:0;">&nbsp;</div></td></tr>' +
    '<tr><td align="center" style="padding:18px 32px 32px 32px;">' +
    '<p style="margin:0;font-size:13px;line-height:20px;color:#556070;">Need help? ' +
    '<a href="mailto:noeur.help@outlook.com" style="color:#12151B;font-weight:600;text-decoration:underline;">noeur.help@outlook.com</a></p>' +
    "</td></tr>" +
    "</table></td></tr></table></body></html>"
  );
}

function emailHeading(text: string): string {
  return (
    '<tr><td align="center" style="padding:26px 32px 0 32px;">' +
    `<h1 style="margin:0;font-family:'Instrument Serif','Iowan Old Style',Georgia,serif;font-weight:400;font-size:29px;line-height:34px;color:#12151B;">${escapeHtml(
      text,
    )}</h1></td></tr>`
  );
}

function emailPara(html: string): string {
  return (
    '<tr><td align="center" style="padding:12px 32px 0 32px;">' +
    `<p style="margin:0;font-size:15px;line-height:23px;color:#556070;">${html}</p></td></tr>`
  );
}

function emailNote(html: string): string {
  return (
    '<tr><td align="center" style="padding:24px 32px 0 32px;">' +
    `<p style="margin:0;font-size:13px;line-height:20px;color:#8A93A3;">${html}</p></td></tr>`
  );
}

type Mail = { to: string; subject: string; text: string; html: string; replyTo?: string };

/**
 * Sends one message through Brevo, which verifies senders individually so a normal inbox works
 * without owning a domain — the reason it replaced Resend here.
 */
async function sendMail(env: Env, mail: Mail): Promise<boolean> {
  if (!env.BREVO_API_KEY || !env.MAIL_FROM_EMAIL) return false;
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": env.BREVO_API_KEY,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: env.MAIL_FROM_NAME || "Noeur", email: env.MAIL_FROM_EMAIL },
      to: [{ email: mail.to }],
      ...(mail.replyTo || env.MAIL_REPLY_TO
        ? { replyTo: { email: mail.replyTo || env.MAIL_REPLY_TO } }
        : {}),
      subject: mail.subject,
      textContent: mail.text,
      htmlContent: mail.html,
    }),
  });
  if (!response.ok) {
    console.error("brevo rejected the email", {
      status: response.status,
      body: await response.text().catch(() => ""),
    });
    return false;
  }
  return true;
}

async function sendVerifyEmail(
  env: Env,
  email: string,
  link: string,
  first: boolean,
): Promise<boolean> {
  const href = escapeHtml(link);
  const intro = first
    ? `Confirm <strong style="color:#12151B">${escapeHtml(
        email,
      )}</strong> to finish setting up your Noeur account.`
    : `Tap the button below to make <strong style="color:#12151B">${escapeHtml(
        email,
      )}</strong> your Noeur sign-in email.`;
  const note = first
    ? "The link lasts an hour. If you didn't create a Noeur account, ignore this email."
    : "The link lasts an hour. If you didn't request this, ignore this email; nothing changes.";
  return sendMail(env, {
    to: email,
    subject: first ? "Verify your Noeur email" : "Verify your new Noeur email",
    text: first
      ? `Confirm ${email} for your Noeur account:\n\n${link}\n\n${note}`
      : `Open this link to make ${email} your Noeur sign-in email:\n\n${link}\n\n${note}`,
    html: emailShell(
      env,
      "Verify your email",
      emailHeading("Verify your email") +
        emailPara(intro) +
        '<tr><td align="center" style="padding:26px 32px 0 32px;">' +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' +
        '<td align="center" style="background-color:#60BB68;border-radius:999px;">' +
        `<a href="${href}" target="_blank" style="display:inline-block;padding:15px 34px;font-family:Outfit,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:20px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:999px;">Confirm your email</a>` +
        "</td></tr></table></td></tr>" +
        '<tr><td align="center" style="padding:18px 32px 0 32px;">' +
        '<p style="margin:0;font-size:12px;line-height:18px;color:#8A93A3;">Button not working? Paste this link into your browser:</p>' +
        `<p style="margin:4px 0 0;font-size:12px;line-height:18px;color:#3B7BEB;word-break:break-all;"><a href="${href}" target="_blank" style="color:#3B7BEB;text-decoration:underline;">${href}</a></p>` +
        "</td></tr>" +
        emailNote(note),
      {
        src: `${publicBase(env)}/email/verify.png`,
        width: 200,
        height: 168,
        alt: "An envelope carrying a document, with a shield and a check mark.",
      },
    ),
  });
}

async function sendCodeEmail(env: Env, email: string, code: string): Promise<boolean> {
  return sendMail(env, {
    to: email,
    subject: "Your Noeur password code",
    text:
      `Your Noeur code is ${code}. It expires in 10 minutes.\n\n` +
      "Enter it in the app to choose a new password. If you didn't ask for this, ignore this email.",
    html: emailShell(
      env,
      "Forgot password?",
      emailHeading("Forgot password?") +
        emailPara("Enter this 6-digit code in Noeur to choose a new password.") +
        '<tr><td align="center" style="padding:24px 32px 0 32px;">' +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFFFF;border:1px solid #12151B;border-radius:6px;"><tr>' +
        `<td align="center" style="padding:16px 32px 16px 38px;font-family:Outfit,Helvetica,Arial,sans-serif;font-size:34px;line-height:38px;font-weight:600;letter-spacing:.2em;color:#12151B;-webkit-user-select:text;user-select:text;-webkit-touch-callout:default;cursor:text;">${code}</td>` +
        "</tr></table></td></tr>" +
        emailNote(
          "The code expires in 10 minutes for security. If you didn't ask for this, ignore this email. Your password stays the same.",
        ),
      {
        src: `${publicBase(env)}/email/forgot.png`,
        width: 190,
        height: 347,
        alt: "A person checking their phone beside a lock and a six-digit code.",
      },
    ),
  });
}

/**
 * Sends a code only to registered addresses. Registered and unregistered both get `ok`, as does a
 * too-soon resend, so the route can't be used to discover accounts.
 */
async function requestOtp(env: Env, body: Body): Promise<Response> {
  const email = normalize(typeof body.email === "string" ? body.email : "");
  if (!EMAIL_RE.test(email)) {
    return json({ error: "invalid-email", message: "Enter a valid email address." }, 400);
  }
  const pepper = env.OTP_PEPPER;
  if (!pepper) return json({ error: "internal", message: "Couldn't send the code. Try again." }, 500);

  try {
    const uid = await uidByEmail(env, email);
    if (!uid) return json({ ok: true });

    const emailHash = await sha256Hex(email);
    const now = Date.now();
    const prev = await env.DB.prepare(
      "SELECT sent_at, hour_start, hour_count FROM resets WHERE email_hash = ?",
    )
      .bind(emailHash)
      .first<{ sent_at: number; hour_start: number; hour_count: number }>();

    if (prev) {
      if (now - prev.sent_at < SEND_COOLDOWN_MS) return json({ ok: true });
      const inWindow = now - prev.hour_start < 3_600_000;
      if (inWindow && prev.hour_count >= MAX_PER_HOUR) return json({ ok: true });
    }

    const inWindow = !!prev && now - prev.hour_start < 3_600_000;
    const code = randomCode();
    const codeHash = await hmacHex(pepper, `${email}:${code}`);
    await env.DB.prepare(
      `INSERT INTO resets
        (email_hash, uid, code_hash, expires_at, sent_at, attempts, hour_start, hour_count)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(email_hash) DO UPDATE SET
         uid = excluded.uid,
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         sent_at = excluded.sent_at,
         attempts = 0,
         hour_start = excluded.hour_start,
         hour_count = excluded.hour_count`,
    )
      .bind(
        emailHash,
        uid,
        codeHash,
        now + CODE_TTL_MS,
        now,
        inWindow && prev ? prev.hour_start : now,
        inWindow && prev ? prev.hour_count + 1 : 1,
      )
      .run();

    if (!(await sendCodeEmail(env, email, code))) {
      await env.DB.prepare("DELETE FROM resets WHERE email_hash = ?").bind(emailHash)
        .run()
        .catch(() => undefined);
      return json({ error: "email-failed", message: "Couldn't send the code. Try again." }, 502);
    }
    return json({ ok: true });
  } catch (e) {
    console.error("requestPasswordResetOtp failed", e);
    return json({ error: "internal", message: "Couldn't send the code. Try again." }, 500);
  }
}

/**
 * Checks the code and mints a single-use token for the password step.
 *
 * Every failure gets the same answer: a distinct "expired" reply would tell an
 * attacker whether a reset request exists for that address.
 */
async function verifyOtp(env: Env, body: Body): Promise<Response> {
  const email = normalize(typeof body.email === "string" ? body.email : "");
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) return json(INVALID_CODE, 400);
  const pepper = env.OTP_PEPPER;
  if (!pepper) return json(INVALID_CODE, 400);

  const emailHash = await sha256Hex(email);
  try {
    const row = await env.DB.prepare(
      "SELECT uid, code_hash, expires_at, attempts FROM resets WHERE email_hash = ?",
    )
      .bind(emailHash)
      .first<{ uid: string; code_hash: string | null; expires_at: number; attempts: number }>();

    const active =
      !!row &&
      typeof row.code_hash === "string" &&
      row.expires_at > Date.now() &&
      row.attempts < MAX_ATTEMPTS;
    if (!active || !row) {
      // A request that exists but is locked still counts the attempt, so a leaked
      // row can't be brute-forced past the cap.
      if (row && row.attempts < MAX_ATTEMPTS) {
        await env.DB.prepare("UPDATE resets SET attempts = attempts + 1 WHERE email_hash = ?")
          .bind(emailHash)
          .run();
      }
      return json(INVALID_CODE, 400);
    }

    const actual = await hmacHex(pepper, `${email}:${code}`);
    if (!sameHex(row.code_hash as string, actual)) {
      await env.DB.prepare("UPDATE resets SET attempts = attempts + 1 WHERE email_hash = ?")
        .bind(emailHash)
        .run();
      return json(INVALID_CODE, 400);
    }

    const token = randomToken();
    // The conditional update is the lock: the first verifier clears the code; a parallel one
    // matches nothing and is refused.
    const burned = await env.DB.prepare(
      "UPDATE resets SET code_hash = NULL, attempts = 0 WHERE email_hash = ? AND code_hash = ?",
    )
      .bind(emailHash, row.code_hash)
      .run();
    if (!burned.meta?.changes) return json(INVALID_CODE, 400);

    const tokenHash = await sha256Hex(token);
    await env.DB.prepare(
      "INSERT INTO tokens (token_hash, uid, email_hash, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)",
    )
      .bind(tokenHash, row.uid, emailHash, Date.now() + TOKEN_TTL_MS)
      .run();
    return json({ resetToken: token });
  } catch (e) {
    console.error("verifyPasswordResetOtp failed", e);
    return json(INVALID_CODE, 400);
  }
}

/** Consumes the token once and sets the password on the same account. */
async function setPassword(env: Env, body: Body): Promise<Response> {
  const token = typeof body.resetToken === "string" ? body.resetToken.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return json({ error: "expired", message: "That reset expired. Start again." }, 400);
  }
  if (password.length < 6) {
    return json(
      { error: "weak-password", message: "Use at least 6 characters for your password." },
      400,
    );
  }

  const tokenHash = await sha256Hex(token);
  try {
    const row = await env.DB.prepare(
      "SELECT uid, email_hash FROM tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
    )
      .bind(tokenHash, Date.now())
      .first<{ uid: string; email_hash: string }>();
    if (!row) {
      return json({ error: "expired", message: "That reset expired. Start again." }, 400);
    }

    const burned = await env.DB.prepare(
      "UPDATE tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL",
    )
      .bind(Date.now(), tokenHash)
      .run();
    if (!burned.meta?.changes) {
      return json({ error: "expired", message: "That reset expired. Start again." }, 400);
    }

    try {
      await setFirebasePassword(env, row.uid, password);
    } catch (e) {
      // The attempt burned the token; release it so a rejected password can be
      // corrected without asking for a new code.
      await env.DB.prepare("UPDATE tokens SET used_at = NULL WHERE token_hash = ?")
        .bind(tokenHash)
        .run()
        .catch(() => undefined);
      console.error("accounts:update failed", e);
      const message = e instanceof Error ? e.message : "";
      const weak = /weak|password/i.test(message);
      return json(
        {
          error: weak ? "weak-password" : "failed",
          message: weak
            ? "That password doesn't meet the requirements. Try a longer one."
            : "Couldn't update your password. Try again.",
        },
        400,
      );
    }

    await env.DB.batch([
      env.DB.prepare("DELETE FROM tokens WHERE token_hash = ?").bind(tokenHash),
      env.DB.prepare("DELETE FROM resets WHERE email_hash = ?").bind(row.email_hash),
    ]);
    return json({ ok: true });
  } catch (e) {
    console.error("setPasswordWithResetToken failed", e);
    return json(
      { error: "internal", message: "Couldn't update your password. Try again." },
      500,
    );
  }
}

/**
 * Sends the confirmation link for a new address; called only by a signed-in app just after
 * reauthentication. The link carries a signed claim, so no second copy of the address is stored.
 */
async function requestEmailChange(env: Env, req: Request, body: Body): Promise<Response> {
  const auth = req.headers.get("authorization") ?? "";
  const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!idToken) {
    return json({ error: "unauthorized", message: "Sign in again to change your email." }, 401);
  }

  let uid: string;
  let authTime: number;
  try {
    ({ uid, authTime } = await verifyIdToken(env, idToken));
  } catch {
    return json({ error: "unauthorized", message: "Sign in again to change your email." }, 401);
  }
  if (Math.floor(Date.now() / 1000) - authTime > REAUTH_WINDOW_S) {
    return json({ error: "reauth-required", message: "Confirm your password again." }, 401);
  }

  const email = normalize(typeof body.email === "string" ? body.email : "");
  if (!EMAIL_RE.test(email)) {
    return json({ error: "invalid-email", message: "That email address doesn't look right." }, 400);
  }

  try {
    const account = await findAccount(env, { localId: uid });
    if (!account) {
      return json({ error: "unauthorized", message: "Sign in again to change your email." }, 401);
    }
    if (account.email && account.email.toLowerCase() === email) {
      return json({ error: "same-email", message: "That's already your email address." }, 400);
    }
    const taken = await findAccount(env, { email });
    if (taken && taken.localId !== uid) {
      return json(
        {
          error: "email-in-use",
          message:
            "An account with this email already exists. Sign in with it instead, or use a different email.",
        },
        409,
      );
    }

    const now = Date.now();
    const prev = await env.DB.prepare(
      "SELECT hour_start, hour_count FROM email_changes WHERE uid = ?",
    )
      .bind(uid)
      .first<{ hour_start: number; hour_count: number }>();
    const inWindow = !!prev && now - prev.hour_start < 3_600_000;
    if (inWindow && prev!.hour_count >= MAX_CHANGES_PER_HOUR) {
      return json(
        { error: "rate-limit", message: "Too many attempts. Try again in a while." },
        429,
      );
    }
    await env.DB.prepare(
      `INSERT INTO email_changes (uid, hour_start, hour_count) VALUES (?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         hour_start = excluded.hour_start,
         hour_count = excluded.hour_count`,
    )
      .bind(uid, inWindow && prev ? prev.hour_start : now, inWindow && prev ? prev.hour_count + 1 : 1)
      .run();

    const token = await signChangeToken(env, { u: uid, e: email, x: now + LINK_TTL_MS });
    const link = `${publicBase(env)}/confirmEmailChange?token=${encodeURIComponent(token)}`;
    if (!(await sendVerifyEmail(env, email, link, false))) {
      return json({ error: "email-failed", message: "Couldn't send the email. Try again." }, 502);
    }
    return json({ ok: true });
  } catch (e) {
    console.error("requestEmailChange failed", e);
    return json({ error: "internal", message: "Couldn't send the email. Try again." }, 500);
  }
}

/**
 * First-time verification mail for a brand-new account (Google or email/password). Two gates keep
 * it first-time only: a minutes-old Firebase account and a once-only D1 row, so repeats return ok
 * without a second email.
 */
async function requestSignupVerification(env: Env, req: Request): Promise<Response> {
  const auth = req.headers.get("authorization") ?? "";
  const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!idToken) return json({ error: "unauthorized", message: "Sign in again." }, 401);
  let uid: string;
  try {
    ({ uid } = await verifyIdToken(env, idToken));
  } catch {
    return json({ error: "unauthorized", message: "Sign in again." }, 401);
  }

  try {
    const account = await findAccount(env, { localId: uid });
    const email = normalize(account?.email ?? "");
    if (!EMAIL_RE.test(email)) return json({ ok: true });
    const born = Number(account?.createdAt ?? 0);
    if (!born || Date.now() - born > SIGNUP_WINDOW_MS) return json({ ok: true });

    const reserved = await env.DB.prepare(
      "INSERT INTO signup_verifications (uid, sent_at) VALUES (?, ?) ON CONFLICT(uid) DO NOTHING",
    )
      .bind(uid, Date.now())
      .run();
    if (!reserved.meta?.changes) return json({ ok: true });

    const token = await signChangeToken(env, {
      u: uid,
      e: email,
      x: Date.now() + LINK_TTL_MS,
      v: true,
    });
    const link = `${publicBase(env)}/confirmEmailChange?token=${encodeURIComponent(token)}`;
    if (!(await sendVerifyEmail(env, email, link, true))) {
      await env.DB.prepare("DELETE FROM signup_verifications WHERE uid = ?")
        .bind(uid)
        .run()
        .catch(() => undefined);
      return json({ error: "email-failed", message: "Couldn't send the email. Try again." }, 502);
    }
    return json({ ok: true });
  } catch (e) {
    await env.DB.prepare("DELETE FROM signup_verifications WHERE uid = ?")
      .bind(uid)
      .run()
      .catch(() => undefined);
    console.error("requestSignupVerification failed", e);
    return json({ error: "internal", message: "Couldn't send the email. Try again." }, 500);
  }
}

/** The link opens a page with a button first, so a mail scanner can't confirm it. */
async function confirmPage(env: Env, token: string): Promise<Response> {
  let claim: ChangeClaim;
  try {
    claim = await verifyChangeToken(env, token);
  } catch {
    return htmlPage(
      "Link expired",
      '<p style="font-size:15px;line-height:1.6;color:#57606B;margin:0 0 10px">Open Noeur and ask for a new link.</p>' +
        '<p style="font-size:13px;line-height:1.6;color:#69727D;margin:0">Your current address is unchanged.</p>',
      "warm",
    );
  }

  const verifying = claim.v === true;
  return htmlPage(
    verifying ? "Confirm your email" : "Confirm your new email",
    `<p style="font-size:15px;line-height:1.6;color:#57606B;margin:0 0 24px">${
      verifying ? "Confirm" : "Make"
    } <strong style="color:#17191D">${escapeHtml(
      claim.e,
    )}</strong> ${verifying ? "for your Noeur account?" : "your Noeur sign-in email?"}</p>` +
      '<form method="POST" action="/confirmEmailChange" style="margin:0 0 22px">' +
      `<input type="hidden" name="token" value="${escapeHtml(token)}">` +
      '<button type="submit" style="width:100%;height:52px;border:0;border-radius:999px;background:#17191D;color:#FFFFFF;font-size:15px;font-weight:600;cursor:pointer">Confirm email</button>' +
      "</form>" +
      `<p style="font-size:13px;line-height:1.6;color:#69727D;margin:0">${
        verifying
          ? "The link lasts an hour. If you didn't create a Noeur account, ignore this email."
          : "The link lasts an hour. Your current address keeps working until you confirm."
      }</p>`,
    "warm",
  );
}

async function confirmSubmit(env: Env, req: Request): Promise<Response> {
  const form = await req.text().catch(() => "");
  const token = new URLSearchParams(form).get("token") ?? "";

  let claim: ChangeClaim;
  try {
    claim = await verifyChangeToken(env, token);
  } catch {
    return htmlPage(
      "Link expired",
      '<p style="font-size:15px;line-height:1.6;color:#57606B;margin:0">Open Noeur and ask for a new link. Your current address is unchanged.</p>',
      "warm",
    );
  }

  try {
    if (claim.v) await setEmailVerified(env, claim.u);
    else await setFirebaseEmail(env, claim.u, claim.e);
  } catch (e) {
    console.error("confirmEmailChange failed", e);
    if (claim.v) {
      return htmlPage(
        "Couldn't verify your email",
        '<p style="font-size:15px;line-height:1.6;color:#57606B;margin:0">Open Noeur and ask for a new link.</p>',
        "warm",
      );
    }
    const message = e instanceof Error ? e.message : "";
    const taken = /EMAIL_EXISTS|already.*exist/i.test(message);
    return htmlPage(
      taken ? "That email is taken" : "Couldn't update your email",
      `<p style="font-size:15px;line-height:1.6;color:#57606B;margin:0">${
        taken
          ? "Another account already uses that address. Open Noeur and try a different one."
          : "Open Noeur and ask for a new link. Your current address is unchanged."
      }</p>`,
      "warm",
    );
  }

  if (claim.v) {
    return htmlPage(
      "Email verified",
      `<p style="font-size:15px;line-height:1.6;color:#57606B;margin:0 0 24px"><strong style="color:#17191D">${escapeHtml(
        claim.e,
      )}</strong> is verified. You're all set.</p>` +
        '<a href="noeur://" style="display:inline-block;background:#17191D;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:600;padding:14px 22px;border-radius:999px">Open Noeur</a>' +
        '<p style="font-size:13px;line-height:1.6;color:#69727D;margin:22px 0 0">You can close this tab.</p>',
      "warm",
    );
  }

  return htmlPage(
    "Email updated",
    `<p style="font-size:15px;line-height:1.6;color:#57606B;margin:0 0 24px"><strong style="color:#17191D">${escapeHtml(
      claim.e,
    )}</strong> is now your Noeur sign-in email.</p>` +
      '<a href="noeur://" style="display:inline-block;background:#17191D;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:600;padding:14px 22px;border-radius:999px">Open Noeur</a>' +
      '<p style="font-size:13px;line-height:1.6;color:#69727D;margin:22px 0 0">You can close this tab.</p>',
    "warm",
  );
}

const FEEDBACK_TO = "noeur.help@outlook.com";
/** Keep in step with FEEDBACK_TOPICS in src/lib/feedback.ts. */
const FEEDBACK_CHIPS = new Set(["Logging", "AI", "Photos", "Plans", "Portions", "Design"]);
const FEEDBACK_WINDOW_MS = 60 * 60 * 1000;
const MAX_SUBMISSION_BODY_BYTES = 8_192;
const feedbackHits = new Map<string, number[]>();

type SubmissionBodyResult = { body: Body } | { response: Response };

async function readSubmissionBody(req: Request): Promise<SubmissionBodyResult> {
  const contentLength = req.headers.get("content-length");
  if (
    contentLength &&
    /^\d+$/.test(contentLength) &&
    Number(contentLength) > MAX_SUBMISSION_BODY_BYTES
  ) {
    return {
      response: json({ error: "too-large", message: "That message is too large to send." }, 413),
    };
  }
  if (!req.body) {
    return { response: json({ error: "bad-body", message: "Send a valid request." }, 400) };
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_SUBMISSION_BODY_BYTES) {
        return {
          response: json({ error: "too-large", message: "That message is too large to send." }, 413),
        };
      }
      chunks.push(value);
    }
  } catch {
    return { response: json({ error: "bad-body", message: "Send a valid request." }, 400) };
  }

  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { response: json({ error: "bad-json", message: "Send a valid request." }, 400) };
  }
  if (!isRecord(parsed)) {
    return { response: json({ error: "bad-body", message: "Send a valid request." }, 400) };
  }
  return { body: parsed };
}

/** True when this address still has room in the hourly cap, counting in-flight sends. */
function feedbackTake(ip: string): boolean {
  const now = Date.now();
  const hits = (feedbackHits.get(ip) ?? []).filter((t) => now - t < FEEDBACK_WINDOW_MS);
  if (hits.length >= 5) {
    feedbackHits.set(ip, hits);
    return false;
  }
  hits.push(now);
  feedbackHits.set(ip, hits);
  if (feedbackHits.size > 400) {
    const oldest = feedbackHits.keys().next().value;
    if (oldest && oldest !== ip) feedbackHits.delete(oldest);
  }
  return true;
}

type InboxField = { label: string; value: string };

function inboxEmail(
  title: string,
  fields: InboxField[],
  message: string,
  diagnostics?: InboxField[],
): { text: string; html: string } {
  const renderRows = (items: InboxField[]) =>
    items
      .map(
        ({ label, value }) =>
          `<tr><th align="left" valign="top" style="padding:6px 16px 6px 0;color:#69727D;font-size:13px;font-weight:600;white-space:nowrap;">${escapeHtml(label)}</th>` +
          `<td style="padding:6px 0;color:#17191D;font-size:14px;overflow-wrap:anywhere;">${escapeHtml(value).replace(/\n/g, "<br>")}</td></tr>`,
      )
      .join("");
  const diagnosticsHtml =
    diagnostics === undefined
      ? ""
      : `<section style="margin-top:24px;"><h2 style="margin:0 0 8px;font-size:15px;">Diagnostics</h2>` +
        (diagnostics.length
          ? `<table role="presentation" cellpadding="0" cellspacing="0">${renderRows(diagnostics)}</table>`
          : '<p style="margin:0;color:#69727D;font-size:14px;">Not shared</p>') +
        "</section>";
  const diagnosticsText =
    diagnostics === undefined
      ? []
      : [
          "",
          "Diagnostics:",
          ...(diagnostics.length
            ? diagnostics.map(({ label, value }) => `${label}: ${value}`)
            : ["Not shared"]),
        ];
  const text = [
    title,
    ...fields.map(({ label, value }) => `${label}: ${value}`),
    "",
    "Message:",
    message || "No comment provided.",
    ...diagnosticsText,
  ].join("\n");
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:24px;background:#FFFFFF;color:#17191D;font-family:Arial,Helvetica,sans-serif;">' +
    '<main style="max-width:640px;margin:0 auto;">' +
    `<h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;">${escapeHtml(title)}</h1>` +
    `<table role="presentation" cellpadding="0" cellspacing="0">${renderRows(fields)}</table>` +
    '<section style="margin-top:24px;"><h2 style="margin:0 0 8px;font-size:15px;">Message</h2>' +
    `<div style="padding:14px;background:#F5F5F3;border-radius:8px;font-size:14px;line-height:1.6;overflow-wrap:anywhere;">${escapeHtml(message || "No comment provided.").replace(/\n/g, "<br>")}</div></section>` +
    diagnosticsHtml +
    "</main></body></html>";
  return { text, html };
}

function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanSingleLine(value: unknown, max: number): string {
  return cleanText(value).replace(/\n/g, " ").slice(0, max);
}

function optionalEmail(value: unknown): string | null {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return null;
  const email = value.trim();
  if (!email) return "";
  return email.length <= 254 && EMAIL_RE.test(email) ? normalize(email) : null;
}

async function submitFeedback(env: Env, req: Request, body: Body): Promise<Response> {
  const stars = body.stars;
  if (typeof stars !== "number" || !Number.isInteger(stars) || stars < 1 || stars > 5) {
    return json({ error: "bad-rating", message: "Pick a rating from 1 to 5." }, 400);
  }
  if (!Array.isArray(body.chips) || body.chips.length > FEEDBACK_CHIPS.size) {
    return json({ error: "bad-topics", message: "Choose valid feedback topics." }, 400);
  }
  const chips = body.chips.filter(
    (chip: unknown): chip is string => typeof chip === "string" && FEEDBACK_CHIPS.has(chip),
  );
  if (chips.length !== body.chips.length || new Set(chips).size !== chips.length) {
    return json({ error: "bad-topics", message: "Choose valid feedback topics." }, 400);
  }
  if (body.note !== undefined && typeof body.note !== "string") {
    return json({ error: "bad-note", message: "Write a valid comment." }, 400);
  }
  const note = cleanText(body.note);
  if (note.length > 800) {
    return json({ error: "long-note", message: "Keep the comment under 800 characters." }, 400);
  }
  const from = optionalEmail(body.from);
  if (from === null) {
    return json({ error: "bad-email", message: "Enter a valid email address." }, 400);
  }
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
  if (!feedbackTake(ip)) {
    return json(
      { error: "slow-down", message: "Too many notes from this phone. Try again in a while." },
      429,
    );
  }
  const topics = chips.join(", ") || "None selected";
  const { text, html } = inboxEmail(
    "New feedback",
    [
      { label: "Rating", value: `${stars}/5` },
      { label: "Topics", value: topics },
      { label: "From", value: from || "Not provided" },
    ],
    note,
  );
  const sent = await sendMail(env, {
    to: FEEDBACK_TO,
    subject: `Noeur feedback · ${stars}/5`,
    text,
    html,
    replyTo: from || undefined,
  });
  if (!sent) return json({ error: "mail", message: "Couldn't send that. Try again." }, 503);
  return json({ ok: true });
}

const SUPPORT_TOPICS = new Set(["Bug", "Missing food", "Account", "Billing"]);

/** Mails one support note to the public inbox, on the same hourly cap as feedback. */
async function submitSupport(env: Env, req: Request, body: Body): Promise<Response> {
  const topic = typeof body.topic === "string" && SUPPORT_TOPICS.has(body.topic) ? body.topic : "";
  if (!topic) return json({ error: "bad-topic", message: "Pick what this is about." }, 400);
  if (typeof body.note !== "string") {
    return json({ error: "bad-note", message: "Write a valid note." }, 400);
  }
  const note = cleanText(body.note);
  if (!note) return json({ error: "empty", message: "Write a short note." }, 400);
  if (note.length > 1600) {
    return json({ error: "long-note", message: "Keep the note under 1,600 characters." }, 400);
  }
  const from = optionalEmail(body.from);
  if (from === null) {
    return json({ error: "bad-email", message: "Enter a valid email address." }, 400);
  }
  if (
    body.diagnostics !== undefined &&
    body.diagnostics !== null &&
    !isRecord(body.diagnostics)
  ) {
    return json({ error: "bad-diagnostics", message: "Send valid diagnostics." }, 400);
  }
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
  if (!feedbackTake(ip)) {
    return json(
      { error: "slow-down", message: "Too many notes from this phone. Try again in a while." },
      429,
    );
  }
  const diagnostics = isRecord(body.diagnostics)
    ? [
        { label: "App version", value: cleanSingleLine(body.diagnostics.version, 32) },
        { label: "Operating system", value: cleanSingleLine(body.diagnostics.os, 48) },
        { label: "Device", value: cleanSingleLine(body.diagnostics.model, 64) },
      ].filter(({ value }) => value)
    : [];
  const { text, html } = inboxEmail(
    "New support request",
    [
      { label: "Topic", value: topic },
      { label: "From", value: from || "Not provided" },
    ],
    note,
    diagnostics,
  );
  const sent = await sendMail(env, {
    to: FEEDBACK_TO,
    subject: `Noeur support · ${topic}`,
    text,
    html,
    replyTo: from || undefined,
  });
  if (!sent) return json({ error: "mail", message: "Couldn't send that. Try again." }, 503);
  return json({ ok: true });
}

/** Help article ids that accept votes; matches HELP_ARTICLES in src/data/help-articles.ts. */
const FAQ_ARTICLE_IDS = new Set([
  "portions",
  "staples",
  "missing",
  "search",
  "limits",
  "counts",
  "reached",
  "email",
  "signin",
  "delete",
  "pro",
  "paying",
]);

/** Records one signed-in vote per article; a later tap replaces the earlier choice. */
async function submitHelpful(env: Env, req: Request, body: Body): Promise<Response> {
  const auth = req.headers.get("authorization") ?? "";
  const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!idToken) return json({ error: "unauthorized", message: "Sign in again." }, 401);
  let uid: string;
  let email: string;
  try {
    ({ uid, email } = await verifyIdToken(env, idToken));
  } catch {
    return json({ error: "unauthorized", message: "Sign in again." }, 401);
  }

  const articleId = typeof body.articleId === "string" ? body.articleId.trim() : "";
  if (!FAQ_ARTICLE_IDS.has(articleId)) {
    return json({ error: "bad-article", message: "Unknown article." }, 400);
  }
  if (body.vote !== "up" && body.vote !== "down") {
    return json({ error: "bad-vote", message: "Vote up or down." }, 400);
  }

  try {
    await env.DB.prepare(
      `INSERT INTO faq_votes (article_id, uid, email, vote, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(article_id, uid) DO UPDATE SET
         email = excluded.email,
         vote = excluded.vote,
         updated_at = excluded.updated_at`,
    )
      .bind(articleId, uid, email, body.vote, Date.now())
      .run();
    return json({ ok: true });
  } catch (e) {
    console.error("submitHelpful failed", e);
    return json({ error: "internal", message: "Couldn't save that vote." }, 500);
  }
}

/** Returns vote counts to an allowlisted email; the bearer token is the only credential. */
async function helpfulReport(env: Env, req: Request): Promise<Response> {
  const auth = req.headers.get("authorization") ?? "";
  const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!idToken) return json({ error: "unauthorized", message: "Sign in again." }, 401);

  let email: string;
  try {
    ({ email } = await verifyIdToken(env, idToken));
  } catch {
    return json({ error: "unauthorized", message: "Sign in again." }, 401);
  }

  const domains = (env.ADMIN_EMAIL_DOMAINS ?? "gmail.com")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const allowed = (env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
    .flatMap((value) => (value.includes("@") ? [value] : domains.map((domain) => `${value}@${domain}`)));
  if (!email || !allowed.includes(email.toLowerCase())) {
    return json(
      { error: "forbidden", message: "This report isn't available for this account." },
      403,
    );
  }

  try {
    const [counts, totals, raw] = await Promise.all([
      env.DB.prepare(
        `SELECT article_id,
                SUM(CASE WHEN vote = 'up' THEN 1 ELSE 0 END) AS up,
                SUM(CASE WHEN vote = 'down' THEN 1 ELSE 0 END) AS down
         FROM faq_votes
         GROUP BY article_id
         ORDER BY up - down DESC, up + down DESC, article_id`,
      ).all<{ article_id: string; up: number; down: number }>(),
      env.DB.prepare(
        "SELECT COUNT(*) AS votes, COUNT(DISTINCT uid) AS people FROM faq_votes",
      ).first<{ votes: number; people: number }>(),
      env.DB.prepare(
        "SELECT article_id, uid, email, vote FROM faq_votes ORDER BY updated_at DESC",
      ).all<{ article_id: string; uid: string; email: string; vote: "up" | "down" }>(),
    ]);

    const voters = new Map<
      string,
      { uid: string; email: string; votes: { articleId: string; vote: "up" | "down" }[] }
    >();
    for (const row of raw.results) {
      const voter = voters.get(row.uid) ?? { uid: row.uid, email: "", votes: [] };
      if (row.email) voter.email = row.email;
      voter.votes.push({ articleId: row.article_id, vote: row.vote });
      voters.set(row.uid, voter);
    }

    return json({
      votes: counts.results.map((row) => ({
        articleId: row.article_id,
        up: Number(row.up),
        down: Number(row.down),
      })),
      people: Number(totals?.people ?? 0),
      total: Number(totals?.votes ?? 0),
      voters: Array.from(voters.values()),
    });
  } catch (e) {
    console.error("helpfulReport failed", e);
    return json({ error: "internal", message: "Couldn't load the votes. Try again." }, 500);
  }
}

export async function handleRequest(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);

  // A clicked link is a GET with no side effect; the button posts the token.
  if (url.pathname === "/confirmEmailChange") {
    if (req.method === "GET") {
      return confirmPage(env, url.searchParams.get("token") ?? "");
    }
    if (req.method === "POST") return confirmSubmit(env, req);
    return json({ error: "method", message: "Method not allowed." }, 405);
  }

  // The vote report is a GET too; the bearer token is the only credential.
  if (url.pathname === "/admin/helpful") {
    if (req.method === "GET") return helpfulReport(env, req);
    return json({ error: "method", message: "Method not allowed." }, 405);
  }

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") {
    return json({ error: "method", message: "Method not allowed." }, 405);
  }
  let body: Body = {};
  if (url.pathname === "/feedback" || url.pathname === "/support") {
    const parsed = await readSubmissionBody(req);
    if ("response" in parsed) return parsed.response;
    body = parsed.body;
  } else {
    try {
      const parsed = (await req.json()) as unknown;
      if (isRecord(parsed)) body = parsed;
    } catch {
      /* an empty body reaches the validators and fails there */
    }
  }

  switch (url.pathname) {
    case "/requestPasswordResetOtp":
      return requestOtp(env, body);
    case "/verifyPasswordResetOtp":
      return verifyOtp(env, body);
    case "/setPasswordWithResetToken":
      return setPassword(env, body);
    case "/requestEmailChange":
      return requestEmailChange(env, req, body);
    case "/requestSignupVerification":
      return requestSignupVerification(env, req);
    case "/feedback":
      return submitFeedback(env, req, body);
    case "/support":
      return submitSupport(env, req, body);
    case "/helpful":
      return submitHelpful(env, req, body);
    default:
      return json({ error: "not-found", message: "Not found." }, 404);
  }
}

export default { fetch: handleRequest };
