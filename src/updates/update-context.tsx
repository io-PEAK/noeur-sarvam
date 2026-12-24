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
import type { UseUpdatesReturnType } from "expo-updates";
import { WHATS_NEW, type WhatsNewNotes } from "@/data/whats-new";
import {
  fallbackWhatsNew,
  isWhatsNewFresh,
  whatsNewFromManifest,
} from "@/lib/whats-new";
import { ExpoUpdates } from "@/lib/updates-module";
import { systemHaptics } from "@/lib/haptics";

export type UpdatePhase = "idle" | "available" | "downloading" | "ready";

export type UpdateCheckOutcome =
  | "available"
  | "up-to-date"
  | "ready"
  | "unavailable"
  | "error"
  | "checking"
  | "downloading";

export interface AvailableUpdate {
  /** The update manifest id, used to remember a dismissed chip. */
  id: string;
  notes: WhatsNewNotes;
}

export type UpdateSheet =
  | { kind: "available"; notes: WhatsNewNotes }
  | { kind: "local"; notes: WhatsNewNotes }
  | null;

interface UpdatesContextValue {
  phase: UpdatePhase;
  checking: boolean;
  available: AvailableUpdate | null;
  sheet: UpdateSheet;
  downloadError: string | null;
  /** 0–1 while downloading, 1 when ready. */
  progress: number;
  progressVisible: boolean;
  chipMode: "available" | "ready" | null;
  lastCheckOutcome: UpdateCheckOutcome | null;
  /** When false, no check runs until the person asks from Settings. */
  autoCheckEnabled: boolean;
  setAutoCheckEnabled: (next: boolean) => void;
  checkForUpdates: (manual?: boolean) => Promise<UpdateCheckOutcome>;
  openUpdateCenter: () => Promise<UpdateCheckOutcome>;
  startUpdate: () => Promise<void>;
  restart: () => void;
  later: () => void;
  dismissChip: () => void;
  openAvailable: () => void;
  openLocalNotes: () => void;
  closeSheet: () => void;
}

const UpdatesContext = createContext<UpdatesContextValue | null>(null);

/** Remembers which set of notes was shown after an update applied. */
const SEEN_KEY = "noeur:whats-new:seen";
/** Whether the app checks for updates by itself. Absent means on. */
const AUTO_CHECK_KEY = "noeur:updates:auto-check";
/** Foreground checks are cheap but not free; once every five minutes is plenty. */
const AUTO_CHECK_GAP_MS = 5 * 60 * 1000;

/** The shape useUpdates returns when the native module is not in this binary. */
const EMPTY_UPDATES: UseUpdatesReturnType = {
  currentlyRunning: {
    isEmbeddedLaunch: false,
    isEmergencyLaunch: false,
    emergencyLaunchReason: null,
  },
  isStartupProcedureRunning: false,
  isUpdateAvailable: false,
  isUpdatePending: false,
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  restartCount: 0,
};

/**
 * Update lifecycle, in the order the app uses it:
 *
 * 1. check quietly on launch and on foreground
 * 2. show that an update is available, with its notes
 * 3. download only when the person chooses to update
 * 4. offer a restart, otherwise apply on the next launch
 *
 * Nothing downloads until `startUpdate` is called, which is why the check result lives here
 * rather than being handed to expo-updates.
 */
export function UpdatesProvider({ children }: { children: React.ReactNode }) {
  if (!ExpoUpdates) {
    return (
      <UpdatesStateProvider
        client={null}
        updates={EMPTY_UPDATES}
        canUseUpdates={false}
      >
        {children}
      </UpdatesStateProvider>
    );
  }
  return <LiveUpdatesProvider>{children}</LiveUpdatesProvider>;
}

/** Only mounted when the native module exists, so useUpdates is unconditional. */
function LiveUpdatesProvider({ children }: { children: React.ReactNode }) {
  const updates = ExpoUpdates!.useUpdates();
  const canUseUpdates =
    !__DEV__ && Platform.OS !== "web" && ExpoUpdates!.isEnabled;

  return (
    <UpdatesStateProvider
      client={ExpoUpdates}
      updates={updates}
      canUseUpdates={canUseUpdates}
    >
      {children}
    </UpdatesStateProvider>
  );
}

function UpdatesStateProvider({
  client,
  updates,
  canUseUpdates,
  children,
}: {
  client: typeof ExpoUpdates;
  updates: UseUpdatesReturnType;
  canUseUpdates: boolean;
  children: React.ReactNode;
}) {
  const [phase, setPhaseState] = useState<UpdatePhase>("idle");
  const [checking, setChecking] = useState(false);
  const [available, setAvailableState] = useState<AvailableUpdate | null>(null);
  const [sheet, setSheet] = useState<UpdateSheet>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [progressVisible, setProgressVisible] = useState(false);
  const [chipDismissedId, setChipDismissedId] = useState<string | null>(null);
  const [lastCheckOutcome, setLastCheckOutcome] =
    useState<UpdateCheckOutcome | null>(null);
  const [autoCheckEnabled, setAutoCheckState] = useState(true);
  /** The effect waits for storage: otherwise the default could fire one check. */
  const [autoCheckLoaded, setAutoCheckLoaded] = useState(false);

  const phaseRef = useRef<UpdatePhase>("idle");
  const availableRef = useRef<AvailableUpdate | null>(null);
  const checkingRef = useRef(false);
  const manualRequestedRef = useRef(false);
  const lastAutoCheckRef = useRef(0);

  const setPhase = useCallback((next: UpdatePhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const setAvailable = useCallback((next: AvailableUpdate | null) => {
    availableRef.current = next;
    setAvailableState(next);
  }, []);

  const rememberNotes = useCallback(
    (manifest: unknown, id?: string | null): AvailableUpdate => {
      const notes =
        whatsNewFromManifest(manifest) ?? fallbackWhatsNew(WHATS_NEW.version);
      const manifestId =
        manifest && typeof manifest === "object"
          ? (manifest as { id?: unknown }).id
          : undefined;
      return {
        id:
          (typeof manifestId === "string" && manifestId) ||
          id ||
          notes.id,
        notes,
      };
    },
    [],
  );

  const checkForUpdates = useCallback(
    async (manual = false): Promise<UpdateCheckOutcome> => {
      if (!client || !canUseUpdates) return "unavailable";

      if (checkingRef.current) {
        if (manual) manualRequestedRef.current = true;
        return "checking";
      }
      if (phaseRef.current === "downloading") return "downloading";
      if (phaseRef.current === "ready") {
        if (manual) setProgressVisible(true);
        return "ready";
      }
      if (phaseRef.current === "available" && availableRef.current) {
        if (manual) {
          setSheet({
            kind: "available",
            notes: availableRef.current.notes,
          });
        }
        return "available";
      }

      checkingRef.current = true;
      setChecking(true);
      try {
        const result = await client.checkForUpdateAsync();
        if (result.isAvailable) {
          const next = rememberNotes(result.manifest);
          setAvailable(next);
          setPhase("available");
          setDownloadError(null);
          setLastCheckOutcome("available");
          if (manual || manualRequestedRef.current) {
            setSheet({ kind: "available", notes: next.notes });
          }
          manualRequestedRef.current = false;
          return "available";
        }

        // A withdrawn update should not leave a stale "Update available" chip.
        if (phaseRef.current === "available") {
          setAvailable(null);
          setPhase("idle");
        }
        setLastCheckOutcome("up-to-date");
        return "up-to-date";
      } catch (error) {
        if (__DEV__) console.warn("[updates] check failed", error);
        setLastCheckOutcome("error");
        return "error";
      } finally {
        checkingRef.current = false;
        manualRequestedRef.current = false;
        setChecking(false);
        lastAutoCheckRef.current = Date.now();
      }
    },
    [client, canUseUpdates, rememberNotes, setAvailable, setPhase],
  );

  const startUpdate = useCallback(async () => {
    const update = availableRef.current;
    if (!update) return;

    if (!client || !canUseUpdates) {
      setDownloadError("Updates aren’t available in this version.");
      setSheet({ kind: "available", notes: update.notes });
      return;
    }

    systemHaptics.light();
    setDownloadError(null);
    setSheet(null);
    setProgressVisible(true);
    setPhase("downloading");

    try {
      await client.fetchUpdateAsync();
      setPhase("ready");
      setProgressVisible(true);
      systemHaptics.success();
    } catch (error) {
      if (__DEV__) console.warn("[updates] download failed", error);
      setPhase("available");
      setProgressVisible(false);
      setDownloadError(
        "The update didn’t finish downloading. Check your connection and try again.",
      );
      setSheet({ kind: "available", notes: update.notes });
    }
  }, [client, canUseUpdates, setPhase]);

  const openAvailable = useCallback(() => {
    const update = availableRef.current;
    if (!update) return;
    setSheet({ kind: "available", notes: update.notes });
  }, []);

  const openLocalNotes = useCallback(() => {
    setSheet({ kind: "local", notes: WHATS_NEW });
  }, []);

  const closeSheet = useCallback(() => {
    setSheet(null);
    setDownloadError(null);
  }, []);

  const openUpdateCenter = useCallback(async (): Promise<UpdateCheckOutcome> => {
    if (phaseRef.current === "ready") {
      setProgressVisible(true);
      return "ready";
    }
    if (phaseRef.current === "available" && availableRef.current) {
      openAvailable();
      return "available";
    }
    return checkForUpdates(true);
  }, [checkForUpdates, openAvailable]);

  const restart = useCallback(() => {
    if (!client || !canUseUpdates) return;
    systemHaptics.medium();
    void client.reloadAsync().catch((error) => {
      if (__DEV__) console.warn("[updates] reload failed", error);
      setProgressVisible(false);
    });
  }, [client, canUseUpdates]);

  const later = useCallback(() => setProgressVisible(false), []);

  const dismissChip = useCallback(() => {
    if (availableRef.current) setChipDismissedId(availableRef.current.id);
  }, []);

  // Read the preference once. A missing key means on, so existing installs
  // keep the behaviour they had before the switch existed.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const stored = await AsyncStorage.getItem(AUTO_CHECK_KEY);
        if (cancelled) return;
        if (stored === "off") setAutoCheckState(false);
      } catch {
        // Storage trouble leaves the default: checking stays on.
      } finally {
        if (!cancelled) setAutoCheckLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setAutoCheckEnabled = useCallback((next: boolean) => {
    setAutoCheckState(next);
    if (next) lastAutoCheckRef.current = 0;
    AsyncStorage.setItem(AUTO_CHECK_KEY, next ? "on" : "off").catch(() => {});
  }, []);

  // Quiet check on launch and whenever the app comes back to the foreground.
  // The effect waits for the stored preference so a stored "off" never races
  // a check, and turns itself back on as soon as the person re-enables it.
  useEffect(() => {
    if (!canUseUpdates || !autoCheckLoaded || !autoCheckEnabled) return;
    let cancelled = false;

    const run = () => {
      if (cancelled) return;
      if (Date.now() - lastAutoCheckRef.current < AUTO_CHECK_GAP_MS) return;
      lastAutoCheckRef.current = Date.now();
      void checkForUpdates(false);
    };

    run();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") run();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [canUseUpdates, autoCheckLoaded, autoCheckEnabled, checkForUpdates]);

  // An update downloaded earlier (or by a previous JS runtime) is already
  // pending; surface it as ready instead of silently waiting for a cold start.
  useEffect(() => {
    if (!updates.isUpdatePending) return;
    if (phaseRef.current === "downloading") return;

    const downloaded = updates.downloadedUpdate;
    const current = availableRef.current;
    if (!current || current.id !== downloaded?.updateId) {
      const next = rememberNotes(downloaded?.manifest, downloaded?.updateId);
      setAvailable(next);
    }
    setPhase("ready");
  }, [
    updates.isUpdatePending,
    updates.downloadedUpdate,
    rememberNotes,
    setAvailable,
    setPhase,
  ]);

  // After an OTA is applied, show its notes once. The embedded build is skipped:
  // a first install is not "new" in any useful sense. Notes past their window
  // stay quiet too, so a rollback or a late restart doesn't resurrect old copy.
  useEffect(() => {
    if (!client || !canUseUpdates) return;
    if (client.isEmbeddedLaunch || !client.updateId) return;
    if (!isWhatsNewFresh(WHATS_NEW)) return;

    let cancelled = false;
    void (async () => {
      try {
        const seen = await AsyncStorage.getItem(SEEN_KEY);
        if (cancelled || seen === WHATS_NEW.id) return;
        await AsyncStorage.setItem(SEEN_KEY, WHATS_NEW.id);
        setSheet((current) =>
          current ?? { kind: "local", notes: WHATS_NEW },
        );
      } catch {
        // A storage failure must never keep the app from opening.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canUseUpdates, client]);

  // The pill belongs to the screen underneath. A sheet is drawn over the whole
  // app, so the pill has to leave for as long as any sheet is open, or it ends
  // up on top of the sheet's own footer.
  const chipMode: "available" | "ready" | null =
    (phase === "available" || phase === "ready") &&
    available &&
    !sheet &&
    !progressVisible &&
    chipDismissedId !== available.id
      ? phase
      : null;

  const progress = phase === "ready" ? 1 : updates.downloadProgress ?? 0;

  const value = useMemo<UpdatesContextValue>(
    () => ({
      phase,
      checking,
      available,
      sheet,
      downloadError,
      progress,
      progressVisible,
      chipMode,
      lastCheckOutcome,
      autoCheckEnabled,
      setAutoCheckEnabled,
      checkForUpdates,
      openUpdateCenter,
      startUpdate,
      restart,
      later,
      dismissChip,
      openAvailable,
      openLocalNotes,
      closeSheet,
    }),
    [
      phase,
      checking,
      available,
      sheet,
      downloadError,
      progress,
      progressVisible,
      chipMode,
      lastCheckOutcome,
      autoCheckEnabled,
      setAutoCheckEnabled,
      checkForUpdates,
      openUpdateCenter,
      startUpdate,
      restart,
      later,
      dismissChip,
      openAvailable,
      openLocalNotes,
      closeSheet,
    ],
  );

  return (
    <UpdatesContext.Provider value={value}>{children}</UpdatesContext.Provider>
  );
}

export function useUpdates(): UpdatesContextValue {
  const value = useContext(UpdatesContext);
  if (!value) {
    throw new Error("useUpdates must be used inside an UpdatesProvider");
  }
  return value;
}
