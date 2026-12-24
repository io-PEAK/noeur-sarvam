import assert from "node:assert";
import {
  executeApprovedAction,
  undoExecutedAction,
  type ExecutorHooks,
  type ExecutorPorts,
} from "../../src/lib/chat-action-executor";
import type { AgentAction } from "../../src/lib/assistant-contract";
import { estimateMeal } from "../../src/lib/nutrition-estimator";
import { SLOTS } from "../../src/data/slots";
import type { CustomFoodInput, LogEdit, PlannedMeal, RemovedMeal } from "../../src/data/nutrition-context";
import type { Plan } from "../../src/data/plan";
import type { UserProfile } from "../../src/data/profile";

// The executor is the only write path for approved proposals; these pin its current behaviour:
// scaling, summaries, undo tokens, and error texts, with fake ports behind the seam.

const profile = { weightKg: 70, targetCalories: 2000, targetProtein: 100 } as unknown as UserProfile;
const oldPlan = { name: "Old" } as unknown as Plan;
const removedMeal = { id: "m1", title: "Dal", kcal: 420.4, protein: 18, carbs: 40, fat: 9 } as unknown as RemovedMeal;
const foundMeal = {
  meal: { id: "m1", logId: "m1", title: "Dal", kcal: 200, protein: 20, carbs: 8, fat: 4, label: "Lunch" },
  date: "2026-12-17",
} as unknown as { meal: PlannedMeal; date: string };

function harness() {
  const calls: string[] = [];
  const custom: CustomFoodInput[] = [];
  const updates: Array<{ id: string; patch: LogEdit }> = [];
  const moves: Array<{ ids: string[]; date: string; slot?: string }> = [];
  const profiles: UserProfile[] = [];
  const plans: Plan[] = [];
  const stepEvents: string[][] = [];
  const waits: number[] = [];
  let successes = 0;
  let ticks = 0;
  const state = {
    removeResult: removedMeal as RemovedMeal | null,
    found: foundMeal as { meal: PlannedMeal; date: string } | null,
    todaysMeals: [] as PlannedMeal[],
    logId: "new1" as string | null,
    todayWeight: null as number | null,
    sleepHours: null as number | null,
  };
  const ports: ExecutorPorts = {
    logWater: (ml) => calls.push(`water:${ml}`),
    removeWater: (ml) => calls.push(`unwater:${ml}`),
    logWeight: (kg) => calls.push(`weight:${kg}`),
    todayWeight: state.todayWeight,
    removeWeightToday: () => calls.push("unweight-today"),
    logSleep: (date, hours) => calls.push(`sleep:${date}:${hours}`),
    sleepFor: () => state.sleepHours,
    removeSleepToday: () => calls.push("unsleep-today"),
    todayKey: () => "2026-12-18",
    today: "2026-12-18",
    logCustomFood: (input) => {
      custom.push(input);
      return state.logId;
    },
    removeLoggedMeal: (id) => {
      calls.push(`remove:${id}`);
      return state.removeResult;
    },
    restoreLoggedMeal: (meal) => calls.push(`restore:${meal.id}`),
    updateLoggedMeal: (id, patch) => updates.push({ id, patch }),
    moveLoggedMeals: (ids, date, slot) => moves.push({ ids, date, slot }),
    saveProfile: (p) => profiles.push(p),
    savePlan: async (plan) => {
      plans.push(plan);
      calls.push("savePlan");
    },
    clearPlan: () => calls.push("clearPlan"),
    findMeal: () => state.found,
    mealsFor: () => state.todaysMeals,
    profile,
    plan: oldPlan,
    planSteps: () => [
      { label: "Read", doneLabel: "Read" },
      { label: "Save", doneLabel: "Saved" },
    ],
    planSummary: () => "summary!",
  };
  const hooks: ExecutorHooks = {
    success: () => {
      successes += 1;
    },
    tick: () => {
      ticks += 1;
    },
    wait: async (ms) => {
      waits.push(ms);
    },
    paceMs: 600,
    onPlanSteps: (steps) => stepEvents.push(steps.map((s) => s.state)),
  };
  return {
    ports,
    hooks,
    calls,
    custom,
    updates,
    moves,
    profiles,
    plans,
    stepEvents,
    waits,
    state,
    counts: () => ({ successes, ticks }),
  };
}

const run = async (h: ReturnType<typeof harness>, a: AgentAction) =>
  executeApprovedAction(a, h.ports, h.hooks);

// Simple logs pass straight through, each carrying an undo token for what it replaced.
{
  const h = harness();
  assert.deepEqual(await run(h, { type: "log_water", ml: 250 }), { undo: { kind: "unwater", ml: 250 } });
  assert.deepEqual(await run(h, { type: "log_weight", kg: 72.5 }), { undo: { kind: "unweight", kg: null } });
  assert.deepEqual(await run(h, { type: "log_sleep", hours: 7 }), { undo: { kind: "unsleep", hours: null } });
  const weighed = harness();
  weighed.state.todayWeight = 71;
  weighed.ports.todayWeight = 71;
  assert.deepEqual(await run(weighed, { type: "log_weight", kg: 72 }), { undo: { kind: "unweight", kg: 71 } });
  const slept = harness();
  slept.ports.sleepFor = () => 6.5;
  assert.deepEqual(await run(slept, { type: "log_sleep", hours: 8 }), { undo: { kind: "unsleep", hours: 6.5 } });
  assert.deepEqual(h.calls, ["water:250", "weight:72.5", "sleep:2026-12-18:7"]);
  assert.equal(h.counts().successes, 3);
}

// log_meal at a stated kcal scales the local estimate's split to match.
{
  const h = harness();
  const estimate = estimateMeal("dal");
  assert.ok(estimate && estimate.kcal > 0, "fixture dish must price locally");
  const result = await run(h, { type: "log_meal", slot: "Lunch", text: "dal", kcal: 400 });
  const scale = 400 / estimate.kcal;
  assert.equal(h.custom[0].kcal, 400);
  assert.equal(h.custom[0].protein, Math.round(estimate.protein * scale));
  assert.equal(h.custom[0].slot, "Lunch");
  assert.equal(result.summary, "Logged dal: 400 kcal.");
  assert.deepEqual(result.undo, { kind: "unlog", id: "new1" });
}

// A legacy slot is filed by the clock, never stored under its own name.
{
  const h = harness();
  await run(h, { type: "log_meal", slot: "Mid-morning", text: "dal", kcal: 300 });
  assert.ok((SLOTS as readonly string[]).includes(h.custom[0].slot ?? ""), "filed under a canonical slot");
  assert.notEqual(h.custom[0].slot, "Mid-morning");
}

// No kcal from the model and none estimated: zeros logged, no undo without an id.
{
  const h = harness();
  h.state.logId = null;
  const result = await run(h, { type: "log_meal", slot: "Dinner", text: "zzzqqq unknown", kcal: null });
  assert.equal(h.custom[0].kcal, estimateMeal("zzzqqq unknown")?.kcal ?? 0);
  assert.equal(result.undo, undefined);
  assert.match(result.summary ?? "", /^Logged zzzqqq unknown: \d+ kcal\.$/);
}

// remove_meal: missing entry throws the diary error and offers nothing.
{
  const h = harness();
  h.state.removeResult = null;
  await assert.rejects(run(h, { type: "remove_meal", id: "m1" }), /isn’t in the diary/);
  const ok = harness();
  const result = await run(ok, { type: "remove_meal", id: "m1" });
  assert.equal(result.summary, "Removed Dal: 420 kcal.");
  assert.deepEqual(result.undo, { kind: "restore", removed: removedMeal });
}

// update_meal: a kcal-only change scales the existing split; undo snapshots the before state.
{
  const h = harness();
  const result = await run(h, { type: "update_meal", id: "m1", title: null, kcal: 300, protein: null, carbs: null, fat: null });
  assert.deepEqual(h.updates[0].patch, { title: "Dal", kcal: 300, protein: 30, carbs: 12, fat: 6 });
  assert.deepEqual(result.undo, {
    kind: "edit",
    id: "m1",
    before: { title: "Dal", kcal: 200, protein: 20, carbs: 8, fat: 4 },
  });
  assert.equal(result.summary, "Updated Dal: 300 kcal.");
  const missing = harness();
  missing.state.found = null;
  await assert.rejects(
    run(missing, { type: "update_meal", id: "gone", title: null, kcal: 1, protein: null, carbs: null, fat: null }),
    /isn’t in the diary/,
  );
}

// move_meal defaults to the found day and slot; undo returns to them.
{
  const h = harness();
  const result = await run(h, { type: "move_meal", id: "m1", date: null, slot: "Dinner" });
  assert.deepEqual(h.moves[0], { ids: ["m1"], date: "2026-12-17", slot: "Dinner" });
  assert.deepEqual(result.undo, { kind: "move", id: "m1", date: "2026-12-17", slot: "Lunch" });
  assert.equal(result.summary, "Moved Dal to Dinner, 2026-12-17.");
}

// undo_last_meal removes the newest of today's meals by its log id.
{
  const h = harness();
  h.state.todaysMeals = [
    { id: "a", title: "Old", kcal: 100 } as PlannedMeal,
    { id: "b", logId: "b9", title: "New", kcal: 250.6 } as PlannedMeal,
  ];
  h.state.removeResult = { id: "b9", title: "New", kcal: 250.6 } as unknown as RemovedMeal;
  const result = await run(h, { type: "undo_last_meal" });
  assert.ok(h.calls.includes("remove:b9"));
  assert.equal(result.summary, "Removed New: 251 kcal.");
  const empty = harness();
  await assert.rejects(run(empty, { type: "undo_last_meal" }), /no meal logged today/);
}

// set_profile merges onto the current profile; set_targets only writes supplied fields.
{
  const h = harness();
  const profileResult = await run(h, { type: "set_profile", field: "diet", value: "vegan" });
  assert.deepEqual(profileResult.undo, { kind: "profile", before: profile });
  assert.equal((h.profiles[0] as unknown as Record<string, unknown>).diet, "vegan");
  assert.equal((h.profiles[0] as unknown as Record<string, unknown>).weightKg, 70);
  await run(h, { type: "set_targets", calories: 2100.6, protein: null, carbs: 250, fat: null });
  const saved = h.profiles[1] as unknown as Record<string, unknown>;
  assert.equal(saved.targetCalories, 2101);
  assert.equal(saved.targetProtein, 100, "null protein keeps the current target");
  assert.equal(saved.targetCarbs, 250);
  assert.equal(saved.targetFat, undefined);
}

// A plan with no meals or workouts is refused before anything is saved.
{
  const h = harness();
  await assert.rejects(run(h, { type: "plan", text: "nothing parseable here at all" }), /did not contain/);
  assert.equal(h.plans.length, 0);
}

// A plan walks its checklist, saves once at the last step, and undoes to the old plan.
{
  const h = harness();
  const result = await run(h, {
    type: "plan",
    text: "Monday\nBreakfast: 2 eggs (200 kcal)\nLunch: dal (P 20-25 g)",
  });
  assert.equal(h.plans.length, 1);
  assert.ok(h.plans[0].days.some((d) => d.meals.length > 0), "saved plan carries the parsed meals");
  assert.equal(result.summary, "summary!");
  assert.deepEqual(result.undo, { kind: "plan", plan: oldPlan });
  assert.deepEqual(h.stepEvents[0], ["active", "waiting"]);
  assert.deepEqual(h.stepEvents[h.stepEvents.length - 1], ["done", "done"]);
  assert.ok(h.waits.length >= 2, "each step is paced");
  assert.equal(h.counts().ticks, 2);
}

// Undo tokens dispatch back through the same ports.
{
  const h = harness();
  undoExecutedAction({ kind: "unlog", id: "x1" }, h.ports);
  undoExecutedAction({ kind: "restore", removed: removedMeal }, h.ports);
  undoExecutedAction({ kind: "edit", id: "m1", before: { title: "Dal", kcal: 200, protein: 20, carbs: 8, fat: 4 } }, h.ports);
  undoExecutedAction({ kind: "move", id: "m1", date: "2026-12-17", slot: "Lunch" }, h.ports);
  undoExecutedAction({ kind: "plan", plan: oldPlan }, h.ports);
  undoExecutedAction({ kind: "plan", plan: null }, h.ports);
  undoExecutedAction({ kind: "unwater", ml: 250 }, h.ports);
  assert.ok(h.calls.includes("unwater:250"));
  undoExecutedAction({ kind: "unweight", kg: 71.5 }, h.ports);
  assert.ok(h.calls.includes("weight:71.5"), "undo restores the previous weigh-in");
  undoExecutedAction({ kind: "unweight", kg: null }, h.ports);
  assert.ok(h.calls.includes("unweight-today"), "undo with no previous weigh-in removes today's");
  undoExecutedAction({ kind: "unsleep", hours: 6.5 }, h.ports);
  assert.ok(h.calls.includes("sleep:2026-12-18:6.5"), "undo restores the previous night");
  undoExecutedAction({ kind: "unsleep", hours: null }, h.ports);
  assert.ok(h.calls.includes("unsleep-today"), "undo with no previous night removes today's");
  undoExecutedAction({ kind: "profile", before: profile }, h.ports);
  assert.equal(h.profiles[h.profiles.length - 1], profile, "undo writes the profile back whole");
  assert.ok(h.calls.includes("remove:x1"));
  assert.ok(h.calls.includes("restore:m1"));
  assert.deepEqual(h.updates[0], { id: "m1", patch: { title: "Dal", kcal: 200, protein: 20, carbs: 8, fat: 4 } });
  assert.deepEqual(h.moves[0], { ids: ["m1"], date: "2026-12-17", slot: "Lunch" });
  assert.equal(h.plans[0], oldPlan);
  assert.ok(h.calls.includes("clearPlan"), "undoing a first plan clears it");
}

console.log("chat action executor ok");
