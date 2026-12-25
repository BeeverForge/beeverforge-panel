// @vitest-environment node
// Exercise the actual simulator HTTP and SSE transports against a private, in-process rig double.
// Every route the simulator answers itself is validated here; the last test names any that is not.
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { Contract } from "./contract.ts";
import { Factory } from "./factory.ts";
import { PREVIEW_VERBS } from "./previews.ts";
import { PRODUCT_ACTIONS, ProductRoom } from "./product.ts";

// Each operation whose actual response passed validation, so the last test can name any route the
// simulator answers that no test reached; and, for `/api/act/{name}`, each row it answered.
const validated = new Set<string>();
const validatedActions = new Set<string>();
class RecordedContract extends Contract {
  override response(method: string, path: string, status: number, value: unknown) {
    super.response(method, path, status, value);
    validated.add(`${method.toUpperCase()} ${path}`);
  }
}

/** Send one catalogue row through the simulator and validate whatever it answers. */
async function act(name: string, params: Record<string, unknown>) {
  const outcome = await post(`/api/act/${name}`, { params });
  contract.response("POST", "/api/act/{name}", outcome.status, outcome.body);
  validatedActions.add(name);
  return outcome;
}
const contract = new RecordedContract();
// Routes the simulator passes to the rig unchanged: the rig is the core, so its answer is the contract's.
const FORWARDED = new Set(["POST /api/projects/{project}/enabled"]);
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

// Reads the core serves under `/api/v1/` only, with no deprecated alias.
const versionedOnly = [
  ["/api/v1/tasks/example", "/api/v1/tasks/{project}"],
  ["/api/v1/tasks/example/1", "/api/v1/tasks/{project}/{ref}"],
];

/** Every route `sim/server.ts` registers, as "METHOD path" with the path as the contract names it. */
function registered() {
  const file = ts.createSourceFile("sim/server.ts", readFileSync("sim/server.ts", "utf8"), ts.ScriptTarget.Latest, true);
  const reads: string[] = [];
  const routes: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ["read", "on"].includes(node.expression.text)) {
      const isRead = node.expression.text === "read";
      const [first, second] = node.arguments;
      const pathNode = isRead ? first : second;
      // `read` and `on` are also the helpers' own parameters; only calls with literal arguments register.
      if (pathNode && ts.isStringLiteral(pathNode) && (isRead || (first && ts.isStringLiteral(first)))) {
        if (isRead) {
          reads.push(`/api/v1/${pathNode.text}`);
          routes.push(`GET /api/v1/${pathNode.text}`, `GET /api/${pathNode.text}`);
        } else if (pathNode.text.startsWith("/api/")) {
          const method = (first as ts.StringLiteral).text;
          if (method === "GET" && pathNode.text.startsWith("/api/v1/")) reads.push(pathNode.text);
          const paths = pathNode.text.endsWith("/{verb}") ? PREVIEW_VERBS.map((verb) => pathNode.text.replace("{verb}", verb)) : [pathNode.text];
          routes.push(...paths.map((path) => `${method} ${path}`));
        }
      } else if (isRead && (!first || !ts.isStringLiteral(first)) && node.arguments.length === 2) {
        throw new Error("A simulator read must have a literal path the contract test can inventory");
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return { reads, routes, actions: answeredActions(file) };
}

/** The catalogue rows `/api/act/{name}` answers itself rather than forwarding to the rig. */
function answeredActions(file: ts.SourceFile) {
  const names = new Set<string>(PRODUCT_ACTIONS);
  function visit(node: ts.Node) {
    // `const GATE = new Set([...])`: the merge-gate rows.
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "GATE" && node.initializer && ts.isNewExpression(node.initializer)) {
      const [list] = node.initializer.arguments ?? [];
      if (list && ts.isArrayLiteralExpression(list)) for (const item of list.elements) if (ts.isStringLiteral(item)) names.add(item.text);
    }
    // `name === "stop"`: a row the handler answers, or refuses, before forwarding.
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
      && ts.isIdentifier(node.left) && node.left.text === "name" && ts.isStringLiteral(node.right)) {
      names.add(node.right.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return [...names].sort();
}

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No listening address");
  return address.port;
}

async function post(path: string, body?: unknown) {
  const response = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

/** Read `url` until `done` holds, validating every answer against `path`; the last body, or null. */
async function until<T>(url: string, path: string, done: (body: T) => boolean, ms = 20000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const response = await fetch(base + url);
    const body = await response.json() as T;
    contract.response("GET", path, response.status, body);
    if (done(body)) return body;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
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
          : path === "/api/factory/example"
            ? { project: "example", links: { repo: "https://example.invalid/example" } }
            : path === "/api/act/product_board"
              ? { ok: true, message: "1 card", code: "", data: { cards: [{ ref: "1", column: "TO-DO", title: "Example card" }], card: { ref: "2", readable: true, title: "A second card" } } }
              : path === "/api/act/product_agenda"
                ? { ok: true, message: "nothing waits", code: "", data: { items: [], about: "", empty: "Nothing is waiting on you here." } }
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
    expect(registered().reads.sort()).toEqual([...reads, ...versionedOnly].map(([, path]) => path!).sort());
  });

  it("registers every route in sim/server.ts, where the inventory reads them", () => {
    // The product area could hand the server routes of its own, which the source inventory cannot see.
    expect(new ProductRoom(new Factory("http://unused.invalid", 1)).routes()).toEqual([]);
    const { routes, actions } = registered();
    for (const route of FORWARDED) expect(routes).toContain(route);
    // The source inventory still finds the gate rows and the rows answered by name.
    expect(actions).toEqual(expect.arrayContaining(["merge", "discard", "stop", "ask", "card_move", "product_board", ...PRODUCT_ACTIONS]));
  });

  it.each(reads.flatMap(([url, path]) => [[url, path], [url!.replace("/api/v1/", "/api/"), path!.replace("/api/v1/", "/api/")]]))("validates the actual response from %s", async (url, path) => {
    const response = await fetch(base + url);
    expect(response.status).toBe(200);
    contract.response("GET", path, response.status, await response.json());
  });

  it.each(versionedOnly)("validates the actual response from %s", async (url, path) => {
    const response = await fetch(base + url);
    expect(response.status).toBe(200);
    contract.response("GET", path!, response.status, await response.json());
  });

  it("refuses the task reads as the core does: a filter, a card and a project it does not hold", async () => {
    for (const [url, path, status] of [
      ["/api/v1/tasks/example?reason=cost", "/api/v1/tasks/{project}", 400],
      ["/api/v1/tasks/nowhere", "/api/v1/tasks/{project}", 404],
      ["/api/v1/tasks/example/999999", "/api/v1/tasks/{project}/{ref}", 404],
    ] as const) {
      const response = await fetch(base + url);
      expect(response.status, url).toBe(status);
      contract.response("GET", path, status, await response.json());
    }
  });

  it("validates actual engine and job-log SSE frames", async () => {
    const staged = await fetch(`${base}/__sim/stage?project=example&outcome=decision`, { method: "POST" });
    expect(staged.status).toBe(200);
    // A stream's response schema is empty: what it is held to is the event its frames carry.
    contract.event("jobs", await firstSse("/api/temporal/stream"));
    validated.add("GET /api/temporal/stream");
    contract.event("log", await firstSse("/api/jobs/example/1/stream"));
    validated.add("GET /api/jobs/{project}/{issue}/stream");
  });

  it("validates the cockpit the simulator completes over the rig's", async () => {
    const response = await fetch(`${base}/api/factory/example`);
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    contract.response("GET", "/api/factory/{project}", 200, body);
    expect(body).toMatchObject({ project: "example", single_agent: true, links: { repo: "https://example.invalid/example", board: "/p/example/board" } });
  });

  it("validates a scan and refuses one of a project the deployment does not know", async () => {
    const scanned = await post("/api/projects/example/scan");
    expect(scanned.status).toBe(200);
    contract.response("POST", "/api/projects/{project}/scan", 200, scanned.body);
    expect(scanned.body).toMatchObject({ started: expect.any(Array), skipped: expect.any(Array), todo: expect.any(Array), running: expect.any(Array), message: expect.any(String) });
    expect(() => contract.response("POST", "/api/projects/{project}/scan", 200, { ...scanned.body, started: [1] })).toThrow();
    const unknown = await post("/api/projects/nowhere/scan");
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ detail: expect.stringContaining("'nowhere'") });
    contract.response("POST", "/api/projects/{project}/scan", 404, unknown.body);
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
    const started = await post("/api/preview/example/1/start");
    expect(started.status).toBe(200);
    contract.response("POST", "/api/preview/{project}/{unit}/start", 200, started.body);
    const starting = await readPreview();
    expect(starting.state).toBe("starting");
    expect(typeof starting.started_at).toBe("number");
    await new Promise((resolve) => setTimeout(resolve, 9100));
    const live = await readPreview();
    expect(live.live).toBe(true);
    expect(live.state).toBe("live");
    const stopped = await post("/api/preview/example/1/stop");
    expect(stopped.status).toBe(200);
    contract.response("POST", "/api/preview/{project}/{unit}/stop", 200, stopped.body);
    expect((await readPreview()).state).toBe("ended");
  }, 15000);

  it("validates every preview verb's outcome, a refused one, and a verb the core has no route for", async () => {
    const order = ["stop", "start", "rebuild", "own_shape", "stop"] as const;
    expect([...new Set(order)].sort()).toEqual([...PREVIEW_VERBS].sort());
    // Nothing previews card 2 yet, so the first stop is refused in the action's envelope.
    const refused = await post("/api/preview/example/2/stop");
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ ok: false, code: "conflict", state: "", detail: refused.body.message });
    contract.response("POST", "/api/preview/{project}/{unit}/stop", 409, refused.body);
    const states: Record<string, string> = { start: "starting", rebuild: "starting", own_shape: "starting", stop: "ended" };
    for (const verb of order.slice(1)) {
      const outcome = await post(`/api/preview/example/2/${verb}`);
      expect(outcome.status).toBe(200);
      expect(outcome.body).toMatchObject({ ok: true, code: "", state: states[verb], data: { state: states[verb] } });
      contract.response("POST", `/api/preview/{project}/{unit}/${verb}`, 200, outcome.body);
      const withoutState = { ...outcome.body };
      delete withoutState.state;
      expect(() => contract.response("POST", `/api/preview/{project}/{unit}/${verb}`, 200, withoutState)).toThrow();
    }
    const invented = await post("/api/preview/example/2/invented");
    expect(invented.status).toBe(404);
    expect(invented.body).toEqual({ detail: "Not Found" });
  });

  // #92: the panel offers "Run this change's own shape" only on `can_allow_shape` and says which
  // shape ran from `shape_from`, so the simulator scripts both as the core fills them.
  it("allows a change's own shape only once a start has read it, and then says it runs it", async () => {
    const read = async () => {
      const response = await fetch(`${base}/api/v1/preview/example/3`);
      const body = await response.json() as Record<string, unknown>;
      contract.response("GET", "/api/v1/preview/{project}/{unit}", 200, body);
      return body;
    };
    expect(await read()).toMatchObject({ own_shape: "", shape_from: "base", can_allow_shape: false });
    const early = await post("/api/preview/example/3/own_shape");
    expect(early.status).toBe(409);
    contract.response("POST", "/api/preview/{project}/{unit}/own_shape", 409, early.body);

    expect((await post("/api/preview/example/3/start")).status).toBe(200);
    // What a start writes once it has built is not there while it builds.
    const building = await read();
    expect(building).toMatchObject({ shape_from: "base", can_allow_shape: true, images: {}, log_dir: "", who: "started by you" });
    expect(building.own_shape).toMatch(/^[0-9a-f]{12}$/);

    const allowed = await post("/api/preview/example/3/own_shape");
    expect(allowed.status).toBe(200);
    expect(allowed.body).toMatchObject({ ok: true, state: "starting" });
    expect(allowed.body.message).toContain(String(building.own_shape));
    expect(await read()).toMatchObject({ state: "starting", shape_from: "change", can_allow_shape: false, own_shape: building.own_shape });

    // Allowing it again changes nothing and says so.
    const again = await post("/api/preview/example/3/own_shape");
    expect(again.status).toBe(200);
    expect(again.body.message).toMatch(/already runs/);
    expect((await post("/api/preview/example/3/stop")).status).toBe(200);
    const ended = await read();
    expect(ended).toMatchObject({ state: "ended", shape_from: "change", log_dir: expect.stringContaining("example/3") });
    expect(Object.keys(ended.images as object)).toEqual(["web", "api", "postgres"]);
  });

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
    expect(boardBody.cards[0]?.column).toBe("Needs Tech Intervention");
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
    const boardBody = await board.json() as { pr?: { ref?: string; can_merge_here?: boolean; events?: unknown } };
    contract.response("GET", "/api/v1/board/{project}", board.status, boardBody);
    expect(boardBody.pr?.ref).toBe(`#${pr}`);
    expect(boardBody.pr?.can_merge_here).toBe(true);
    // BeeverForge/beeverforge-panel#72. A review as the core's forge records it (`review_pr`):
    // `event`, `body`, `at`, and a rejection is a request for changes.
    expect(boardBody.pr?.events).toEqual([{ event: "request-changes", body: expect.any(String), at: expect.any(String) }]);
    const params = { project: "example", issue: "1" };
    const reviewed = await act("review", params);
    expect(reviewed.status).toBe(200);
    expect(reviewed.body).toMatchObject({ ok: true, message: expect.any(String) });
    expect(() => contract.response("POST", "/api/act/{name}", 200, { ok: true })).toThrow();
    const merged = await act("merge", params);
    expect(merged.status).toBe(200);
    expect(merged.body).toMatchObject({ ok: true, message: expect.any(String) });
    const after = await fetch(`${base}/api/v1/inbox`);
    const items = await after.json() as { kind?: string }[];
    contract.response("GET", "/api/v1/inbox", after.status, items);
    expect(items.some((item) => item.kind === "merge")).toBe(false);
    const repeated = await act("merge", params);
    expect(repeated.status).toBe(409);
    expect(repeated.body).toMatchObject({ ok: false, detail: expect.any(String) });
  }, 20000);

  it("refuses a malformed product answer through the real HTTP route", async () => {
    for (const params of [
      { project: "example", token: "token", answer: "approve" },
      { project: "example", token: "token", answer: "yes", yes: true },
      { project: "example", token: "", answer: "approve", yes: true },
    ]) {
      const refused = await act("product_answer", params);
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({ ok: false, detail: expect.any(String) });
    }
  });

  it("validates each catalogue row the simulator answers itself instead of the rig", async () => {
    await fetch(`${base}/__sim/speed?x=20`, { method: "POST" });
    expect((await fetch(`${base}/__sim/stage?project=example&outcome=decision`, { method: "POST" })).status).toBe(200);
    const parked = await until<{ kind?: string }[]>("/api/v1/inbox", "/api/v1/inbox", (body) => body.some((item) => item.kind === "decision"), 15000);
    expect(parked, "the scripted decision must be reached").not.toBeNull();
    const card = { project: "example", issue: "1" };
    // A job holds the card, so moving it is refused before it reaches the rig's board.
    const moved = await act("card_move", { ...card, column: "Backlog" });
    expect(moved.status).toBe(409);
    expect(moved.body).toMatchObject({ ok: false, code: "conflict", detail: moved.body.message });
    // The board the product role reads is the rig's, with the columns only a job sets.
    const board = await act("product_board", { project: "example" });
    expect(board.status).toBe(200);
    expect(board.body).toMatchObject({ ok: true, data: { cards: [{ ref: "1", column: "Needs Tech Intervention", started: true }] } });
    // The card is parked on a decision, not at its merge gate.
    for (const row of ["adjust", "address", "discard", "review", "merge"]) {
      const refused = await act(row, { ...card, instruction: "one more pass" });
      expect(refused.status, row).toBe(409);
      expect(refused.body).toMatchObject({ ok: false, code: "conflict" });
    }
    const asked = await act("ask", { project: "example", question: "what is running?" });
    expect(asked.status).toBe(200);
    expect(asked.body).toMatchObject({ ok: true, code: "", data: { project: "example" } });
    // The answer is the outcome's message, as the core's `_ask` returns it, and the conversation
    // holds it in the same words (#262). It need not be the last thing said: the tech lead's take on
    // the parked decision is said on a timer, and may come between the question and this read.
    const thread = (await (await fetch(`${base}/api/v1/messages/example`)).json()) as { messages: { kind: string; text: string }[] };
    expect(thread.messages.filter((m) => m.kind === "said").map((m) => m.text)).toContain(asked.body.message);
    const stopped = await act("stop", { ...card, reason: "contract test" });
    expect(stopped.status).toBe(200);
    expect(stopped.body).toMatchObject({ ok: true, code: "", data: card });
    const again = await act("stop", card);
    expect(again.status).toBe(409);
    const sessions = await act("product_sessions", { project: "example" });
    expect(sessions.status).toBe(200);
    expect(sessions.body).toMatchObject({ ok: true, data: { sessions: expect.any(Array) } });
    for (const row of ["product_session_rename", "product_session_delete"]) {
      const unknown = await act(row, { project: "example", session: "not-a-conversation", title: "renamed" });
      expect(unknown.status, row).toBe(404);
      expect(unknown.body).toMatchObject({ ok: false, code: "not_found" });
    }
  }, 20000);

  // BeeverForge/beeverforge-panel#419. A parked card, as the core's `product_board` reads it and
  // `product_resume_parked` answers it (core 9d040c7d, `catalog._parked_on_the_card`, `_product_resume_parked`).
  it("reads a parked card with its park and its comments, and sends it back or refuses in the product voice's words", async () => {
    const card = { project: "example", card: "2" };
    const plain = await act("product_board", card);
    expect((plain.body.data as { card: Record<string, unknown> }).card.parked).toBeUndefined();
    expect((await post("/__sim/park?project=example&issue=2")).status).toBe(200);
    const read = await act("product_board", card);
    const parked = (read.body.data as { card: { parked: Record<string, unknown>; comments: unknown[] } }).card;
    expect(parked.parked).toMatchObject({
      line: expect.stringContaining("What is needed from you: send it back with an instruction"),
      offered: true,
      corrects: true,
      criteria: [expect.any(String)],
      may: "You can do that from #2 on the product page.",
      open: "Open #2 on the product page",
      words: { send_back: "Send it back with an instruction", narrow: "Narrow it", send: "Send", cancel: "Cancel" },
    });
    expect(parked.comments).toEqual([{ author: expect.any(String), body: expect.any(String), created_at: expect.any(String) }]);

    // Nothing is sent without something to say, and not what no card is waiting on.
    const empty = await act("product_resume_parked", { project: "example", number: "2" });
    expect(empty.status).toBe(400);
    expect(empty.body).toMatchObject({ ok: false, code: "invalid", detail: expect.stringContaining("say what the next attempt must do differently") });
    // An instruction over the limit is a refusal (`not_valid`) before the park is looked at, in the core's words.
    const long = await act("product_resume_parked", { project: "example", number: "2", instruction: "a".repeat(2001) });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({ ok: false, code: "invalid", message: "the instruction is 2001 characters; it may be at most 2000. Nothing changed.", detail: "the instruction is 2001 characters; it may be at most 2000. Nothing changed." });
    expect(((await act("product_board", card)).body.data as { card: Record<string, unknown> }).card.parked).toBeDefined();
    const elsewhere = await act("product_resume_parked", { project: "example", number: "9", instruction: "try again" });
    expect(elsewhere.status).toBe(409);
    expect(elsewhere.body).toMatchObject({ ok: false, code: "conflict", detail: expect.stringContaining("is not stopped waiting on a person") });

    // An engine that cannot read the parks is nobody's decision: a failure, and For you says it could not read them.
    await post("/__sim/park?project=example&issue=2&unreadable=1");
    const unread = await act("product_resume_parked", { project: "example", number: "2", instruction: "try again" });
    expect(unread.status).toBe(500);
    expect(unread.body).toMatchObject({ ok: false, code: "failed", detail: expect.stringContaining("could not be read just now. Nothing changed") });
    // A park the engine cannot read is not drawn on the card, as `parked.of_card` answers `None`; its comments stay.
    const unreadCard = (await act("product_board", card)).body.data as { card: { parked?: unknown; comments: unknown[] } };
    expect(unreadCard.card.parked).toBeUndefined();
    expect(unreadCard.card.comments).toHaveLength(1);
    const agenda = await act("product_agenda", { project: "example" });
    expect(agenda.body).toMatchObject({ ok: true, data: { unread: expect.stringContaining("could not be read just now"), empty: "Nothing is waiting on you here." } });

    // A question with options of its own is answered on the floor, never with an instruction.
    await post("/__sim/park?project=example&issue=2&unreadable=0&asks=resume,skip");
    const asked = (await act("product_board", card)).body.data as { card: { parked: Record<string, unknown> } };
    expect(asked.card.parked).toMatchObject({ offered: false, note: expect.stringContaining("(resume, skip)") });
    expect(asked.card.parked.words).toBeUndefined();
    const decision = await act("product_resume_parked", { project: "example", number: "2", instruction: "try again" });
    expect(decision.status).toBe(409);
    expect(decision.body).toMatchObject({ ok: false, code: "conflict", detail: expect.stringContaining("options of its own (resume, skip)") });

    // Sent back with an instruction and a narrower bar, the card is in play and no longer parked.
    await post("/__sim/park?project=example&issue=2&asks=");
    const sent = await act("product_resume_parked", { project: "example", number: "2", instruction: "keep it small", criteria: "- one\n- two" });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ ok: true, message: "#2 is back at work: the next attempt reads what you wrote on the card.", data: { project: "example", issue: "2" } });
    expect(((await act("product_board", card)).body.data as { card: Record<string, unknown> }).card.parked).toBeUndefined();
    expect((await act("product_agenda", { project: "example" })).body).toMatchObject({ data: { items: [] } });
    expect((await act("product_agenda", { project: "example" })).body.data).not.toHaveProperty("unread");
  });

  it("validates a production approval and each refusal the core gives it", async () => {
    await fetch(`${base}/__sim/speed?x=20`, { method: "POST" });
    expect((await fetch(`${base}/__sim/stage?project=example&outcome=prod_approval`, { method: "POST" })).status).toBe(200);
    type Jobs = { jobs: { project: string; issue: string; state: string }[] };
    const parked = await until<Jobs>("/api/v1/temporal/jobs", "/api/v1/temporal/jobs", (body) =>
      body.jobs.some((job) => job.project === "example" && job.state === "awaiting_prod_approval"));
    const issue = parked?.jobs.find((job) => job.project === "example" && job.state === "awaiting_prod_approval")?.issue;
    expect(issue, "the scripted release must park at its approval").toBeDefined();
    const route = "/api/temporal/approve/{project}/{issue}";
    const credentials = { approver: "release-captain", password: "not-a-secret", version: "v2.7.4" };
    // FastAPI refuses a body missing a field before the route runs.
    const unparsed = await post(`/api/temporal/approve/example/${issue}`, {});
    expect(unparsed.status).toBe(422);
    contract.response("POST", route, 422, unparsed.body);
    for (const [status, project, body] of [
      [403, "example", { ...credentials, password: "" }],
      [404, "nowhere", credentials],
    ] as const) {
      const refused = await post(`/api/temporal/approve/${project}/${issue}`, body);
      expect(refused.status).toBe(status);
      expect(refused.body).toEqual({ detail: expect.any(String) });
      contract.response("POST", route, status, refused.body);
    }
    const approved = await post(`/api/temporal/approve/example/${issue}`, credentials);
    expect(approved.status).toBe(200);
    expect(approved.body).toEqual({ ok: true, signaled: true });
    contract.response("POST", route, 200, approved.body);
    expect(() => contract.response("POST", route, 200, { ok: true })).toThrow();
    const repeated = await post(`/api/temporal/approve/example/${issue}`, credentials);
    expect(repeated.status).toBe(409);
    expect(repeated.body).toEqual({ detail: expect.any(String) });
    contract.response("POST", route, 409, repeated.body);
  }, 30000);

  it("records a confirmation's answer, and refuses a malformed or repeated one", async () => {
    const asked = await post("/__sim/confirm?project=example");
    const token = String(asked.body.token);
    type Messages = { pending: { token: string; options: { key: string }[] }[] };
    const open = await until<Messages>("/api/v1/messages/example", "/api/v1/messages/{project}", (body) => body.pending.some((q) => q.token === token), 2000);
    expect(open?.pending.find((q) => q.token === token)?.options.map((o) => o.key)).toEqual(["approve", "reject"]);
    const route = "/api/messages/{project}/answer";
    for (const body of [{ answer: "approve" }, { token, answer: "maybe" }]) {
      const refused = await post("/api/messages/example/answer", body);
      expect(refused.status).toBe(400);
      expect(refused.body).toEqual({ detail: expect.any(String) });
      contract.response("POST", route, 400, refused.body);
    }
    const answered = await post("/api/messages/example/answer", { token, answer: "approve" });
    expect(answered.status).toBe(200);
    expect(answered.body).toEqual({ project: "example", token, answer: "approve", by: expect.any(String) });
    contract.response("POST", route, 200, answered.body);
    expect(() => contract.response("POST", route, 200, { ...answered.body, answer: "yes" })).toThrow();
    const repeated = await post("/api/messages/example/answer", { token, answer: "approve" });
    expect(repeated.status).toBe(409);
    expect(repeated.body).toEqual({ detail: expect.any(String) });
    contract.response("POST", route, 409, repeated.body);
    const closed = await until<Messages>("/api/v1/messages/example", "/api/v1/messages/{project}", () => true, 2000);
    expect(closed?.pending.some((q) => q.token === token)).toBe(false);
  });

  it("validates a tech-lead suggestion's outcome, and refuses a missing or stale token", async () => {
    await fetch(`${base}/__sim/speed?x=20`, { method: "POST" });
    expect((await fetch(`${base}/__sim/stage?project=example&outcome=fail_hold`, { method: "POST" })).status).toBe(200);
    type Messages = { suggestion: { token: string; action: string; issue: string } | null };
    const staged = await until<Messages>("/api/v1/messages/example", "/api/v1/messages/{project}", (body) => body.suggestion !== null);
    const suggestion = staged?.suggestion;
    expect(suggestion, "the scripted hold must stage a suggestion").toBeTruthy();
    const route = "/api/messages/{project}/suggestion";
    for (const [status, body] of [[400, {}], [409, { token: "not-the-staged-one" }]] as const) {
      const refused = await post("/api/messages/example/suggestion", body);
      expect(refused.status).toBe(status);
      expect(refused.body).toEqual({ detail: expect.any(String) });
      contract.response("POST", route, status, refused.body);
    }
    const approved = await post("/api/messages/example/suggestion", { token: suggestion!.token });
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ ok: true, code: "", message: expect.any(String), token: suggestion!.token, action: suggestion!.action, issue: suggestion!.issue });
    contract.response("POST", route, 200, approved.body);
    const withoutToken = { ...approved.body };
    delete withoutToken.token;
    expect(() => contract.response("POST", route, 200, withoutToken)).toThrow();
    const repeated = await post("/api/messages/example/suggestion", { token: suggestion!.token });
    expect(repeated.status).toBe(409);
    contract.response("POST", route, 409, repeated.body);
    const after = await until<Messages>("/api/v1/messages/example", "/api/v1/messages/{project}", () => true, 2000);
    expect(after?.suggestion).toBeNull();
  }, 30000);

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

  // Last, so it sees what every test above validated.
  it("validates an actual response from every route and catalogue row the simulator answers itself", () => {
    const { routes, actions } = registered();
    const unvalidated = routes.filter((route) => !FORWARDED.has(route) && !validated.has(route));
    expect(unvalidated, "a route the simulator answers that no test above validated").toEqual([]);
    expect(actions.filter((name) => !validatedActions.has(name)), "a catalogue row the simulator answers that no test above sent").toEqual([]);
  });
});
