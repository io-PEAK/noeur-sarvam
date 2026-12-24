/**
 * Open Food Facts client: free, no key, no account. Barcode lookup and text search, normalized
 * to what the app logs. Docs: https://world.openfoodfacts.org/data
 *
 * OFF's results are loose matches over a noisy crowd-sourced database: the same product exists
 * under several barcodes with different calories, and unrelated products sneak in. Fetch a page,
 * then rank and collapse duplicates locally.
 *
 * Two services fail apart: search.openfoodfacts.org answers text queries, world.openfoodfacts.org
 * answers a barcode and holds pictures. The search index has no images, so rows get theirs from
 * the product documents.
 */

import { gtinVariants } from "./barcode";
import { readCachedBarcode, rememberBarcode } from "./barcode-cache";

const SEARCH = "https://search.openfoodfacts.org/search";
const PRODUCT = "https://world.openfoodfacts.org/api/v2/product";
const HEADERS = { "User-Agent": "Noeur/1.0 (nutrition tracker)" };

export interface OffNutriments {
  kcal100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
}

export interface OffProduct {
  code: string;
  title: string;
  brand: string | null;
  image: string | null;
  serving: string | null;
  nutriments: OffNutriments;
}

export interface OffApiProduct {
  code?: string;
  product_name?: string;
  brands?: string;
  image_url?: string;
  image_front_url?: string;
  serving_size?: string;
  nutriments?: {
    "energy-kcal_100g"?: number;
    energy_100g?: number;
    proteins_100g?: number;
    carbohydrates_100g?: number;
    fat_100g?: number;
  };
}

function toKcal(n: OffApiProduct["nutriments"]): number {
  if (!n) return 0;
  if (typeof n["energy-kcal_100g"] === "number") return Math.max(n["energy-kcal_100g"], 0);
  if (typeof n.energy_100g === "number") return Math.max((n.energy_100g as number) / 4.184, 0);
  return 0;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Latin accents folded away so a "pate" query still finds "Pâte de campagne". */
const fold = (s: string) => {
  try {
    return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch {
    return s;
  }
};

/** Lowercased word tokens: "Pâte à Tartiner!" → ["pate","a","tartiner"] (punctuation out). */
const words = (s: string) =>
  fold(s.toLowerCase())
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

export function normalizeProduct(code: string, p: OffApiProduct): OffProduct | null {
  // Collapse the whitespace soup some retailer feeds carry, or titles wrap awkwardly.
  const title = (p.product_name ?? "").replace(/\s+/g, " ").trim();
  if (!title) return null;
  return {
    code,
    title,
    brand: (p.brands ?? "").split(",")[0]?.replace(/\s+/g, " ").trim() || null,
    image: p.image_front_url || p.image_url || null,
    serving: p.serving_size || null,
    nutriments: {
      kcal100g: Math.round(toKcal(p.nutriments)),
      // OFF stores floats like 11.699999809265 — a raw trailing blob in the UI.
      protein100g: round1(p.nutriments?.proteins_100g ?? 0),
      carbs100g: round1(p.nutriments?.carbohydrates_100g ?? 0),
      fat100g: round1(p.nutriments?.fat_100g ?? 0),
    },
  };
}

/**
 * Rank OFF results and collapse near-duplicates.
 *
 * Tiers: 0 = title starts with the query (so "Granola …" beats "Cookies Granola"), 1 = every
 * query token appears in the title, 2 = matched through the brand only. Anything else is dropped
 * unless nothing matches, so a typo still shows OFF's fuzzy results.
 *
 * Duplicates: same title and leading brand word means the same shelf product under several
 * barcodes; the first (most popular) wins, so a product appears once with one calorie count.
 */
export function rankFoods(products: OffProduct[], query: string, limit = 15): OffProduct[] {
  const q = words(query);
  if (!q.length) return products.slice(0, limit);

  const scored = products.map((p, i) => {
    const tw = words(p.title);
    const bw = words(p.brand ?? "");
    const allInTitle = q.every((t) => tw.some((w) => w.startsWith(t)));
    const allInBrand = q.every((t) => bw.some((w) => w.startsWith(t)));
    const tier = allInTitle ? (tw[0]?.startsWith(q[0]) ? 0 : 1) : allInBrand ? 2 : 3;
    return { p, i, tier };
  });

  const matched = scored.filter((s) => s.tier < 3);
  const pool = (matched.length ? matched : scored).sort((a, b) => a.tier - b.tier || a.i - b.i);

  const out: OffProduct[] = [];
  const seenCodes = new Set<string>();
  const seenNames = new Set<string>();
  for (const { p } of pool) {
    const nameKey = `${words(p.title).join(" ")}|${words(p.brand ?? "")[0] ?? ""}`;
    if (seenCodes.has(p.code) || seenNames.has(nameKey)) continue;
    seenCodes.add(p.code);
    seenNames.add(nameKey);
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * OFF's search backend 503s in bursts under load, so give a 5xx one spaced retry; other failures
 * throw immediately. The message names the service on purpose: the public directory failed, not
 * the app's on-device food table.
 *
 * Abort after four seconds so a dead connection settles into "couldn't reach" instead of pending
 * forever. Retry only a 5xx that arrives quickly; waiting out a second timeout after a slow
 * failure doubles the wait for an answer already known to fail.
 */
const FETCH_TIMEOUT_MS = 4000;
const RETRY_WINDOW_MS = 1200;

async function fetchOff<T>(url: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      let res: Response;
      try {
        res = await fetch(url, { headers: HEADERS, signal: controller.signal });
      } catch {
        // Offline, DNS failure, a dropped socket and the client timeout all land here before
        // there is a status.
        throw new Error(
          "Couldn’t reach the online food directory. Check your connection and try again.",
        );
      }
      if (res.ok) {
        try {
          return (await res.json()) as T;
        } catch {
          throw new Error(
            "The online food directory sent an unexpected response. Try again in a moment.",
          );
        }
      }
      if (attempt === 0 && res.status >= 500 && Date.now() - started < RETRY_WINDOW_MS) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      throw new Error(
        res.status >= 500
          ? "The online food directory is having a moment. The foods on your device still work."
          : "Couldn’t reach the online food directory. Check your connection and try again.",
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Looks up one product across its GTIN variants, using a local cache; null when every variant is unknown. */
export async function lookupBarcode(barcode: string): Promise<OffProduct | null> {
  const raw = barcode.trim();
  if (!raw) return null;
  const variants = gtinVariants(raw);
  for (const code of variants.length ? variants : [raw]) {
    const cached = await readCachedBarcode(code);
    if (cached !== undefined) {
      if (cached) return cached;
      continue;
    }
    const json = await fetchOff<{ status?: number; product?: OffApiProduct }>(
      `${PRODUCT}/${encodeURIComponent(code)}.json?fields=product_name,brands,nutriments,image_url,image_front_url,serving_size`,
    );
    const product =
      json.status === 1 && json.product
        ? normalizeProduct(json.product.code || code, json.product)
        : null;
    await rememberBarcode(code, product);
    if (product) return product;
  }
  return null;
}

/** A hit from the search backend. The shape is its own: brands come back as a list. */
interface OffSearchHit {
  code?: string;
  product_name?: string;
  brands?: string[];
  nutriments?: OffApiProduct["nutriments"];
}

/** Codes whose picture we already know, so a repeat search doesn't ask for them again. */
const imageCache = new Map<string, string>();

/**
 * The search index carries no pictures, so rows take theirs from the product documents. This runs
 * after the list is on screen; a row shows the food emoji until the picture lands.
 */
export async function loadProductImages(products: OffProduct[], count = 8): Promise<OffProduct[]> {
  await Promise.all(
    products.slice(0, count).map(async (p) => {
      if (!p.code || p.image) return;
      const cached = imageCache.get(p.code);
      if (cached) {
        p.image = cached;
        return;
      }
      try {
        const json = await fetchOff<{ product?: OffApiProduct }>(
          `${PRODUCT}/${encodeURIComponent(p.code)}.json?fields=image_front_url,image_url`,
        );
        const image = json.product?.image_front_url || json.product?.image_url;
        if (image) {
          p.image = image;
          imageCache.set(p.code, image);
        }
      } catch {
        // No photo for this one: the row shows the food emoji instead.
      }
    }),
  );
  return products;
}

/** Text search. Empty query returns []. */
export async function searchFoods(query: string, limit = 15): Promise<OffProduct[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const params = new URLSearchParams({
    q,
    page_size: "40",
    fields: "code,product_name,brands,nutriments",
  });
  const json = await fetchOff<{ hits?: OffSearchHit[] }>(`${SEARCH}?${params.toString()}`);
  const out: OffProduct[] = [];
  for (const h of json.hits ?? []) {
    const p = normalizeProduct(h.code ?? "", {
      code: h.code,
      product_name: h.product_name,
      brands: (h.brands ?? []).join(","),
      nutriments: h.nutriments,
    });
    if (p && p.nutriments.kcal100g > 0) out.push(p);
  }
  return rankFoods(out, q, limit);
}
