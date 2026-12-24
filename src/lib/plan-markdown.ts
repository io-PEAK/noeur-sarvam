/**
 * Line tokenizer behind the paste input's live styling. Pieces always concatenate back to the
 * line exactly, so nested <Text> spans do not drift the cursor or selection.
 *
 * Style is weight, colour and opacity only; every span inherits size and line height from its
 * parent. A font-size change mid-line makes carets jump inside Android RichText inputs.
 */

export type PlanHue = "amber" | "green" | "blue" | "sleep" | "dim";

export interface PlanSpan {
  /** The literal characters; a line's spans concatenate back to that line. */
  text: string;
  /** Heading and weekday lines. */
  weight?: "700" | "600";
  /** Slot and workout labels ("Breakfast:", "Workout:"). */
  hue?: PlanHue;
  /** Markdown markers (#, **, >, |) and rules: visible but muted, so editing stays natural. */
  soft?: boolean;
  /** Table separator rows: even quieter than regular syntax. */
  faint?: boolean;
  /** *emphasis* inside a line. */
  italic?: boolean;
}

const DAY =
  "(?:monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|sunday|sun|day\\s*[1-7])";
/** A line that is only a day: "Monday", "## Tue", "Day 3", with optional closing punctuation. */
const WEEKDAY_ONLY = new RegExp(`^(?:${DAY})[-\\u2013\\u2014:. ]*$`, "i");

/** "Breakfast: oats" / "**Workout:** Rows 3x8" — a meal or workout label leads the line. */
const LABEL = /^\s*(\*\*)?\s*((?:breakfast|lunch|snacks?|dinner|workouts?|exercises?)\b)(\s*:)?/i;
const LABEL_HUES: { re: RegExp; hue: PlanSpan["hue"] }[] = [
  { re: /^breakfast/i, hue: "amber" },
  { re: /^lunch/i, hue: "green" },
  { re: /^snack/i, hue: "blue" },
  { re: /^dinner/i, hue: "sleep" },
  { re: /^workout/i, hue: "blue" },
  { re: /^exercise/i, hue: "blue" },
];

/** ---, ———, * * * : a rule, not a list or a bold marker. */
const RULE = /^(?:[-\u2013\u2014](?:[\s\u00a0]*[-\u2013\u2014])+|\*(?:[\s\u00a0]*\*)+)$/;

/** Every cell of a table separator row is "--", "----" etc. with optional colons. */
const SEPARATOR = /^:?[\u2013\u2014-]{2,}:?$/;

interface InlineBase {
  weight?: PlanSpan["weight"];
  italic?: boolean;
  hue?: PlanSpan["hue"];
}

/**
 * Bold and italic inside a line — a small scanner, not a regex maze, so unmatched stars
 * stay as plain text instead of swallowing the rest of the line.
 */
function scanInline(text: string, base: InlineBase = {}): PlanSpan[] {
  if (!text.includes("*")) return baseOrPlain(text, base);
  const out: PlanSpan[] = [];
  let i = 0;
  let chunk = "";
  const flush = () => {
    if (chunk) out.push(...baseOrPlain(chunk, base));
    chunk = "";
  };
  while (i < text.length) {
    if (text.startsWith("**", i)) {
      const end = text.indexOf("**", i + 2);
      if (end > i) {
        flush();
        out.push({ text: "**", soft: true }, { ...base, text: text.slice(i + 2, end), weight: "700" }, { text: "**", soft: true });
        i = end + 2;
        continue;
      }
    }
    if (text[i] === "*") {
      const end = text.indexOf("*", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ text: "*", soft: true }, { ...base, text: text.slice(i + 1, end), italic: true }, { text: "*", soft: true });
        i = end + 1;
        continue;
      }
    }
    chunk += text[i];
    i += 1;
  }
  flush();
  return out;
}

function baseOrPlain(text: string, base: InlineBase): PlanSpan[] {
  if (!text) return [];
  if (!base.weight && !base.italic && !base.hue) return [{ text }];
  return [{ ...base, text }];
}

/**
 * The spans for a line's remainder after its markdown markers were stripped: day headings and
 * slot labels get their emphasis, everything else falls through to inline markdown.
 */
function inside(content: string, base: InlineBase = {}): PlanSpan[] {
  const t = content.trim();
  if (!t) return [];
  // "**Monday**" and "__Monday__" count as the bare weekday too.
  const unwrapped = t.replace(/^\s*[*_]+/, "").replace(/[*_]+\s*$/, "");
  if (WEEKDAY_ONLY.test(unwrapped)) return scanInline(content, { ...base, weight: "700" });
  const m = content.match(LABEL);
  if (m && (m[3] !== undefined || content.slice(m[0].length).trim() === "")) {
    const head = content.slice(0, m[0].length - m[2].length - (m[3]?.length ?? 0));
    // The closing ** of a "**Label:" prefix mutes along with its opener.
    const close = m[1] ? (content.slice(m[0].length).match(/^\s*\*\*/)?.[0] ?? "") : "";
    const label = m[2] + (m[3] ?? "");
    const hue = LABEL_HUES.find((h) => h.re.test(m[2]))?.hue;
    return [
      ...(head ? [{ text: head, soft: true }] : []),
      { text: label, weight: "600", hue },
      ...(close ? [{ text: close, soft: true }] : []),
      ...scanInline(content.slice(m[0].length + close.length), base),
    ];
  }
  return scanInline(content, base);
}

export function tokenizePlanLine(line: string): PlanSpan[] {
  const trimmed = line.trim();
  if (!trimmed) return [{ text: line }];
  const lead = line.length - line.trimStart().length;
  const trail = line.length - line.trimEnd().length;
  const prefix: PlanSpan[] = lead ? [{ text: line.slice(0, lead) }] : [];
  const suffix: PlanSpan[] = trail ? [{ text: line.slice(line.length - trail) }] : [];
  const body = trimmed;

  // Rules and table separator rows stand back from the writing they separate.
  if (RULE.test(body)) return [{ text: line, faint: true }];
  if (body.includes("|")) {
    // A row of a markdown table: the pipes quiet down, the separator row fades right out.
    if (
      body
        .replace(/^\s*\|/, "")
        .split("|")
        .filter((x) => x.trim() !== "")
        .every((x) => SEPARATOR.test(x.trim()))
    ) {
      return [{ text: line, faint: true }];
    }
    const cells = body.split(/(\|)/).flatMap((part) => (part === "|" ? [{ text: "|", soft: true }] : inside(part)));
    return [...prefix, ...cells, ...suffix];
  }

  const quote = body.match(/^\s*>{1,6}\s?/);
  if (quote) {
    const rest = body.slice(quote[0].length);
    return [...prefix, { text: quote[0], soft: true }, ...inside(rest, { hue: "dim", italic: true }), ...suffix];
  }
  const heading = body.match(/^\s*#{1,6}\s*/);
  if (heading) {
    const rest = body.slice(heading[0].length);
    return [...prefix, { text: heading[0], soft: true }, ...inside(rest, { weight: "700" }), ...suffix];
  }
  const bullet = body.match(/^\s*(?:[-\u2013\u2014•·●▪◦*]|\d{1,2}[.)])(\s+)/);
  if (bullet) {
    const rest = body.slice(bullet[0].length);
    return [...prefix, { text: bullet[0], soft: true }, ...inside(rest), ...suffix];
  }

  return [...prefix, ...inside(body), ...suffix];
}

/**
 * Pastes arrive from notes apps and chat windows with \r\n line breaks, tabs and zero-width
 * characters that RN's editor treats poorly. Made plain before the text ever reaches state.
 */
export function normalizePlanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\t/g, "  ");
}

/** Renders plain beyond this length: styling thousands of lines on every keystroke is waste. */
export const PLAN_STYLING_MAX = 15_000;
