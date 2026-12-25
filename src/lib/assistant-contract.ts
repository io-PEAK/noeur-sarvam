import { SLOTS } from "../data/slots";

/** The one shaping contract both sides import; model output is untrusted until shaped here. */
export { SLOTS };

export const UNITS = ["g", "katori", "piece", "cup", "plate", "glass"] as const;

export interface AiItem {
  name: string;
  unit: (typeof UNITS)[number];
  qty: number;
  confidence: number;
  est_kcal: number | null;
}

/** Actions the worker may propose; the app still asks before running any of them. */
export type AgentAction =
  | { type: "log_meal"; slot: string; text: string; kcal: number | null }
  | { type: "log_water"; ml: number }
  | { type: "log_weight"; kg: number }
  | { type: "log_sleep"; hours: number }
  | { type: "set_profile"; field: string; value: string | number }
  | {
      type: "set_targets";
      calories: number | null;
      protein: number | null;
      carbs: number | null;
      fat: number | null;
    }
  | { type: "plan"; text: string }
  | { type: "remove_meal"; id: string }
  | {
      type: "update_meal";
      id: string;
      title: string | null;
      kcal: number | null;
      protein: number | null;
      carbs: number | null;
      fat: number | null;
    }
  | { type: "move_meal"; id: string; date: string | null; slot: string | null }
  | { type: "undo_last_meal" };

export interface AssistantAnswer {
  reply: string;
  items: AiItem[];
  notes: string;
  /** The first proposed action, kept for callers that only ever show one card. */
  action?: AgentAction | null;
  /** Every action the user asked for, in order; offered for approval, never applied automatically. */
  actions: AgentAction[];
}

const VERBS = new Set<string>([
  "log_meal",
  "log_water",
  "log_weight",
  "log_sleep",
  "set_profile",
  "set_targets",
  "plan",
  "remove_meal",
  "update_meal",
  "move_meal",
  "undo_last_meal",
]);

/** Canonical slot for a model's case-insensitive slot word, or null when it is not one of the four. */
function canonicalSlot(v: unknown): string | null {
  const raw = text(v, 20);
  if (!raw) return null;
  return SLOTS.find((s) => s.toLowerCase() === raw.toLowerCase()) ?? null;
}

const PROFILE_FIELDS = new Set([
  "weightKg",
  "heightCm",
  "age",
  "sex",
  "activity",
  "goal",
  "pace",
  "diet",
  "waterGoalMl",
  "sleepGoalHours",
]);
const PROFILE_NUMBERS: Record<string, readonly [number, number]> = {
  weightKg: [20, 400],
  heightCm: [50, 250],
  age: [10, 120],
  waterGoalMl: [500, 6000],
  sleepGoalHours: [4, 12],
};
const PROFILE_ENUMS: Record<string, readonly string[]> = {
  sex: ["male", "female", "other"],
  activity: ["sedentary", "light", "moderate", "active"],
  goal: ["muscle", "fatloss", "recomp"],
  diet: ["veg", "eggetarian", "nonveg", "vegan"],
};
const PACES = [0.25, 0.5, 0.75];

/** Finite number clamped to [lo, hi], or null for anything else; numeric strings count. */
const clampNum = (v: unknown, lo: number, hi: number): number | null =>
  v == null || !Number.isFinite(Number(v)) ? null : Math.min(Math.max(Number(v), lo), hi);

/** Trimmed text capped at `hi` chars, or null when empty after trimming. */
const text = (v: unknown, hi: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, hi) : null;

/** A checked profile value; numeric strings are accepted, enums are not guessed. */
function profileValue(field: string, raw: unknown): string | number | null {
  const range = PROFILE_NUMBERS[field];
  if (range) {
    const n =
      typeof raw === "number"
        ? raw
        : typeof raw === "string" && raw.trim()
          ? Number(raw)
          : NaN;
    if (!Number.isFinite(n)) return null;
    return Math.min(Math.max(n, range[0]), range[1]);
  }
  if (field === "pace") {
    const n = typeof raw === "number" ? raw : Number(raw);
    return PACES.includes(n) ? n : null;
  }
  const allowed = PROFILE_ENUMS[field];
  const value = text(raw, 40);
  return value && allowed?.includes(value) ? value : null;
}

/** Strict local YYYY-MM-DD, or null; Date rollover must not hide a typo. */
function dateKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [y, m, d] = trimmed.split("-").map(Number);
  const at = new Date(y, (m ?? 1) - 1, d ?? 1, 12);
  return at.getFullYear() === y && at.getMonth() === (m ?? 1) - 1 && at.getDate() === d
    ? trimmed
    : null;
}

/** Builds an AgentAction field by field from the proposal, or null when the verb or required fields fail. */
export function shapeAction(raw: unknown): AgentAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  if (typeof a.type !== "string" || !VERBS.has(a.type)) return null;
  switch (a.type as AgentAction["type"]) {
    case "log_meal": {
      const slot = canonicalSlot(a.slot);
      const mealText = text(a.text, 120);
      if (!slot || !mealText) return null;
      const kcal = clampNum(a.kcal, 0, 5000);
      return { type: "log_meal", slot, text: mealText, kcal: kcal == null ? null : Math.round(kcal) };
    }
    case "log_water": {
      const ml = clampNum(a.ml, 1, 5000);
      return ml == null ? null : { type: "log_water", ml: Math.round(ml) };
    }
    case "log_weight": {
      const kg = clampNum(a.kg, 20, 400);
      return kg == null ? null : { type: "log_weight", kg: Math.round(kg * 10) / 10 };
    }
    case "log_sleep": {
      const hours = clampNum(a.hours, 0, 24);
      return hours == null ? null : { type: "log_sleep", hours: Math.round(hours * 10) / 10 };
    }
    case "set_profile": {
      const field = text(a.field, 40);
      if (!field || !PROFILE_FIELDS.has(field)) return null;
      const value = profileValue(field, a.value);
      return value === null ? null : { type: "set_profile", field, value };
    }
    case "set_targets": {
      const calories = clampNum(a.calories, 800, 6000);
      const protein = clampNum(a.protein, 0, 500);
      const carbs = clampNum(a.carbs, 0, 900);
      const fat = clampNum(a.fat, 0, 400);
      if (calories == null && protein == null && carbs == null && fat == null) return null;
      const rounded = (n: number | null) => (n == null ? null : Math.round(n));
      return {
        type: "set_targets",
        calories: rounded(calories),
        protein: rounded(protein),
        carbs: rounded(carbs),
        fat: rounded(fat),
      };
    }
    case "plan": {
      const planText = text(a.text, 4000);
      return planText ? { type: "plan", text: planText } : null;
    }
    case "remove_meal": {
      const id = text(a.id, 128);
      return id ? { type: "remove_meal", id } : null;
    }
    case "update_meal": {
      const id = text(a.id, 128);
      if (!id) return null;
      const title = text(a.title, 80);
      const kcal = clampNum(a.kcal, 0, 5000);
      const protein = clampNum(a.protein, 0, 500);
      const carbs = clampNum(a.carbs, 0, 500);
      const fat = clampNum(a.fat, 0, 400);
      if (title == null && kcal == null && protein == null && carbs == null && fat == null) {
        return null;
      }
      const rounded = (n: number | null) => (n == null ? null : Math.round(n));
      return {
        type: "update_meal",
        id,
        title,
        kcal: rounded(kcal),
        protein: rounded(protein),
        carbs: rounded(carbs),
        fat: rounded(fat),
      };
    }
    case "move_meal": {
      const id = text(a.id, 128);
      if (!id) return null;
      const date = a.date == null ? null : dateKey(a.date);
      if (a.date != null && date == null) return null;
      const slot = a.slot == null ? null : canonicalSlot(a.slot);
      if (a.slot != null && slot == null) return null;
      if (!date && !slot) return null;
      return { type: "move_meal", id, date, slot };
    }
    case "undo_last_meal":
      return { type: "undo_last_meal" };
    default:
      return null;
  }
}

/** Log ids are an internal handle, so they are stripped before a reply reaches a person. */
export function stripLogIds(text: string): string {
  return text
    .replace(/\s*\[(?=[^\]\s]*\d)[A-Za-z0-9_-]{4,}\]/g, "")
    .replace(/\s*\(\s*(?:log\s*)?id\s*[:=]\s*[A-Za-z0-9_-]{4,}\s*\)/gi, "")
    .replace(/\s*\[\s*(?:log\s*)?id\s*[:=]\s*[A-Za-z0-9_-]{4,}\]/gi, "")
    .replace(/\s*\b(?:log\s*)?id\s*[:=]\s*[A-Za-z0-9_-]{4,}\b/gi, "")
    .replace(/\s*\[(?:applied|dismissed)\]/gi, "")
    .replace(/\s+([.,!?;:])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** Appends a shaped action unless it duplicates one already kept. */
export function pushAction(out: AgentAction[], seen: Set<string>, shaped: AgentAction | null): void {
  if (!shaped) return;
  const key = JSON.stringify(shaped);
  if (seen.has(key)) return;
  seen.add(key);
  out.push(shaped);
}

const PROFILE_LABELS: Record<string, string> = {
  weightKg: "weight",
  heightCm: "height",
  age: "age",
  sex: "sex",
  activity: "activity level",
  goal: "goal",
  pace: "pace",
  diet: "diet",
  waterGoalMl: "water goal",
  sleepGoalHours: "sleep goal",
};

/** A profile value with its unit, e.g. "3000 ml" or "fat loss". */
function profileValueText(field: string, value: string | number): string {
  switch (field) {
    case "weightKg":
      return `${value} kg`;
    case "heightCm":
      return `${value} cm`;
    case "waterGoalMl":
      return `${value} ml`;
    case "sleepGoalHours":
      return `${value} hrs`;
    case "pace":
      return `${value} kg a week`;
    case "goal":
      return value === "fatloss" ? "fat loss" : value === "recomp" ? "recomposition" : "muscle gain";
    case "diet":
      return value === "nonveg" ? "non-veg" : String(value);
    default:
      return String(value);
  }
}

/** One proposed action as a plain English phrase. */
function proposalPhrase(a: AgentAction): string {
  switch (a.type) {
    case "log_meal":
      return `log ${a.slot.toLowerCase()}: ${a.text}${a.kcal ? ` (${a.kcal} kcal)` : ""}`;
    case "log_water":
      return `add ${a.ml} ml of water`;
    case "log_weight":
      return `save ${a.kg} kg`;
    case "log_sleep":
      return `save ${a.hours} hrs of sleep`;
    case "set_profile":
      return `update your ${PROFILE_LABELS[a.field] ?? a.field} to ${profileValueText(a.field, a.value)}`;
    case "set_targets": {
      const parts = [
        a.calories != null && `${a.calories} kcal`,
        a.protein != null && `${a.protein} g protein`,
        a.carbs != null && `${a.carbs} g carbs`,
        a.fat != null && `${a.fat} g fat`,
      ].filter(Boolean);
      return parts.length ? `update your targets to ${parts.join(", ")}` : "update your targets";
    }
    case "plan":
      return "replace your week with this plan";
    case "remove_meal":
      return "remove that meal";
    case "update_meal":
      return `update that meal${a.kcal != null ? ` to ${a.kcal} kcal` : ""}`;
    case "move_meal": {
      const where =
        a.slot && a.date
          ? ` to ${a.slot} on ${a.date}`
          : a.slot
            ? ` to ${a.slot}`
            : a.date
              ? ` to ${a.date}`
              : "";
      return `move that meal${where}`;
    }
    case "undo_last_meal":
      return "undo the last meal";
  }
}

/** The reply shown with proposals: always an instruction to Apply, never a claim that it happened. */
export function proposalReply(actions: AgentAction[]): string {
  const phrases = actions.map(proposalPhrase);
  const list =
    phrases.length > 1
      ? `${phrases.slice(0, -1).join(", ")} and ${phrases[phrases.length - 1]}`
      : (phrases[0] ?? "");
  return `Tap Apply to ${list}.`;
}

/** Every proposed action in order, exact duplicates dropped, at most four. */
function collectActions(o: Record<string, unknown>): AgentAction[] {
  const raw = Array.isArray(o.actions) ? o.actions : [];
  const out: AgentAction[] = [];
  const seen = new Set<string>();
  for (const candidate of [...raw, o.action]) {
    pushAction(out, seen, shapeAction(candidate));
    if (out.length === 4) break;
  }
  return out;
}

/** Clamps reported foods to the portion units and limits. */
export function shapeItems(raw: unknown): AiItem[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
    .map((i) => ({
      name: String(i.name ?? "").slice(0, 80),
      unit: (UNITS as readonly string[]).includes(String(i.unit))
        ? (String(i.unit) as AiItem["unit"])
        : "piece",
      qty: Math.min(Math.max(Number(i.qty) || 1, 0.25), 2000),
      confidence: Math.min(Math.max(Number(i.confidence) || 0, 0), 1),
      est_kcal:
        i.est_kcal == null || !Number.isFinite(Number(i.est_kcal))
          ? null
          : Math.min(Math.max(Math.round(Number(i.est_kcal)), 0), 5000),
    }))
    .filter((i) => i.name)
    .slice(0, 12);
}

/** Pulls the first JSON object out of prose or fences, then shapes the whole answer. */
export function shapeAnswer(raw: string): AssistantAnswer | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const o = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const actions = collectActions(o);
    return {
      reply: actions.length
        ? proposalReply(actions)
        : stripLogIds(String(o.reply ?? "")).slice(0, 600),
      items: shapeItems(o.items),
      action: actions[0] ?? null,
      actions,
      notes: String(o.notes ?? "").slice(0, 400),
    };
  } catch {
    return null;
  }
}
