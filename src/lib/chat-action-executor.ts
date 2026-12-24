import type { AgentAction } from "@/lib/assistant-contract";
import type { CustomFoodInput, LogEdit, PlannedMeal, RemovedMeal } from "@/data/nutrition-context";
import type { Plan } from "@/data/plan";
import type { UserProfile } from "@/data/profile";
import { SLOTS, slotForNow } from "@/data/slots";
import { estimateMeal } from "@/lib/nutrition-estimator";
import { parsePlanText, planNameFromText, planStats, type PlanStats } from "@/lib/plan-parser";

/** One checklist row of a plan apply, before the chat marks its state. */
export interface PlanStepDraft {
  label: string;
  doneLabel: string;
  count?: string;
}

export type PlanStepState = "waiting" | "active" | "done";

export interface PlanStep extends PlanStepDraft {
  state: PlanStepState;
}

/** Every diary write the executor may make; the chat supplies the real hook-backed ports. */
export interface ExecutorPorts {
  logWater: (ml: number) => void;
  removeWater: (ml: number) => void;
  logWeight: (kg: number) => void;
  todayWeight: number | null;
  removeWeightToday: () => void;
  logSleep: (dateKey: string, hours: number) => void;
  sleepFor: (date: string) => number | null;
  removeSleepToday: () => void;
  todayKey: () => string;
  today: string;
  logCustomFood: (input: CustomFoodInput) => string | null;
  removeLoggedMeal: (id: string) => RemovedMeal | null;
  restoreLoggedMeal: (meal: RemovedMeal) => void;
  updateLoggedMeal: (id: string, patch: LogEdit) => void;
  moveLoggedMeals: (ids: string[], date: string, slot?: string) => void;
  saveProfile: (profile: UserProfile) => void;
  savePlan: (plan: Plan) => Promise<void>;
  clearPlan: () => void;
  findMeal: (id: string) => { meal: PlannedMeal; date: string } | null;
  mealsFor: (date: string) => PlannedMeal[];
  profile: UserProfile;
  plan: Plan | null;
  planSteps: (stats: PlanStats) => PlanStepDraft[];
  planSummary: (stats: PlanStats) => string;
}

/** Presentation side effects kept outside the executor so tests stay silent. */
export interface ExecutorHooks {
  success?: () => void;
  tick?: () => void;
  onPlanSteps?: (steps: PlanStep[]) => void;
  wait?: (ms: number) => Promise<void>;
  paceMs?: number;
}

/** What an apply replaced, handed back so the chat can offer Undo for it. */
export type UndoToken =
  | { kind: "plan"; plan: Plan | null }
  | { kind: "unlog"; id: string }
  | { kind: "restore"; removed: RemovedMeal }
  | { kind: "edit"; id: string; before: LogEdit }
  | { kind: "move"; id: string; date: string; slot?: string }
  | { kind: "unwater"; ml: number }
  | { kind: "unweight"; kg: number | null }
  | { kind: "unsleep"; hours: number | null }
  | { kind: "profile"; before: UserProfile };

export interface ExecutedAction {
  summary?: string;
  undo?: UndoToken;
}

/** Runs one approved proposal through the ports; throws with a user-readable message on failure. */
export async function executeApprovedAction(
  a: AgentAction,
  ports: ExecutorPorts,
  hooks: ExecutorHooks = {},
): Promise<ExecutedAction> {
  const success = () => hooks.success?.();
  if (a.type === "log_water") {
    ports.logWater(a.ml);
    success();
    return { undo: { kind: "unwater", ml: a.ml } };
  }
  else if (a.type === "log_weight") {
    const before = ports.todayWeight;
    ports.logWeight(a.kg);
    success();
    return { undo: { kind: "unweight", kg: before } };
  } else if (a.type === "log_sleep") {
    const date = ports.todayKey();
    const before = ports.sleepFor(date);
    ports.logSleep(date, a.hours);
    success();
    return { undo: { kind: "unsleep", hours: before } };
  }
  else if (a.type === "log_meal") {
    // The model gives energy and a meal name, not macros; scale the local estimate's split to it.
    const estimate = estimateMeal(a.text);
    const kcal = a.kcal && a.kcal > 0 ? a.kcal : (estimate?.kcal ?? null);
    const scale = kcal && estimate && estimate.kcal > 0 ? kcal / estimate.kcal : 0;
    // A legacy slot would be stored but never shown; file it by the clock instead.
    const slot = (SLOTS as readonly string[]).includes(a.slot) ? a.slot : slotForNow();
    const logId = ports.logCustomFood({
      title: a.text,
      slot,
      kcal: kcal ?? 0,
      protein: kcal ? Math.round((estimate?.protein ?? 0) * scale) : 0,
      carbs: kcal ? Math.round((estimate?.carbs ?? 0) * scale) : 0,
      fat: kcal ? Math.round((estimate?.fat ?? 0) * scale) : 0,
      source: "manual",
    });
    success();
    return {
      summary: `Logged ${a.text}: ${Math.round(kcal ?? 0)} kcal.`,
      ...(logId ? { undo: { kind: "unlog", id: logId } as UndoToken } : {}),
    };
  } else if (a.type === "remove_meal") {
    const removed = ports.removeLoggedMeal(a.id);
    if (!removed) throw new Error("That entry isn’t in the diary anymore.");
    success();
    return {
      summary: `Removed ${removed.title}: ${Math.round(removed.kcal)} kcal.`,
      undo: { kind: "restore", removed },
    };
  } else if (a.type === "update_meal") {
    const found = ports.findMeal(a.id);
    if (!found) throw new Error("That entry isn’t in the diary anymore.");
    const before: LogEdit = {
      title: found.meal.title,
      kcal: found.meal.kcal,
      protein: found.meal.protein,
      carbs: found.meal.carbs,
      fat: found.meal.fat,
    };
    const nextKcal = a.kcal ?? before.kcal;
    const scale = before.kcal > 0 ? nextKcal / before.kcal : 1;
    // A new energy without a new split scales the macros the entry already has.
    const patch: LogEdit = {
      title: a.title ?? before.title,
      kcal: nextKcal,
      protein: a.protein ?? Math.round(before.protein * scale),
      carbs: a.carbs ?? Math.round(before.carbs * scale),
      fat: a.fat ?? Math.round(before.fat * scale),
    };
    ports.updateLoggedMeal(a.id, patch);
    success();
    return {
      summary: `Updated ${patch.title}: ${Math.round(patch.kcal)} kcal.`,
      undo: { kind: "edit", id: a.id, before },
    };
  } else if (a.type === "move_meal") {
    const found = ports.findMeal(a.id);
    if (!found) throw new Error("That entry isn’t in the diary anymore.");
    const date = a.date ?? found.date;
    const slot = a.slot ?? found.meal.label;
    ports.moveLoggedMeals([a.id], date, slot);
    success();
    return {
      summary: `Moved ${found.meal.title} to ${slot}, ${date}.`,
      undo: { kind: "move", id: a.id, date: found.date, slot: found.meal.label },
    };
  } else if (a.type === "undo_last_meal") {
    // The diary's own order is the truth; reversing the filed list would pick the wrong meal.
    const todaysMeals = ports.mealsFor(ports.today);
    const newest = todaysMeals[todaysMeals.length - 1];
    const removed = newest ? ports.removeLoggedMeal(newest.logId ?? newest.id) : null;
    if (!removed) throw new Error("There’s no meal logged today to undo.");
    success();
    return {
      summary: `Removed ${removed.title}: ${Math.round(removed.kcal)} kcal.`,
      undo: { kind: "restore", removed },
    };
  } else if (a.type === "set_profile") {
    ports.saveProfile({ ...ports.profile, [a.field]: a.value } as UserProfile);
    success();
    return { undo: { kind: "profile", before: ports.profile } };
  } else if (a.type === "set_targets") {
    // Only supplied fields are written; anything left null keeps its current value.
    ports.saveProfile({
      ...ports.profile,
      ...(a.calories != null ? { targetCalories: Math.round(a.calories) } : {}),
      ...(a.protein != null ? { targetProtein: Math.round(a.protein) } : {}),
      ...(a.carbs != null ? { targetCarbs: Math.round(a.carbs) } : {}),
      ...(a.fat != null ? { targetFat: Math.round(a.fat) } : {}),
    });
    success();
    return { undo: { kind: "profile", before: ports.profile } };
  } else if (a.type === "plan") {
    const parsed = parsePlanText(a.text, planNameFromText(a.text), { estimated: true });
    if (!parsed.plan.days.some((d) => d.meals.length || d.workout)) {
      throw new Error("The plan did not contain any meals or workouts.");
    }
    const stats = planStats(parsed.plan);
    const planned = ports.planSteps(stats);
    const wait = hooks.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const pace = hooks.paceMs ?? 600;
    let steps: PlanStep[] = planned.map((s, i) => ({ ...s, state: i === 0 ? "active" : "waiting" }));
    hooks.onPlanSteps?.(steps);
    // The checklist is the truth about what is happening; the last step is the only write.
    for (let i = 0; i < planned.length; i++) {
      const startedAt = Date.now();
      if (i === planned.length - 1) await ports.savePlan(parsed.plan);
      hooks.tick?.();
      const left = pace - (Date.now() - startedAt);
      if (left > 0) await wait(left);
      steps = steps.map((s, j) =>
        j === i ? { ...s, state: "done" } : j === i + 1 ? { ...s, state: "active" } : s,
      );
      hooks.onPlanSteps?.(steps);
    }
    // Keep the last step visible briefly before the chat replaces it with the summary.
    await wait(350);
    success();
    return { summary: ports.planSummary(stats), undo: { kind: "plan", plan: ports.plan } };
  }
  success();
  return {};
}

/** Puts back whatever an executed action replaced, through the same ports. */
export function undoExecutedAction(token: UndoToken, ports: ExecutorPorts): void {
  switch (token.kind) {
    case "plan":
      if (token.plan) void ports.savePlan(token.plan);
      else ports.clearPlan();
      break;
    case "unlog":
      ports.removeLoggedMeal(token.id);
      break;
    case "restore":
      ports.restoreLoggedMeal(token.removed);
      break;
    case "edit":
      ports.updateLoggedMeal(token.id, token.before);
      break;
    case "move":
      ports.moveLoggedMeals([token.id], token.date, token.slot);
      break;
    case "unwater":
      ports.removeWater(token.ml);
      break;
    case "unweight":
      if (token.kg != null) ports.logWeight(token.kg);
      else ports.removeWeightToday();
      break;
    case "unsleep":
      if (token.hours != null) ports.logSleep(ports.todayKey(), token.hours);
      else ports.removeSleepToday();
      break;
    case "profile":
      ports.saveProfile(token.before);
      break;
  }
}
