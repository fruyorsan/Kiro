import { useEffect, useState } from "react";
import {
  LIFETIME_PRODUCT,
  PETS_PRODUCT,
  STORE_PRODUCTS,
  type StoreProduct,
} from "./catalog";

/**
 * Shelf prices come from a small JSON file on the project site, not only from
 * the compiled catalog.
 *
 * Why: the price lives in three places - Polar (what is actually charged), the
 * app's store tab (the label) and the README/site. Changing Polar needs no
 * release, but the label used to, which meant a price change could not ship
 * without a new build and the two could disagree for days. The catalog keeps a
 * fallback value for the very first launch and offline use; this file overrides
 * it as soon as it has been read once.
 *
 * A temporary sale (for example a Christmas discount) is just a `sale` block on
 * the product in the same file: it carries its own `price`, optional `oldPrice`
 * and a `startsAt` / `endsAt` window. The app checks that window against the
 * clock every time it applies the file, so the price returns to normal on its
 * own with no release and no second edit.
 *
 * To change a price from now on: edit `docs/prices.json`, push to `main`, and
 * installed copies pick it up within half an hour (immediately when the Store
 * tab is opened after the cache expires). No release required.
 *
 * The file is public and is fetched from GitHub Pages. No user data is sent;
 * it is a plain GET for a static JSON document.
 */
export const PRICES_URL = "https://fruyorsan.github.io/Kiro/prices.json";

const CACHE_KEY = "kiro-store-prices-v4";
// Short enough that a sale (or its removal) reaches installed copies quickly;
// the document is a few KB of static JSON on a CDN.
const REFRESH_MS = 2 * 60 * 1000;

/**
 * A price change that ships in the app must not be undone by a cached or
 * still-old copy of the remote file. Anything stamped before this date is
 * ignored, so the compiled catalog is what the user sees until the site has
 * been updated. Bump it together with the price change.
 */
const MIN_FILE_DATE = "2026-12-29";

const DEFAULT_PRICE_FILE: PriceFile = {
  updated: "2026-12-29",
  products: {
    "fb370747-6e44-4de6-807e-46ec5fdbedfc": {
      price: "₺215",
      usd: "~$5.99",
      doner: "≈ 1 zurna 🌯",
      sale: {
        price: "₺199",
        usd: "~$4.99",
        oldPrice: "₺215",
        startsAt: "2026-12-26T00:00:00+03:00",
        endsAt: "2027-01-01T23:59:59+03:00",
        checkoutUrl:
          "https://buy.polar.sh/polar_cl_qHZCqyazjtSRRg3WBf0TW1gYZqC9G97Dy934f4c9x9W?discount_code=CHRISTMAS27",
      },
    },
  },
};

export interface SaleOverride {
  /** Price shown while the sale window is active. */
  price?: string;
  usd?: string;
  doner?: string;
  /** Crossed-out "was" price. Defaults to the product's normal price. */
  oldPrice?: string;
  /** Checkout link used during the sale, e.g. one carrying ?discount_code=... */
  checkoutUrl?: string;
  /** ISO timestamps. Before startsAt or after endsAt the normal price applies. */
  startsAt?: string;
  endsAt?: string;
}

export interface PriceOverride {
  price?: string;
  usd?: string;
  doner?: string;
  /** Temporary discount with an automatic start/end. */
  sale?: SaleOverride;
}

export interface PriceFile {
  /** ISO date, for humans; not used for freshness decisions. */
  updated?: string;
  /** Keyed by Polar product id. */
  products?: Record<string, PriceOverride>;
}

export interface StorePrices {
  lifetime: StoreProduct;
  pets: StoreProduct;
  products: StoreProduct[];
}

interface Cache {
  at: number;
  file: PriceFile;
}

function readCache(): Cache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Cache;
    if (!parsed || typeof parsed.at !== "number" || !parsed.file) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(file: PriceFile) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), file }));
  } catch {
    // A full or disabled storage is not worth breaking the store over; the
    // values still apply for this session.
  }
}

/** An empty string in the file is a deliberate "hide this"; absent keeps the fallback. */
function pick(value: string | undefined, fallback: string | undefined): string | undefined {
  if (value === undefined) return fallback;
  return value.trim() || undefined;
}

/**
 * A remote override may only replace the Buy link with a real Polar checkout
 * URL. A typo, an empty string or any other host in `prices.json` falls back
 * to the link compiled into the app, so a bad price-file edit can never leave
 * the Buy button pointing at a dead page or somewhere unexpected.
 */
function isPolarCheckoutUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (host === "buy.polar.sh") return url.pathname.startsWith("/polar_cl_");
    if (host === "polar.sh" || host === "www.polar.sh") return url.pathname.startsWith("/checkout/");
    return false;
  } catch {
    return false;
  }
}

function trustedCheckoutUrl(override: string | undefined, fallback: string): string {
  const candidate = override?.trim();
  return candidate && isPolarCheckoutUrl(candidate) ? candidate : fallback.trim();
}

function withPrice(product: StoreProduct, override?: PriceOverride, now = Date.now()): StoreProduct {
  if (!override) return product;
  const price = override.price?.trim();
  const base: StoreProduct = {
    ...product,
    price: price ?? product.price,
    usd: pick(override.usd, product.usd),
    doner: pick(override.doner, product.doner),
    oldPrice: undefined,
    saleEndsAt: undefined,
  };
  const sale = override.sale;
  if (!sale || typeof sale !== "object") return base;
  const salePrice = sale.price?.trim();
  if (!salePrice) return base;
  const start = sale.startsAt ? Date.parse(sale.startsAt) : NaN;
  const end = sale.endsAt ? Date.parse(sale.endsAt) : NaN;
  if (Number.isFinite(start) && now < start) return base;
  if (Number.isFinite(end) && now > end) return base;
  return {
    ...base,
    price: salePrice,
    usd: pick(sale.usd, base.usd),
    doner: pick(sale.doner, base.doner),
    // The previous shelf price stays visible, crossed out, unless the file
    // names a different reference price.
    oldPrice: pick(sale.oldPrice, base.price) ?? base.oldPrice,
    // Only a trustworthy Polar link replaces the compiled checkout URL; an
    // invalid sale link keeps the normal one instead of breaking checkout.
    checkoutUrl: trustedCheckoutUrl(sale.checkoutUrl, base.checkoutUrl),
    saleEndsAt: Number.isFinite(end) ? new Date(end).toISOString() : undefined,
  };
}

/**
 * Replaces the catalog's shelf prices with whatever the price file says. Fields
 * the file omits keep the compiled value, so a partial file cannot blank a
 * price (which would leave a "buy" button with no number next to it).
 */
export function applyPriceFile(file: PriceFile | null, now = Date.now()): StorePrices {
  // Ignore a file that predates this build's prices: a stale site copy (or a
  // cache written by the previous version) would otherwise put the old label
  // back after a price change shipped inside the app.
  if (!file || (file.updated && file.updated < MIN_FILE_DATE)) file = DEFAULT_PRICE_FILE;
  const overrides = file?.products ?? {};
  const product = (p: StoreProduct) => withPrice(p, overrides[p.id], now);
  return {
    lifetime: product(LIFETIME_PRODUCT),
    pets: product(PETS_PRODUCT),
    products: STORE_PRODUCTS.map(product),
  };
}

function pricesFromCache(): StorePrices {
  return applyPriceFile(readCache()?.file ?? null);
}

/** Earliest sale end still in the future, so the UI can flip back to normal on time. */
function nextSaleEnd(prices: StorePrices): number | null {
  const now = Date.now();
  let next: number | null = null;
  for (const product of [prices.lifetime, prices.pets, ...prices.products]) {
    if (!product.saleEndsAt) continue;
    const ms = Date.parse(product.saleEndsAt);
    if (!Number.isFinite(ms) || ms <= now) continue;
    if (next === null || ms < next) next = ms;
  }
  return next;
}

/**
 * The store's prices, refreshed at most every half hour.
 *
 * The first render is synchronous (cached file, or the compiled catalog) so the
 * tab never flashes a stale price before the network replies.
 */
export function useStorePrices(): StorePrices {
  const [prices, setPrices] = useState<StorePrices>(pricesFromCache);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        // `no-store`: GitHub Pages sets a long-ish cache lifetime on assets, and
        // a price change should not wait for an HTTP cache to expire as well.
        const res = await fetch(PRICES_URL, { cache: "no-store" });
        if (!res.ok) return;
        const file = (await res.json()) as PriceFile;
        if (cancelled || !file || typeof file !== "object") return;
        writeCache(file);
        setPrices(applyPriceFile(file));
      } catch {
        // Offline, blocked, or the file is temporarily missing: the cached or
        // compiled prices stay on screen, which is the safe direction.
      }
    };

    const refreshIfStale = () => {
      const cached = readCache();
      if (!cached || Date.now() - cached.at >= REFRESH_MS) void load();
    };

    refreshIfStale();
    // Settings is rebuilt on each open, but a window kept open across the cache
    // window should still pick up a new sale when the user comes back to it.
    const onFocus = () => refreshIfStale();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  // Apply the cached file again the moment the active sale ends: the window is
  // evaluated against the clock, so no fetch is needed for the rollback.
  const saleEndsAt = nextSaleEnd(prices);
  useEffect(() => {
    if (saleEndsAt === null) return;
    const delay = Math.min(Math.max(saleEndsAt - Date.now() + 1000, 1000), 2_000_000_000);
    const id = window.setTimeout(() => setPrices(pricesFromCache()), delay);
    return () => window.clearTimeout(id);
  }, [saleEndsAt]);

  return prices;
}
