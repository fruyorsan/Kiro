import type { SeasonEffect } from "../season";

/**
 * The Polar organisation that owns the store. Public on purpose: the desktop
 * app validates licence keys against Polar's customer-portal endpoint, which
 * takes the key plus this id and needs no secret.
 */
export const POLAR_ORG_ID = "83a9dc1f-acea-444f-b417-ca61aef90c25";

/** Themes that are sold. Every other theme stays free for everyone. */
export const PREMIUM_THEMES: SeasonEffect[] = [
  "venom",
  "bordeaux",
  "tentacle",
];

export function isPremiumTheme(season: string | null | undefined): season is SeasonEffect {
  return !!season && (PREMIUM_THEMES as string[]).includes(season);
}

export type StoreProductKind = "theme" | "pets" | "bundle";

export interface StoreProduct {
  /** Polar product id. */
  id: string;
  /** Polar licence-key benefit id; the validate response returns this. */
  benefitId: string;
  kind: StoreProductKind;
  nameKey: string;
  descKey: string;
  price: string;
  usd?: string;
  oldPrice?: string;
  doner?: string;
  /** Polar checkout link. Empty until the link exists. */
  checkoutUrl: string;
  themes: SeasonEffect[];
  allAccess: boolean;
  includesPets: boolean;
}

/**
 * The botanical trio: richer siblings of the three free seasonal themes
 * (snow → Aurora, autumn → Ember, blossom → Yozakura). Sold as one pack while
 * the individual Polar products do not exist yet; the checkout link stays
 * empty, and the store card renders its "coming soon" state until it is set.
 */
export const BOTANICA_PRODUCT: StoreProduct = {
  id: "",
  benefitId: "",
  kind: "bundle",
  nameKey: "store.product.botanica",
  descKey: "store.product.botanica.desc",
  price: "₺79",
  doner: "≈ ¾ döner 🥙",
  checkoutUrl: "",
  themes: [],
  allAccess: false,
  includesPets: false,
};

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
    price: "₺49",
  usd: "~$2.99",
  doner: "≈ ½ döner 🥙",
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
    price: "₺49",
  usd: "~$2.99",
  doner: "≈ ½ döner 🥙",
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
    price: "₺49",
  usd: "~$2.99",
  doner: "≈ ½ döner 🥙",
    checkoutUrl: "https://buy.polar.sh/polar_cl_HYAeA7LaQt7wkljysb4qKbAL4Gm4VQwcROeVi27I0fP",
    themes: ["tentacle"],
    allAccess: false,
    includesPets: false,
  },
];

export const PETS_PRODUCT: StoreProduct = {
  id: "6c94d978-b74a-44d9-97c4-22953b5b071a",
  benefitId: "a1d4e880-2f32-4dbb-9b38-0eeef640be91",
  kind: "pets",
  nameKey: "store.product.pets",
  descKey: "store.product.pets.desc",
  price: "₺75",
  usd: "~$4.49",
  doner: "≈ ¾ döner 🥙",
  checkoutUrl: "https://buy.polar.sh/polar_cl_ZST4Ai37S0giE8ZmHReJZlHWohVaptHNqsiV51i0OYw",
  themes: [],
  allAccess: false,
  includesPets: true,
};

export const LIFETIME_PRODUCT: StoreProduct = {
  id: "fb370747-6e44-4de6-807e-46ec5fdbedfc",
  benefitId: "3e006fb8-069a-4fe4-b11d-d31c95e39620",
  kind: "bundle",
  nameKey: "store.product.lifetime",
  descKey: "store.product.lifetime.desc",
  price: "₺129",
  usd: "~$8.99",
  doner: "≈ 1¼ döner 🥙",
  checkoutUrl: "https://buy.polar.sh/polar_cl_qHZCqyazjtSRRg3WBf0TW1gYZqC9G97Dy934f4c9x9W",
  themes: PREMIUM_THEMES,
  allAccess: true,
  includesPets: true,
};

export function productForBenefit(benefitId: string): StoreProduct | undefined {
  if (!benefitId) return undefined;
  if (LIFETIME_PRODUCT.benefitId === benefitId) return LIFETIME_PRODUCT;
  if (PETS_PRODUCT.benefitId === benefitId) return PETS_PRODUCT;
  return STORE_PRODUCTS.find((product) => product.benefitId === benefitId);
}

export function productForId(id: string): StoreProduct | undefined {
  if (!id) return undefined;
  if (id === LIFETIME_PRODUCT.id) return LIFETIME_PRODUCT;
  if (id === PETS_PRODUCT.id) return PETS_PRODUCT;
  return STORE_PRODUCTS.find((product) => product.id === id);
}
