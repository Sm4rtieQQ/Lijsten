/// <reference types="vitest/config" />

import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

import { buildWhatsNew, type WhatsNewData } from "./src/lib/whatsNew.ts";

const readRoot = (file: string): string =>
  readFileSync(new URL(file, import.meta.url), "utf8");

/** "Wat is er nieuw" (§8.21): alleen de korte regels, nooit de hele changelog. */
function readWhatsNew(): WhatsNewData {
  const { version } = JSON.parse(readRoot("./package.json")) as {
    version: string;
  };
  return buildWhatsNew(readRoot("./CHANGELOG.md"), version);
}

// `base: "./"` zorgt voor relatieve paden in de build. Nodig voor de Capacitor
// Android WebView, die de app op een eigen origin serveert.
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  define: {
    // In de specs leeg, zodat ze niet afhangen van de tekst van de laatste
    // release; een spec die regels nodig heeft, vervangt `whatsNewData`.
    __WHATS_NEW__: JSON.stringify(
      mode === "test" ? { version: "0.0.0", release: null } : readWhatsNew(),
    ),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  // Vitest (fase G): jsdom-omgeving; de spec-bestanden staan naast de code.
  test: {
    environment: "jsdom",
    include: ["src/**/*.spec.ts"],
    restoreMocks: true,
  },
}));
