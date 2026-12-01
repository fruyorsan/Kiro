import type { SeasonEffect } from "../season";

/**
 * The Polar organisation that owns the store. Public on purpose: the desktop
 * app validates licence keys against Polar's customer-portal endpoint, which
 * takes the key plus this id and needs no secret.
 */
export const POLAR_ORG_ID = "83a9dc1f-acea-444f-b417-ca61aef90c25";

/** Themes that are sold. Every other theme stays free for everyone. */
export const PREMIUM_THEMES: SeasonEffect[] = ["venom", "bordeaux", "tentacle"];

export function isPremiumTheme(season: string | null | undefined): season is SeasonEffect {
  return !!season && (PREMIUM_THEMES as string[]).includes(season);
}

export type StoreProductKind = "theme" | "bundle";

export interface StoreProduct {
  /** Polar product id. */
  id: string;
  /** Polar licence-key benefit id; the validate response returns this. */
  benefitId: string;
  kind: StoreProductKind;
  nameKey: string;
  descKey: string;
  price: string;
  oldPrice?: string;
  /** Polar checkout link. Empty until the link exists. */
  checkoutUrl: string;
  themes: SeasonEffect[];
  allAccess: boolean;
  includesPets: boolean;
}

/**
 * One entry per Polar product. `benefitId` is what turns a validated key into
 * an entitlement, so it must match the licence-key benefit attached to that
 * product in the Polar dashboard.
 */
export const STORE_PRODUCTS: StoreProduct[] = [
  {
    id: "41675fac-8c8a-47d0-9418-847a9153d28a",
    benefitId: "c788d0fc-1f25-4697-91a7-123f387ff57f",
    kind: "theme",
    nameKey: "store.product.venom",
    descKey: "store.product.venom.desc",
    price: "₺30",
    checkoutUrl: "https://buy.polar.sh/polar_cl_jrQZcTSAiyWwqm7vN4jNQHrzBYdQqO745flVG0t7UWd",
    themes: ["venom"],
    allAccess: false,
    // The theme's own pet (the spider) comes with the theme: it only exists
    // while that theme is painted. The snowman is the one pet sold on its own,
    // and it ships with the Lifetime bundle.
    includesPets: false,
  },
  {
    id: "90eda4ed-e0c2-4e1c-8f21-6225fa5dbbfb",
    benefitId: "e21b0db1-3083-4311-b0f1-1599d22b21ef",
    kind: "theme",
    nameKey: "store.product.bordeaux",
    descKey: "store.product.bordeaux.desc",
    price: "₺30",
    checkoutUrl: "https://buy.polar.sh/polar_cl_repMYFb9CiaIKoPm3ZlXub4cBJKWY8P5y0U2D10XJH8",
    themes: ["bordeaux"],
    allAccess: false,
    includesPets: false,
  },
  {
    id: "6962caf6-9d1e-4a06-99e6-22356856f912",
    benefitId: "1d931c42-896e-425f-b53c-9e01a1b416e7",
    kind: "theme",
    nameKey: "store.product.tentacle",
    descKey: "store.product.tentacle.desc",
    price: "₺30",
    checkoutUrl: "https://buy.polar.sh/polar_cl_HYAeA7LaQt7wkljysb4qKbAL4Gm4VQwcROeVi27I0fP",
    themes: ["tentacle"],
    allAccess: false,
    includesPets: false,
  },
];

export const LIFETIME_PRODUCT: StoreProduct = {
  id: "fb370747-6e44-4de6-807e-46ec5fdbedfc",
  benefitId: "3e006fb8-069a-4fe4-b11d-d31c95e39620",
  kind: "bundle",
  nameKey: "store.product.lifetime",
  descKey: "store.product.lifetime.desc",
  price: "₺129",
  oldPrice: "₺179",
  checkoutUrl: "https://buy.polar.sh/polar_cl_qHZCqyazjtSRRg3WBf0TW1gYZqC9G97Dy934f4c9x9W",
  themes: PREMIUM_THEMES,
  allAccess: true,
  includesPets: true,
};

export function productForBenefit(benefitId: string): StoreProduct | undefined {
  if (!benefitId) return undefined;
  if (LIFETIME_PRODUCT.benefitId === benefitId) return LIFETIME_PRODUCT;
  return STORE_PRODUCTS.find((product) => product.benefitId === benefitId);
}

export function productForId(id: string): StoreProduct | undefined {
  if (id === LIFETIME_PRODUCT.id) return LIFETIME_PRODUCT;
  return STORE_PRODUCTS.find((product) => product.id === id);
}
