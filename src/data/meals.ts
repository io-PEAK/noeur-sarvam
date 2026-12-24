import type { ImageSourcePropType } from "react-native";
import { SLOTS, type Slot } from "@/data/slots";

/**
 * Every dish in the app. The title must describe what is visible in `image`
 * (assets/images/dishes/). Only five photos exist, four containing dairy or fish,
 * so there is no vegan day yet.
 */

/** The four slots every log lands in, re-exported from their own module. */
export { SLOTS, type Slot };

export interface Dish {
  id: string;
  /** Day slot ("Breakfast" | "Lunch" | "Snack" | "Dinner"). */
  label: string;
  /** Must match the photo. */
  title: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Prep time shown on the Food tab. Absent for ad-hoc logged entries. */
  time?: string;
  /** Absent for ad-hoc logged entries — renderers must handle imageless dishes. */
  image?: ImageSourcePropType;
  tags: string[];
}

const img = {
  yogurt: require("../../assets/images/dishes/yogurt.jpg"),
  dal: require("../../assets/images/dishes/dal.jpg"),
  paneer: require("../../assets/images/dishes/paneer.jpg"),
  salmon: require("../../assets/images/dishes/salmon.jpg"),
  coffee: require("../../assets/images/dishes/coffee.jpg"),
};

export const YOGURT_BOWL: Dish = {
  id: "yogurt-bowl",
  label: "Breakfast",
  title: "Banana Honey Yogurt Bowl",
  kcal: 380,
  protein: 22,
  carbs: 54,
  fat: 9,
  time: "5 min",
  image: img.yogurt,
  tags: ["Breakfast", "Snacks", "High Protein"],
};

export const DAL_ROTIS: Dish = {
  id: "dal-rotis",
  label: "Lunch",
  title: "Dal Tadka & Rotis",
  kcal: 640,
  protein: 24,
  carbs: 92,
  fat: 18,
  time: "30 min",
  image: img.dal,
  tags: ["Indian", "High Protein"],
};

export const PANEER_TIKKA: Dish = {
  id: "paneer-tikka",
  label: "Snack",
  title: "Paneer Tikka Skewers",
  kcal: 340,
  protein: 24,
  carbs: 14,
  fat: 22,
  time: "25 min",
  image: img.paneer,
  tags: ["Indian", "Snacks", "High Protein"],
};

export const SALMON_POKE: Dish = {
  id: "salmon-poke",
  label: "Lunch",
  title: "Salmon Poke Bowl",
  kcal: 620,
  protein: 38,
  carbs: 56,
  fat: 20,
  time: "20 min",
  image: img.salmon,
  tags: ["High Protein"],
};

export const FLAT_WHITE: Dish = {
  id: "flat-white",
  label: "Snack",
  title: "Flat White",
  kcal: 120,
  protein: 8,
  carbs: 10,
  fat: 6,
  time: "2 min",
  image: img.coffee,
  tags: ["Breakfast", "Snacks"],
};

/** Veg day; also suitable for eggetarians. */
export const VEG_DAY: Dish[] = [
  YOGURT_BOWL,
  DAL_ROTIS,
  FLAT_WHITE,
  { ...PANEER_TIKKA, label: "Dinner" },
];

/** Non-veg day built around the salmon poke bowl. */
export const NONVEG_DAY: Dish[] = [
  YOGURT_BOWL,
  SALMON_POKE,
  FLAT_WHITE,
  { ...DAL_ROTIS, label: "Dinner" },
];

/** Food tab catalog; every entry depicts its own photo. */
export const FOOD_CATALOG: Dish[] = [
  SALMON_POKE,
  DAL_ROTIS,
  PANEER_TIKKA,
  YOGURT_BOWL,
  FLAT_WHITE,
];

export const FOOD_CATEGORIES = ["All", "Indian", "Breakfast", "High Protein", "Snacks"] as const;

/** Lookup for rendering a logged dish by id (image, prep time) regardless of today's plan. */
export const DISH_BY_ID: ReadonlyMap<string, Dish> = new Map(FOOD_CATALOG.map((d) => [d.id, d]));

/** Sensible day slot for an ad-hoc log, based on the time of day. Lives in `data/slots` so
 *  screens can use the clock without pulling in the dish catalogue and its photos. */
export { slotForNow } from "@/data/slots";
