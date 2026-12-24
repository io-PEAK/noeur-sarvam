import { useCallback, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LOCAL_KEYS } from "@/data/local-data";

/** One food inside a saved meal: what `logCustomFood` needs to log it again. */
export interface FavouriteEntry {
  title: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface FavouriteMeal {
  id: string;
  name: string;
  entries: FavouriteEntry[];
}

/*
 * Saved meals live on-device, like the plan and sleep. A single module-level cache keeps every
 * reader in sync, so a save in chat shows up in Quick log immediately.
 */
let cache: FavouriteMeal[] | null = null;
let loading: Promise<FavouriteMeal[]> | null = null;
const listeners = new Set<(meals: FavouriteMeal[]) => void>();

function publish(next: FavouriteMeal[]) {
  cache = next;
  for (const l of listeners) l(next);
  AsyncStorage.setItem(LOCAL_KEYS.favouriteMeals, JSON.stringify(next)).catch(() => {});
}

async function ensureLoaded(): Promise<FavouriteMeal[]> {
  if (cache) return cache;
  if (!loading) {
    loading = AsyncStorage.getItem(LOCAL_KEYS.favouriteMeals)
      .then((raw) => {
        const parsed = raw ? (JSON.parse(raw) as FavouriteMeal[]) : [];
        // Anything saved while the load was in flight stays on top of what was stored.
        cache = [...(cache ?? []), ...parsed.filter((m) => !(cache ?? []).some((c) => c.id === m.id))];
        return cache;
      })
      .catch(() => (cache = []))
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

export function useFavouriteMeals() {
  const [meals, setMeals] = useState<FavouriteMeal[]>(cache ?? []);

  useEffect(() => {
    listeners.add(setMeals);
    ensureLoaded().then(setMeals);
    return () => {
      listeners.delete(setMeals);
    };
  }, []);

  /** Returns the new meal's id, so the caller can take it back out with `removeFavourite`. */
  const addFavourite = useCallback(async (name: string, entries: FavouriteEntry[]) => {
    const current = await ensureLoaded();
    const id = `${Date.now()}`;
    publish([{ id, name, entries }, ...current]);
    return id;
  }, []);

  const removeFavourite = useCallback(async (id: string) => {
    const current = await ensureLoaded();
    publish(current.filter((m) => m.id !== id));
  }, []);

  return { meals, addFavourite, removeFavourite };
}
