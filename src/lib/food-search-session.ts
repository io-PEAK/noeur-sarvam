import type { IndianFood } from "@/data/indian-foods";
import { friendlyErrorMessage } from "@/lib/errors";
import type { OffProduct } from "@/lib/openfoodfacts";
import { parseQuery } from "@/lib/portion";

/** Local hits land instantly; the remote directory answers second, photos after the list. */
export interface FoodSearchSessionDeps {
  searchRemote: (text: string) => Promise<OffProduct[]>;
  searchLocal?: (text: string) => IndianFood[];
  loadImages?: (products: OffProduct[]) => Promise<OffProduct[]>;
  debounceMs?: number;
  schedule?: (run: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
  mapError?: (error: unknown) => string;
}

export interface FoodSearchSessionState {
  query: string;
  /** The query with quantity and unit removed, ready for both adapters. */
  text: string;
  local: IndianFood[];
  products: OffProduct[];
  searching: boolean;
  error: string | null;
  isSearching: boolean;
}

const initialState = (): FoodSearchSessionState => ({
  query: "",
  text: "",
  local: [],
  products: [],
  searching: false,
  error: null,
  isSearching: false,
});

/** Owns the search race policy; only the newest request may write results. */
export function createFoodSearchSession(deps: FoodSearchSessionDeps) {
  const schedule = deps.schedule ?? ((run: () => void, ms: number) => setTimeout(run, ms));
  const cancel =
    deps.cancel ??
    ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const mapError =
    deps.mapError ??
    ((error: unknown) =>
      friendlyErrorMessage(
        error,
        "Search isn’t available right now. Try again.",
        "Couldn’t reach the online food directory. Check your connection and try again.",
      ));
  const debounceMs = deps.debounceMs ?? 450;

  let state: FoodSearchSessionState = initialState();
  let counter = 0;
  let timer: unknown = null;
  const listeners = new Set<() => void>();

  const update = (patch: Partial<FoodSearchSessionState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  const setQuery = (value: string) => {
    if (timer != null) {
      cancel(timer);
      timer = null;
    }
    const id = ++counter;
    const trimmed = value.trim();
    if (trimmed.length < 2) {
      update({
        query: value,
        text: parseQuery(value).text,
        local: [],
        products: [],
        searching: false,
        error: null,
        isSearching: false,
      });
      return;
    }
    const text = parseQuery(value).text;
    update({
      query: value,
      text,
      local: deps.searchLocal ? deps.searchLocal(text) : [],
      searching: true,
      error: null,
      isSearching: true,
    });
    timer = schedule(() => {
      timer = null;
      void (async () => {
        try {
          const found = await deps.searchRemote(text);
          if (id !== counter) return;
          update({ products: found });
          // Photos come after the list: rows show their placeholder until they land.
          if (deps.loadImages) {
            void deps.loadImages(found).then(() => {
              if (id === counter) update({ products: [...found] });
            });
          }
        } catch (error) {
          if (id !== counter) return;
          update({ products: [], error: mapError(error) });
        } finally {
          if (id === counter) update({ searching: false });
        }
      })();
    }, debounceMs);
  };

  const reset = () => {
    if (timer != null) {
      cancel(timer);
      timer = null;
    }
    counter += 1;
    state = initialState();
    for (const listener of listeners) listener();
  };

  const dispose = () => {
    if (timer != null) {
      cancel(timer);
      timer = null;
    }
    counter += 1;
  };

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setQuery,
    reset,
    dispose,
  };
}

export type FoodSearchSession = ReturnType<typeof createFoodSearchSession>;
