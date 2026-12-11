import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { sanitizePackCss, sanitizeSvgMarkup } from "./sanitize";
import type {
  AnimatedPass,
  ClusterRule,
  KiroPackV1,
  StemFoliageRule,
  VineGarlandBlueprint,
} from "./types";

const packs = new Map<string, KiroPackV1>();
const listeners = new Set<() => void>();
let snapshotVersion = 0;
let initialized = false;
let packsLoaded = false;
let activeStylePackId: string | null = null;

function notify() {
  snapshotVersion += 1;
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore unmounted subscribers */
    }
  }
}

function syncStyleElement(id: string, css: string | undefined) {
  if (typeof document === "undefined") return;
  const selector = `style[data-kiro-pack="${id}"]`;
  const existing = document.head.querySelector<HTMLStyleElement>(selector);
  const safeCss = sanitizePackCss(css ?? "").trim();
  if (!safeCss) {
    existing?.remove();
    return;
  }
  const el = existing ?? document.createElement("style");
  el.setAttribute("data-kiro-pack", id);
  if (el.textContent !== safeCss) {
    el.textContent = safeCss;
  }
  if (!existing) {
    document.head.appendChild(el);
  }
}

function removeInactiveStyles(keepId: string | null) {
  if (typeof document === "undefined") return;
  const nodes = document.head.querySelectorAll<HTMLStyleElement>("style[data-kiro-pack]");
  for (const node of Array.from(nodes)) {
    const pid = node.getAttribute("data-kiro-pack");
    if (!pid || pid !== keepId) {
      node.remove();
    }
  }
}

/**
 * Mounts only the currently active/previewed pack stylesheet into `<head>`,
 * keeping unused theme CSS rules out of inactive windows and `<head>`.
 */
export function activatePackStyle(packId: string | null | undefined): void {
  const nextId = packId && packs.has(packId) ? packId : null;
  activeStylePackId = packId ?? null;
  removeInactiveStyles(nextId);
  if (nextId) {
    const pack = packs.get(nextId);
    if (pack?.css) {
      syncStyleElement(nextId, pack.css);
    } else {
      removeInactiveStyles(null);
    }
  }
}

function sanitizeStemFoliageRules(rules: StemFoliageRule[]): StemFoliageRule[] {
  return rules.map((rule) => {
    if (rule.kind === "layeredLeaves") {
      return {
        ...rule,
        baseTemplate: rule.baseTemplate ? sanitizeSvgMarkup(rule.baseTemplate) : undefined,
        leaves: rule.leaves.map((leaf) => ({
          ...leaf,
          template: sanitizeSvgMarkup(leaf.template),
        })),
      };
    }
    return {
      ...rule,
      template: sanitizeSvgMarkup(rule.template),
    };
  });
}

function sanitizeClusterRule(rule: ClusterRule): ClusterRule {
  if (rule.kind === "template") {
    return {
      ...rule,
      template: sanitizeSvgMarkup(rule.template),
      templateAlt: rule.templateAlt ? sanitizeSvgMarkup(rule.templateAlt) : undefined,
      children: rule.children?.map((child) => ({
        ...child,
        template: sanitizeSvgMarkup(child.template),
      })),
    };
  }
  if (rule.kind === "spray") {
    return {
      ...rule,
      twigTemplate: sanitizeSvgMarkup(rule.twigTemplate),
      leafTemplate: sanitizeSvgMarkup(rule.leafTemplate),
      tipTemplate: rule.tipTemplate ? sanitizeSvgMarkup(rule.tipTemplate) : undefined,
    };
  }
  if (rule.kind === "bridgeWeb") {
    return {
      ...rule,
      mainTemplate: sanitizeSvgMarkup(rule.mainTemplate),
      crossTemplate: sanitizeSvgMarkup(rule.crossTemplate),
      bubbleTemplate: sanitizeSvgMarkup(rule.bubbleTemplate),
    };
  }
  return {
    ...rule,
    rosetteTemplate: sanitizeSvgMarkup(rule.rosetteTemplate),
    dripTemplate: sanitizeSvgMarkup(rule.dripTemplate),
  };
}

function sanitizeAnimatedPasses(passes: AnimatedPass[] | undefined): AnimatedPass[] | undefined {
  if (!passes) return undefined;
  return passes.map((pass) => {
    if (pass.kind === "runners") {
      return {
        ...pass,
        stemTemplate: sanitizeSvgMarkup(pass.stemTemplate),
        hookTemplate: sanitizeSvgMarkup(pass.hookTemplate),
        leafTemplate: sanitizeSvgMarkup(pass.leafTemplate),
        tipTemplate: sanitizeSvgMarkup(pass.tipTemplate),
      };
    }
    if (pass.kind === "swags") {
      return {
        ...pass,
        stemTemplate: sanitizeSvgMarkup(pass.stemTemplate),
        leafTemplate: sanitizeSvgMarkup(pass.leafTemplate),
        endAccentTemplate: pass.endAccentTemplate ? sanitizeSvgMarkup(pass.endAccentTemplate) : undefined,
        endClusterTemplate: pass.endClusterTemplate ? sanitizeSvgMarkup(pass.endClusterTemplate) : undefined,
        lowPointTemplate: sanitizeSvgMarkup(pass.lowPointTemplate),
      };
    }
    return {
      ...pass,
      template: sanitizeSvgMarkup(pass.template),
      templateAlt: pass.templateAlt ? sanitizeSvgMarkup(pass.templateAlt) : undefined,
    };
  });
}

function sanitizePack(raw: KiroPackV1): KiroPackV1 {
  const clean: KiroPackV1 = {
    ...raw,
    css: raw.css ? sanitizePackCss(raw.css) : undefined,
    petSvg: raw.petSvg ? sanitizeSvgMarkup(raw.petSvg) : undefined,
  };
  if (raw.pets) {
    const cleanPets: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw.pets)) {
      cleanPets[k] = sanitizeSvgMarkup(v);
    }
    clean.pets = cleanPets;
  }
  if (raw.perimeter && raw.perimeter.mode === "vineGarland") {
    const bp: VineGarlandBlueprint = raw.perimeter;
    const templates: Record<string, string> = {};
    for (const [k, v] of Object.entries(bp.templates)) {
      templates[k] = sanitizeSvgMarkup(v);
    }
    clean.perimeter = {
      ...bp,
      defs: bp.defs ? sanitizeSvgMarkup(bp.defs) : undefined,
      templates,
      stemFoliageRules: sanitizeStemFoliageRules(bp.stemFoliageRules),
      clusterRules: bp.clusterRules.map(sanitizeClusterRule),
      animatedPasses: sanitizeAnimatedPasses(bp.animatedPasses),
    };
  }
  return clean;
}

export async function reloadInstalledPacks(): Promise<void> {
  try {
    let entries: Array<[string, string]> | null = null;
    try {
      const batch = await invoke<Record<string, string>>("pack_read_all");
      if (batch && typeof batch === "object") {
        entries = Object.entries(batch);
      }
    } catch {
      /* fall back to per-pack command if pack_read_all is unavailable */
    }

    if (!entries) {
      const ids = await invoke<string[]>("pack_list_installed");
      const loadedPairs = await Promise.all(
        ids.map(async (id): Promise<[string, string] | null> => {
          try {
            const text = await invoke<string>("pack_read", { id });
            return [id, text];
          } catch {
            return null;
          }
        })
      );
      entries = loadedPairs.filter((pair): pair is [string, string] => pair !== null);
    }

    const activeIds = new Set(entries.map(([id]) => id));
    for (const existingId of Array.from(packs.keys())) {
      if (!activeIds.has(existingId)) {
        packs.delete(existingId);
      }
    }
    for (const [id, text] of entries) {
      try {
        const parsed = JSON.parse(text) as KiroPackV1;
        if (!parsed || parsed.format !== "kiropack-v1" || parsed.id !== id) continue;
        packs.set(id, sanitizePack(parsed));
      } catch {
        /* skip malformed local pack */
      }
    }
    activatePackStyle(activeStylePackId);
    notify();
  } catch {
    /* non-Tauri browser preview harness: no packs backend */
  } finally {
    packsLoaded = true;
  }
}

export function initPackStore(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  void reloadInstalledPacks();
  listen("packs-updated", () => {
    void reloadInstalledPacks();
  }).catch(() => {});
}

initPackStore();

export function arePacksLoaded(): boolean {
  return packsLoaded;
}

export function useInstalledPacks(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snapshotVersion,
    () => snapshotVersion
  );
}

export function getLoadedPack(id: string | null | undefined): KiroPackV1 | undefined {
  if (!id) return undefined;
  return packs.get(id);
}

export function hasLoadedPack(id: string | null | undefined): boolean {
  return !!id && packs.has(id);
}

export function listLoadedPackIds(): string[] {
  return Array.from(packs.keys()).sort();
}

export async function syncPacksForKey(
  serverUrl: string,
  key: string,
  activationId: string,
  packIds: string[]
): Promise<boolean> {
  if (!serverUrl || !key || packIds.length === 0) return false;
  try {
    await invoke<string[]>("pack_sync_from_server", {
      serverUrl,
      key,
      activationId,
      packIds,
    });
    await reloadInstalledPacks();
    return true;
  } catch {
    return false;
  }
}
