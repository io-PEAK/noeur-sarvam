import assert from "node:assert";
import {
  exerciseProgress,
  groupLabel,
  itemId,
  splitOutsideBrackets,
  splitWorkoutItems,
  workoutItems,
} from "../../src/lib/workout-items";

// The separators are cut, the brackets are not.
assert.deepEqual(splitOutsideBrackets("Push-ups (3 x 12, rest 60s), Plank"), [
  "Push-ups (3 x 12, rest 60s)",
  " Plank",
]);

// One exercise with sets and rest in brackets stays one exercise.
const bracketed = splitWorkoutItems("Push-ups (3 x 12, rest 60s)");
assert.equal(bracketed.length, 1);
assert.equal(bracketed[0].text, "Push-ups (3 x 12, rest 60s)");
assert.equal(bracketed[0].group, undefined);

// The brief's line: a block label, then three exercises under it.
const upper = splitWorkoutItems("(Upper): Push-ups x15, Backpack rows, Pike push-ups");
assert.deepEqual(upper.map((i) => i.text), ["Push-ups x15", "Backpack rows", "Pike push-ups"]);
assert.deepEqual(upper.map((i) => i.group), ["Upper", "Upper", "Upper"]);

// A session's bullets keep their reps, and a block label can follow another one.
const session = splitWorkoutItems("Push-ups: 3 × 6–15; Plank: 3 × 30–60 sec; (Core): Hollow hold x30, Dead bug x10");
assert.deepEqual(session.map((i) => i.text), [
  "Push-ups: 3 × 6–15",
  "Plank: 3 × 30–60 sec",
  "Hollow hold x30",
  "Dead bug x10",
]);
assert.deepEqual(session.map((i) => i.group), [undefined, undefined, "Core", "Core"]);

// Legacy text gets position-based ids: stable per day, position and words. Rewording yields a new
// id.
const legacy = workoutItems({ title: "Squats x15, Lunges x10" }, 0);
assert.deepEqual(legacy.map((i) => i.id), splitWorkoutItems("Squats x15, Lunges x10").map((_, i) => itemId(0, i, splitWorkoutItems("Squats x15, Lunges x10")[i].text)));
assert.notDeepEqual(
  workoutItems({ title: "Squats x15, Lunges x10" }, 0).map((i) => i.id),
  workoutItems({ title: "Squats x15, Lunges x10" }, 1).map((i) => i.id),
);
assert.notEqual(itemId(0, 0, "Squats x15"), itemId(0, 0, "Squats x16"));
assert.notEqual(itemId(0, 0, "Squats"), itemId(0, 1, "Squats"));

// Numbers, bullets and blank parts never make an item.
assert.deepEqual(splitWorkoutItems("- 1. Squats x15\n•\n"), [{ text: "Squats x15" }]);
assert.deepEqual(splitWorkoutItems(";, ,"), []);
assert.deepEqual(splitWorkoutItems(""), []);
assert.deepEqual(splitWorkoutItems(undefined), []);

// A stored session: the title heads items that don't name a block of their own.
const stored = workoutItems({ title: "Upper Body", details: "Push-ups: 3 × 6–15; Plank: 3 × 30–60 sec" }, 4);
assert.deepEqual(stored.map((i) => i.group), ["Upper Body", "Upper Body"]);
assert.deepEqual(stored.map((i) => i.text), ["Push-ups: 3 × 6–15", "Plank: 3 × 30–60 sec"]);
// A title-only workout is the exercise itself — "30 min brisk walk" must stay tickable.
assert.deepEqual(workoutItems({ title: "30 min brisk walk" }, 1).map((i) => i.text), ["30 min brisk walk"]);
// An explicit empty list is authoritative: a typed session title is not an exercise.
assert.deepEqual(workoutItems({ title: "Upper Body", exercises: [] }, 0), []);
assert.deepEqual(workoutItems({ title: "(Upper): Push-ups x15, Rows x12" }, 0).map((i) => i.group), ["Upper", "Upper"]);
assert.deepEqual(workoutItems(undefined, 0), []);

// A plan that stores its exercises keeps their ids across an edit and a reorder — the tick survives.
const withIds = {
  title: "Upper",
  exercises: [
    { id: "e1", text: "Push-ups x15" },
    { id: "e2", text: "Plank" },
  ],
};
const before = workoutItems(withIds, 0).map((i) => i.id);
// Editing the text or reordering the rows does not change which id is which.
assert.deepEqual(workoutItems({ ...withIds, exercises: [{ id: "e1", text: "Push-ups x20" }, { id: "e2", text: "Plank" }] }, 0).map((i) => i.id), before);
assert.deepEqual(workoutItems({ ...withIds, exercises: [withIds.exercises[1], withIds.exercises[0]] }, 0).map((i) => i.id), [...before].reverse());

// Completion counts only the exercises the plan still has; stale ids are ignored.
const items = workoutItems({ title: "Squats x15, Lunges x10" }, 0);
assert.deepEqual(exerciseProgress(items, ["0.0.zzz", items[0].id]), { done: 1, total: 2, complete: false });
assert.deepEqual(exerciseProgress(items, items.map((i) => i.id)), { done: 2, total: 2, complete: true });
assert.deepEqual(exerciseProgress([], []).complete, false, "a rest day is never a finished workout");

// Heading labels are title-cased; other text is left as written.
assert.equal(groupLabel("UPPER"), "Upper");
assert.equal(groupLabel("UPPER BODY"), "Upper body");
assert.equal(groupLabel("Upper"), "Upper");
assert.equal(groupLabel("legs"), "Legs");
assert.equal(groupLabel("  core  "), "Core");
// Prose, progression notes, rest days and numeric notes are dropped.
const guarded = splitWorkoutItems(
  "Push-ups: 3 × 6–15; Backpack rows: 3 × 8–15; Progression: When you reach the top of the rep range comfortably, increase resistance or make the exercise harder.",
);
assert.deepEqual(guarded.map((i) => i.text), ["Push-ups: 3 × 6–15", "Backpack rows: 3 × 8–15"]);
assert.deepEqual(
  splitWorkoutItems("Squats: 3 × 10–20; Progression: add 2 reps every week").map((i) => i.text),
  ["Squats: 3 × 10–20"],
);
assert.deepEqual(splitWorkoutItems("Plank: 3 × 60 sec; Rest day").map((i) => i.text), ["Plank: 3 × 60 sec"]);
assert.deepEqual(splitWorkoutItems("Notes: keep the back straight, Plank: 3 × 60 sec").map((i) => i.text), [
  "Plank: 3 × 60 sec",
]);

// The guard stays out of the way of real exercises: name-only rows and short sets survive.
assert.deepEqual(splitWorkoutItems("Push-ups x15, Backpack rows, Pike push-ups").map((i) => i.text), [
  "Push-ups x15",
  "Backpack rows",
  "Pike push-ups",
]);
// An exercise name starting with "Rest" survives; a stated rest between sets does not.
assert.deepEqual(splitWorkoutItems("Rest-pause: 3 × 12; Rest: 60 sec between sets").map((i) => i.text), [
  "Rest-pause: 3 × 12",
]);

// Rest entries are never tickable exercises, with or without a weekday.
assert.deepEqual(splitWorkoutItems("Rest day"), []);
assert.deepEqual(splitWorkoutItems("Rest"), []);
assert.deepEqual(splitWorkoutItems("Sunday — Rest"), []);

// A day whose workout was only ever a heading is a rest day, not an exercise named after a day.
const restDayItems = workoutItems({ title: "Rest day" }, 0);
assert.deepEqual(restDayItems, []);
const restWorkoutItems = workoutItems({ title: "Rest" }, 0);
assert.deepEqual(restWorkoutItems, []);
const headingOnlyItems = workoutItems({ title: "Monday — Upper Body" }, 0);
assert.deepEqual(headingOnlyItems, []);

// Older plans may contain junk rows; reading drops them, and real rows keep their ids so ticks
// survive.
const oldPlan = workoutItems(
  {
    title: "Home",
    exercises: [
      { id: "junk", text: "Progression: When you reach the top of the rep range" },
      { id: "real", text: "Plank x30" },
    ],
  },
  2,
);
assert.deepEqual(oldPlan.map((i) => i.text), ["Plank x30"]);
assert.equal(oldPlan[0].id, "real", "the surviving row keeps its stored id");

console.log("workout items ok");


