// @vitest-environment node
// Exercise the actual simulator HTTP and SSE transports against a private, in-process rig double.
// This is a subset of its routes; unmodelled responses and other paths still need coverage.
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { Contract } from "./contract.ts";

const contract = new Contract();
let rig: Server;
let simulator: ChildProcess;
let base = "";

// Each read is exercised below, including its deprecated alias. A source guard makes adding a
// versioned simulator read without adding it to this list fail the existing CI unit-test job.
const reads = [
  ["/api/v1/projects", "/api/v1/projects"],
  ["/api/v1/board/example", "/api/v1/board/{project}"],
  ["/api/v1/floor", "/api/v1/floor"],
  ["/api/v1/floor/example", "/api/v1/floor/{project}"],
  ["/api/v1/inbox", "/api/v1/inbox"],
  ["/api/v1/decisions", "/api/v1/decisions"],
  ["/api/v1/jobs", "/api/v1/jobs"],
  ["/api/v1/jobs/example/1/detail", "/api/v1/jobs/{project}/{issue}/detail"],
  ["/api/v1/attention", "/api/v1/attention"],
  ["/api/v1/coordinator/messages", "/api/v1/coordinator/messages"],
  ["/api/v1/metrics", "/api/v1/metrics"],
  ["/api/v1/temporal/jobs", "/api/v1/temporal/jobs"],
  ["/api/v1/messages/example", "/api/v1/messages/{project}"],
  ["/api/v1/loops/example", "/api/v1/loops/{project}"],
  ["/api/v1/promote/example/1", "/api/v1/promote/{project}/{issue}"],
  ["/api/v1/preview/example/1", "/api/v1/preview/{project}/{unit}"],
];

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No listening address");
  return address.port;
}

async function firstSse(path: string) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 5000);
  try {
    const response = await fetch(base + path, { signal: abort.signal });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    if (!response.body) throw new Error(`No stream at ${path}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (!text.includes("\n\n")) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error(`Stream ended without a frame at ${path}`);
      text += decoder.decode(chunk.value, { stream: true });
    }
    const line = text.split("\n").find((part) => part.startsWith("data: "));
    if (!line) throw new Error(`First frame has no data at ${path}`);
    return JSON.parse(line.slice(6)) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

describe("simulator transport against the pinned contract", () => {
  beforeAll(async () => {
    rig = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      const body = path === "/api/v1/projects"
        ? [{ name: "example", enabled: false }]
        : path === "/api/v1/board/example"
          ? { cards: [{ ref: "1", column: "TO-DO", title: "Example card" }], card: url.searchParams.has("card") ? { ref: "#1" } : null }
          : null;
      res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    });
    const rigPort = await listen(rig);
    // The simulator's CLI accepts a port, but does not report the address assigned to port 0.
    const reservation = createServer();
    const simPort = await listen(reservation);
    await new Promise<void>((resolve) => reservation.close(() => resolve()));
    base = `http://127.0.0.1:${simPort}`;
    simulator = spawn(process.execPath, ["--import", "tsx", "sim/server.ts"], {
      env: { ...process.env, PANEL_TARGET: `http://127.0.0.1:${rigPort}`, SIM_PORT: String(simPort), SIM_SPEED: "1", SIM_FORCE: "" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    simulator.stdout?.on("data", (chunk) => { output += String(chunk); });
    simulator.stderr?.on("data", (chunk) => { output += String(chunk); });
    for (let i = 0; i < 100; i++) {
      if (simulator.exitCode !== null) throw new Error(`Simulator exited: ${output}`);
      try {
        if ((await fetch(`${base}/__sim`, { signal: AbortSignal.timeout(500) })).ok) return;
      } catch {
        // Wait for the simulator to listen, not for a real backend.
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Simulator did not start: ${output}`);
  }, 15000);

  afterAll(async () => {
    if (simulator && simulator.exitCode === null) {
      const exited = once(simulator, "exit");
      simulator.kill();
      await exited;
    }
    if (rig?.listening) await new Promise<void>((resolve) => rig.close(() => resolve()));
  });

  it("requires a contract test for every versioned read the simulator registers", () => {
    const file = ts.createSourceFile("sim/server.ts", readFileSync("sim/server.ts", "utf8"), ts.ScriptTarget.Latest, true);
    const registered: string[] = [];
    function visit(node: ts.Node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "read") {
        const path = node.arguments[0];
        if (!path || !ts.isStringLiteral(path)) throw new Error("A simulator read must have a literal path the contract test can inventory");
        registered.push(`/api/v1/${path.text}`);
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "on") {
        const [method, path] = node.arguments;
        if (method && ts.isStringLiteral(method) && method.text === "GET" && path && ts.isStringLiteral(path) && path.text.startsWith("/api/v1/")) {
          registered.push(path.text);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    expect(registered.sort()).toEqual(reads.map(([, path]) => path!).sort());
  });

  it.each(reads.flatMap(([url, path]) => [[url, path], [url!.replace("/api/v1/", "/api/"), path!.replace("/api/v1/", "/api/")]]))("validates the actual response from %s", async (url, path) => {
    const response = await fetch(base + url);
    expect(response.status).toBe(200);
    contract.response("GET", path, response.status, await response.json());
  });

  it("validates actual engine and job-log SSE frames", async () => {
    const staged = await fetch(`${base}/__sim/stage?project=example&outcome=decision`, { method: "POST" });
    expect(staged.status).toBe(200);
    contract.event("jobs", await firstSse("/api/temporal/stream"));
    contract.event("log", await firstSse("/api/jobs/example/1/stream"));
  });

  it("validates actual preview reads before, during, and after a preview", async () => {
    async function readPreview() {
      const response = await fetch(`${base}/api/v1/preview/example/1`);
      expect(response.status).toBe(200);
      const body = await response.json() as Record<string, unknown>;
      contract.response("GET", "/api/v1/preview/{project}/{unit}", 200, body);
      return body;
    }

    const before = await readPreview();
    expect(before.state).toBe("");
    expect(() => contract.response("GET", "/api/v1/preview/{project}/{unit}", 200, { ...before, images: [] })).toThrow();
    expect(() => contract.response("GET", "/api/v1/preview/{project}/{unit}", 200, { ...before, starting: true })).toThrow();
    const started = await fetch(`${base}/api/preview/example/1/start`, { method: "POST" });
    expect(started.status).toBe(200);
    const starting = await readPreview();
    expect(starting.state).toBe("starting");
    expect(typeof starting.started_at).toBe("number");
    await new Promise((resolve) => setTimeout(resolve, 9100));
    const live = await readPreview();
    expect(live.live).toBe(true);
    expect(live.state).toBe("live");
    const stopped = await fetch(`${base}/api/preview/example/1/stop`, { method: "POST" });
    expect(stopped.status).toBe(200);
    expect((await readPreview()).state).toBe("ended");
  }, 15000);

  it("validates reads before and after a real decision answer", async () => {
    await fetch(`${base}/__sim/speed?x=20`, { method: "POST" });
    expect((await fetch(`${base}/__sim/stage?project=example&outcome=decision`, { method: "POST" })).status).toBe(200);
    const deadline = Date.now() + 12000;
    let decision = false;
    while (Date.now() < deadline) {
      const response = await fetch(`${base}/api/v1/inbox`);
      const body = await response.json() as { kind?: string }[];
      contract.response("GET", "/api/v1/inbox", response.status, body);
      if (body.some((item) => item.kind === "decision")) { decision = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(decision, "the scripted decision must be reached").toBe(true);
    for (const [url, path] of [
      ["/api/v1/messages/example", "/api/v1/messages/{project}"],
      ["/api/v1/jobs/example/1/detail", "/api/v1/jobs/{project}/{issue}/detail"],
      ["/api/v1/board/example", "/api/v1/board/{project}"],
    ]) {
      const response = await fetch(base + url!);
      contract.response("GET", path!, response.status, await response.json());
    }
    const board = await fetch(`${base}/api/v1/board/example?card=%231`);
    const boardBody = await board.json() as { cards: { column: string }[]; card: { started?: boolean } };
    contract.response("GET", "/api/v1/board/{project}", board.status, boardBody);
    expect(boardBody.cards[0]?.column).toBe("Needs Action");
    expect(boardBody.card.started).toBe(true);
    const journal = await fetch(`${base}/api/jobs/example/1/events`);
    const events = await journal.json() as Record<string, unknown>[];
    contract.response("GET", "/api/jobs/{project}/{issue}/events", journal.status, events);
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) contract.event("log", event);
    const request = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "resume", choice: "A" }) };
    const response = await fetch(`${base}/api/temporal/act/example/1`, request);
    const answer = await response.json();
    expect(response.status).toBe(200);
    expect(answer).toMatchObject({ ok: true, action: "resume", choice: "A", message: expect.any(String) });
    contract.response("POST", "/api/temporal/act/{project}/{issue}", 200, answer);
    expect(() => contract.response("POST", "/api/temporal/act/{project}/{issue}", 200, { ok: true, message: "missing action and choice" })).toThrow();
    const after = await fetch(`${base}/api/v1/inbox`);
    const body = await after.json() as { kind?: string }[];
    contract.response("GET", "/api/v1/inbox", after.status, body);
    expect(body.some((item) => item.kind === "decision")).toBe(false);
    const refused = await fetch(`${base}/api/temporal/act/example/1`, request);
    expect(refused.status).toBe(409);
    const refusal = await refused.json();
    expect(refusal).toEqual({ detail: expect.any(String) });
    contract.response("POST", "/api/temporal/act/{project}/{issue}", 409, refusal);
    const invalid = await fetch(`${base}/api/temporal/act/example/1`, {
      ...request, body: JSON.stringify({ action: "invented" }),
    });
    expect(invalid.status).toBe(400);
    const invalidBody = await invalid.json();
    expect(invalidBody).toEqual({ detail: "action must be 'resume' or 'skip'" });
    contract.response("POST", "/api/temporal/act/{project}/{issue}", 400, invalidBody);
  }, 15000);

  it("validates the board and reads around a real merge-gate answer", async () => {
    await fetch(`${base}/__sim/speed?x=20`, { method: "POST" });
    expect((await fetch(`${base}/__sim/stage?project=example&outcome=merge_rejected`, { method: "POST" })).status).toBe(200);
    const deadline = Date.now() + 15000;
    let pr = "";
    while (Date.now() < deadline) {
      const response = await fetch(`${base}/api/v1/temporal/jobs`);
      const body = await response.json() as { jobs: { project: string; state: string; action?: { pr_url?: string } | null }[] };
      contract.response("GET", "/api/v1/temporal/jobs", response.status, body);
      const job = body.jobs.find((item) => item.project === "example" && item.state === "awaiting_your_merge");
      if (job) { pr = job.action?.pr_url?.split("/").at(-1) ?? ""; break; }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(pr, "the scripted merge gate must have a pull request").not.toBe("");
    const board = await fetch(`${base}/api/v1/board/example?pr=${encodeURIComponent(pr)}`);
    const boardBody = await board.json() as { pr?: { ref?: string; can_merge_here?: boolean } };
    contract.response("GET", "/api/v1/board/{project}", board.status, boardBody);
    expect(boardBody.pr?.ref).toBe(`#${pr}`);
    expect(boardBody.pr?.can_merge_here).toBe(true);
    const request = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ params: { project: "example", issue: "1" } }) };
    const reviewed = await fetch(`${base}/api/act/review`, request);
    expect(reviewed.status).toBe(200);
    const reviewBody = await reviewed.json();
    expect(reviewBody).toMatchObject({ ok: true, message: expect.any(String) });
    contract.response("POST", "/api/act/{name}", 200, reviewBody);
    expect(() => contract.response("POST", "/api/act/{name}", 200, { ok: true })).toThrow();
    const merged = await fetch(`${base}/api/act/merge`, request);
    expect(merged.status).toBe(200);
    const mergeBody = await merged.json();
    expect(mergeBody).toMatchObject({ ok: true, message: expect.any(String) });
    contract.response("POST", "/api/act/{name}", 200, mergeBody);
    const after = await fetch(`${base}/api/v1/inbox`);
    const items = await after.json() as { kind?: string }[];
    contract.response("GET", "/api/v1/inbox", after.status, items);
    expect(items.some((item) => item.kind === "merge")).toBe(false);
    const repeated = await fetch(`${base}/api/act/merge`, request);
    expect(repeated.status).toBe(409);
    const refusal = await repeated.json();
    expect(refusal).toMatchObject({ ok: false, detail: expect.any(String) });
    contract.response("POST", "/api/act/{name}", 409, refusal);
  }, 20000);

  it("refuses a malformed product answer through the real HTTP route", async () => {
    for (const params of [
      { project: "example", token: "token", answer: "approve" },
      { project: "example", token: "token", answer: "yes", yes: true },
      { project: "example", token: "", answer: "approve", yes: true },
    ]) {
      const response = await fetch(`${base}/api/act/product_answer`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ params }),
      });
      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body).toMatchObject({ ok: false, detail: expect.any(String) });
      contract.response("POST", "/api/act/{name}", 400, body);
    }
  });

  it("validates the floor socket's actual hello and update", async () => {
    const socket = new WebSocket(base.replace("http:", "ws:") + "/api/stream?project=example");
    try {
      await new Promise<void>((resolve, reject) => {
        const seen = new Set<string>();
        const timeout = setTimeout(() => reject(new Error(`Missing floor frames: ${[...seen].join(", ")}`)), 5000);
        socket.on("error", (error) => { clearTimeout(timeout); reject(error); });
        socket.on("message", (raw) => {
          try {
            const frame = JSON.parse(raw.toString()) as Record<string, unknown>;
            const kind = String(frame.kind);
            contract.event(kind, frame);
            seen.add(kind);
            if (seen.has("hello") && seen.has("update")) {
              clearTimeout(timeout);
              resolve();
            }
          } catch (error) {
            clearTimeout(timeout);
            reject(error);
          }
        });
      });
    } finally {
      socket.terminate();
    }
  });
});
