import AsyncStorage from "@react-native-async-storage/async-storage";
import type { OffProduct } from "./openfoodfacts";

const KEY = "noeur.barcode-cache.v1";
const HIT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 200;

interface Entry {
  at: number;
  product: OffProduct | null;
}

type Store = Record<string, Entry>;

let store: Store | null = null;
let loading: Promise<Store> | null = null;
let writing: Promise<void> = Promise.resolve();

function readStore(raw: string | null): Store {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Store;
  } catch {
    return {};
  }
}

async function load(): Promise<Store> {
  if (store) return store;
  if (!loading) {
    loading = AsyncStorage.getItem(KEY)
      .then(readStore)
      .catch(() => ({}));
  }
  store = await loading;
  loading = null;
  return store;
}

function persist(): void {
  const snapshot = store;
  if (!snapshot) return;
  writing = writing
    .then(() => AsyncStorage.setItem(KEY, JSON.stringify(snapshot)))
    .catch(() => {});
}

function prune(s: Store): void {
  const keys = Object.keys(s);
  if (keys.length <= MAX_ENTRIES) return;
  keys
    .sort((a, b) => s[a].at - s[b].at)
    .slice(0, keys.length - MAX_ENTRIES)
    .forEach((key) => delete s[key]);
}

/** A cached product, a cached miss, or undefined when the code was never asked about. */
export async function readCachedBarcode(
  code: string,
): Promise<OffProduct | null | undefined> {
  const s = await load();
  const entry = s[code];
  if (!entry) return undefined;
  const ttl = entry.product ? HIT_TTL_MS : MISS_TTL_MS;
  if (Date.now() - entry.at > ttl) {
    delete s[code];
    persist();
    return undefined;
  }
  return entry.product;
}

export async function rememberBarcode(
  code: string,
  product: OffProduct | null,
): Promise<void> {
  const s = await load();
  s[code] = { at: Date.now(), product };
  prune(s);
  persist();
}
