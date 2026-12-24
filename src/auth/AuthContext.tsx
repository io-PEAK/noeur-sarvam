import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  getAuth,
  linkWithCredential,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  updatePassword,
  updateProfile,
} from "@react-native-firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  serverTimestamp,
  setDoc,
} from "@react-native-firebase/firestore";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import { getFirebaseApp, isFirebaseConfigured } from "@/lib/firebase";
import { friendlyErrorMessage } from "@/lib/errors";
import { clearLocalUserData } from "@/data/local-data";
import { cancelReminders } from "@/lib/reminders";
import { accountHasPassword, readSignInMethods, type SignInMethod } from "@/lib/sign-in-methods";
import { readEmailChange } from "@/lib/email-change";
import { requestEmailChange } from "@/auth/email-change-api";
import { requestSignupVerification } from "@/auth/signup-verification-api";

export interface AppUser {
  uid: string;
  email: string | null;
  /** True once Firebase has confirmed the current address. Changing email sets it again. */
  emailVerified: boolean;
  displayName: string | null;
  photoURL: string | null;
  /** Firebase provider ids, e.g. "google.com", "password". */
  providers: string[];
  /** The methods Settings lists, each with the address it actually signs in with. */
  signInMethods: SignInMethod[];
}

interface AuthValue {
  user: AppUser | null;
  /** True while the session is resolving — keep the splash up. */
  loading: boolean;
  /** True when no backend is configured (web / Expo Go / pre-console-setup).
   *  The app runs on local data; the login screen is skipped. */
  demoMode: boolean;
  signInWithGoogle: () => Promise<void>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  /** Adds email/password to a Google account, so it can sign in without Google. */
  linkPassword: (password: string) => Promise<void>;
  /** Adds Google to a password account. The password proves it is really them first. */
  linkGoogle: (password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  /**
   * Re-confirm identity (Google prompt, or `password` for email accounts), erase all cloud data,
   * then delete the account. The order leaves no half-wiped account if confirmation fails.
   */
  deleteAccount: (password?: string) => Promise<void>;
  /** Fresh Firebase ID token for the AI proxy, or null in demo mode / signed out. */
  getIdToken: () => Promise<string | null>;
  /** Renames the signed-in user (auth profile + profile doc). Throws a readable error on failure. */
  updateDisplayName: (name: string) => Promise<void>;
  /** Sends a confirmation link to the new address; the email changes once it is clicked.
   *  Only accounts with a password can do this — Google's address belongs to Google. */
  changeEmail: (newEmail: string, password?: string) => Promise<void>;
  /** The address waiting on Firebase's confirmation link, if any. Persists across launches. */
  pendingEmail: string | null;
  /** When that link was asked for, so the card can say how long it has been out. */
  pendingEmailRequestedAt: number | null;
  /** Why the welcome screen is explaining a sign-out, and the address it can name. */
  signedOutNotice: SignedOutNotice | null;
  /** Set when a reload proves a new address became the account email. */
  justVerifiedEmail: string | null;
  /**
   * Re-read the Firebase user, which is how a browser-side change shows up here. `verified` means
   * the address changed, `pending` the link is still waiting, `unreachable` the check failed.
   */
  refreshUser: () => Promise<EmailRefreshOutcome>;
  /** Gives up on the pending address locally. The link Firebase already sent still expires on its own. */
  clearPendingEmail: () => Promise<void>;
  /** Clears the one-shot "this address was just verified" flag after Settings shows it. */
  dismissVerifiedEmail: () => void;
  /** Reauthenticates with the current password, then sets a new one. Password accounts only. */
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

/** What the welcome screen says after Firebase ends a session the app didn't end. */
export type SignedOutNotice = {
  /** The pending address the change was waiting on, when the device still had it. */
  email: string | null;
};

/** What a reload of the auth user found. */
export type EmailRefreshOutcome = "verified" | "pending" | "unchanged" | "unreachable";

const AuthContext = createContext<AuthValue | null>(null);

const USER_COLLECTIONS = ["mealLogs", "water", "weights", "plans", "sleep"] as const;

/**
 * Erase every Firestore trace of a user: all docs in their subtree, then their user doc. Runs
 * on-device (rules let owners delete their own paths) and is idempotent. Photos live in
 * Cloudinary, so nothing else is removed.
 */
async function wipeUserData(uid: string): Promise<void> {
  const db = getFirestore();
  const deletions: Promise<unknown>[] = [];
  for (const name of USER_COLLECTIONS) {
    const snap = await getDocs(collection(db, "users", uid, name));
    snap.forEach((d) => {
      deletions.push(deleteDoc(d.ref));
    });
  }
  await Promise.all(deletions);
  await deleteDoc(doc(db, "users", uid));
}

const DEFAULT_TARGETS = { calories: 2850, protein: 140, carbs: 320, fat: 70 };

class CancelledError extends Error {
  code = "ERR_CANCELED";
  constructor() {
    super("Cancelled.");
  }
}

/** Firebase speaks in codes — users deserve sentences. */
function friendlyAuthError(e: unknown, fallback: string): Error {
  const code = String((e as { code?: unknown } | null)?.code ?? "");
  if (code.includes("ERR_CANCELED")) return new Error("Cancelled, nothing was changed.");
  if (code.includes("provider-already-linked")) {
    return new Error("That sign-in method is already connected.");
  }
  if (code.includes("credential-already-in-use")) {
    return new Error("That Google account is already connected to another Noeur account.");
  }
  if (code.includes("user-mismatch")) {
    return new Error("Use the Google account you signed in with.");
  }
  if (code.includes("requires-recent-login")) {
    return new Error("For your security, sign in again and retry.");
  }
  if (code.includes("email-already-in-use")) {
    return new Error("An account with this email already exists, try signing in instead.");
  }
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) {
    return new Error("Wrong email or password. Try again.");
  }
  if (code.includes("invalid-email")) return new Error("That email address doesn’t look right.");
  if (code.includes("weak-password")) return new Error("Use at least 6 characters for your password.");
  if (code.includes("too-many-requests")) return new Error("Too many attempts, wait a bit and try again.");
  if (code.includes("network-request-failed")) return new Error("No connection. Check your internet and retry.");
  if (code.includes("requires-recent-login")) {
    return new Error("For safety, please sign out, sign in again, then retry.");
  }
  // Firestore speaks its own codes (the data wipe before account delete), and some SDK
  // layers leak bare shouty tokens ("NETWORK_ERROR") as the message — those read as
  // system noise, so anything all-caps becomes a sentence the person can act on.
  if (
    code.includes("unavailable") ||
    code.includes("deadline-exceeded") ||
    code.includes("resource-exhausted") ||
    code.includes("aborted")
  ) {
    return new Error("Can’t reach the cloud right now. Check your connection and retry.");
  }
  if (code.includes("permission-denied")) {
    return new Error("The server refused this. Sign out, sign in again, then retry.");
  }
  return new Error(friendlyErrorMessage(e, fallback));
}

/**
 * Create the profile doc if missing, otherwise stamp activity. Safe on every sign-in. Returns
 * true only when this call created the profile, which marks a brand-new account.
 */
async function ensureProfileDoc(
  uid: string,
  fallbackName: string | null,
  email: string | null,
): Promise<boolean> {
  const ref = doc(getFirestore(), "users", uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      displayName: fallbackName,
      email,
      diet: "veg",
      cuisine: "indian",
      goal: "muscle",
      targets: DEFAULT_TARGETS,
      units: "metric",
      createdAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    });
    return true;
  }
  // The auth account is the source of truth for the address; a change confirmed
  // somewhere else heals here on the next sign-in.
  await setDoc(
    ref,
    { lastActiveAt: serverTimestamp(), ...(email ? { email } : {}) },
    { merge: true },
  );
  return false;
}

const GOOGLE_WEB_CLIENT_ID =
  (Constants.expoConfig?.extra as { googleWebClientId?: string } | undefined)?.googleWebClientId ?? "";

/** Points the native Google client at our web client ID. Safe to call repeatedly. */
function configureGoogleSignin(): boolean {
  if (!GOOGLE_WEB_CLIENT_ID) return false;
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
  return true;
}

/**
 * Forget the Google account this device used last, so the next "Continue with Google" opens the
 * account picker. `signOut()` only clears the local copy, so revoke the grant first. Both steps
 * are best effort and must never block sign-out or deletion.
 */
async function forgetGoogleAccount(): Promise<void> {
  if (!configureGoogleSignin()) return;
  try {
    await GoogleSignin.revokeAccess();
  } catch {
    // No Google session or no connection — signOut below still clears what's local.
  }
  try {
    await GoogleSignin.signOut();
  } catch {
    // Best effort — the user may never have used Google on this device.
  }
}

/** Runs the native Google flow and returns an ID token. Throws CancelledError if the user backs out. */
async function googleIdToken(): Promise<string> {
  if (!configureGoogleSignin()) {
    throw new Error("Google sign-in couldn’t start. Try again.");
  }
  if (Platform.OS === "android") {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  }
  const resp = await GoogleSignin.signIn();
  if ((resp as { type?: string }).type === "cancelled") throw new CancelledError();
  const idToken =
    (resp as { data?: { idToken?: string | null } }).data?.idToken ??
    (resp as unknown as { idToken?: string | null }).idToken;
  if (!idToken) throw new Error("Google sign-in didn’t finish. Try again.");
  return idToken;
}

/** The bits of Firebase's User this app actually reads. Keeps the mapper testable by shape. */
type FirebaseUserLike = {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  photoURL: string | null;
  providerData: readonly { providerId: string; email: string | null }[];
};

function toAppUser(u: FirebaseUserLike): AppUser {
  return {
    uid: u.uid,
    email: u.email,
    emailVerified: u.emailVerified,
    displayName: u.displayName,
    photoURL: u.photoURL,
    providers: [...new Set(u.providerData.map((p) => p.providerId))],
    signInMethods: readSignInMethods(u.providerData, u.email),
  };
}

/** Every poll reloads the user; only publish a new object when something actually moved. */
function sameAppUser(a: AppUser, b: AppUser): boolean {
  return (
    a.uid === b.uid &&
    a.email === b.email &&
    a.emailVerified === b.emailVerified &&
    a.displayName === b.displayName &&
    a.photoURL === b.photoURL &&
    a.providers.length === b.providers.length &&
    a.providers.every((id, i) => id === b.providers[i]) &&
    a.signInMethods.length === b.signInMethods.length &&
    a.signInMethods.every(
      (m, i) => m.id === b.signInMethods[i]?.id && m.email === b.signInMethods[i]?.email,
    )
  );
}

/** One request per device is enough: an account can only have one address change in flight. */
const PENDING_EMAIL_KEY = "noeur:pending-email";

type PendingEmailRecord = {
  uid: string;
  email: string;
  requestedAt: number;
};

async function readPendingEmailRecord(): Promise<PendingEmailRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_EMAIL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingEmailRecord> | null;
    if (!parsed?.uid || !parsed.email) return null;
    return {
      uid: parsed.uid,
      email: parsed.email,
      requestedAt: Number(parsed.requestedAt) || 0,
    };
  } catch {
    return null;
  }
}

function writePendingEmailRecord(record: PendingEmailRecord | null): void {
  const write = record
    ? AsyncStorage.setItem(PENDING_EMAIL_KEY, JSON.stringify(record))
    : AsyncStorage.removeItem(PENDING_EMAIL_KEY);
  write.catch(() => {
    // Private mode or a broken store: the in-memory state still carries this session.
  });
}

/**
 * The last address this device saw on the account. A change can complete with no pending card
 * on screen (dismissed, link opened elsewhere, older message reused), so comparing against this
 * baseline still lets the app report it.
 */
const KNOWN_EMAIL_KEY = "noeur:known-email";

type KnownEmailRecord = {
  uid: string;
  email: string;
};

async function readKnownEmailRecord(): Promise<KnownEmailRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(KNOWN_EMAIL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<KnownEmailRecord> | null;
    if (!parsed?.uid || !parsed.email) return null;
    return { uid: parsed.uid, email: parsed.email };
  } catch {
    return null;
  }
}

function writeKnownEmailRecord(record: KnownEmailRecord | null): void {
  const write = record
    ? AsyncStorage.setItem(KNOWN_EMAIL_KEY, JSON.stringify(record))
    : AsyncStorage.removeItem(KNOWN_EMAIL_KEY);
  write.catch(() => {
    // Same as above: never let storage trouble break a refresh.
  });
}

/**
 * The welcome-screen explanation outlives the process, since verification while the app was
 * closed is exactly when it is needed. Dropped on the next sign-in and ignored after a week.
 */
const SIGNED_OUT_NOTICE_KEY = "noeur:signed-out-notice";
const SIGNED_OUT_NOTICE_TTL = 7 * 24 * 60 * 60 * 1000;

type SignedOutNoticeRecord = SignedOutNotice & { at: number };

async function readSignedOutNoticeRecord(): Promise<SignedOutNoticeRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(SIGNED_OUT_NOTICE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SignedOutNoticeRecord> | null;
    if (!parsed || !Number(parsed.at)) return null;
    return {
      email: typeof parsed.email === "string" && parsed.email ? parsed.email : null,
      at: Number(parsed.at),
    };
  } catch {
    return null;
  }
}

function writeSignedOutNoticeRecord(record: SignedOutNoticeRecord | null): void {
  const write = record
    ? AsyncStorage.setItem(SIGNED_OUT_NOTICE_KEY, JSON.stringify(record))
    : AsyncStorage.removeItem(SIGNED_OUT_NOTICE_KEY);
  write.catch(() => {
    // Same as the other records: storage trouble must not break sign-in or sign-out.
  });
}

/**
 * The account this device last held a session for. On a cold start it distinguishes a vanished
 * session (address change completed, access revoked) from an app opened signed out. Cleared by
 * any sign-out the person asked for.
 */
const LAST_SESSION_UID_KEY = "noeur:last-session-uid";

async function readLastSessionUid(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(LAST_SESSION_UID_KEY);
  } catch {
    return null;
  }
}

function writeLastSessionUid(uid: string | null): void {
  const write = uid
    ? AsyncStorage.setItem(LAST_SESSION_UID_KEY, uid)
    : AsyncStorage.removeItem(LAST_SESSION_UID_KEY);
  write.catch(() => {
    // Best effort, like the rest: a lost marker only costs the explanation after a restart.
  });
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  // Resolved once, during render: without a backend there is no session
  // to wait for, so demo mode starts unloaded and skips the login screen.
  const demoMode = useMemo(() => !isFirebaseConfigured(), []);
  const [loading, setLoading] = useState(() => !demoMode);
  const [pendingEmail, setPendingEmailState] = useState<string | null>(null);
  const [pendingEmailRequestedAt, setPendingRequestedAt] = useState<number | null>(null);
  const [justVerifiedEmail, setJustVerifiedEmail] = useState<string | null>(null);
  // Firebase ends a session when its address changes. This notice carries what the
  // welcome screen can say about it, and lives only until the next sign-in.
  const [signedOutNotice, setSignedOutNotice] = useState<SignedOutNotice | null>(null);
  /** A sign-out someone asked for; its null auth event must not be read as an email change. */
  const explicitSignOut = useRef(false);
  // Mirrors the pending request for callbacks that must not be rebuilt when it changes.
  const pendingEmailRef = useRef<string | null>(null);
  /** The uid whose startup reload already ran, so a token refresh can't re-trigger it. */
  const bootstrappedUid = useRef<string | null>(null);
  /** The uid whose saved request has already been read back from storage. */
  const restoredUid = useRef<string | null>(null);
  /** A reload already in flight: the foreground listener and a focused screen share it. */
  const refreshInFlight = useRef<Promise<EmailRefreshOutcome> | null>(null);

  const applyPendingEmail = useCallback((email: string | null, requestedAt: number | null = null) => {
    pendingEmailRef.current = email;
    setPendingEmailState(email);
    setPendingRequestedAt(email ? requestedAt : null);
  }, []);

  const refreshUser = useCallback((): Promise<EmailRefreshOutcome> => {
    if (demoMode || !getFirebaseApp()) return Promise.resolve("unchanged");
    const current = getAuth().currentUser;
    if (!current) return Promise.resolve("unchanged");
    if (refreshInFlight.current) return refreshInFlight.current;

    const run = (async (): Promise<EmailRefreshOutcome> => {
      try {
        // reload() is the only way the client learns about a verification that happened
        // in the browser: the link updates the account server-side, not this JS object.
        await current.reload();
        const fresh = getAuth().currentUser;
        if (!fresh || fresh.uid !== current.uid) return "unchanged";
        const mapped = toAppUser(fresh);
        setUser((prev) => (prev && sameAppUser(prev, mapped) ? prev : mapped));

        // A cold start has not read the saved request back yet, so storage is consulted
        // here too. This is the path that catches a link opened while the app was closed.
        const saved = await readPendingEmailRecord();
        const savedRequest = saved && saved.uid === mapped.uid ? saved : null;
        const pending = pendingEmailRef.current ?? savedRequest?.email ?? null;

        const known = await readKnownEmailRecord();
        const knownEmail = known && known.uid === mapped.uid ? known.email : null;

        const state = readEmailChange({
          knownEmail,
          pendingEmail: pending,
          email: mapped.email,
          emailVerified: mapped.emailVerified,
        });

        if (state === "verified") {
          applyPendingEmail(null);
          writePendingEmailRecord(null);
          if (mapped.email) {
            setJustVerifiedEmail(mapped.email);
            // The profile doc is the account record a future export would read, so keep
            // its copy of the address in step with the auth account.
            void setDoc(
              doc(getFirestore(), "users", fresh.uid),
              { email: mapped.email },
              { merge: true },
            ).catch(() => {});
          }
        } else if (state === "pending" && savedRequest && !pendingEmailRef.current) {
          // The request is on disk but this session has not shown it yet.
          applyPendingEmail(savedRequest.email, savedRequest.requestedAt || null);
        }

        if (mapped.email && mapped.email.toLowerCase() !== (knownEmail ?? "").toLowerCase()) {
          writeKnownEmailRecord({ uid: mapped.uid, email: mapped.email });
        }

        return state;
      } catch {
        // Offline or a failed token refresh: keep the cached user rather than blanking it.
        return "unreachable";
      } finally {
        refreshInFlight.current = null;
      }
    })();

    refreshInFlight.current = run;
    return run;
  }, [demoMode, applyPendingEmail]);

  // A link opened on another device leaves this app in the background. Every return
  // to the foreground is a chance to pick up the change without a manual refresh.
  useEffect(() => {
    if (demoMode) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshUser();
    });
    return () => sub.remove();
  }, [demoMode, refreshUser]);

  // Put a saved request back on screen when an account signs in. Whether it was already
  // confirmed is decided by the reload, which is the only thing that can know.
  useEffect(() => {
    if (!user) {
      restoredUid.current = null;
      return;
    }
    if (restoredUid.current === user.uid) return;
    restoredUid.current = user.uid;
    const uid = user.uid;
    void readPendingEmailRecord().then((record) => {
      if (!record || record.uid !== uid) return;
      if (pendingEmailRef.current) return;
      applyPendingEmail(record.email, record.requestedAt || null);
    });
  }, [user, applyPendingEmail]);

  // Prepare the native client at startup: signOut()/revokeAccess() don't wait for configure(),
  // so a session left over from a previous launch would otherwise never get cleaned up.
  useEffect(() => {
    configureGoogleSignin();
  }, []);

  // Bring back the explanation after a restart: verifying in a browser can end the
  // session while the app is closed, and the welcome screen should still know why.
  useEffect(() => {
    let cancelled = false;
    void readSignedOutNoticeRecord().then((record) => {
      if (cancelled || !record) return;
      if (Date.now() - record.at > SIGNED_OUT_NOTICE_TTL) {
        writeSignedOutNoticeRecord(null);
        return;
      }
      setSignedOutNotice((prev) => prev ?? { email: record.email });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (demoMode || !getFirebaseApp()) return;
    return getAuth().onAuthStateChanged((u) => {
      setUser(u ? toAppUser(u) : null);
      setLoading(false);
      if (u) {
        // A session is back, so any welcome-screen explanation has done its job.
        explicitSignOut.current = false;
        setSignedOutNotice(null);
        writeSignedOutNoticeRecord(null);
        writeLastSessionUid(u.uid);
        // The Firebase user starts from the last launch's cache. Ask the server once per account
        // so a verification completed while the app was closed shows up immediately, not the next
        // time Settings is opened.
        if (bootstrappedUid.current !== u.uid) {
          bootstrappedUid.current = u.uid;
          void refreshUser();
        }
        return;
      }
      // Covers deletion/revocation from another device too: once Firebase reports no
      // user, nothing on this phone should keep reminding them to log a meal.
      const hadSession = !!bootstrappedUid.current || !!restoredUid.current;
      // Capture the card that was on screen; it names the new address without a read.
      const shownPending = pendingEmailRef.current;
      bootstrappedUid.current = null;
      restoredUid.current = null;
      applyPendingEmail(null);
      setJustVerifiedEmail(null);
      if (explicitSignOut.current) {
        // This app ended the session itself; there is nothing to explain.
        explicitSignOut.current = false;
        setSignedOutNotice(null);
        writeSignedOutNoticeRecord(null);
        writeLastSessionUid(null);
      } else if (shownPending) {
        setSignedOutNotice({ email: shownPending });
        writeSignedOutNoticeRecord({ email: shownPending, at: Date.now() });
        // The welcome screen is now the only place this change needs to live.
        writePendingEmailRecord(null);
        writeKnownEmailRecord(null);
        writeLastSessionUid(null);
      } else {
        // No card was open: a link opened elsewhere or the request dismissed. A saved
        // request still names the address; without one, a session that vanished since
        // the last launch is worth a word rather than a bare welcome screen.
        void Promise.all([readPendingEmailRecord(), readLastSessionUid()]).then(
          ([record, lastUid]) => {
            if (!record && !hadSession && !lastUid) return;
            const notice: SignedOutNotice = { email: record?.email ?? null };
            setSignedOutNotice(notice);
            writeSignedOutNoticeRecord({ ...notice, at: Date.now() });
            writeLastSessionUid(null);
            if (record) {
              // Same as above: the welcome screen now carries this change.
              writePendingEmailRecord(null);
              writeKnownEmailRecord(null);
            }
          },
        );
      }
      void cancelReminders();
    });
  }, [demoMode, refreshUser, applyPendingEmail]);

  const signInWithGoogle = useCallback(async () => {
    // Older builds could leave a Google session behind after sign-out or deletion. Clear it
    // first so this press always opens the account picker rather than inheriting that account.
    await forgetGoogleAccount();
    const idToken = await googleIdToken();
    const result = await signInWithCredential(getAuth(), GoogleAuthProvider.credential(idToken));
    // Every sign-in, not just the first: a profile write that failed offline gets healed next time.
    if (result.user) {
      const created = await ensureProfileDoc(
        result.user.uid,
        result.user.displayName,
        result.user.email,
      );
      if (created) {
        // Best effort; a mail failure must not turn a finished sign-in into an error.
        void result.user.getIdToken().then(requestSignupVerification).catch(() => undefined);
      }
    }
  }, []);

  const signUpWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      if (demoMode || !getFirebaseApp()) return;
      try {
        const result = await createUserWithEmailAndPassword(getAuth(), email.trim(), password);
        if (!result.user) return;
        const displayName = name.trim() || null;
        if (displayName) {
          try {
            await updateProfile(result.user, { displayName });
          } catch {
            // Non-fatal — the name is still stored on the profile doc below.
          }
        }
        const created = await ensureProfileDoc(result.user.uid, displayName, result.user.email);
        if (created) {
          // Best effort; the account already exists even if the mail doesn't leave.
          void result.user.getIdToken().then(requestSignupVerification).catch(() => undefined);
        }
      } catch (e) {
        throw friendlyAuthError(e, "Sign-up failed. Please try again.");
      }
    },
    [demoMode]
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      if (demoMode || !getFirebaseApp()) return;
      try {
        const result = await signInWithEmailAndPassword(getAuth(), email.trim(), password);
        // Self-healing: accounts predating profile creation get their doc.
        if (result.user) {
          await ensureProfileDoc(result.user.uid, result.user.displayName, result.user.email);
        }
      } catch (e) {
        throw friendlyAuthError(e, "Sign-in failed. Please try again.");
      }
    },
    [demoMode]
  );

  const sendPasswordReset = useCallback(
    async (email: string) => {
      if (demoMode || !getFirebaseApp()) return;
      try {
        await sendPasswordResetEmail(getAuth(), email.trim());
      } catch (e) {
        throw friendlyAuthError(e, "Couldn’t send the reset email. Try again.");
      }
    },
    [demoMode]
  );

  const linkPassword = useCallback(
    async (password: string) => {
      if (demoMode || !getFirebaseApp()) return;
      const current = getAuth().currentUser;
      if (!current) return;
      const ids = current.providerData.map((p) => p.providerId);
      if (ids.includes("password")) throw new Error("A password is already connected.");
      if (!ids.includes("google.com")) throw new Error("Sign in with Google before adding a password.");
      if (!current.email) throw new Error("This account has no email on file.");
      if (password.length < 6) throw new Error("Use at least 6 characters for your password.");
      try {
        // Firebase wants a fresh sign-in before a new provider is linked. The account
        // is Google-only here, so that prompt is the Google picker.
        const idToken = await googleIdToken();
        await reauthenticateWithCredential(current, GoogleAuthProvider.credential(idToken));
        const result = await linkWithCredential(
          current,
          EmailAuthProvider.credential(current.email, password),
        );
        setUser(toAppUser(result.user));
      } catch (e) {
        throw friendlyAuthError(e, "Couldn’t add a password. Try again.");
      }
    },
    [demoMode]
  );

  const linkGoogle = useCallback(
    async (password: string) => {
      if (demoMode || !getFirebaseApp()) return;
      const current = getAuth().currentUser;
      if (!current) return;
      const ids = current.providerData.map((p) => p.providerId);
      if (ids.includes("google.com")) throw new Error("Google is already connected.");
      if (!ids.includes("password")) throw new Error("Add a password before connecting Google.");
      if (!password) throw new Error("Enter your password to confirm.");
      if (!current.email) throw new Error("This account has no email on file.");
      try {
        // Prove the password before opening the Google picker, so Firebase never
        // answers the link with requires-recent-login after the person has chosen.
        await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, password));
        const idToken = await googleIdToken();
        const result = await linkWithCredential(current, GoogleAuthProvider.credential(idToken));
        setUser(toAppUser(result.user));
      } catch (e) {
        throw friendlyAuthError(e, "Couldn’t connect Google. Try again.");
      }
    },
    [demoMode]
  );

  const signOut = useCallback(async () => {
    if (demoMode || !getFirebaseApp()) return;
    // This null auth event is expected, so the listener must not read it as a change.
    explicitSignOut.current = true;
    setSignedOutNotice(null);
    writeSignedOutNoticeRecord(null);
    // Drop the Google session before Firebase, so "Continue with Google" asks which account
    // to use next time instead of quietly returning to the one that just signed out.
    await forgetGoogleAccount();
    try {
      await getAuth().signOut();
    } catch (e) {
      // No session change happened, so let the listener explain the next real one.
      explicitSignOut.current = false;
      throw e;
    }
    writeLastSessionUid(null);
    // The request belongs to the account that just left this device. Keep it out of
    // the next person's Settings screen.
    applyPendingEmail(null);
    writePendingEmailRecord(null);
    // Daily reminders are OS triggers and outlive the session; cancel them or this
    // device keeps buzzing for an account that is no longer signed in.
    await cancelReminders();
  }, [demoMode, applyPendingEmail]);

  const deleteAccount = useCallback(
    async (password?: string) => {
      if (demoMode || !getFirebaseApp()) return;
      const current = getAuth().currentUser;
      if (!current) return;
      try {
        // 1. Prove it's really them — BEFORE touching any data. Password first:
        // when both methods exist the delete dialog asks for that password.
        const ids = current.providerData.map((p) => p.providerId);
        if (accountHasPassword(ids)) {
          if (!password) throw new Error("Enter your password to confirm.");
          if (!current.email) throw new Error("This account has no email on file.");
          await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, password));
        } else if (ids.includes("google.com")) {
          const idToken = await googleIdToken();
          await reauthenticateWithCredential(current, GoogleAuthProvider.credential(idToken));
        }
        // 2. Wipe while still authenticated (the rules need it), 3. then drop the account.
        await wipeUserData(current.uid);
        // The delete ends the session on purpose; don't let the listener call it a change.
        explicitSignOut.current = true;
        await current.delete();
        // 4. The device's copy goes too. The plan, its ticks and the sleep log now live in the
        //    account as well, but the phone keeps a copy of each — without this the next
        //    sign-in would start with the last person's plan still on screen.
        await clearLocalUserData();
        // A pending address belongs to an account that no longer exists.
        applyPendingEmail(null);
        writePendingEmailRecord(null);
        writeKnownEmailRecord(null);
        writeLastSessionUid(null);
        // 5. Scheduled reminders are OS triggers, not account data: they must be cancelled
        //    explicitly or the deleted account keeps receiving meal pings.
        await cancelReminders();
        // 6. Forget the Google account as well. Without this the next "Continue with Google"
        //    reuses the deleted account instead of showing the picker — exactly what someone
        //    who just deleted their account must never see.
        await forgetGoogleAccount();
      } catch (e) {
        explicitSignOut.current = false;
        throw friendlyAuthError(e, "Couldn’t delete your account. Please try again.");
      }
    },
    [demoMode, applyPendingEmail]
  );

  const getIdToken = useCallback(async () => {
    if (demoMode) return null;
    const current = getAuth().currentUser;
    return current ? current.getIdToken() : null;
  }, [demoMode]);

  const updateDisplayName = useCallback(
    async (name: string) => {
      const clean = name.trim();
      if (!clean) throw new Error("Name can’t be empty.");
      if (demoMode || !getFirebaseApp()) return;
      const current = getAuth().currentUser;
      if (!current) return;
      try {
        await updateProfile(current, { displayName: clean });
        await setDoc(doc(getFirestore(), "users", current.uid), { displayName: clean }, { merge: true });
        // onAuthStateChanged doesn't fire for a rename, so mirror it locally.
        setUser((u) => (u ? { ...u, displayName: clean } : u));
      } catch (e) {
        throw friendlyAuthError(e, "Couldn’t update your name. Try again.");
      }
    },
    [demoMode]
  );

  const changeEmail = useCallback(
    async (newEmail: string, password?: string) => {
      const clean = newEmail.trim();
      if (!/^\S+@\S+\.\S+$/.test(clean)) throw new Error("That email address doesn’t look right.");
      if (demoMode || !getFirebaseApp()) return;
      const current = getAuth().currentUser;
      if (!current) return;
      try {
        if (current.email && clean.toLowerCase() === current.email.toLowerCase()) {
          throw new Error("That’s already your email address.");
        }
        // With Firebase's email-privacy masking switched off, this is reliable: a
        // non-empty list means another account already owns the address. Without it,
        // Firebase silently accepts the change and no link is ever delivered.
        const methods = await fetchSignInMethodsForEmail(getAuth(), clean);
        if (methods.length > 0) {
          throw new Error(
            "An account with this email already exists. Sign in with it instead, or use a different email.",
          );
        }
        // The Google address belongs to Google. Only a password credential has an
        // address Noeur can actually change; add a password first.
        const ids = current.providerData.map((p) => p.providerId);
        if (!ids.includes("password")) {
          throw new Error("Add a password before changing your email.");
        }
        if (!password) throw new Error("Enter your password to confirm.");
        if (!current.email) throw new Error("This account has no email on file.");
        await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, password));
        // The link is ours (sent through Brevo), not Firebase's own verification
        // mail. Force a fresh token right after reauthentication so the Worker sees
        // a recent auth_time and knows the password was just confirmed.
        const idToken = await current.getIdToken(true);
        await requestEmailChange(idToken, clean);
        // The account keeps the old address until the link's button is pressed, so
        // this is a request, not a result. Persist it so every screen can say so.
        const requestedAt = Date.now();
        setJustVerifiedEmail(null);
        applyPendingEmail(clean, requestedAt);
        writePendingEmailRecord({ uid: current.uid, email: clean, requestedAt });
      } catch (e) {
        throw friendlyAuthError(e, "Couldn’t change your email. Try again.");
      }
    },
    [demoMode, applyPendingEmail]
  );

  const clearPendingEmail = useCallback(async () => {
    applyPendingEmail(null);
    writePendingEmailRecord(null);
  }, [applyPendingEmail]);

  const dismissVerifiedEmail = useCallback(() => setJustVerifiedEmail(null), []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (demoMode || !getFirebaseApp()) return;
      const current = getAuth().currentUser;
      if (!current) return;
      if (!current.email) throw new Error("This account has no email on file.");
      if (!currentPassword) throw new Error("Enter your current password.");
      if (newPassword.length < 6) throw new Error("Use at least 6 characters for your new password.");
      if (newPassword === currentPassword) {
        throw new Error("Choose a password different from your current one.");
      }
      try {
        // Firebase wants a fresh sign-in before a password change. Proving the
        // current password here is both the reauthentication and the safety check.
        await reauthenticateWithCredential(
          current,
          EmailAuthProvider.credential(current.email, currentPassword),
        );
        await updatePassword(current, newPassword);
      } catch (e) {
        throw friendlyAuthError(e, "Couldn’t change your password. Try again.");
      }
    },
    [demoMode]
  );

  const value = useMemo<AuthValue>(
    () => ({
      user,
      loading,
      demoMode,
      signInWithGoogle,
      signUpWithEmail,
      signInWithEmail,
      linkPassword,
      linkGoogle,
      sendPasswordReset,
      signOut,
      deleteAccount,
      getIdToken,
      updateDisplayName,
      changeEmail,
      pendingEmail,
      pendingEmailRequestedAt,
      signedOutNotice,
      justVerifiedEmail,
      refreshUser,
      clearPendingEmail,
      dismissVerifiedEmail,
      changePassword,
    }),
    [user, loading, demoMode, signInWithGoogle, signUpWithEmail, signInWithEmail, linkPassword, linkGoogle, sendPasswordReset, signOut, deleteAccount, getIdToken, updateDisplayName, changeEmail, pendingEmail, pendingEmailRequestedAt, signedOutNotice, justVerifiedEmail, refreshUser, clearPendingEmail, dismissVerifiedEmail, changePassword]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
