/**
 * Pure parsing for the "What's new" notes.
 *
 * Notes live in app.json under `expo.extra.whatsNew`. EAS Update copies the app config into the
 * update manifest (`extra.expoClient.extra`), so the same object can be read from the manifest
 * before download and from the running bundle afterwards.
 *
 * Keep this file free of Expo imports so the node test runner can exercise it.
 */

export const WHATS_NEW_ICONS = ["bell", "refresh", "settings"] as const;

export type WhatsNewIcon = (typeof WHATS_NEW_ICONS)[number];

export interface WhatsNewItem {
  icon: WhatsNewIcon;
  title: string;
  body: string;
}

export interface WhatsNewNotes {
  /** Stable id for "has this set of notes been seen". Bump when the copy changes. */
  id: string;
  /** App version the notes belong to. */
  version: string;
  /** Human date, e.g. "2 November 2026". May be empty. */
  date: string;
  items: WhatsNewItem[];
}

const MAX_ITEMS = 8;

/** How many days after the notes date the entry keeps showing, counting the day after release as day 1. */
export const WHATS_NEW_VISIBLE_DAYS = 3;

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function icon(value: unknown): WhatsNewIcon {
  return WHATS_NEW_ICONS.includes(value as WhatsNewIcon)
    ? (value as WhatsNewIcon)
    : "refresh";
}

/** Turn unknown JSON into notes, or null when there is nothing worth showing. */
export function normalizeWhatsNew(value: unknown): WhatsNewNotes | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;

  const items: WhatsNewItem[] = [];
  if (Array.isArray(raw.items)) {
    for (const entry of raw.items.slice(0, MAX_ITEMS)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const item = entry as Record<string, unknown>;
      const title = text(item.title);
      const body = text(item.body);
      if (!title || !body) continue;
      items.push({ icon: icon(item.icon), title, body });
    }
  }
  if (!items.length) return null;

  const version = text(raw.version);
  const date = text(raw.date);
  const id =
    text(raw.id) ||
    `${version || "noeur"}-${items[0].title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

  return { id, version, date, items };
}

/**
 * Read notes from an update manifest. EAS Update puts the app config under `extra.expoClient`;
 * a plain `extra` fallback covers a changed manifest shape or a custom update server.
 */
export function whatsNewFromManifest(manifest: unknown): WhatsNewNotes | null {
  if (!manifest || typeof manifest !== "object") return null;
  const extra = (manifest as { extra?: unknown }).extra;
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return null;

  const record = extra as Record<string, unknown>;
  const expoClient = record.expoClient;
  const clientExtra =
    expoClient && typeof expoClient === "object" && !Array.isArray(expoClient)
      ? (expoClient as { extra?: unknown }).extra
      : undefined;

  const fromClient =
    clientExtra && typeof clientExtra === "object" && !Array.isArray(clientExtra)
      ? (clientExtra as Record<string, unknown>).whatsNew
      : undefined;

  return normalizeWhatsNew(fromClient) ?? normalizeWhatsNew(record.whatsNew);
}

/** Last-resort copy when app.json has no notes or is unreadable. */
export function fallbackWhatsNew(version: string): WhatsNewNotes {
  return {
    id: `noeur-${version || "app"}-fallback`,
    version,
    date: "",
    items: [
      {
        icon: "refresh",
        title: "Fixes and small improvements",
        body: "Noeur keeps getting a little better. This update is ready when you are.",
      },
    ],
  };
}

function localDay(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  // Reject rolled-over dates such as 31 February.
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function monthNumber(name: string): number | null {
  const value = name.toLowerCase();
  if (value.length < 3) return null;
  const index = MONTHS.findIndex((month) => month.startsWith(value));
  return index < 0 ? null : index + 1;
}

/**
 * Parse the human date stored with the notes. Accepts "2 November 2026", "2 Nov 2026",
 * "November 2, 2026", and ISO "2026-11-02". Returns local midnight, or null when unreadable.
 */
export function parseWhatsNewDate(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(trimmed);
  if (iso) return localDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const dayFirst = /^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(trimmed);
  if (dayFirst) {
    const month = monthNumber(dayFirst[2]);
    return month ? localDay(Number(dayFirst[3]), month, Number(dayFirst[1])) : null;
  }

  const monthFirst = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(trimmed);
  if (monthFirst) {
    const month = monthNumber(monthFirst[1]);
    return month ? localDay(Number(monthFirst[3]), month, Number(monthFirst[2])) : null;
  }

  return null;
}

/**
 * True while the notes are recent enough to show: release day plus `WHATS_NEW_VISIBLE_DAYS`
 * local days (2 November stays through 5 November, quiet at midnight on the 6th). Undated notes
 * stay visible, since hiding undateable copy is worse than showing it.
 */
export function isWhatsNewFresh(
  notes: Pick<WhatsNewNotes, "date">,
  now: Date = new Date(),
): boolean {
  const released = parseWhatsNewDate(notes.date);
  if (!released) return true;
  const staleFrom = new Date(
    released.getFullYear(),
    released.getMonth(),
    released.getDate() + WHATS_NEW_VISIBLE_DAYS + 1,
  );
  return now.getTime() < staleFrom.getTime();
}
