import assert from "node:assert";
import {
  MEAL_TIMES_DEFAULT,
  dayFlow,
  frontCard,
  mealTimesError,
  mealWindow,
  mealsInTimeOrder,
  minutesOfDay,
  readTimes,
  timeOfMinutes,
  type MealTimes,
} from "../../src/lib/meal-windows";
import type { PlanMeal } from "../../src/data/plan";

const meal = (id: string, slot: PlanMeal["slot"], text = id): PlanMeal => ({ id, slot, text });

// Times are read as clock minutes, and anything unreadable is not a time at all.
assert.equal(minutesOfDay("08:00"), 480);
assert.equal(minutesOfDay("8:00"), 480);
assert.equal(minutesOfDay(" 20:30 "), 1230);
assert.equal(minutesOfDay("24:00"), null);
assert.equal(minutesOfDay("13:60"), null);
assert.equal(minutesOfDay("8:5"), null);
assert.equal(minutesOfDay(""), null);
assert.equal(minutesOfDay(undefined), null);
assert.equal(timeOfMinutes(480), "08:00");
assert.equal(timeOfMinutes(90 + 60 * 23), "23:59", "a clamp, not a rollover");

// A meal is due from one hour before to 90 minutes after, clamped to the day.
assert.deepEqual(mealWindow("08:00"), { open: 420, close: 570 });
assert.deepEqual(mealWindow("20:30"), { open: 1170, close: 1320 });
assert.deepEqual(mealWindow("23:30"), { open: 1350, close: 1439 }, "late dinner must not cross midnight");
assert.equal(mealWindow("nope"), null);

// Missing or invalid times fall back to defaults per slot.
const broken = { Breakfast: "07:15", Lunch: "25:00", Dinner: null } as unknown as Partial<MealTimes>;
assert.deepEqual(readTimes(broken), { ...MEAL_TIMES_DEFAULT, Breakfast: "07:15" });
assert.deepEqual(readTimes(undefined), MEAL_TIMES_DEFAULT);

// Times have to read, and sit an hour apart.
assert.equal(mealTimesError(MEAL_TIMES_DEFAULT), null);
assert.match(mealTimesError({ ...MEAL_TIMES_DEFAULT, Snack: "08:30" }) ?? "", /Breakfast and Snack/);
assert.match(mealTimesError({ ...MEAL_TIMES_DEFAULT, Dinner: "" }) ?? "", /dinner/i);
assert.equal(
  mealTimesError({ Breakfast: "07:00", Lunch: "13:00", Snack: "17:00", Dinner: "20:00" }),
  null,
  "an early breakfast is fine as long as the rest keep their hour",
);

// The day reads in the order the times say, whatever order the plan wrote them in.
const day = [meal("d", "Dinner"), meal("b", "Breakfast"), meal("s", "Snack"), meal("l", "Lunch")];
assert.deepEqual(mealsInTimeOrder(day, MEAL_TIMES_DEFAULT).map((m) => m.id), ["b", "l", "s", "d"]);

const T = MEAL_TIMES_DEFAULT;
const at = (h: number, m = 0) => h * 60 + m;
const flow = (ticked: string[], minutes: number) => dayFlow(day, ticked, minutes, T);

// 08:00 window: 07:00–09:30. 07:30 is inside it.
assert.deepEqual(flow([], at(7, 30)), { meal: day[1], due: true, missed: false, done: false });
// 10:00: breakfast closed unticked; the next meal leads.
const next = flow([], at(10));
assert.equal(next.meal?.id, "l");
assert.equal(next.due, false);
assert.equal(next.missed, false, "a missed breakfast does not put the card in the red state while lunch is still ahead");
// 13:10: lunch's own window.
assert.equal(flow([], at(13, 10)).due, true);
assert.equal(flow([], at(13, 10)).meal?.id, "l");
// 15:00: lunch closed (14:30), snack next.
assert.equal(flow([], at(15)).meal?.id, "s");
// 21:30: dinner's window is still open (19:30–22:00).
assert.equal(flow([], at(21, 30)).meal?.id, "d");
assert.equal(flow([], at(21, 30)).due, true);
// 22:30: every window closed and nothing ticked; the earliest missed meal is flagged.
const missed = flow([], at(22, 30));
assert.equal(missed.missed, true);
assert.equal(missed.meal?.id, "b");
assert.equal(flow(["b"], at(22, 30)).meal?.id, "l", "a ticked meal is not the missed one");
// Everything ticked: the day is done.
assert.equal(flow(["b", "l", "s", "d"], at(21, 30)).done, true);
assert.equal(flow(["b", "l", "s", "d"], at(21, 30)).meal, null);

// The meal card leads while any meal is unlogged.
assert.equal(frontCard({ allMealsDone: false, workoutOpen: false }), "meal");
// With every meal ticked, the workout card leads.
assert.equal(frontCard({ allMealsDone: true, workoutOpen: false }), "workout");
// A manual workout pin outranks meal windows until a meal is ticked.
assert.equal(frontCard({ allMealsDone: false, workoutOpen: true }), "workout");
assert.equal(frontCard({ allMealsDone: true, workoutOpen: true }), "workout");

console.log("meal windows ok");
