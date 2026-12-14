import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { notices } from "./scripts/notices.ts";
import { traceIncoming } from "./scripts/whoami-trace.ts";
import type { Plugin } from "vite";

// Before Vite's proxy, including in preview: record only the explicitly marked e2e request.
const tracePreview = (): Plugin => ({
  name: "trace-e2e-whoami",
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      traceIncoming(req, res, "preview");
      next();
    });
  },
});

// Where the API is. By default the factory simulator (npm run sim), which answers the engine's
// routes itself and passes the rest to the rig; `--mode live` reads .env.live and points at a real
// deployment instead. The browser only ever talks to this dev server, so the panel stays
// same-origin: the credential cookie and both sockets work exactly as they do when the API serves
// the page itself.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "PANEL_");
  const api = env.PANEL_API ?? "http://127.0.0.1:8790";
  const proxied = { target: api, changeOrigin: true };
  return {
    // notices(): the build writes THIRD-PARTY-NOTICES, the licence of every package it holds (#275).
    plugins: [react(), notices(), tracePreview()],
    server: {
      // One address on every machine. Vite's default host is `localhost`, which on Windows 11 with
      // Node 24 is `::1` alone: `127.0.0.1:5173` was refused, and it is what `npm run e2e`,
      // compare.mjs, demo.mjs and capture.mjs ask. CI's preview and the simulator and the rig bind
      // 127.0.0.1 too (#235).
      host: "127.0.0.1",
      port: Number(env.PANEL_PORT ?? 5173),
      strictPort: true,
      proxy: {
        "/api": { ...proxied, ws: true },
        "/auth": proxied,
        "/healthz": proxied,
        "/readyz": proxied,
      },
    },
    preview: {
      port: 4173,
      proxy: {
        "/api": { ...proxied, ws: true },
        "/auth": proxied,
      },
    },
    build: {
      target: "es2022",
      manifest: true,
      sourcemap: true,
    },
  };
});
