import { newId, type PlanDay, type PlanExercise, type PlanMeal, type PlanWorkout } from "@/data/plan";
import { SLOTS, type Slot } from "@/data/slots";
import { searchIndianFoods } from "@/data/indian-foods";
import { searchExercises } from "@/data/exercise-library";
import { splitFoods } from "@/lib/foods";
import { parseQuery } from "@/lib/portion";
import { estimateFood, estimateMeal } from "@/lib/nutrition-estimator";
import { mealItemId } from "@/lib/meal-items";
import { workoutItems, exerciseLabel } from "@/lib/workout-items";
import {
  editorActionAllowed,
  type EditorAction,
  type EditorMode,
} from "@/lib/editor-contract";

export interface EditorActionContext {
  mode: EditorMode;
  drafts: PlanDay[];
  index: number;
  slot: Slot;
  foodResults: string[];
  exerciseResults: string[];
  /** Id of the item the most recent add created, so "remove that" lands on it. */
  lastAddedId?: string;
}

export interface EditorActionResult {
  ok: boolean;
  message: string;
  stateChanged: boolean;
  drafts?: PlanDay[];
  navigate?: { day?: number; slot?: Slot };
  searchFood?: { query: string; slot: Slot };
  searchExercises?: { query: string };
  highlight?: { day: number; slot?: Slot; text: string };
  needsConfirmation?: { preview: string; action: EditorAction };
  /** Set by add_* so the next "remove that" knows exactly which item is the newest. */
  addedId?: string;
}

const fail = (message: string): EditorActionResult => ({ ok: false, message, stateChanged: false });
const done = (message: string, extra: Partial<EditorActionResult> = {}): EditorActionResult => ({
  ok: true,
  message,
  stateChanged: false,
  ...extra,
});

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const dayName = (i: number) => WEEKDAYS[i] ?? "that day";
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function withDay(drafts: PlanDay[], dayIndex: number, fn: (d: PlanDay) => PlanDay): PlanDay[] {
  return drafts.map((d, i) => (i === dayIndex ? fn(d) : d));
}

function mealOf(day: PlanDay, slot: Slot): PlanMeal | undefined {
  return day.meals.find((m) => m.slot === slot);
}

function writeSlot(day: PlanDay, slot: Slot, text: string): PlanDay {
  const exists = day.meals.some((m) => m.slot === slot);
  const meals = exists
    ? day.meals.map((m) => (m.slot === slot ? { ...m, text } : m))
    : [...day.meals, { id: newId(), slot, text }];
  return { ...day, meals: meals.filter((m) => m.text.trim() || m.userKcal) };
}

interface FoodHit {
  dayIndex: number;
  slot: Slot;
  index: number;
  text: string;
  mealId: string;
}

/** "that one" means the item the last add created, else the only match on the day that is open. */
function preferHit<T>(
  ctx: EditorActionContext,
  hits: T[],
  dayOf: (hit: T) => number,
  idOf: (hit: T) => string | undefined,
  sameDay = false,
): T | undefined {
  const recent = ctx.lastAddedId ? hits.find((hit) => idOf(hit) === ctx.lastAddedId) : undefined;
  if (recent) return recent;
  if (!sameDay) return undefined;
  const here = hits.filter((hit) => dayOf(hit) === ctx.index);
  return here.length === 1 ? here[0] : undefined;
}

function findFood(
  ctx: EditorActionContext,
  forcedDay: number | undefined,
  id: string | undefined,
  name: string | undefined,
): FoodHit | EditorActionResult {
  const days = forcedDay !== undefined ? [forcedDay] : ctx.drafts.map((_, i) => i);
  if (id) {
    for (const di of days) {
      for (const meal of ctx.drafts[di]?.meals ?? []) {
        const foods = splitFoods(meal.text);
        const at = foods.findIndex((text, index) => mealItemId(meal.id, index, text) === id);
        if (at >= 0) return { dayIndex: di, slot: meal.slot, index: at, text: foods[at], mealId: meal.id };
      }
    }
    return fail("That food item no longer exists in the draft. Ask again with its name.");
  }
  const needle = (name ?? "").toLowerCase();
  const hits: FoodHit[] = [];
  for (const di of days) {
    for (const meal of ctx.drafts[di]?.meals ?? []) {
      splitFoods(meal.text).forEach((text, index) => {
        if (text.toLowerCase().includes(needle)) {
          hits.push({ dayIndex: di, slot: meal.slot, index, text, mealId: meal.id });
        }
      });
    }
  }
  if (!hits.length) return fail(`No food matching "${name}" is in the plan.`);
  if (hits.length > 1) {
    const preferred = preferHit(ctx, hits, (h) => h.dayIndex, (h) => mealItemId(h.mealId, h.index, h.text));
    if (preferred) return preferred;
    const where = [...new Set(hits.map((h) => `${dayName(h.dayIndex)} ${h.slot.toLowerCase()}`))].join(", ");
    return fail(`"${name}" matches more than one item (${where}). Say which day and meal.`);
  }
  return hits[0];
}

function exercisesOf(day: PlanDay, dayIndex: number): PlanExercise[] {
  return (
    day.workout?.exercises ??
    workoutItems(day.workout, dayIndex).map((i) => ({ id: i.id, text: i.text, ...(i.group ? { group: i.group } : {}) }))
  );
}

interface ExerciseHit {
  dayIndex: number;
  index: number;
  exercise: PlanExercise;
}

function findExercise(
  ctx: EditorActionContext,
  forcedDay: number | undefined,
  id: string | undefined,
  name: string | undefined,
): ExerciseHit | EditorActionResult {
  const days = forcedDay !== undefined ? [forcedDay] : ctx.drafts.map((_, i) => i);
  const needle = (name ?? "").toLowerCase();
  const hits: ExerciseHit[] = [];
  for (const di of days) {
    const day = ctx.drafts[di];
    if (!day) continue;
    exercisesOf(day, di).forEach((ex, index) => {
      if (id ? ex.id === id : exerciseLabel(ex.text).name.toLowerCase().includes(needle) || ex.text.toLowerCase().includes(needle)) {
        hits.push({ dayIndex: di, index, exercise: ex });
      }
    });
  }
  if (!hits.length) return fail(id ? "That exercise no longer exists in the draft." : `No exercise matching "${name}" is in the workout.`);
  if (hits.length > 1) {
    const preferred = id ? undefined : preferHit(ctx, hits, (h) => h.dayIndex, (h) => h.exercise.id, true);
    if (preferred) return preferred;
    const where = [...new Set(hits.map((h) => dayName(h.dayIndex)))].join(", ");
    return fail(`"${name}" matches more than one exercise (${where}). Say which day.`);
  }
  return hits[0];
}

/** Rewrites one exercise line from a structured patch, keeping any free-text details. */
function exerciseText(
  exercise: PlanExercise,
  patch: { newName?: string; sets?: number; reps?: number | string; weight?: number; durationMin?: number; details?: string },
): string {
  const { name, details } = exerciseLabel(exercise.text);
  let rest = details.trim();
  let sets = "";
  let reps = "";
  const pair = /^(\d+)\s*(?:sets?\s*(?:of\s*|[×x✕]\s*)|[×x✕]\s*)(\S.*)$/i.exec(rest);
  const setsOnly = !pair ? /^(\d+)\s*sets?\b/i.exec(rest) : null;
  const repsOnly = !pair && !setsOnly ? /^([\d.\s–-]+)\s*reps?\b/i.exec(rest) : null;
  if (pair) {
    sets = pair[1];
    const [repPart, ...tail] = pair[2].split(",");
    reps = repPart.trim();
    rest = tail.join(",").trim();
  } else if (setsOnly) {
    sets = setsOnly[1];
    rest = rest.slice(setsOnly[0].length).replace(/^[\s,;]+/, "");
  } else if (repsOnly) {
    reps = repsOnly[1].trim();
    rest = rest.slice(repsOnly[0].length).replace(/^[\s,;]+/, "");
  }
  if (patch.sets !== undefined) sets = String(patch.sets);
  if (patch.reps !== undefined) reps = String(patch.reps);
  const weightRe = /(\d+(?:\.\d+)?)\s*kg\b/i;
  const durationRe = /(\d+(?:\.\d+)?)\s*min(?:ute)?s?\b/i;
  let weight = rest.match(weightRe)?.[1] ?? "";
  let duration = rest.match(durationRe)?.[1] ?? "";
  const strip = (re: RegExp) => {
    rest = rest.replace(re, "").replace(/\s{2,}/g, " ").replace(/^[\s,;]+|[\s,;]+$/g, "");
  };
  if (weight) strip(weightRe);
  if (duration) strip(durationRe);
  if (patch.weight !== undefined) weight = String(patch.weight);
  if (patch.durationMin !== undefined) duration = String(patch.durationMin);
  if (patch.details !== undefined) rest = patch.details.trim();
  const parts: string[] = [];
  if (sets && reps) parts.push(`${sets} × ${reps}`);
  else if (sets) parts.push(`${sets} sets`);
  else if (reps) parts.push(`${reps} reps`);
  if (weight) parts.push(`${weight} kg`);
  if (duration) parts.push(`${duration} min`);
  if (rest) parts.push(rest);
  const label = patch.newName ?? name;
  return parts.length ? `${label}: ${parts.join(", ")}` : label;
}

function dayHasFood(day: PlanDay | undefined): boolean {
  return !!day?.meals.some((m) => m.text.trim());
}
function dayHasWorkout(day: PlanDay | undefined): boolean {
  return !!day?.workout && (day.workout.exercises?.length ?? 0) > 0;
}

/** One day's nutrition totals from the estimator the editors themselves use. */
export function planSummaryForDay(day: PlanDay | undefined): { kcal: number; protein: number; meals: number; exercises: number } {
  if (!day) return { kcal: 0, protein: 0, meals: 0, exercises: 0 };
  let kcal = 0;
  let protein = 0;
  for (const meal of day.meals) {
    const est = estimateMeal(meal.text);
    if (est) {
      kcal += est.kcal;
      protein += est.protein;
    }
  }
  return { kcal: Math.round(kcal), protein: Math.round(protein), meals: day.meals.length, exercises: day.workout?.exercises?.length ?? 0 };
}

/** Applies one validated editor action; unknown or disallowed actions change nothing. */
export function applyEditorAction(action: EditorAction, ctx: EditorActionContext): EditorActionResult {
  if (!editorActionAllowed(ctx.mode, action.type)) {
    return fail(`${action.type} is not available in ${ctx.mode} mode.`);
  }
  const drafts = ctx.drafts;
  const index = action.day ?? ctx.index;
  const day = drafts[index] ?? { meals: [] };

  switch (action.type) {
    case "navigate_day": {
      if (action.day === undefined) return fail("Which day?");
      return done(index === ctx.index ? `Already on ${dayName(index)}.` : `Showing ${dayName(index)}.`, { navigate: { day: index } });
    }
    case "navigate_meal": {
      if (!action.slot) return fail("Which meal?");
      return done(`Showing ${action.slot.toLowerCase()} on ${dayName(index)}.`, { navigate: { day: index, slot: action.slot } });
    }
    case "search_food": {
      const slot = action.slot ?? ctx.slot;
      const results = searchIndianFoods(action.query ?? "", 8).map((f) => f.name);
      return done(
        results.length
          ? `Found ${results.length} foods for "${action.query}" in ${slot.toLowerCase()}: ${results.slice(0, 4).join(", ")}. Say a name or a number to add one.`
          : `No foods in the catalogue match "${action.query}".`,
        { searchFood: { query: action.query ?? "", slot }, navigate: { day: index, slot } },
      );
    }
    case "select_food_result": {
      const name = action.name ?? (action.position ? ctx.foodResults[action.position - 1] : undefined);
      if (!name) return fail("No search results are showing. Search for a food first.");
      return applyEditorAction({ type: "add_food", name, slot: ctx.slot, day: index }, ctx);
    }
    case "add_food": {
      const slot = action.slot ?? ctx.slot;
      const qtyText = action.qty !== undefined ? `${action.qty}${action.unit ? ` ${action.unit}` : ""} ` : "";
      const line = `${qtyText}${action.name ?? ""}`.trim();
      if (!line) return fail("What food should I add?");
      const foods = mealOf(day, slot) ? splitFoods(mealOf(day, slot)!.text) : [];
      const next = withDay(drafts, index, (d) => writeSlot(d, slot, foods.length ? `${foods.join(", ")}, ${line}` : line));
      const addedMeal = mealOf(next[index] ?? { meals: [] }, slot);
      // The app counts an item with no stated amount as one medium serving; say so in the reply
      // so the agent never has to guess (or invent) the quantity.
      const assumed = action.qty === undefined ? estimateFood(line) : null;
      const grams = assumed?.assumptions.grams;
      const assumedNote =
        action.qty !== undefined
          ? ""
          : assumed
            ? ` No amount was given, so it counts as one medium serving${grams ? ` (about ${Math.round(grams)} g, ${Math.round(assumed.kcal)} kcal)` : ` (${Math.round(assumed.kcal)} kcal)`}.`
            : " No amount was given, so it counts as one medium serving and the app estimates it.";
      return done(`Added ${line} to ${dayName(index)} ${slot.toLowerCase()}.${assumedNote}`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: index, slot },
        highlight: { day: index, slot, text: line },
        addedId: addedMeal ? mealItemId(addedMeal.id, foods.length, line) : undefined,
      });
    }
    case "update_food": {
      const hit = findFood(ctx, action.day, action.id, action.name);
      if ("ok" in hit) return hit;
      const foods = splitFoods(mealOf(drafts[hit.dayIndex], hit.slot)?.text ?? "");
      const line = foods[hit.index] ?? hit.text;
      let nextLine = line;
      if (action.qty !== undefined || action.unit !== undefined) {
        const parsed = parseQuery(line);
        const qty = action.qty ?? parsed.qty ?? 1;
        const unit = action.unit ?? (parsed.unit && parsed.unit !== "serving" ? parsed.unit : undefined);
        nextLine = `${qty}${unit ? ` ${unit}` : ""} ${parsed.text || line}`.trim();
      }
      if (action.newName) {
        const parsed = parseQuery(nextLine);
        const qtyPart = parsed.qty !== null ? String(parsed.qty) : "";
        const unitPart = parsed.unit && parsed.unit !== "serving" ? ` ${parsed.unit}` : "";
        nextLine = `${qtyPart}${unitPart} ${action.newName}`.trim();
      }
      if (nextLine === line) return fail("Nothing to change on that food.");
      foods[hit.index] = nextLine;
      const next = withDay(drafts, hit.dayIndex, (d) => writeSlot(d, hit.slot, foods.join(", ")));
      return done(`Updated ${line} to ${nextLine} on ${dayName(hit.dayIndex)} ${hit.slot.toLowerCase()}.`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: hit.dayIndex, slot: hit.slot },
        highlight: { day: hit.dayIndex, slot: hit.slot, text: nextLine },
      });
    }
    case "remove_food": {
      const hit = findFood(ctx, action.day, action.id, action.name);
      if ("ok" in hit) return hit;
      const foods = splitFoods(mealOf(drafts[hit.dayIndex], hit.slot)?.text ?? "").filter((_, i) => i !== hit.index);
      const next = withDay(drafts, hit.dayIndex, (d) => writeSlot(d, hit.slot, foods.join(", ")));
      return done(`Removed ${hit.text} from ${dayName(hit.dayIndex)} ${hit.slot.toLowerCase()}.`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: hit.dayIndex, slot: hit.slot },
      });
    }
    case "move_food": {
      const hit = findFood(ctx, action.day, action.id, action.name);
      if ("ok" in hit) return hit;
      const toDay = action.toDay ?? hit.dayIndex;
      const toSlot = action.toSlot ?? hit.slot;
      if (toDay === hit.dayIndex && toSlot === hit.slot) return fail(`${hit.text} is already in ${dayName(toDay)} ${toSlot.toLowerCase()}.`);
      const food = hit.text;
      let next = withDay(drafts, hit.dayIndex, (d) => {
        const foods = splitFoods(mealOf(d, hit.slot)?.text ?? "").filter((_, i) => i !== hit.index);
        return writeSlot(d, hit.slot, foods.join(", "));
      });
      next = withDay(next, toDay, (d) => {
        const foods = mealOf(d, toSlot) ? splitFoods(mealOf(d, toSlot)!.text) : [];
        return writeSlot(d, toSlot, foods.length ? `${foods.join(", ")}, ${food}` : food);
      });
      return done(`Moved ${food} to ${dayName(toDay)} ${toSlot.toLowerCase()}.`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: toDay, slot: toSlot },
        highlight: { day: toDay, slot: toSlot, text: food },
      });
    }
    case "copy_meal": {
      const fromDay = action.fromDay!;
      const toDay = action.toDay!;
      const slot = action.slot!;
      const meal = mealOf(drafts[fromDay] ?? { meals: [] }, slot);
      if (!meal || !meal.text.trim()) return fail(`${dayName(fromDay)} ${slot.toLowerCase()} is empty.`);
      const target = mealOf(drafts[toDay] ?? { meals: [] }, slot);
      if (target?.text.trim() && !action.confirm) {
        const preview = `Copy ${dayName(fromDay)} ${slot.toLowerCase()} over ${dayName(toDay)} ${slot.toLowerCase()}? This replaces what is there.`;
        return done(preview, { needsConfirmation: { preview, action } });
      }
      const copied: PlanMeal = { ...clone(meal), id: newId() };
      const next = withDay(drafts, toDay, (d) => ({ ...d, meals: [...d.meals.filter((m) => m.slot !== slot), copied] }));
      return done(`Copied ${dayName(fromDay)} ${slot.toLowerCase()} to ${dayName(toDay)}.`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: toDay, slot },
      });
    }
    case "copy_day": {
      const fromDay = action.fromDay!;
      const toDay = action.toDay!;
      const source = drafts[fromDay] ?? { meals: [] };
      if (fromDay === toDay) return fail("That is the same day.");
      if (!dayHasFood(source) && !dayHasWorkout(source)) return fail(`${dayName(fromDay)} is empty.`);
      const target = drafts[toDay];
      if ((dayHasFood(target) || dayHasWorkout(target)) && !action.confirm) {
        return done(`Copy ${dayName(fromDay)} over ${dayName(toDay)}? This replaces ${dayName(toDay)}'s meals and workout.`, {
          needsConfirmation: { preview: `Copy ${dayName(fromDay)} over ${dayName(toDay)}?`, action },
        });
      }
      const copiedDay: PlanDay = {
        meals: source.meals.map((m) => ({ ...clone(m), id: newId() })),
        workout: source.workout
          ? { ...clone(source.workout), exercises: source.workout.exercises?.map((e) => ({ ...clone(e), id: newId() })) }
          : undefined,
      };
      const next = drafts.map((d, i) => (i === toDay ? copiedDay : d));
      return done(`Copied ${dayName(fromDay)} to ${dayName(toDay)}.`, { drafts: next, stateChanged: true, navigate: { day: toDay } });
    }
    case "search_exercises": {
      const results = searchExercises(action.query ?? "", 8).map((e) => e.name);
      return done(
        results.length
          ? `Found ${results.length} exercises for "${action.query}": ${results.slice(0, 4).join(", ")}. Say a name or a number to add one.`
          : `No exercises in the catalogue match "${action.query}".`,
        { searchExercises: { query: action.query ?? "" } },
      );
    }
    case "select_exercise_result": {
      const name = action.name ?? (action.position ? ctx.exerciseResults[action.position - 1] : undefined);
      if (!name) return fail("No exercise results are showing. Search for an exercise first.");
      return applyEditorAction({ type: "add_exercise", name, day: index }, ctx);
    }
    case "add_exercise": {
      const name = (action.name ?? "").trim();
      if (!name) return fail("Which exercise should I add?");
      const textExercise: PlanExercise = { id: newId(), text: exerciseText({ id: "", text: name }, action) };
      if (action.group) textExercise.group = action.group;
      const duplicate = exercisesOf(day, index).find((e) => e.text.trim().toLowerCase() === textExercise.text.trim().toLowerCase());
      if (duplicate) {
        return done(`${duplicate.text} is already in ${dayName(index)} workout.`, {
          navigate: { day: index },
          highlight: { day: index, text: duplicate.text },
          addedId: duplicate.id,
        });
      }
      const next = withDay(drafts, index, (d) => {
        const list = [...exercisesOf(d, index), textExercise];
        let title = d.workout ? d.workout.title : (action.group ?? "");
        if (!title.trim() && list[0]?.group) title = list[0].group;
        const workout: PlanWorkout = { ...(d.workout ?? { title }), title, exercises: list };
        return { ...d, workout };
      });
      return done(`Added ${textExercise.text} to ${dayName(index)} workout.`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: index },
        highlight: { day: index, text: textExercise.text },
        addedId: textExercise.id,
      });
    }
    case "update_exercise": {
      const hit = findExercise(ctx, action.day, action.id, action.name);
      if ("ok" in hit) return hit;
      const newText = exerciseText(hit.exercise, action);
      if (newText === hit.exercise.text) return fail("Nothing to change on that exercise.");
      const next = withDay(drafts, hit.dayIndex, (d) => {
        const list = exercisesOf(d, hit.dayIndex).map((e) => (e.id === hit.exercise.id ? { ...e, text: newText } : e));
        return { ...d, workout: { ...(d.workout ?? { title: "" }), exercises: list } };
      });
      return done(`Updated ${hit.exercise.text} to ${newText} on ${dayName(hit.dayIndex)}.`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: hit.dayIndex },
        highlight: { day: hit.dayIndex, text: newText },
      });
    }
    case "remove_exercise": {
      const hit = findExercise(ctx, action.day, action.id, action.name);
      if ("ok" in hit) return hit;
      const next = withDay(drafts, hit.dayIndex, (d) => {
        const list = exercisesOf(d, hit.dayIndex).filter((e) => e.id !== hit.exercise.id);
        return { ...d, workout: { ...(d.workout ?? { title: "" }), exercises: list } };
      });
      return done(`Removed ${hit.exercise.text} from ${dayName(hit.dayIndex)} workout.`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: hit.dayIndex },
      });
    }
    case "reorder_exercise": {
      const hit = findExercise(ctx, action.day, action.id, action.name);
      if ("ok" in hit) return hit;
      const list = exercisesOf(drafts[hit.dayIndex], hit.dayIndex);
      let to = action.toIndex !== undefined ? action.toIndex - 1 : hit.index;
      if (action.direction === "up") to = hit.index - 1;
      if (action.direction === "down") to = hit.index + 1;
      to = Math.max(0, Math.min(list.length - 1, to));
      if (to === hit.index) return fail(`${hit.exercise.text} is already there.`);
      const reordered = list.slice();
      const [moved] = reordered.splice(hit.index, 1);
      reordered.splice(to, 0, moved);
      const next = withDay(drafts, hit.dayIndex, (d) => ({ ...d, workout: { ...(d.workout ?? { title: "" }), exercises: reordered } }));
      return done(`Moved ${moved.text} to position ${to + 1} on ${dayName(hit.dayIndex)}.`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: hit.dayIndex },
        highlight: { day: hit.dayIndex, text: moved.text },
      });
    }
    case "set_workout_rest": {
      if (action.rest) {
        if (!day.workout) return done(`${dayName(index)} is already a rest day.`);
        if (dayHasWorkout(day) && !action.confirm) {
          return done(`Make ${dayName(index)} a rest day? This removes its workout (undo can bring it back).`, {
            needsConfirmation: { preview: `Make ${dayName(index)} a rest day?`, action },
          });
        }
        const next = withDay(drafts, index, (d) => ({ ...d, workout: undefined }));
        return done(`${dayName(index)} is now a rest day.`, { drafts: next, stateChanged: true, navigate: { day: index } });
      }
      if (day.workout) return done(`${dayName(index)} already has a workout.`);
      const next = withDay(drafts, index, (d) => ({ ...d, workout: { title: "", exercises: [] } }));
      return done(`Added a workout to ${dayName(index)}. Tell me the first exercise.`, {
        drafts: next,
        stateChanged: true,
        navigate: { day: index },
      });
    }
    case "rename_workout": {
      if (!day.workout) return fail(`${dayName(index)} has no workout to rename. Create one first.`);
      const title = action.title ?? "";
      const next = withDay(drafts, index, (d) => ({ ...d, workout: { ...d.workout!, title } }));
      return done(`Renamed ${dayName(index)} workout to "${title}".`, { drafts: next, stateChanged: true, navigate: { day: index } });
    }
    case "copy_workout": {
      const fromDay = action.fromDay!;
      const toDay = action.toDay!;
      const source = drafts[fromDay]?.workout;
      if (!source || !(source.exercises?.length)) return fail(`${dayName(fromDay)} has no workout to copy.`);
      if (fromDay === toDay) return fail("That is the same day.");
      const target = drafts[toDay];
      if (dayHasWorkout(target) && !action.confirm) {
        return done(`Copy ${dayName(fromDay)} workout over ${dayName(toDay)}? This replaces the current workout.`, {
          needsConfirmation: { preview: `Copy workout to ${dayName(toDay)}?`, action },
        });
      }
      const copied: PlanWorkout = { ...clone(source), exercises: source.exercises?.map((e) => ({ ...clone(e), id: newId() })) };
      const next = withDay(drafts, toDay, (d) => ({ ...d, workout: copied }));
      return done(`Copied ${dayName(fromDay)} workout to ${dayName(toDay)}.`, { drafts: next, stateChanged: true, navigate: { day: toDay } });
    }
    case "get_plan_summary": {
      const s = planSummaryForDay(day);
      return done(`${dayName(index)}: about ${s.kcal} kcal and ${s.protein} g protein across ${s.meals} meals, ${s.exercises} exercises.`);
    }
    case "get_editor_context":
      return done(`You are on ${dayName(ctx.index)}, ${ctx.slot.toLowerCase()}.`);
    case "undo":
    case "redo":
    case "confirm_action":
      return fail(`${action.type} is handled by the editor session, not the draft layer.`);
    default:
      return fail("Unknown editor action.");
  }
}

export { SLOTS };
