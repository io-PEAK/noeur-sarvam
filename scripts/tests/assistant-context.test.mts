import assert from "node:assert";
import {
  buildAssistantContext,
  shiftDateKey,
  type AssistantRecentDay,
} from "../../src/lib/assistant-context";
import type { DayTotals, PlannedMeal, WeightEntry } from "../../src/data/nutrition-context";
import type { UserProfile } from "../../src/data/profile";
import type { Plan } from "../../src/data/plan";

const at = (hour: number, minute: number) => new Date(2026, 11, 10, hour, minute).getTime();

function meal(
  id: string,
  title: string,
  label: string,
  kcal: number,
  protein: number,
  carbs: number,
  fat: number,
  loggedAt: number,
): PlannedMeal {
  return {
    id: `dish-${id}`,
    logId: id,
    label,
    title,
    kcal,
    protein,
    carbs,
    fat,
    tags: [],
    done: true,
    loggedAt,
  };
}

const profile: UserProfile = {
  sex: "male",
  age: 32,
  heightCm: 178,
  weightKg: 74,
  targetWeightKg: 72,
  diet: "veg",
  cuisine: "indian",
  goal: "fatloss",
  activity: "moderate",
  pace: 0.5,
  targetCalories: 2100,
  targetProtein: 130,
  targetCarbs: 180,
  targetFat: 55,
  waterGoalMl: 2000,
  sleepGoalHours: 8,
};

const todayMeals = [
  meal("poha", "Poha", "Breakfast", 250, 6, 40, 8, at(8, 10)),
  meal("dal", "Dal tadka", "Lunch", 180, 9, 20, 6, at(13, 20)),
];

const recent: AssistantRecentDay[] = [1, 2, 3].map((daysAgo) => {
  const date = shiftDateKey("2026-12-10", -daysAgo);
  const meals = [
    meal(
      `r${daysAgo}`,
      daysAgo === 1 ? "Rajma chawal" : daysAgo === 2 ? "Idli and sambar" : "Upma",
      "Lunch",
      500,
      18,
      80,
      10,
      new Date(2026, 11, 10 - daysAgo, 13, 0).getTime(),
    ),
  ];
  return {
    date,
    meals,
    waterMl: 1500 + daysAgo * 100,
    sleepHours: 7,
    totals: { kcal: 500, protein: 18, carbs: 80, fat: 10 },
  };
});

const history: DayTotals[] = [
  { date: "2026-12-01", kcal: 3000, protein: 70, carbs: 300, fat: 100 },
  { date: "2026-12-04", kcal: 1900, protein: 80, carbs: 160, fat: 50 },
  { date: "2026-12-08", kcal: 2010, protein: 95, carbs: 180, fat: 55 },
  { date: "2026-12-09", kcal: 1840, protein: 78, carbs: 190, fat: 60 },
  { date: "2026-12-10", kcal: 430, protein: 15, carbs: 60, fat: 14 },
];

const weights: WeightEntry[] = [
  { date: "2026-12-08", kg: 74.0 },
  { date: "2026-12-01", kg: 75.2 },
];

const plan: Plan = {
  id: "p1",
  name: "Test week",
  createdAt: 0,
  source: "manual",
  dailyTemplate: true,
  days: [
    {
      meals: [
        {
          id: "pm-snack",
          slot: "Snack",
          text: "Sprouts chaat",
          kcal: 180,
          protein: 9,
        },
      ],
    },
  ],
};

const context = buildAssistantContext({
  now: new Date(2026, 11, 10, 15, 20),
  today: "2026-12-10",
  meals: todayMeals,
  profile,
  waterMl: 1200,
  sleepHours: 6.5,
  plan,
  donePlanMealIds: [],
  history,
  historyDays: 30,
  streak: 12,
  weights,
  recent,
});

assert.ok(context.includes("Now: Thu 2026-12-10, 3:20 pm (Snack)."), context);
assert.ok(
  context.includes(
    "You: male, 32y, 178 cm, 74 kg, goal 72 kg, veg, indian, fatloss, moderate, 0.5 kg/week pace, 12-day streak.",
  ),
  context,
);
assert.ok(context.includes("Targets: 2100 kcal, 130 g protein, 180 g carbs, 55 g fat."), context);
assert.ok(context.includes("Today: 430 kcal, 15 g protein, 60 g carbs, 14 g fat from 2 logged meals."), context);
assert.ok(context.includes("Remaining: 1670 kcal left, 115 g protein left, 120 g carbs left, 41 g fat left."), context);
assert.ok(context.includes("[poha] Poha (Breakfast, 8:10 am, 250 kcal, 6P/40C/8F)"), context);
assert.ok(context.includes("[dal] Dal tadka (Lunch, 1:20 pm, 180 kcal, 9P/20C/6F)"), context);
assert.ok(context.includes("Water: 1200 ml of 2000 ml."), context);
assert.ok(context.includes("Sleep: 6.5 h of 8 h."), context);
assert.ok(context.includes("Plan for the rest of today: Sprouts chaat (Snack, ~180 kcal, ~9 g protein)."), context);
assert.ok(context.includes("Plan tomorrow: Sprouts chaat (Snack, ~180 kcal, ~9 g protein)."), context);
assert.ok(context.includes("Wed 2026-12-09: 500 kcal"), context);
assert.ok(context.includes("[r1] Rajma chawal"), context);
assert.ok(context.includes("Last 7 days (4 logged):"), context);
assert.ok(!context.includes("2026-12-01 3000"), "the 7-day window must not reach back 9 days");
assert.ok(context.includes("Last 30 days: 5 logged days"), context);
assert.ok(context.includes("Weight: 75.2 kg (2026-12-01) to 74 kg (2026-12-08), -1.2 kg over 2 weigh-ins."), context);
assert.ok(!context.includes("undefined"), "missing profile fields must be omitted");
assert.ok(!context.includes("NaN"), "no arithmetic may leak NaN");
assert.ok(context.length < 6000, `context is ${context.length} chars`);

// A day with no logs must say so rather than inventing numbers.
const empty = buildAssistantContext({
  now: new Date(2026, 11, 10, 9, 0),
  today: "2026-12-10",
  meals: [],
  profile,
  waterMl: 0,
  sleepHours: null,
  plan: null,
  donePlanMealIds: [],
  history: [],
  historyDays: 30,
  streak: 0,
  weights: [],
  recent: [],
});
assert.ok(empty.includes("nothing logged yet"), empty);
assert.ok(empty.includes("Meals today: nothing logged yet."), empty);
assert.ok(empty.includes("Sleep: not logged (goal 8 h)."), empty);
assert.ok(empty.includes("Recent days: no logs."), empty);
assert.ok(empty.includes("Last 7 days: no logs."), empty);
assert.ok(empty.includes("Last 30 days: no logs."), empty);
assert.ok(!empty.includes("NaN"), empty);

// Calendar math is local and DST-safe.
assert.equal(shiftDateKey("2026-12-10", -6), "2026-12-04");
assert.equal(shiftDateKey("2026-03-01", -1), "2026-02-28");
assert.equal(shiftDateKey("2026-12-31", 1), "2027-01-01");

console.log("assistant context ok");
