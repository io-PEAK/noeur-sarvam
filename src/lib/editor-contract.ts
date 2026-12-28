import { SLOTS, type Slot } from "../data/slots";

/** Editor operating modes; the worker enforces the same binding per session. */
export type EditorMode = "general" | "diet" | "workout";

export const EDITOR_UNITS = ["g", "kg", "ml", "piece", "katori", "cup", "plate", "glass", "serving"] as const;
export type EditorUnit = (typeof EDITOR_UNITS)[number];

/** Every editor action type the voice bridge may carry; anything else is rejected. */
export const EDITOR_ACTION_TYPES = [
  "navigate_day", "navigate_meal", "search_food", "select_food_result",
  "add_food", "update_food", "remove_food", "move_food", "copy_meal", "copy_day",
  "search_exercises", "select_exercise_result", "add_exercise", "update_exercise",
  "remove_exercise", "reorder_exercise", "set_workout_rest", "rename_workout",
  "copy_workout", "get_plan_summary", "get_editor_context", "clear_search", "undo", "redo",
  "save_plan", "confirm_action",
] as const;
export type EditorActionType = (typeof EDITOR_ACTION_TYPES)[number];

const DIET_ACTIONS: readonly EditorActionType[] = [
  "navigate_day", "navigate_meal", "search_food", "select_food_result", "add_food",
  "update_food", "remove_food", "move_food", "copy_meal", "copy_day",
  "get_plan_summary", "get_editor_context", "clear_search", "undo", "redo", "save_plan", "confirm_action",
];
const WORKOUT_ACTIONS: readonly EditorActionType[] = [
  "navigate_day", "search_exercises", "select_exercise_result", "add_exercise",
  "update_exercise", "remove_exercise", "reorder_exercise", "set_workout_rest",
  "rename_workout", "copy_workout", "get_plan_summary", "get_editor_context", "clear_search",
  "undo", "redo", "save_plan", "confirm_action",
];

/** Tools allowed per mode; general conversation gets no editor tools at all. */
export const EDITOR_MODE_ACTIONS: Record<EditorMode, readonly EditorActionType[]> = {
  general: ["get_plan_summary", "get_editor_context"],
  diet: DIET_ACTIONS,
  workout: WORKOUT_ACTIONS,
};

export function editorActionAllowed(mode: EditorMode, type: string): boolean {
  return (EDITOR_MODE_ACTIONS[mode] as readonly string[]).includes(type);
}

/** Actions that overwrite existing content and need in-app confirmation first. */
export const DESTRUCTIVE_BULK_ACTIONS: readonly EditorActionType[] = [
  "copy_day", "copy_meal", "copy_workout", "set_workout_rest",
];

export interface EditorAction {
  type: EditorActionType;
  day?: number;
  fromDay?: number;
  toDay?: number;
  toIndex?: number;
  slot?: Slot;
  toSlot?: Slot;
  query?: string;
  name?: string;
  newName?: string;
  id?: string;
  position?: number;
  qty?: number;
  unit?: EditorUnit;
  sets?: number;
  /** A single count (12) or a range as a string ("8–15", "30–60 sec"). */
  reps?: number | string;
  weight?: number;
  durationMin?: number;
  details?: string;
  direction?: "up" | "down";
  rest?: boolean;
  title?: string;
  group?: string;
  confirmationId?: string;
  confirm?: boolean;
}

const FIELDS: Record<string, readonly string[]> = {
  navigate_day: ["type", "day"],
  navigate_meal: ["type", "slot", "day"],
  search_food: ["type", "query", "slot", "day"],
  select_food_result: ["type", "position", "name"],
  add_food: ["type", "name", "slot", "day", "qty", "unit"],
  update_food: ["type", "id", "name", "newName", "qty", "unit", "day"],
  remove_food: ["type", "id", "name", "day"],
  move_food: ["type", "id", "name", "toSlot", "toDay", "day"],
  copy_meal: ["type", "fromDay", "slot", "toDay", "confirm"],
  copy_day: ["type", "fromDay", "toDay", "confirm"],
  search_exercises: ["type", "query"],
  select_exercise_result: ["type", "position", "name", "day"],
  add_exercise: ["type", "name", "day", "sets", "reps", "weight", "durationMin", "details", "group"],
  update_exercise: ["type", "id", "name", "newName", "sets", "reps", "weight", "durationMin", "details", "day"],
  remove_exercise: ["type", "id", "name", "day"],
  reorder_exercise: ["type", "id", "name", "toIndex", "direction", "day"],
  set_workout_rest: ["type", "rest", "day", "confirm"],
  rename_workout: ["type", "title", "day"],
  copy_workout: ["type", "fromDay", "toDay", "confirm"],
  get_plan_summary: ["type", "day"],
  get_editor_context: ["type"],
  clear_search: ["type"],
  undo: ["type"],
  redo: ["type"],
  save_plan: ["type"],
  confirm_action: ["type", "confirmationId", "confirm"],
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.trim().length >= 1 && v.trim().length <= max ? v.trim() : undefined;
/** Numbers arrive as numbers or as the numeric strings a model writes ("150"). */
const num = (v: unknown, min: number, max: number, integer = false): number | undefined => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) return undefined;
  return integer ? (Number.isInteger(n) ? n : undefined) : n;
};

/** Booleans sometimes arrive as the words a model typed ("true", "False"). */
const boolOf = (v: unknown): boolean | undefined => {
  if (typeof v === "boolean") return v;
  if (typeof v === "string" && /^(true|false)$/i.test(v.trim())) return v.trim().toLowerCase() === "true";
  return undefined;
};

/** Unit spellings a model says out loud, mapped onto the stored enum. */
const UNIT_ALIASES: Record<string, EditorUnit> = {
  gm: "g", gms: "g", gram: "g", grams: "g",
  kgs: "kg", kilo: "kg", kilos: "kg", kilogram: "kg", kilograms: "kg",
  millilitre: "ml", millilitres: "ml", milliliter: "ml", milliliters: "ml",
  pc: "piece", pcs: "piece", pieces: "piece",
  katoris: "katori", bowl: "katori", bowls: "katori",
  cups: "cup", plates: "plate", glasses: "glass",
  servings: "serving", serve: "serving",
};

/** Strict schema check: unknown actions, unknown fields and bad values all reject. */
export function validateEditorAction(raw: unknown): EditorAction | null {
  if (!isRecord(raw) || typeof raw.type !== "string") return null;
  // Models often send null for optional arguments; treat those as absent.
  const src: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") return null;
    if (v !== null && v !== undefined) src[k] = v;
  }
  const type = src.type as EditorActionType;
  const allowed = FIELDS[type];
  if (!allowed || !(EDITOR_ACTION_TYPES as readonly string[]).includes(type)) return null;
  for (const key of Object.keys(src)) if (!allowed.includes(key)) return null;

  const slotOf = (v: unknown): Slot | undefined => {
    if (typeof v !== "string") return undefined;
    const key = v.trim().toLowerCase();
    return SLOTS.find((s) => s.toLowerCase() === key);
  };
  const unitOf = (v: unknown): EditorUnit | undefined => {
    if (typeof v !== "string") return undefined;
    const key = v.trim().toLowerCase();
    if ((EDITOR_UNITS as readonly string[]).includes(key)) return key as EditorUnit;
    return UNIT_ALIASES[key];
  };

  const out: Record<string, unknown> = { type };
  let bad = false;
  const take = (field: string, value: unknown, ok: boolean) => {
    if (!ok) bad = true;
    else if (value !== undefined) out[field] = value;
  };
  const takeNum = (field: string, min: number, max: number, integer = false) => {
    if (src[field] === undefined) return;
    const v = num(src[field], min, max, integer);
    take(field, v, v !== undefined);
  };
  const takeStr = (field: string, max: number) => {
    if (src[field] === undefined) return;
    const v = str(src[field], max);
    take(field, v, v !== undefined);
  };

  for (const dayField of ["day", "fromDay", "toDay"] as const) takeNum(dayField, 0, 6, true);
  takeNum("toIndex", 1, 50, true);
  if (src.slot !== undefined) take("slot", slotOf(src.slot), slotOf(src.slot) !== undefined);
  if (src.toSlot !== undefined) take("toSlot", slotOf(src.toSlot), slotOf(src.toSlot) !== undefined);
  if (src.unit !== undefined) take("unit", unitOf(src.unit), unitOf(src.unit) !== undefined);
  takeNum("qty", 0.01, 5000);
  takeNum("sets", 1, 20, true);
  if (src.reps !== undefined) {
    if (typeof src.reps === "number") {
      const v = num(src.reps, 1, 500, true);
      take("reps", v, v !== undefined);
    } else if (typeof src.reps === "string") {
      const normalized = src.reps
        .trim()
        .replace(/\s*(?:-|–|—|\bto\b)\s*/i, "–")
        .replace(/\s+/g, " ");
      const ok = /^\d{1,3}(?:–\d{1,3})?(?:\s?(?:sec|secs|seconds|min|mins|minutes))?$/i.test(normalized);
      take("reps", ok ? normalized : undefined, ok);
    } else {
      take("reps", undefined, false);
    }
  }
  takeNum("weight", 0, 500);
  takeNum("durationMin", 1, 600);
  takeNum("position", 1, 24, true);
  takeStr("query", 80);
  takeStr("name", 80);
  takeStr("newName", 80);
  takeStr("title", 60);
  takeStr("group", 40);
  takeStr("details", 80);
  takeStr("id", 160);
  takeStr("confirmationId", 80);
  if (src.direction !== undefined) {
    const ok = src.direction === "up" || src.direction === "down";
    take("direction", ok ? src.direction : undefined, ok);
  }
  if (src.rest !== undefined) {
    // Some agents send the flag as the string "true" / "False"; read those as booleans.
    const flag = boolOf(src.rest);
    take("rest", flag, flag !== undefined);
  }
  if (src.confirm !== undefined) take("confirm", src.confirm, typeof src.confirm === "boolean");
  if (bad) return null;

  const a = out as unknown as EditorAction;
  const required: Partial<Record<EditorActionType, (keyof EditorAction)[]>> = {
    navigate_day: ["day"], navigate_meal: ["slot"], search_food: ["query"],
    add_food: ["name"], copy_meal: ["fromDay", "slot", "toDay"],
    copy_day: ["fromDay", "toDay"], search_exercises: ["query"],
    add_exercise: ["name"], set_workout_rest: ["rest"], rename_workout: ["title"],
    copy_workout: ["fromDay", "toDay"], confirm_action: ["confirmationId"],
  };
  for (const f of required[type] ?? []) if (a[f] === undefined) return null;
  if (type === "select_food_result" && a.position === undefined && a.name === undefined) return null;
  if (type === "select_exercise_result" && a.position === undefined && a.name === undefined) return null;
  if (type === "reorder_exercise" && a.toIndex === undefined && a.direction === undefined) return null;
  if ((type === "update_food" || type === "remove_food") && a.id === undefined && a.name === undefined) return null;
  if ((type === "update_exercise" || type === "remove_exercise") && a.id === undefined && a.name === undefined) return null;
  if (type === "move_food" && ((a.id === undefined && a.name === undefined) || (a.toSlot === undefined && a.toDay === undefined))) return null;
  return a;
}
