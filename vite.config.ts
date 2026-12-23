import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import viteReact from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";

import { moveAssetCacheToHitPhase } from "./src/lib/vercel-asset-cache";

// Plain Vite config for TanStack Start (no Lovable wrapper).
//
// Deploy target: nitro auto-detects the host (Vercel, Netlify, Cloudflare, ...) and
// falls back to a Node server locally. Force one with the NITRO_PRESET env var,
// e.g. NITRO_PRESET=vercel or NITRO_PRESET=cloudflare-module.
// Browser security headers for every response (audit M2): no framing (clickjacking),
// no MIME sniffing, a Content-Security-Policy limited to this site, Google Fonts and
// Supabase, and the microphone only for this site (lecture transcription).
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // TanStack Start inlines its hydration data; pdf.js needs WebAssembly for some images.
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.supabase.co https://*.googleusercontent.com",
  // PDF Studio's converter makes the exact PDF copy of uploaded PowerPoint decks.
  // Google Fonts too: the service worker keeps the fonts for offline use (fetches under this CSP).
  "connect-src 'self' data: blob: https://*.supabase.co wss://*.supabase.co https://pdf-studio-api-xy4g.onrender.com https://fonts.googleapis.com https://fonts.gstatic.com",
  // Service worker for push reminders and offline use (public/sw.js) and the web app manifest.
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  // PDF Studio (merge, split, convert PDFs) is embedded in My notes.
  "frame-src 'self' blob: https://pdfstudioapp.vercel.app",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const SECURITY_HEADERS = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
};

/**
 * Writes /sw-manifest.json next to the built browser files: every hashed file under /assets
 * plus a version. The service worker (public/sw.js) precaches them so the app opens offline,
 * and replaces them when the version changes (a new deploy). Build only.
 */
function serviceWorkerManifest(): Plugin {
  return {
    name: "lectureloop-sw-manifest",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle)
        .filter((file) => file.startsWith("assets/") && !file.endsWith(".map"))
        .map((file) => `/${file}`)
        .sort();
      if (!assets.length) return;
      const version = createHash("sha256").update(assets.join("\n")).digest("hex").slice(0, 16);
      this.emitFile({
        type: "asset",
        fileName: "sw-manifest.json",
        source: JSON.stringify({ version, assets }),
      });
    },
  };
}

/**
 * Vercel: long-term caching only for /assets files that exist; a missing one gets the server's
 * no-store 404 (src/lib/vercel-asset-cache.ts). Runs after nitro writes config.json (a module's
 * hook is added after the preset's, and "compiled" hooks run in order).
 */
function vercelAssetCache(nitroApp: {
  options: { preset: string; output: { dir: string } };
  hooks: { hook(name: "compiled", fn: () => void): unknown };
}) {
  nitroApp.hooks.hook("compiled", () => {
    const file = resolve(nitroApp.options.output.dir, "config.json");
    if (!nitroApp.options.preset.startsWith("vercel") || !existsSync(file)) return;
    const config = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify(moveAssetCacheToHitPhase(config), null, 2));
  });
}

/**
 * The note editor's libraries (TipTap and what it is built on) in their own file. The class page
 * needs them at once and still asks for them together with its own script, but they rarely change:
 * after a deploy, students keep the copy they have instead of downloading it again with the page.
 */
const EDITOR_LIBRARIES =
  /node_modules\/(@tiptap|prosemirror-[a-z-]+|linkifyjs|orderedmap|rope-sequence|w3c-keyname|fast-equals)\//;

export default defineConfig(({ command, mode }) => {
  // Expose VITE_* vars to both the client and SSR bundles.
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const envDefine = Object.fromEntries(
    Object.entries(env).map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)]),
  );

  return {
    define: envDefine,
    css: { transformer: "lightningcss" },
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                // Only these packages: React and other shared code stay in their own files.
                includeDependenciesRecursively: false,
                groups: [{ name: "editor", test: EDITOR_LIBRARIES }],
              },
            },
          },
        },
      },
    },
    resolve: {
      alias: { "@": `${process.cwd()}/src` },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
      ],
    },
    server: { host: true, port: 8080 },
    plugins: [
      tailwindcss(),
      tsConfigPaths({ projects: ["./tsconfig.json"] }),
      tanstackStart({
        // Fail the build if client code imports server-only modules.
        importProtection: {
          behavior: "error",
          client: { files: ["**/server/**"], specifiers: ["server-only"] },
        },
        // Use src/server.ts (SSR error wrapper) as the server entry.
        server: { entry: "server" },
      }),
      ...(command === "build"
        ? [
            nitro({
              routeRules: { "/**": { headers: SECURITY_HEADERS } },
              modules: [vercelAssetCache],
            }),
          ]
        : []),
      viteReact(),
      serviceWorkerManifest(),
    ],
  };
});
