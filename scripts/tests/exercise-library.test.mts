import { exerciseIconKey } from "../../src/data/exercise-icon-assets";
import assert from "node:assert";
import { EXERCISE_LIBRARY, searchExercises } from "../../src/data/exercise-library";

assert.equal(EXERCISE_LIBRARY.length, 841);
assert.equal(new Set(EXERCISE_LIBRARY.map((exercise) => exercise.name.toLowerCase())).size, 841);
assert.deepEqual(searchExercises(""), []);
assert.deepEqual(searchExercises("not an exercise xyz"), []);
assert.deepEqual(searchExercises("ss"), []);

const pushResults = searchExercises("push up");
assert.ok(pushResults.some((exercise) => /push.?ups?/i.test(exercise.name)));
assert.equal(searchExercises("squat", 2).length, 2);

const yogaResults = searchExercises("yoga", 100);
assert.ok(yogaResults.length > 0);
assert.ok(yogaResults.some((exercise) => exercise.category.toLowerCase().includes("yoga")));

for (const { name } of EXERCISE_LIBRARY) {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const suffix of ["", " 3x10", ": 3 × 10", " (3 sets)", " x15"]) {
    assert.equal(exerciseIconKey(name + suffix), key, name + suffix);
  }
}
assert.equal(exerciseIconKey("Push-ups"), "pushup");
assert.equal(exerciseIconKey("Pike push-ups"), "pikepushup");
assert.equal(exerciseIconKey("Backpack rows"), "dumbbellrow");
assert.equal(exerciseIconKey("Backpack curls"), "dumbbellcurl");
assert.equal(exerciseIconKey("Unknown custom exercise"), null);

for (const [name, expected] of [
  ["Squats x15", "bodyweightsquat"],
  ["Lunges x10", "forwardlunge"],
  ["Hollow hold x30", "hollowbodyhold"],
  ["Dead bug x10", "deadbug"],
  ["Rows x12", "dumbbellrow"],
  ["Push-ups (3 x 12, rest 60s)", "pushup"],
  ["Pike push-ups 3x6-12", "pikepushup"],
  ["Backpack rows: 3 × 8–15", "dumbbellrow"],
  ["Plank: 3 × 30–60 sec", "plank"],
  ["30 min brisk walk", "walking"],
  ["DB shoulder presses", "dumbbellshoulderpress"],
  ["RDLs", "romaniandeadlift"],
  ["Unknown custom exercise 3x10", null],
] as const) assert.equal(exerciseIconKey(name), expected, name);

console.log("exercise library ok");
