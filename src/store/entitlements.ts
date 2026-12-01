import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import type { SeasonEffect } from "../season";
import {
  POLAR_ORG_ID,
  isPremiumTheme,
  productForBenefit,
  type StoreProduct,
} from "./catalog";

export const LICENSES_KEY = "kiro-polar-licenses";

export interface StoredLicense {
  key: string;
  benefitId: string;
  productId: string;
  status: string;
  checkedAt: number;
  expiresAt: string | null;
}

export interface Entitlements {
  themes: SeasonEffect[];
  allAccess: boolean;
  pets: boolean;
  checkedAt: number;
}

export interface ActivationResult {
  product: StoreProduct;
  license: StoredLicense;
}

interface PolarValidateResponse {
  benefit_id: string;
  status: string;
  expires_at?: string | null;
}

const EMPTY: Entitlements = { themes: [], allAccess: false, pets: false, checkedAt: 0 };

function readLicenses(): StoredLicense[] {
  try {
    const raw = localStorage.getItem(LICENSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is StoredLicense => {
      if (!item || typeof item !== "object") return false;
      const value = item as Partial<StoredLicense>;
      return typeof value.key === "string" && value.key.length > 0;
    });
  } catch {
    return [];
  }
}

function compute(list: StoredLicense[]): Entitlements {
  const themes = new Set<SeasonEffect>();
  let allAccess = false;
  let pets = false;
  let checkedAt = 0;
  for (const license of list) {
    // A revoked/disabled key must not keep granting access, even if the
    // cached benefit id still matches a product.
    const status = (license.status || "").toLowerCase();
    if (status && status !== "granted" && status !== "active" && status !== "valid") {
      continue;
    }
    const product = productForBenefit(license.benefitId);
    if (!product) continue;
    if (product.allAccess) {
      allAccess = true;
      for (const theme of product.themes) themes.add(theme);
    } else {
      for (const theme of product.themes) themes.add(theme);
    }
    if (product.includesPets) pets = true;
    checkedAt = Math.max(checkedAt, license.checkedAt);
  }
  return { themes: Array.from(themes), allAccess, pets, checkedAt };
}

let snapshot: Entitlements = compute(readLicenses());
const listeners = new Set<() => void>();

function notify() {
  snapshot = compute(readLicenses());
  for (const listener of listeners) listener();
}

function writeLicenses(list: StoredLicense[]) {
  localStorage.setItem(LICENSES_KEY, JSON.stringify(list));
  notify();
  // The dock and the notch run in their own WebView2 windows, and WebView2
  // does not deliver `storage` events across them. Without this broadcast a
  // key activated in Settings would not be seen by the windows that paint the
  // theme, so a freshly bought theme would silently fall back to the calendar.
  void emit("kiro-license-changed").catch(() => {});
}

// Same reason, the other direction: pick up licences activated elsewhere.
listen("kiro-license-changed", () => notify()).catch(() => {});

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === LICENSES_KEY) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot() {
  return snapshot;
}

export function useEntitlements(): Entitlements {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function getEntitlements(): Entitlements {
  return snapshot;
}

export function entitlementHasTheme(
  entitlements: Entitlements,
  season: string | null | undefined,
): boolean {
  if (!season || season === "auto" || season === "off") return true;
  if (!isPremiumTheme(season)) return true;
  return entitlements.allAccess || entitlements.themes.includes(season);
}

async function validateKey(key: string): Promise<PolarValidateResponse> {
  return invoke<PolarValidateResponse>("polar_validate_license", {
    key,
    organizationId: POLAR_ORG_ID,
  });
}

export async function activateLicense(rawKey: string): Promise<ActivationResult> {
  const key = rawKey.trim();
  if (!key) throw new Error("empty");

  const result = await validateKey(key);
  const product = productForBenefit(result.benefit_id);
  if (!product) throw new Error("unknown-product");
  const license: StoredLicense = {
    key,
    benefitId: result.benefit_id,
    productId: product.id,
    status: result.status,
    checkedAt: Date.now(),
    expiresAt: result.expires_at ?? null,
  };
  const list = readLicenses().filter((item) => item.key !== key);
  list.push(license);
  writeLicenses(list);
  return { product, license };
}

export function removeLicense(key: string) {
  writeLicenses(readLicenses().filter((item) => item.key !== key));
}

export function getLicenses(): StoredLicense[] {
  return readLicenses();
}

/**
 * Re-checks every stored key. A revoked or deleted key is dropped; a network
 * failure leaves the cached entitlement in place so the app keeps working
 * offline.
 */
export async function refreshLicenses(): Promise<{ offline: boolean; dropped: number }> {
  const list = readLicenses();
  if (list.length === 0) return { offline: false, dropped: 0 };
  const next: StoredLicense[] = [];
  let offline = false;
  let dropped = 0;
  for (const license of list) {
    try {
      const result = await validateKey(license.key);
      const newStatus = (result.status || "").toLowerCase();
      if (newStatus && newStatus !== "granted" && newStatus !== "active" && newStatus !== "valid") {
        dropped += 1;
        continue;
      }
      next.push({
        ...license,
        benefitId: result.benefit_id,
        status: result.status,
        checkedAt: Date.now(),
        expiresAt: result.expires_at ?? null,
      });
    } catch (error) {
      const code = licenseErrorCode(error);
      if (code === "not-found") {
        dropped += 1;
        continue;
      }
      if (code === "network") offline = true;
      next.push(license);
    }
  }
  writeLicenses(next);
  return { offline, dropped };
}

export type LicenseErrorCode =
  | "empty"
  | "network"
  | "not-found"
  | "usage-limit"
  | "unknown-product"
  | "generic";

export function licenseErrorCode(error: unknown): LicenseErrorCode {
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (text.includes("network")) return "network";
  if (text.includes("not_found")) return "not-found";
  if (text.includes("usage_limit")) return "usage-limit";
  if (text.includes("unknown-product")) return "unknown-product";
  if (text.includes("empty")) return "empty";
  return "generic";
}

export function maskKey(key: string): string {
  const compact = key.replace(/\s+/g, "");
  if (compact.length <= 8) return compact;
  return `${compact.slice(0, 4)}…${compact.slice(-4)}`;
}

export const NO_ENTITLEMENTS = EMPTY;
