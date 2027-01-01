import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// Strip legacy .woff fallbacks (WebView2/Chromium always uses .woff2) and
// unused font subsets (greek, greek-ext, vietnamese) while keeping latin,
// latin-ext (Turkish, European) and cyrillic/cyrillic-ext intact.
const DROP_FONT_SUBSETS = /\/\*\s*[\w-]+-(?:greek|greek-ext|vietnamese)-[\w-]+\s*\*\/\s*@font-face\s*\{[^}]*\}/g;
const WOFF_FALLBACK_RE = /,\s*url\([^)]+\.woff\)\s*format\(['"]?woff['"]?\)/g;
const DROP_ASSET_RE = /^assets\/(?:inter|plus-jakarta-sans|playfair-display)-.*\.(?:woff)$|^assets\/(?:inter|plus-jakarta-sans|playfair-display)-(?:greek|greek-ext|vietnamese)-.*\.woff2$/;
const DROP_MINIFIED_FACE_RE = /@font-face\{[^}]*-(?:greek|greek-ext|vietnamese)-[^}]*\}/g;

function stripLegacyFontsPlugin(): Plugin {
  return {
    name: "kiro-strip-legacy-fonts",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("@fontsource") || !id.endsWith(".css")) return null;
      const next = code
        .replace(DROP_FONT_SUBSETS, "")
        .replace(WOFF_FALLBACK_RE, "");
      if (next === code) return null;
      return { code: next, map: null };
    },
    generateBundle(_options, bundle) {
      for (const [key, item] of Object.entries(bundle)) {
        if (item.type === "asset" && DROP_ASSET_RE.test(key)) {
          delete bundle[key];
          continue;
        }
        if (item.type === "asset" && key.endsWith(".css") && typeof item.source === "string") {
          item.source = item.source
            .replace(DROP_MINIFIED_FACE_RE, "")
            .replace(WOFF_FALLBACK_RE, "");
        }
      }
    },
  };
}

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [stripLegacyFontsPlugin(), react()],

  define: {
    __KIRO_VERSION__: JSON.stringify(pkg.version),
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**", "**/installer-app/**", "**/installer/**", "**/website/**", "**/docs/**", "**/dist/**"],
      usePolling: true,
    },
  },

  // Multiple HTML entry points
  build: {
    rollupOptions: {
      input: {
        main: "index.html",
        overlay: "overlay.html",
        settings: "settings.html",
        calendar: "calendar.html",
        notepad: "notepad.html",
        dock: "dock.html",
        pet: "pet.html",
        widget: "widget.html",
        lyrics: "lyrics.html",
      },
    },
  },
}));
