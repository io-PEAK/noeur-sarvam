import assert from "node:assert";
import {
  asksWhichWeek,
  mondayOf,
  moveFoodLine,
  nextMondayOf,
  weekForDay,
} from "../../src/lib/move-food";
import { planDayOn, planWithDays, type Plan, type PlanDay } from "../../src/data/plan";

const week = (meals: PlanDay["meals"]): PlanDay[] => [
  { meals },
  { meals: [] },
  { meals: [] },
  { meals: [] },
  { meals: [] },
  { meals: [] },
  { meals: [] },
];

// A move between meals on the same day leaves the plate and joins the other one.
const days = week([
  { id: "a", slot: "Breakfast", text: "2 idli, chutney" },
  { id: "b", slot: "Lunch", text: "Dal, rice" },
]);
const within = moveFoodLine(
  days,
  { dayIndex: 0, slot: "Breakfast", index: 1 },
  { dayIndex: 0, slot: "Lunch" },
);
assert.equal(within[0].meals.find((m) => m.slot === "Breakfast")?.text, "2 idli");
assert.equal(within[0].meals.find((m) => m.slot === "Lunch")?.text, "Dal, rice, chutney");

// Across days: the target keeps what it held and the line lands at the end of it.
const cross = moveFoodLine(
  days,
  { dayIndex: 0, slot: "Breakfast", index: 0 },
  { dayIndex: 2, slot: "Lunch" },
);
assert.equal(cross[0].meals.find((m) => m.slot === "Breakfast")?.text, "chutney");
assert.equal(cross[2].meals[0].slot, "Lunch");
assert.equal(cross[2].meals[0].text, "2 idli");
assert.notEqual(cross[2].meals[0].id, "a", "a moved line gets its own plate id");

// A plate that loses its last line is removed from the day.
const lone = moveFoodLine(
  week([{ id: "x", slot: "Snack", text: "Apple" }]),
  { dayIndex: 0, slot: "Snack", index: 0 },
  { dayIndex: 1, slot: "Snack" },
);
assert.equal(lone[0].meals.length, 0);
assert.equal(lone[1].meals[0].text, "Apple");

// Duplicates are told apart by position: only the one that was picked moves.
const dupes = moveFoodLine(
  week([{ id: "d", slot: "Lunch", text: "Dal, Dal" }]),
  { dayIndex: 0, slot: "Lunch", index: 1 },
  { dayIndex: 0, slot: "Dinner" },
);
assert.equal(dupes[0].meals.find((m) => m.slot === "Lunch")?.text, "Dal");
assert.equal(dupes[0].meals.find((m) => m.slot === "Dinner")?.text, "Dal");

// The same plate is not a move.
const noop = moveFoodLine(days, { dayIndex: 0, slot: "Lunch", index: 0 }, { dayIndex: 0, slot: "Lunch" });
assert.equal(noop, days, "a move onto itself changes nothing");

// Moving Saturday to Wednesday, a past day, targets next week.
assert.equal(weekForDay(2, 5), "next");
// Today belongs to this week; tomorrow is ahead, so both weeks are valid.
assert.equal(weekForDay(5, 5), "this");
assert.equal(weekForDay(6, 5), "this");
assert.equal(asksWhichWeek(6, 5), true);
assert.equal(asksWhichWeek(5, 5), false);
assert.equal(asksWhichWeek(2, 5), false);

// Monday-first keys, built from the wall clock so no timezone can shift the day.
assert.equal(mondayOf(new Date(2026, 11, 6)), "2026-11-30", "Sunday belongs to the week before");
assert.equal(nextMondayOf(new Date(2026, 11, 6)), "2026-12-07");
assert.equal(mondayOf(new Date(2026, 11, 7)), "2026-12-07", "a Monday is its own week");

// A plan edit that starts next week leaves this week's plate alone and carries on afterwards.
const baseDays = week([]);
baseDays[2] = { meals: [{ id: "b0", slot: "Breakfast", text: "2 idli" }] };
const base: Plan = {
  id: "p",
  name: "Test",
  createdAt: 0,
  source: "manual",
  days: baseDays,
};
const poha: PlanDay = { meals: [{ id: "b1", slot: "Breakfast", text: "Poha" }] };
const versioned = planWithDays(base, [{ index: 2, day: poha }], "2026-12-07");
assert.equal(planDayOn(versioned, "2026-12-02")?.meals[0]?.text, "2 idli", "this Wednesday is untouched");
assert.equal(planDayOn(versioned, "2026-12-09")?.meals[0]?.text, "Poha", "next Wednesday is the new plan");
assert.equal(planDayOn(versioned, "2026-12-16")?.meals[0]?.text, "Poha", "and every week after it");

console.log("move food ok");
