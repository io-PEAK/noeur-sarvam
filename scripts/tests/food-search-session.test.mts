import assert from "node:assert";
import { createFoodSearchSession, type FoodSearchSessionDeps } from "../../src/lib/food-search-session";
import type { IndianFood } from "../../src/data/indian-foods";
import type { OffProduct } from "../../src/lib/openfoodfacts";

// The session owns the local-first race policy: instant local hits, one debounced remote fetch,
// stale responses dropped, photos enriched after the list, failures kept apart from local hits.
interface Timer {
  run: () => void;
  ms: number;
  cancelled: boolean;
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function harness(overrides: Partial<FoodSearchSessionDeps> = {}) {
  const timers: Timer[] = [];
  const remoteCalls: string[] = [];
  const localCalls: string[] = [];
  const pending: Array<ReturnType<typeof deferred<OffProduct[]>>> = [];
  const deps: FoodSearchSessionDeps = {
    searchLocal: (text) => {
      localCalls.push(text);
      return [{ name: `local:${text}` } as IndianFood];
    },
    searchRemote: (text) => {
      remoteCalls.push(text);
      const d = deferred<OffProduct[]>();
      pending.push(d);
      return d.promise;
    },
    loadImages: () => new Promise<OffProduct[]>(() => {}),
    debounceMs: 450,
    schedule: (run, ms) => {
      const t: Timer = { run, ms, cancelled: false };
      timers.push(t);
      return t;
    },
    cancel: (handle) => {
      (handle as Timer).cancelled = true;
    },
    mapError: () => "boom",
    ...overrides,
  };
  const session = createFoodSearchSession(deps);
  const flushTimers = () => {
    for (const t of timers.splice(0)) if (!t.cancelled) t.run();
  };
  return { session, timers, remoteCalls, localCalls, pending, flushTimers };
}

// A one-letter query never searches and clears nothing into the remote lane.
{
  const h = harness();
  h.session.setQuery("r");
  const s = h.session.getState();
  assert.equal(s.isSearching, false);
  assert.equal(s.searching, false);
  assert.deepEqual(s.local, []);
  assert.deepEqual(s.products, []);
  assert.equal(h.timers.length, 0, "no remote timer for a short query");
  assert.deepEqual(h.remoteCalls, []);
}

// Local hits land synchronously with the quantity stripped, and searching starts.
{
  const h = harness();
  h.session.setQuery("2 roti");
  const s = h.session.getState();
  assert.deepEqual(h.localCalls, ["roti"], "local adapter gets the parsed text");
  assert.equal(s.local[0].name, "local:roti");
  assert.equal(s.isSearching, true);
  assert.equal(s.searching, true);
  assert.equal(s.error, null);
  assert.equal(h.timers[0].ms, 450, "remote fetch debounced at 450ms");
}

// Rapid typing coalesces to one remote call for the newest query.
{
  const h = harness();
  h.session.setQuery("roti");
  h.session.setQuery("dal");
  assert.equal(h.timers[0].cancelled, true, "the earlier debounce is cancelled");
  h.flushTimers();
  assert.deepEqual(h.remoteCalls, ["dal"]);
}

// Happy path: products land, searching stops, then photos replace the list in place.
{
  const images = deferred<OffProduct[]>();
  const h = harness({
    loadImages: async (products) => {
      for (const p of products) (p as unknown as Record<string, unknown>).image = "img";
      return images.promise;
    },
  });
  h.session.setQuery("roti");
  h.flushTimers();
  const found = [{ code: "1" } as OffProduct];
  h.pending[0].resolve(found);
  await tick();
  let s = h.session.getState();
  assert.equal(s.products, found);
  assert.equal(s.searching, false);
  images.resolve(found);
  await tick();
  s = h.session.getState();
  assert.notEqual(s.products, found, "photo enrichment publishes a fresh list");
  assert.equal((s.products[0] as unknown as Record<string, unknown>).image, "img");
}

// Out-of-order responses: the late older answer is dropped.
{
  const h = harness();
  h.session.setQuery("roti");
  h.flushTimers();
  h.session.setQuery("dal");
  h.flushTimers();
  const bProducts = [{ code: "b" } as OffProduct];
  h.pending[1].resolve(bProducts);
  await tick();
  h.pending[0].resolve([{ code: "a" } as OffProduct]);
  await tick();
  assert.equal(h.session.getState().products, bProducts, "stale response dropped");
  assert.equal(h.session.getState().searching, false);
}

// A remote failure keeps local hits and surfaces its own message.
{
  const h = harness();
  h.session.setQuery("roti");
  h.flushTimers();
  h.pending[0].reject(new Error("down"));
  await tick();
  const s = h.session.getState();
  assert.equal(s.error, "boom");
  assert.deepEqual(s.products, []);
  assert.equal(s.local[0].name, "local:roti", "local hits survive a remote failure");
  assert.equal(s.searching, false);
}

// A stale rejection after a newer success changes nothing.
{
  const h = harness();
  h.session.setQuery("roti");
  h.flushTimers();
  h.session.setQuery("dal");
  h.flushTimers();
  h.pending[1].resolve([{ code: "b" } as OffProduct]);
  await tick();
  h.pending[0].reject(new Error("down"));
  await tick();
  const s = h.session.getState();
  assert.equal(s.error, null);
  assert.equal(s.products[0].code, "b");
}

// Reset during flight drops the late answer and returns to a clean field.
{
  const h = harness();
  h.session.setQuery("roti");
  h.flushTimers();
  h.session.reset();
  h.pending[0].resolve([{ code: "1" } as OffProduct]);
  await tick();
  const s = h.session.getState();
  assert.equal(s.query, "");
  assert.deepEqual(s.products, []);
  assert.equal(s.searching, false);
  assert.equal(s.isSearching, false);
}

// Dropping back under two characters clears the remote lane.
{
  const h = harness();
  h.session.setQuery("roti");
  h.flushTimers();
  h.pending[0].resolve([{ code: "1" } as OffProduct]);
  await tick();
  h.session.setQuery("r");
  const s = h.session.getState();
  assert.deepEqual(s.products, []);
  assert.equal(s.searching, false);
}

// Dispose (unmount) invalidates in-flight work.
{
  const h = harness();
  h.session.setQuery("roti");
  h.flushTimers();
  h.session.dispose();
  h.pending[0].resolve([{ code: "1" } as OffProduct]);
  await tick();
  assert.deepEqual(h.session.getState().products, [], "disposed session ignores late answers");
}

// The default error mapper falls back to the friendly copy for an empty failure.
{
  const timers: Timer[] = [];
  const d = deferred<OffProduct[]>();
  const session = createFoodSearchSession({
    searchRemote: () => d.promise,
    schedule: (run) => {
      const t: Timer = { run, ms: 0, cancelled: false };
      timers.push(t);
      return t;
    },
    cancel: (handle) => {
      (handle as Timer).cancelled = true;
    },
  });
  session.setQuery("roti");
  for (const t of timers.splice(0)) if (!t.cancelled) t.run();
  d.reject(new Error(""));
  await tick();
  assert.equal(session.getState().error, "Search isn’t available right now. Try again.");
}

console.log("food search session ok");
