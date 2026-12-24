/**
 * Daily calorie and macro targets from body stats.
 *
 * Calories: Mifflin-St Jeor resting energy × activity factor, then a goal adjustment.
 *   bmr = 10×weight(kg) + 6.25×height(cm) − 5×age + sex constant
 *
 * Protein: weight × g/kg by goal. ~1.6 g/kg is where more stops helping trained people; a deficit
 * needs the higher end to hold lean mass, and past 60 the figure rises slightly. Adolescents get
 * the adolescent figure. Protein never takes more than a third of the calories.
 *
 * Fat: essential fat and hormones set a per-kilo floor; the usual calorie share is the target,
 * capped at a third of calories.
 *
 * Carbs: the remainder, with the 130 g/day the brain runs on protected — fat gives up the
 * difference, protein never does.
 *
 * Estimates for healthy adults, not medical advice.
 */
export type Sex = "male" | "female" | "other";
export type Activity = "sedentary" | "light" | "moderate" | "active";
export type Goal = "muscle" | "fatloss" | "recomp";
/** kg per week the user wants to move. Only used for muscle and fat-loss goals. */
export type Pace = 0.25 | 0.5 | 0.75;

export interface BodyStats {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  activity: Activity;
  goal: Goal;
  pace: Pace;
}

export interface Targets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Resting energy and maintenance, so the UI can show where the number came from. */
  bmr: number;
  tdee: number;
  note: string | null;
  /** How the split was reached, in plain words, for the line under the numbers. */
  basis: string;
}

export const ACTIVITY_FACTOR: Record<Activity, number> = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };
const SEX_CONSTANT: Record<Sex, number> = { male: 5, female: -161, other: -78 };
const MIN_KCAL: Record<Sex, number> = { male: 1500, female: 1200, other: 1350 };

/** Protein per kilo of body weight, by goal. */
const PROTEIN_PER_KG: Record<Goal, number> = { fatloss: 2.2, muscle: 1.8, recomp: 1.9 };
/** Growing bodies get the adolescent figure, not the adult one. */
const TEEN_PROTEIN_PER_KG = 1.4;
/** Past 60, muscle answers to protein less well, so it is asked for a little more. */
const OLDER_ADULT_PROTEIN_BUMP = 0.2;
/** Protein may not take more than this share of the calories. */
const PROTEIN_CEILING_SHARE = 0.35;
/** Essential fat and hormones: the floor, per kilo. */
const FAT_FLOOR_PER_KG = 0.7;
/** Fat's share of the calories, and the most it may take. */
const FAT_SHARE = 0.25;
const FAT_CEILING_SHARE = 0.35;
/** The brain runs on glucose: 130 g of carbohydrate a day is the floor. */
const CARBS_FLOOR = 130;
/** Base of Devine's ideal body weight for the height, per sex. */
const IBW_BASE: Record<Sex, number> = { male: 50, female: 45.5, other: 47.75 };

export const LIMITS = { age: [13, 90], heightCm: [120, 230], weightKg: [30, 250] } as const;
export const clamp = (n: number, [lo, hi]: readonly [number, number]) => Math.min(Math.max(n, lo), hi);

/**
 * The weight protein is sized to. Protein works on lean mass, and past a BMI of 30 much of the
 * bodyweight is fat, so the figure steps down to the adjusted body weight: ideal weight for the
 * height plus two fifths of the excess. Below that line the plain weight is the basis.
 */
export function proteinBasisWeight(sex: Sex, heightCm: number, weightKg: number): { kg: number; leanAdjusted: boolean } {
  const bmi = weightKg / (heightCm / 100) ** 2;
  if (bmi < 30) return { kg: weightKg, leanAdjusted: false };
  const ibw = IBW_BASE[sex] + 0.906 * (heightCm - 152.4);
  const adjusted = ibw + 0.4 * (weightKg - ibw);
  return { kg: Math.min(weightKg, adjusted), leanAdjusted: true };
}

export function computeTargets(b: BodyStats): Targets {
  const age = clamp(b.age, LIMITS.age);
  const h = clamp(b.heightCm, LIMITS.heightCm);
  const w = clamp(b.weightKg, LIMITS.weightKg);
  const bmr = 10 * w + 6.25 * h - 5 * age + SEX_CONSTANT[b.sex];
  const tdee = bmr * ACTIVITY_FACTOR[b.activity];

  let adjust = 0;
  let note: string | null = null;
  if (age < 18) {
    note = "Under 18, so Noeur uses maintenance calories. Growing bodies shouldn’t be put on a deficit.";
  } else if (b.goal === "fatloss") {
    // A quarter of maintenance is the most a deficit should ever be.
    adjust = -Math.min(b.pace * 1100, tdee * 0.25);
  } else if (b.goal === "muscle") {
    adjust = 100 + b.pace * 400;
  }

  let kcal = tdee + adjust;
  if (kcal < MIN_KCAL[b.sex]) {
    kcal = MIN_KCAL[b.sex];
    note = "That pace would drop below a safe minimum, so the target is held at the minimum.";
  }
  const calories = Math.round(kcal / 10) * 10;

  // Protein: sized to the leaner part of the body, the calorie budget second.
  const basisWeight = proteinBasisWeight(b.sex, h, w);
  const proteinPerKg =
    age < 18 ? TEEN_PROTEIN_PER_KG : PROTEIN_PER_KG[b.goal] + (age >= 60 ? OLDER_ADULT_PROTEIN_BUMP : 0);
  const protein = Math.round(
    Math.min(basisWeight.kg * proteinPerKg, (calories * PROTEIN_CEILING_SHARE) / 4),
  );

  // Fat: the essential floor per kilo, the share of the calories as the target, and the
  // ceiling as the limit.
  const fatFloor = w * FAT_FLOOR_PER_KG;
  const fatTarget = (calories * FAT_SHARE) / 9;
  const fatCeiling = (calories * FAT_CEILING_SHARE) / 9;
  let fat = Math.round(Math.min(Math.max(fatFloor, fatTarget), fatCeiling));

  // Carbs: what the other two leave, with the brain's glucose floor protected — fat gives
  // up the difference, protein does not.
  let carbs = Math.round((calories - protein * 4 - fat * 9) / 4);
  if (carbs < CARBS_FLOOR) {
    const missing = (CARBS_FLOOR - carbs) * 4;
    if (fat * 9 - missing > 0) {
      fat = Math.round((fat * 9 - missing) / 9);
      carbs = CARBS_FLOOR;
    }
  }

  const fatShare = Math.round((fat * 9 * 100) / calories);
  const basis = `Protein ${proteinPerKg.toFixed(1)} g per kg of ${
    basisWeight.leanAdjusted ? "lean-adjusted body weight" : "body weight"
  }, fat ${fatShare}% of your calories, and carbs filling the rest.`;
  return { calories, protein, carbs, fat, bmr: Math.round(bmr), tdee: Math.round(tdee), note, basis };
}
