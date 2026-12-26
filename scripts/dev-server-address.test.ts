// @vitest-environment node
// BeeverForge/beeverforge-panel#235. `npm run dev` serves the panel at one address on every machine,
// and what asks for it by default asks that address. Vite's own default host is `localhost`, which
// on Windows 11 with Node 24 is `::1` alone: the dev server answered there and `127.0.0.1:5173`,
// which the documents name and capture.mjs asks, was refused.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { createServer as listen, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { createServer, resolveConfig } from "vite";

const root = resolve(import.meta.dirname, "..");
const configFile = resolve(root, "vite.config.ts");

const nowhere = mkdtempSync(join(tmpdir(), "panel-no-env-"));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(() => rmSync(nowhere, { recursive: true, force: true }));

/** The config as a machine that moves nothing reads it. A developer's own PANEL_PORT and PANEL_API may
 *  be in the environment, or in a .env.local where the config looks for one: the directory it runs in. */
const unmoved = () => {
  vi.stubEnv("PANEL_PORT", undefined);
  vi.stubEnv("PANEL_API", undefined);
  vi.spyOn(process, "cwd").mockReturnValue(nowhere);
  return resolveConfig({ root, configFile }, "serve");
};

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

describe("the dev server `npm run dev` runs", () => {
  it("answers at 127.0.0.1, the address the documents name and capture.mjs asks", async () => {
    // The repo's own config, so the host is what `npm run dev` binds; only the port is moved.
    const port = await freePort();
    const server = await createServer({ configFile, logLevel: "silent", server: { port } });
    await server.listen();
    try {
      expect(await statusAt("127.0.0.1", port)).toBe(200);
    } finally {
      await server.close();
    }
  });

  it("is asked, by default, at the address it binds", async () => {
    const bound = await unmoved();
    expect(bound.server.host).toBe("127.0.0.1");
    const at = `http://${bound.server.host}:${bound.server.port}`;

    // The script runs when it is loaded, so its default is read from the line that sets it.
    const source = readFileSync(resolve(root, "scripts/capture.mjs"), "utf8");
    expect([...source.matchAll(/process\.env\.PANEL_URL\s*\?\?\s*"([^"]+)"/g)].map((m) => m[1])).toEqual([at]);
  });

  it("passes the API's routes to where the stage listens, when nothing names another", async () => {
    const { server } = await unmoved();
    const port = /^api_port=\$\{STAGE_API_PORT:-(\d+)\}$/m.exec(readFileSync(resolve(root, "scripts/stage.bash"), "utf8"))?.[1];
    expect(port, "stage.bash says its default port on one line").toBeTruthy();
    for (const route of ["/api", "/auth", "/healthz", "/readyz"]) expect(server.proxy?.[route], route).toMatchObject({ target: `http://127.0.0.1:${port}` });
  });
});
