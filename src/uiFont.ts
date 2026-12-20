import { listen } from "@tauri-apps/api/event";

/**
 * Interface font.
 *
 * "modern" (default) tries Anthropic Sans if installed, then loads Plus Jakarta
 * Sans (full Turkish/latin-ext support, clean humanist feel) from Google Fonts.
 * "classic" removes every override so the original Inter-based look returns.
 */
export type UiFont = "modern" | "classic";

export const UI_FONT_KEY = "kiro-ui-font";

const GOOGLE_FONT_HREF =
  "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Playfair+Display:ital,wght@1,500;1,600&display=swap";

const MODERN_STACK =
  '"Anthropic Sans", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", sans-serif';

let styleEl: HTMLStyleElement | null = null;
let linkEl: HTMLLinkElement | null = null;

function ensureGoogleFont() {
  if (linkEl || document.getElementById("kiro-google-fonts")) return;
  linkEl = document.createElement("link");
  linkEl.id = "kiro-google-fonts";
  // Swap-in after load: a render-blocking cross-origin stylesheet here held
  // back the first paint of every window (and looked like a startup freeze on
  // a cold cache). The system stack in MODERN_STACK paints immediately, the
  // webfont takes over as soon as it arrives, and no layout shifts.
  linkEl.rel = "stylesheet";
  linkEl.media = "print";
  linkEl.href = GOOGLE_FONT_HREF;
  linkEl.addEventListener("load", () => { linkEl!.media = "all"; });
  document.head.appendChild(linkEl);
}

export function readUiFont(): UiFont {
  try {
    return localStorage.getItem(UI_FONT_KEY) === "classic" ? "classic" : "modern";
  } catch {
    return "modern";
  }
}

export function applyUiFont(font: UiFont = readUiFont()) {
  ensureGoogleFont();
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "kiro-ui-font";
    // Include form controls so buttons, inputs and selects switch too.
    // Code / monospace surfaces set their own font-family directly and win.
    styleEl.textContent = [
      `html[data-ui-font="modern"] body,`,
      `html[data-ui-font="modern"] .kiro,`,
      `html[data-ui-font="modern"] button,`,
      `html[data-ui-font="modern"] input,`,
      `html[data-ui-font="modern"] textarea,`,
      `html[data-ui-font="modern"] select,`,
      `html[data-ui-font="modern"] .dock-window body,`,
      `html[data-ui-font="modern"] .settings-container,`,
      `html[data-ui-font="modern"] .settings-app,`,
      `html[data-ui-font="modern"] .settings-main {`,
      `  font-family: ${MODERN_STACK} !important;`,
      `  -webkit-font-smoothing: antialiased;`,
      `  letter-spacing: -0.011em;`,
      `}`,
      `html[data-ui-font="modern"] .kiro code,`,
      `html[data-ui-font="modern"] .agent-ask code,`,
      `html[data-ui-font="modern"] pre,`,
      `html[data-ui-font="modern"] code {`,
      `  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace !important;`,
      `}`,
    ].join("\n");
    document.head.appendChild(styleEl);
  }
  document.documentElement.dataset.uiFont = font;
}

/** Applies the saved font now and follows changes made in the settings window. */
export function initUiFont() {
  applyUiFont();
  listen<{ key: string; value: unknown }>("settings-changed", (event) => {
    if (event.payload.key !== UI_FONT_KEY) return;
    const v = String(event.payload.value);
    try {
      localStorage.setItem(UI_FONT_KEY, v);
    } catch {
      /* ignore */
    }
    applyUiFont(v === "classic" ? "classic" : "modern");
  }).catch(() => {});
}
