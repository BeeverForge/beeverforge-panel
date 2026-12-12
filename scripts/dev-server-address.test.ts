// @vitest-environment node
// BeeverForge/beeverforge-panel#235. `npm start` serves the panel at one address on every machine,
// and what asks for it by default asks that address. Vite's own default host is `localhost`, which
// on Windows 11 with Node 24 is `::1` alone: the dev server answered there and `127.0.0.1:5173`,
// which the local e2e run, compare.mjs and demo.mjs ask, was refused.
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { createServer as listen, type AddressInfo } from "node:net";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer, resolveConfig } from "vite";

const root = resolve(import.meta.dirname, "..");
const configFile = resolve(root, "vite.config.ts");

afterEach(() => vi.unstubAllEnvs());

/** A port nothing listens on, so a dev server of a developer's own, on 5173, is not in the way. */
const freePort = () =>
  new Promise<number>((done, fail) => {
    const probe = listen();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });

const statusAt = (host: string, port: number) =>
  new Promise<number>((done, fail) => {
    const ask = request({ host, port, path: "/", agent: false }, (answer) => {
      answer.resume();
      done(answer.statusCode ?? 0);
    });
    ask.once("error", fail);
    ask.end();
  });

describe("the dev server `npm start` runs", () => {
  it("answers at 127.0.0.1, the address the e2e run, compare.mjs and demo.mjs ask", async () => {
    // The repo's own config, so the host is what `npm start` binds; only the port is moved.
    const port = await freePort();
    const server = await createServer({ configFile, logLevel: "silent", server: { port } });
    await server.listen();
    try {
      expect(await statusAt("127.0.0.1", port)).toBe(200);
    } finally {
      await server.close();
    }
  });

  it("is asked, by default, at the address it binds, by everything that asks for it", async () => {
    // A developer's own PANEL_PORT or PANEL_URL moves the defaults; the test reads the unmoved ones.
    vi.stubEnv("PANEL_PORT", undefined);
    vi.stubEnv("PANEL_URL", undefined);
    const bound = await resolveConfig({ configFile }, "serve");
    expect(bound.server.host).toBe("127.0.0.1");
    const at = `http://${bound.server.host}:${bound.server.port}`;

    // The browser suite's own default, read from its configuration.
    vi.resetModules();
    const playwright = (await import("../playwright.config")).default;
    expect(playwright.use?.baseURL).toBe(at);

    // The scripts run when they are loaded, so their default is read from the line that sets it.
    for (const script of ["compare.mjs", "demo.mjs", "capture.mjs"]) {
      const source = readFileSync(resolve(root, "scripts", script), "utf8");
      const defaults = [...source.matchAll(/process\.env\.PANEL_URL\s*\?\?\s*"([^"]+)"/g)].map((m) => m[1]);
      expect(defaults, `${script} has one default for the panel's address`).toEqual([at]);
    }
  });
});
