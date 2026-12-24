import assert from "node:assert";
import {
  applyDayUpdate,
  cloneDay,
  cloneDays,
  createDayHandle,
  createParkedWorkouts,
  isWeekDirty,
  resolveDayIndex,
  type DayHandle,
} from "../../src/lib/week-draft";
import type { PlanDay, PlanWorkout } from "../../src/data/plan";

// The week draft owns per-day updates, snapshots, dirty checks, and parked workouts;
// the editor sides only see a handle bound to one day.

const day = (text: string): PlanDay => ({ meals: [{ slot: "Lunch", text }] }) as PlanDay;
const week = () => [day("dal"), day("roti"), day("poha")];
const workout: PlanWorkout = { title: "Push", exercises: [{ id: "e1", text: "Rows" }] };

// A bound update touches only its own day; other days keep their identity.
{
  const drafts = week();
  const next = applyDayUpdate(drafts, 1, (d) => ({ ...d, meals: [{ slot: "Dinner", text: "soup" }] }));
  assert.equal(next?.[1].meals[0].text, "soup");
  assert.equal(next?.[0], drafts[0], "untouched days keep their object");
  assert.equal(next?.[2], drafts[2]);
  assert.notEqual(next, drafts, "the week array is copied");
}

// A value updater replaces the day outright.
{
  const next = applyDayUpdate(week(), 0, day("idli"));
  assert.equal(next?.[0].meals[0].text, "idli");
}

// No drafts yet: the update is a no-op that keeps null.
assert.equal(applyDayUpdate(null, 0, day("x")), null);

// A missing day starts from an empty meals list.
{
  const next = applyDayUpdate([day("dal")], 2, (d) => ({ ...d, meals: [{ slot: "Lunch", text: d.meals[0]?.text ?? "none" }] }));
  assert.equal(next?.[2].meals[0].text, "none");
  assert.equal(next?.[0].meals[0].text, "dal");
}

// Dirty means any day differs from the saved week; clones are clean.
{
  const saved = week();
  assert.equal(isWeekDirty(cloneDays(saved), saved), false);
  const edited = applyDayUpdate(cloneDays(saved), 2, (d) => ({ ...d, meals: [] }));
  assert.equal(isWeekDirty(edited, saved), true, "an emptied day is dirty");
  assert.equal(isWeekDirty(null, saved), false, "no drafts reads clean");
  assert.equal(isWeekDirty(cloneDays(saved), null), false, "no saved week reads clean");
  assert.equal(
    isWeekDirty([day("dal"), day("roti"), day("poha"), { meals: [] } as PlanDay], saved),
    false,
    "a missing saved day compares as empty meals",
  );
}

// Cloning is deep: mutating a clone never reaches the source.
{
  const source = week();
  const copy = cloneDays(source);
  copy[0].meals[0].text = "changed";
  assert.equal(source[0].meals[0].text, "dal");
  assert.deepEqual(cloneDay(undefined), { meals: [] });
}

// A snapshot restores the exact saved state, including after save (clean again).
{
  const saved = week();
  const snapshot = cloneDays(saved);
  const edited = applyDayUpdate(week(), 0, day("changed"));
  assert.equal(isWeekDirty(edited, saved), true);
  assert.equal(isWeekDirty(snapshot, saved), false);
}

// Parked workouts: park overwrites, take returns once and clears, indices stay apart.
{
  const parked = createParkedWorkouts();
  parked.park(2, workout);
  parked.park(2, { title: "Legs", exercises: [] });
  assert.equal(parked.take(2)?.title, "Legs", "the latest park wins");
  assert.equal(parked.take(2), undefined, "take clears the park");
  parked.park(1, workout);
  assert.equal(parked.take(2), undefined);
  assert.equal(parked.take(1), workout);
}

// The template pins every index to day zero; a week keeps the chosen day.
assert.equal(resolveDayIndex(true, 5), 0);
assert.equal(resolveDayIndex(false, 5), 5);

// A handle binds update and parking to its day without the caller naming it.
{
  const parked = createParkedWorkouts();
  let drafts = week();
  const seen: Array<Parameters<DayHandle["update"]>[0]> = [];
  const handle = createDayHandle({
    index: 1,
    parked,
    update: (updater) => {
      seen.push(updater);
      drafts = applyDayUpdate(drafts, 1, updater) ?? drafts;
    },
  });
  handle.update((d) => ({ ...d, meals: [] }));
  assert.equal(drafts[1].meals.length, 0);
  assert.equal(drafts[0].meals[0].text, "dal", "handle writes only its day");
  handle.parkWorkout(workout);
  assert.equal(parked.take(1), workout, "handle parks under its own index");
  assert.equal(handle.index, 1);
  assert.equal(seen.length, 1);
}

console.log("week draft ok");
