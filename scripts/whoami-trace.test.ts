// @vitest-environment node
import { createServer, request, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { preview } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { traceId, traceIncoming, traceOutgoing, WHOAMI_TRACE_HEADER } from "./whoami-trace";

const servers: Server[] = [];

async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("the temporary whoami diagnostics", () => {
  it("correlates a forwarded request without recording credentials or response data", async () => {
    vi.stubEnv("PANEL_TRACE_WHOAMI", "1");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const rig = await listen(createServer((_req, res) => res.end("private response")));
    const sim = await listen(createServer((req, res) => {
      const id = traceIncoming(req, res, "simulator");
      const out = request({ host: "127.0.0.1", port: rig, path: req.url, headers: req.headers }, (up) => up.pipe(res));
      traceOutgoing(out, id);
      req.pipe(out);
    }));
    await new Promise<void>((resolve, reject) => {
      const ask = request({
        host: "127.0.0.1", port: sim, path: "/api/v1/whoami",
        headers: { [WHOAMI_TRACE_HEADER]: "pw-42-1", cookie: "secret-cookie", authorization: "secret-token" },
      }, (res) => { res.resume(); res.once("end", resolve); });
      ask.once("error", reject);
      ask.end();
    });

    const lines = log.mock.calls.map(([line]) => String(line));
    const events = lines.map((line) => JSON.parse(line.slice("[whoami-trace] ".length)) as { id: string; boundary: string; event: string });
    expect(events.every((event) => event.id === "pw-42-1")).toBe(true);
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ boundary: "simulator", event: "received" }),
      expect.objectContaining({ boundary: "sim-to-rig", event: "socket" }),
      expect.objectContaining({ boundary: "sim-to-rig", event: "request-finished" }),
      expect.objectContaining({ boundary: "sim-to-rig", event: "response-headers" }),
      expect.objectContaining({ boundary: "simulator", event: "response-finished" }),
    ]));
    expect(lines.join("\n")).not.toMatch(/secret-cookie|secret-token|private response/);
  });

  it("ignores unmarked requests, other paths, query strings and disabled diagnostics", () => {
    const req = {
      method: "GET", url: "/api/v1/whoami",
      headers: { [WHOAMI_TRACE_HEADER]: "pw-42-1" },
    };
    vi.stubEnv("PANEL_TRACE_WHOAMI", undefined);
    expect(traceId(req)).toBeUndefined();
    vi.stubEnv("PANEL_TRACE_WHOAMI", "1");
    expect(traceId(req)).toBe("pw-42-1");
    expect(traceId({ ...req, url: "/api/v1/whoami?secret=1" })).toBeUndefined();
    expect(traceId({ ...req, url: "/api/v1/board" })).toBeUndefined();
    expect(traceId({ ...req, headers: { [WHOAMI_TRACE_HEADER]: "secret" } })).toBeUndefined();
    expect(traceId({ ...req, headers: {} })).toBeUndefined();
  });

  it("observes the marked request before the real Vite preview proxy", async () => {
    vi.stubEnv("PANEL_TRACE_WHOAMI", "1");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const backend = await listen(createServer((req, res) => {
      expect(req.headers[WHOAMI_TRACE_HEADER]).toBe("pw-42-2");
      res.end("ok");
    }));
    vi.stubEnv("PANEL_API", `http://127.0.0.1:${backend}`);
    const server = await preview({
      configFile: resolve(import.meta.dirname, "whoami-trace.vite.config.ts"),
      logLevel: "silent",
      preview: { host: "127.0.0.1", port: 0 },
    });
    try {
      const port = (server.httpServer.address() as AddressInfo).port;
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/whoami`, {
        headers: { [WHOAMI_TRACE_HEADER]: "pw-42-2" },
      });
      expect(await response.text()).toBe("ok");
      const lines = log.mock.calls.map(([line]) => String(line)).join("\n");
      expect(lines).toContain('"id":"pw-42-2","boundary":"preview","event":"received"');
      expect(lines).toContain('"id":"pw-42-2","boundary":"preview","event":"response-finished"');
    } finally {
      await server.close();
    }
  });

  it("leaves the panel's own configuration, the one the image builds, without the diagnostics", async () => {
    vi.stubEnv("PANEL_TRACE_WHOAMI", "1");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const backend = await listen(createServer((_req, res) => res.end("ok")));
    vi.stubEnv("PANEL_API", `http://127.0.0.1:${backend}`);
    const server = await preview({
      configFile: resolve(import.meta.dirname, "../vite.config.ts"),
      logLevel: "silent",
      preview: { host: "127.0.0.1", port: 0 },
    });
    try {
      const port = (server.httpServer.address() as AddressInfo).port;
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/whoami`, {
        headers: { [WHOAMI_TRACE_HEADER]: "pw-42-4" },
      });
      expect(await response.text()).toBe("ok");
      expect(log.mock.calls.map(([line]) => String(line)).join("\n")).not.toContain("[whoami-trace]");
    } finally {
      await server.close();
    }
  });

  it("shows where a request stopped while the upstream has not responded", async () => {
    vi.stubEnv("PANEL_TRACE_WHOAMI", "1");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let answer!: (response: ServerResponse) => void;
    const arrived = new Promise<ServerResponse>((resolve) => { answer = resolve; });
    const rig = await listen(createServer((_req, res) => answer(res)));
    const sim = await listen(createServer((req, res) => {
      const id = traceIncoming(req, res, "simulator");
      const out = request({ host: "127.0.0.1", port: rig, path: req.url, headers: req.headers }, (up) => up.pipe(res));
      traceOutgoing(out, id);
      req.pipe(out);
    }));
    vi.stubEnv("PANEL_API", `http://127.0.0.1:${sim}`);
    const server = await preview({
      configFile: resolve(import.meta.dirname, "whoami-trace.vite.config.ts"),
      logLevel: "silent",
      preview: { host: "127.0.0.1", port: 0 },
    });
    let held: ServerResponse | undefined;
    try {
      const port = (server.httpServer.address() as AddressInfo).port;
      const pending = fetch(`http://127.0.0.1:${port}/api/v1/whoami`, {
        headers: { [WHOAMI_TRACE_HEADER]: "pw-42-3" },
      });
      held = await arrived;
      const lines = log.mock.calls.map(([line]) => String(line)).join("\n");
      expect(lines).toContain('"boundary":"preview","event":"received"');
      expect(lines).toContain('"boundary":"simulator","event":"received"');
      expect(lines).toContain('"boundary":"sim-to-rig","event":"request-finished"');
      expect(lines).not.toContain('"event":"response-headers"');
      held.end("released");
      expect(await (await pending).text()).toBe("released");
    } finally {
      held?.end();
      await server.close();
    }
  });
});
