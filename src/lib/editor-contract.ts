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
  "copy_workout", "get_plan_summary", "get_editor_context", "undo", "redo",
  "confirm_action",
] as const;
export type EditorActionType = (typeof EDITOR_ACTION_TYPES)[number];

const DIET_ACTIONS: readonly EditorActionType[] = [
  "navigate_day", "navigate_meal", "search_food", "select_food_result", "add_food",
  "update_food", "remove_food", "move_food", "copy_meal", "copy_day",
  "get_plan_summary", "get_editor_context", "undo", "redo", "confirm_action",
];
const WORKOUT_ACTIONS: readonly EditorActionType[] = [
  "navigate_day", "search_exercises", "select_exercise_result", "add_exercise",
  "update_exercise", "remove_exercise", "reorder_exercise", "set_workout_rest",
  "rename_workout", "copy_workout", "get_plan_summary", "get_editor_context",
  "undo", "redo", "confirm_action",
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
  reps?: number;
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
  update_food: ["type", "id", "name", "newName", "qty", "unit"],
  remove_food: ["type", "id", "name"],
  move_food: ["type", "id", "name", "toSlot", "toDay"],
  copy_meal: ["type", "fromDay", "slot", "toDay", "confirm"],
  copy_day: ["type", "fromDay", "toDay", "confirm"],
  search_exercises: ["type", "query"],
  select_exercise_result: ["type", "position", "name", "day"],
  add_exercise: ["type", "name", "day", "sets", "reps", "weight", "durationMin", "details", "group"],
  update_exercise: ["type", "id", "name", "newName", "sets", "reps", "weight", "durationMin", "details"],
  remove_exercise: ["type", "id", "name"],
  reorder_exercise: ["type", "id", "name", "toIndex", "direction"],
  set_workout_rest: ["type", "rest", "day", "confirm"],
  rename_workout: ["type", "title", "day"],
  copy_workout: ["type", "fromDay", "toDay", "confirm"],
  get_plan_summary: ["type", "day"],
  get_editor_context: ["type"],
  undo: ["type"],
  redo: ["type"],
  confirm_action: ["type", "confirmationId", "confirm"],
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.trim().length >= 1 && v.trim().length <= max ? v.trim() : undefined;
const num = (v: unknown, min: number, max: number, integer = false): number | undefined => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) return undefined;
  return integer ? (Number.isInteger(v) ? v : undefined) : v;
};

/** Strict schema check: unknown actions, unknown fields and bad values all reject. */
export function validateEditorAction(raw: unknown): EditorAction | null {
  if (!isRecord(raw) || typeof raw.type !== "string") return null;
  const type = raw.type as EditorActionType;
  const allowed = FIELDS[type];
  if (!allowed || !(EDITOR_ACTION_TYPES as readonly string[]).includes(type)) return null;
  for (const key of Object.keys(raw)) if (!allowed.includes(key)) return null;

  const slotOf = (v: unknown): Slot | undefined =>
    typeof v === "string" && (SLOTS as readonly string[]).includes(v) ? (v as Slot) : undefined;
  const unitOf = (v: unknown): EditorUnit | undefined =>
    typeof v === "string" && (EDITOR_UNITS as readonly string[]).includes(v) ? (v as EditorUnit) : undefined;

  const out: Record<string, unknown> = { type };
  let bad = false;
  const take = (field: string, value: unknown, ok: boolean) => {
    if (!ok) bad = true;
    else if (value !== undefined) out[field] = value;
  };
  const takeNum = (field: string, min: number, max: number, integer = false) => {
    if (raw[field] === undefined) return;
    const v = num(raw[field], min, max, integer);
    take(field, v, v !== undefined);
  };
  const takeStr = (field: string, max: number) => {
    if (raw[field] === undefined) return;
    const v = str(raw[field], max);
    take(field, v, v !== undefined);
  };

  for (const dayField of ["day", "fromDay", "toDay"] as const) takeNum(dayField, 0, 6, true);
  takeNum("toIndex", 1, 50, true);
  if (raw.slot !== undefined) take("slot", slotOf(raw.slot), slotOf(raw.slot) !== undefined);
  if (raw.toSlot !== undefined) take("toSlot", slotOf(raw.toSlot), slotOf(raw.toSlot) !== undefined);
  if (raw.unit !== undefined) take("unit", unitOf(raw.unit), unitOf(raw.unit) !== undefined);
  takeNum("qty", 0.01, 5000);
  takeNum("sets", 1, 20, true);
  takeNum("reps", 1, 500, true);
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
  if (raw.direction !== undefined) {
    const ok = raw.direction === "up" || raw.direction === "down";
    take("direction", ok ? raw.direction : undefined, ok);
  }
  if (raw.rest !== undefined) take("rest", raw.rest, typeof raw.rest === "boolean");
  if (raw.confirm !== undefined) take("confirm", raw.confirm, typeof raw.confirm === "boolean");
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
