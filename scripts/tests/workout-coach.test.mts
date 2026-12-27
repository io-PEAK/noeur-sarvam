import assert from "node:assert";
import {
  buildCoachSteps,
  coachCue,
  formatClock,
  formatRest,
  isTimedReps,
  nextSetStep,
  parseCoachExercises,
  sameCursor,
  spokenReps,
  stepKey,
  timedSetSeconds,
} from "../../src/lib/workout-coach";

const items = [
  { id: "a", text: "Push ups: 3 × 6–15", done: false },
  { id: "b", text: "Backpack rows", done: false },
  { id: "c", text: "Plank: 3 × 30–60 sec", done: true },
];

const exercises = parseCoachExercises(items);
assert.deepEqual(
  exercises.map((e) => ({ id: e.id, name: e.name, sets: e.sets, reps: e.reps, done: e.done })),
  [
    { id: "a", name: "Push ups", sets: 3, reps: "6–15", done: false },
    { id: "b", name: "Backpack rows", sets: 1, reps: "", done: false },
    { id: "c", name: "Plank", sets: 3, reps: "30–60 sec", done: true },
  ],
);

// Ticked exercises drop out; a rest leads into each exercise after the first and between sets.
const steps = buildCoachSteps(exercises);
assert.deepEqual(
  steps.map((s) => (s.kind === "done" ? "done" : `${s.kind}:${exercises[s.exerciseIndex].id}:${s.set}`)),
  ["set:a:1", "rest:a:1", "set:a:2", "rest:a:2", "set:a:3", "rest:b:0", "set:b:1", "done"],
);
assert.equal(steps[1].kind === "rest" ? steps[1].restSeconds : 0, 60);

// Cues read the exercise, the set and the rest.
assert.equal(coachCue(steps[0], exercises, steps, 0), "First up: Push ups. Set 1 of 3. 6 to 15 reps.");
assert.equal(coachCue(steps[1], exercises, steps, 1), "Rest 60 seconds. Next: set 2 of 3.");
assert.equal(coachCue(steps[2], exercises, steps, 2), "Push ups. Set 2 of 3. 6 to 15 reps.");
assert.equal(coachCue(steps[5], exercises, steps, 5), "Rest 60 seconds. Next up: Backpack rows.");
assert.equal(coachCue(steps[6], exercises, steps, 6), "Next up: Backpack rows. Set 1 of 1.");
assert.equal(coachCue(steps[7], exercises, steps, 7), "Workout complete. Nice work — you showed up today.");

// A timed hold reads its seconds instead of "reps".
const plank = parseCoachExercises([{ id: "p", text: "Plank: 2 × 30–60 sec", done: false }]);
const plankSteps = buildCoachSteps(plank);
assert.equal(coachCue(plankSteps[0], plank, plankSteps, 0), "First up: Plank. Set 1 of 2. 30 to 60 seconds.");

// A finished session is just the finish line.
assert.deepEqual(buildCoachSteps(parseCoachExercises([{ id: "x", text: "Push ups: 3 × 10", done: true }])), [
  { kind: "done" },
]);

// Cursor keys survive the pending list changing underneath.
const key = stepKey(steps[0], exercises);
assert.equal(sameCursor(key, { kind: "set", exerciseId: "a", set: 1 }), true);
assert.equal(sameCursor(key, { kind: "set", exerciseId: "a", set: 2 }), false);
assert.equal(sameCursor({ kind: "done" }, { kind: "done" }), true);
assert.equal(sameCursor({ kind: "done" }, key), false);

// Next set skips rests.
assert.equal(nextSetStep(steps, 0)?.set, 2);
assert.deepEqual(nextSetStep(steps, 4), { kind: "set", exerciseIndex: 1, set: 1 });
assert.equal(nextSetStep(steps, 6), null);

assert.equal(formatRest(60), "1:00");
assert.equal(formatRest(5), "0:05");
assert.equal(formatRest(0), "0:00");
assert.equal(formatClock(75), "1:15");

// Set clock: timed holds count down from the top of their range; reps sets count up.
assert.equal(isTimedReps("30–60 sec"), true);
assert.equal(isTimedReps("6–15"), false);
assert.equal(timedSetSeconds("30–60 sec"), 60);
assert.equal(timedSetSeconds("30 sec"), 30);
assert.equal(timedSetSeconds("1 min"), 60);
assert.equal(timedSetSeconds("45s"), 45);
assert.equal(timedSetSeconds("6–15"), null);
assert.equal(timedSetSeconds(""), null);
assert.equal(timedSetSeconds("hold sec"), null);

// Spoken reps expand ranges and units so TTS says "6 to 15 reps", not "615 reps".
assert.equal(spokenReps("6–15"), "6 to 15");
assert.equal(spokenReps("30–60 sec"), "30 to 60 seconds");
assert.equal(spokenReps("10-12 reps"), "10 to 12 reps");
assert.equal(spokenReps("1 min"), "1 minute");
assert.equal(spokenReps("2 mins"), "2 minutes");
assert.equal(spokenReps("12"), "12");

console.log("workout coach ok");
