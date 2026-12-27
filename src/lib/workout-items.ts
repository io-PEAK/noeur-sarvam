import type { PlanWorkout } from "@/data/plan";

/**
 * The exercises inside one day's workout text.
 *
 * A workout arrives as prose: "Upper Body" over "Push-ups: 3 × 6–15; Plank: 3 × 30–60 sec", or
 * one line like "(Upper): Push-ups x15, Backpack rows". Cut at list separators, never inside
 * brackets: "(3 x 12, rest 60s)" is one exercise's sets and rest. A bracketed block label heads
 * the exercises after it until the next label.
 *
 * Every item's id comes from the day, its position and a hash of its words, so a tick survives a
 * restart but not a re-worded plan: a changed exercise is a new exercise.
 */

/**
 * A group heading keeps the words the plan used — "Upper", "Legs" — but a heading the plan wrote in
 * shouting caps ("UPPER") is read back as a name, with only its first letter capitalised.
 */
export const groupLabel = (group: string) => {
  const name = group.trim();
  if (!name) return "";
  const softened = /[a-z]/.test(name) ? name : name.toLowerCase();
  return softened.charAt(0).toUpperCase() + softened.slice(1);
};

export interface WorkoutItem {
  id: string;
  /** The exercise, with its sets and reps as written. */
  text: string;
  /** The block it was listed under ("Upper"), when one was named. */
  group?: string;
}

/** One parsed exercise, before an id is attached. */
export interface WorkoutPart {
  text: string;
  group?: string;
}

/** FNV-1a in base 36: short, stable, and only ever compared with itself. */
export function textHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export const itemId = (dayIndex: number, index: number, text: string) =>
  `${dayIndex}.${index}.${textHash(text)}`;

const OPENERS = "([{";
const CLOSERS = ")]}";
const STRONG = new Set([";", "\n", "•", "·", "▪", "◦", "●"]);
const SOFT = new Set([","]);

/** Cut at the given separators, ignoring any that sit inside brackets. */
function cut(text: string, separators: Set<string>): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (OPENERS.includes(ch)) depth++;
    else if (CLOSERS.includes(ch)) depth = Math.max(0, depth - 1);
    if (depth === 0 && separators.has(ch)) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

/** Commas, semicolons, bullets and line breaks separate exercises unless they are bracketed. */
export function splitOutsideBrackets(text: string): string[] {
  return cut(text, new Set([...SOFT, ...STRONG]));
}

/** Strip the bullet or numbering a list item may still carry. */
export const stripLead = (t: string) => t.replace(/^\s*(?:[-–—*]|\d+[.)])\s+/, "").trim();

/** Something is written here: letters or digits, so bare punctuation is not content. */
export const hasContent = (t: string) => /[\p{L}\p{N}]/u.test(t);

/** A block label is written in brackets: "(Upper): Push-ups" or "(Upper)". */
const LABEL_RE = /^(?:\(([^()]*)\)|\[([^\]]*)\])\s*[:–—-]?\s*([\s\S]*)$/;

/** …and it is a name, not a set scheme: "(3 x 12): work" is not a block called 3 x 12. */
function labelName(text: string): string | null {
  const m = LABEL_RE.exec(text);
  if (!m) return null;
  const name = (m[1] ?? m[2] ?? "").trim();
  if (!name || !/\p{L}/u.test(name) || name.length > 24 || name.split(/\s+/).length > 3) return null;
  return name;
}

/** One workout's items, in order. A session title ("Upper Body") heads items that do not name a
 *  block; a title that is the whole session ("30 min brisk walk") is an exercise itself.
 *
 *  Returns parts without ids; the caller attaches them, so a stored plan keeps ids that survive
 *  edits while a legacy one gets position-based ones. */

/** Writing a plan puts around its exercises is not exercises: "Progression: When you reach the
 * top…", "Notes: keep the back straight", "Rest day". None of it belongs on a card people tick. */
const PROSE_LEAD = /^(?:progression|notes?|tips?|cautions?|warnings?|rest)\s*:/i;
/** A rest, stated as the day's plan: "Rest day", a bare "Rest", "Sunday — Rest". A colon after
 * "rest" is the other rule's ("Rest: 60 sec between sets"); this one takes phrases that end in it. */
const REST_DAY = /^[^:]*\brest(?:\s+day)?$/i;
/** What makes a part exercise-shaped: sets × reps, or a count with its unit — reps, seconds,
 * minutes, weights, distances, rounds. */
const EXERCISE_MARK =
  /\b\d+\s*[×x✕]\s*\d+|\b\d+\s*(?:sets?|reps?|seconds?|secs?|min(?:ute)?s?|km|k?m|kg|k?gs?|lbs?|cal(?:s)?|rounds?|laps?)\b/i;

/** A session named only by its day ("Monday — Upper Body") is a heading of nothing, not an
 * exercise; a plan that lists a weekday with no exercises under it plans a rest there. */
export const WEEKDAY_HEAD =
  /^(?:mon|tues|wednes|thurs|fri|satur|sun)day?\b|\bday\s?\d+\b/i;

/** A part that carries no exercise: guidance with a colon-ed lead, a rest day named instead of
 * held, or a long sentence with no sets anywhere in it — plan prose that wrapped onto its own
 * line. Name-only exercises ("Backpack rows") stay: they are short and name-like, so a bare
 * length cap only ever takes whole sentences away. */
function isProse(part: string): boolean {
  if (PROSE_LEAD.test(part) || REST_DAY.test(part)) return true;
  return !EXERCISE_MARK.test(part) && part.length > 45;
}

export function splitWorkoutItems(text: string | undefined): WorkoutPart[] {
  const source = String(text ?? "");
  if (!hasContent(source)) return [];
  const out: { text: string; group?: string }[] = [];
  let heading: string | undefined;
  for (const rawLine of source.split(/[;\n•·▪◦●]+/)) {
    const trimmed = stripLead(rawLine);
    const label = labelName(trimmed);
    let line = trimmed;
    if (label) {
      heading = label;
      line = stripLead(LABEL_RE.exec(trimmed)?.[3] ?? "");
    }
    if (!hasContent(line)) continue;
    for (const rawPart of cut(line, SOFT)) {
      const part = stripLead(rawPart);
      if (!hasContent(part) || isProse(part)) continue;
      out.push(heading ? { text: part, group: heading } : { text: part });
    }
  }
  return out;
}

/** The items of a stored workout: its own exercises when the list exists (even empty), else its
 *  details text with the session's title as their heading. */
export function workoutItems(workout: PlanWorkout | undefined, dayIndex: number): WorkoutItem[] {
  if (!workout) return [];
  if (workout.exercises) {
    // Plans parsed before the prose guard may still hold its victims — a phone that pasted
    // "Progression: …" keeps those rows in storage. The same rule runs here, so an old plan
    // heals on read instead of waiting for a re-paste.
    return workout.exercises
      .filter((e) => !isProse(e.text))
      .map((e) => ({ id: e.id, text: e.text, ...(e.group ? { group: e.group } : {}) }));
  }
  const details = splitWorkoutItems(workout.details);
  const title = (workout.title ?? "").trim();
  if (!details.length) {
    // No exercises and no details: the title is the whole session ("30 min brisk walk") —
    // unless it was only ever a heading ("Monday — Upper Body" with nothing under it), which
    // leaves the day a rest, or a stated rest ("Rest day").
    if (!title || title.toLowerCase() === "workout" || WEEKDAY_HEAD.test(title)) return [];
    return splitWorkoutItems(title).map((item, i) => ({ id: itemId(dayIndex, i, item.text), ...item }));
  }
  // The title names the session, so it becomes the heading of the items that don't name a block.
  const heading = title && !/[;,]/.test(title) ? title : undefined;
  return details.map((item, i) => ({ id: itemId(dayIndex, i, item.text), ...(item.group || !heading ? item : { ...item, group: heading }) }));
}

/** One exercise line split into its name and its details ("Bench press", "3 × 12"). */
export function exerciseLabel(text: string) {
  const separator = text.indexOf(":");
  if (separator < 0) return { name: text, details: "" };
  const name = text.slice(0, separator).trim();
  const details = text.slice(separator + 1).trim();
  return details ? { name, details } : { name: text, details: "" };
}

/** Sets and reps read from details written as "3 × 12", "3 sets" or "12 reps". */
export function splitSetsReps(details: string) {
  const text = details.trim();
  const pair = /^(\d+)\s*(?:sets?\s*(?:of\s*|[×x✕]\s*)|[×x✕]\s*)(\S.*)$/i.exec(text);
  if (pair) return { sets: pair[1], reps: pair[2].trim(), matched: true };
  const sets = /^(\d+)\s*sets?$/i.exec(text);
  if (sets) return { sets: sets[1], reps: "", matched: true };
  const reps = /^([\d.\s–-]+)\s*reps?$/i.exec(text);
  if (reps) return { sets: "", reps: reps[1].trim(), matched: true };
  return { sets: "", reps: "", matched: false };
}

/** The details line for a sets/reps pair: "3 × 12", "3 sets" or "12 reps". */
export function setsRepsDetails(sets: string, reps: string) {
  const s = sets.trim();
  const r = reps.trim();
  if (s && r) return `${s} × ${r}`;
  if (s) return `${s} sets`;
  if (r) return `${r} reps`;
  return "";
}

/** How many of a day's exercises are ticked, with stale ids ignored. */
export function exerciseProgress(items: WorkoutItem[], ticked: readonly string[]) {
  const done = items.filter((i) => ticked.includes(i.id)).length;
  return { done, total: items.length, complete: items.length > 0 && done === items.length };
}
