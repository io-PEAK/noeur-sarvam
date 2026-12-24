import { setupLines, litresLabel, timeLabels } from "../../src/lib/setup-lines";
import assert from "node:assert";

// Pin the locale so expectations do not depend on the machine; the screen uses the user's own.
const EN = "en";

// Litres: shown to two decimals at most, trailing halves kept, whole litres bare.
assert.equal(litresLabel(2500, EN), "2.5 litres");
assert.equal(litresLabel(2000, EN), "2 litres");
assert.equal(litresLabel(1000, EN), "1 litre");
assert.equal(litresLabel(1750, EN), "1.75 litres");

// Times: twelve hour, lower case am/pm, minute kept to two digits.
assert.deepEqual(timeLabels(["09:00", "13:30"], EN), ["9:00 am", "1:30 pm"]);

const target = { targetCalories: 2180, waterGoalMl: 2500 };
const noReminders = undefined;

// Each goal produces its own line.
assert.ok(
  setupLines({ goal: "fatloss", ...target }, { plan: "later" }, noReminders).includes("Tuning things for fat loss"),
);
assert.ok(
  setupLines({ goal: "muscle", ...target }, { plan: "later" }, noReminders).includes("Tuning things for building muscle"),
);
assert.ok(
  setupLines({ goal: "recomp", ...target }, { plan: "later" }, noReminders).includes(
    "Tuning things for staying lean and getting stronger",
  ),
);

// Plan lines appear only for paste or ready; build and later produce none.
assert.ok(setupLines({ goal: "fatloss", ...target }, { plan: "paste" }, noReminders).includes("Getting ready to read your meal plan"));
assert.ok(setupLines({ goal: "fatloss", ...target }, { plan: "ready" }, noReminders).includes("Your meal plan is in"));
for (const choice of ["build", "later"] as const) {
  const lines = setupLines({ goal: "fatloss", ...target }, { plan: choice }, noReminders);
  assert.ok(!lines.some((l) => /plan/i.test(l)), `${choice} should not mention a plan: ${lines.join(" / ")}`);
}

// The first line uses the real target, thousands separator included.
assert.ok(setupLines({ goal: "fatloss", ...target }, { plan: "later" }, noReminders).includes("Working out your 2,180 calorie target"));

// Reminders on, with real times: the line names them.
const withReminders = setupLines({ goal: "fatloss", ...target }, { plan: "later" }, {
  enabled: true,
  count: 2,
  times: ["09:00", "13:30"],
});
assert.ok(withReminders.includes("Setting up your reminders for 9:00 am and 1:30 pm"));

// Reminders off or empty produce no reminder line.
assert.ok(!setupLines({ goal: "fatloss", ...target }, { plan: "later" }, { enabled: false, count: 0, times: [] }).some((l) => l.includes("reminder")));
assert.ok(!setupLines({ goal: "fatloss", ...target }, { plan: "later" }, { enabled: true, count: 0, times: [] }).some((l) => l.includes("reminder")));

// Three reminders join with commas and a final "and".
const three = setupLines({ goal: "fatloss", ...target }, { plan: "later" }, {
  enabled: true,
  count: 3,
  times: ["09:00", "13:00", "19:00"],
});
assert.ok(three.includes("Setting up your reminders for 9:00 am, 1:00 pm and 7:00 pm"));

// The final line always closes the run.
assert.equal(setupLines({ goal: "fatloss", ...target }, { plan: "later" }).at(-1), "All set");

// Copy rule: no dashes or middle dots in any setup line.
const allLines: string[] = [];
for (const goal of ["muscle", "fatloss", "recomp"] as const) {
  for (const plan of ["paste", "build", "later", "ready"] as const) {
    for (const reminders of [
      undefined,
      { enabled: true, count: 2, times: ["09:00", "13:30"] },
      { enabled: true, count: 3, times: ["09:00", "13:00", "19:00"] },
      { enabled: false, count: 0, times: [] },
    ] as const) {
      allLines.push(...setupLines({ goal, ...target }, { plan }, reminders));
    }
  }
}
for (const line of allLines) {
  for (const banned of ["-", "–", "—", "·"]) {
    assert.ok(!line.includes(banned), `line contains "${banned}": ${line}`);
  }
}

// Standalone litre and time labels follow the same rule.
for (const ml of [2000, 2500, 1000, 1750]) {
  for (const banned of ["-", "–", "—", "·"]) assert.ok(!litresLabel(ml, EN).includes(banned));
}
for (const raw of ["09:00", "13:30", "16:00", "19:00"]) {
  for (const banned of ["-", "–", "—", "·"]) assert.ok(!timeLabels([raw], EN)[0].includes(banned));
}

console.log("setup-lines ok");
