// Temporary diagnostics for panel#344: the production panel's own configuration, and before its
// preview proxy, a record of the e2e test's explicitly marked whoami. Only `scripts/ci-e2e.mjs`
// names this file, and only when it switches the diagnostics on. vite.config.ts stays as the image
// builds it: the image's builder holds only the files it names, and none of these.
import { defineConfig, mergeConfig, type Plugin } from "vite";
import panel from "../vite.config.ts";
import { traceIncoming } from "./whoami-trace.ts";

const tracePreview = (): Plugin => ({
  name: "trace-e2e-whoami",
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      traceIncoming(req, res, "preview");
      next();
    });
  },
});

export default defineConfig((env) => mergeConfig(panel(env), { plugins: [tracePreview()] }));
