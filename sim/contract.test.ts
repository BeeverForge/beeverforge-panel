// @vitest-environment node
// These checks exercise the simulator's real view functions, not copies of their output. The
// pinned schema permits extra fields and many optional fields, so this is not yet full coverage.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { Contract } from "./contract.ts";
import { Factory } from "./factory.ts";
import { ProductRoom } from "./product.ts";
import { taskDetail, taskList } from "./tasks.ts";
import type { Outcome } from "./types.ts";
import { decisions, engineFrame, floor, inbox, jobDetail, journalJobs, metrics } from "./views.ts";

const contract = new Contract();
const factory = { jobs: [], projects: [], speed: 1 } as unknown as Factory;
type Keyed = { key: string; label?: string }[];
const words = JSON.parse(readFileSync("contract/vocabulary.json", "utf8")) as { states: Keyed; needs: Keyed; gate_answers: Keyed; attention: string[] };
const keysOf = (rows: Keyed) => rows.map((r) => r.key);

/** The panel reads why a job needs a person, and its choices, off the job's row: the simulator's
 *  must be in the core's words and must say what its inbox says. */
function speaksTheCoresWords(f: Factory) {
  const asks = new Map(inbox(f).map((i) => [`${i.project}#${i.issue}`, i]));
  for (const row of engineFrame(f).jobs) {
    const ask = asks.get(`${row.project}#${row.issue}`);
    expect(keysOf(words.states)).toContain(row.state);
    expect(row.attention, row.state).toBe(row.status === "running" && words.attention.includes(row.state));
    expect(row.need, row.state).toBe(ask?.kind ?? null);
    expect(row.options === null, row.state).toBe(row.need === null);
    if (row.need !== null) expect(keysOf(words.needs)).toContain(row.need);
    expect(row.options ?? []).toEqual(ask?.options ?? []);
    if (row.need !== "merge") continue;
    for (const option of row.options!) expect(option.label, String(option.key)).toBe(words.gate_answers.find((a) => a.key === option.key)?.label);
  }
}

describe("simulator views against the pinned contract", () => {
  afterEach(() => vi.useRealTimers());
  it.each([
    ["/api/v1/floor", () => floor(factory)],
    ["/api/v1/floor/{project}", () => floor(factory, "example")],
    ["/api/v1/inbox", () => inbox(factory)],
    ["/api/v1/decisions", () => decisions(factory)],
    ["/api/v1/jobs", () => journalJobs(factory)],
    ["/api/v1/metrics", () => metrics(factory, null)],
    ["/api/v1/temporal/jobs", () => engineFrame(factory)],
  ])("validates %s", (path, view) => {
    expect(() => contract.response("GET", path, 200, view())).not.toThrow();
  });

  // #19: the tasks that went badly, the list and each kind of task it holds.
  it("validates the tasks' list and every task's detail", () => {
    const list = taskList("example", [], new URLSearchParams({ since: "2000-01-01T00:00:00Z" }));
    expect(() => contract.response("GET", "/api/v1/tasks/{project}", 200, list)).not.toThrow();
    expect(list.tasks).toHaveLength(4);
    for (const { ref } of list.tasks) expect(() => contract.response("GET", "/api/v1/tasks/{project}/{ref}", 200, taskDetail("example", [], ref)), ref).not.toThrow();
  });

  // Core #605: every run says whether it is board work or the product role's, and the totals and
  // the product section are the server's sums of those, as `metrics_view.dashboard` makes them.
  it("splits the spend into board work and the product role's calls, as the core's dashboard does", () => {
    const lines = { jobs: [], projects: [{ name: "example" }], speed: 1 } as unknown as Factory;
    type Run = { kind: string };
    type Kind = { calls: number };
    const m = metrics(lines, "example") as unknown as {
      runs: Run[]; tasks: { ticket: string }[];
      product: { calls: number; cost_usd: number; avg_cost_per_call: number; by_kind: Record<string, Kind>; said: { labels: Record<string, string> } };
      totals: { cost_usd: number; board_cost_usd: number; product_cost_usd: number; tasks: number; avg_cost_per_task: number };
    };
    const product = m.runs.filter((r) => r.kind === "product");
    expect(m.runs.every((r) => r.kind === "board" || r.kind === "product")).toBe(true);
    expect(product.length).toBeGreaterThan(0);
    expect(m.product.calls).toBe(product.length);
    expect(m.product.avg_cost_per_call).toBeCloseTo(m.product.cost_usd / product.length, 4);
    expect(Object.keys(m.product.by_kind).length).toBeGreaterThan(1);
    expect(Object.values(m.product.by_kind).reduce((n, k) => n + k.calls, 0)).toBe(product.length);
    expect(m.totals.product_cost_usd).toBe(m.product.cost_usd);
    expect(m.totals.cost_usd).toBeCloseTo(m.totals.board_cost_usd + m.totals.product_cost_usd, 2);
    expect(m.totals.avg_cost_per_task).toBeCloseTo(m.totals.board_cost_usd / m.totals.tasks, 2);
    expect(m.tasks.some((t) => String(t.ticket).startsWith("_product"))).toBe(false);
    expect(Object.keys(m.product.said.labels)).toEqual(["board", "product", "product_calls", "product_kind", "product_cost", "product_tokens", "product_avg"]);
    expect(() => contract.response("GET", "/api/v1/metrics", 200, m)).not.toThrow();
  });

  it("rejects a view with a field of the wrong type", () => {
    expect(() => contract.response("GET", "/api/v1/floor", 200, { ...floor(factory), rung: "nine" })).toThrow();
  });

  it("uses the supplied contract instead of a copied response schema", () => {
    const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));
    spec.components.schemas.FloorRead.required = ["new_required_field"];
    const changed = new Contract(spec);
    expect(() => changed.response("GET", "/api/v1/floor", 200, floor(factory))).toThrow(/new_required_field/);
  });

  it("does not pretend an unmodelled response has been validated", () => {
    // A stream's response has an empty schema; its frames are held to events instead.
    expect(() => contract.response("GET", "/api/temporal/stream", 200, {})).toThrow(/No JSON response schema/);
    expect(() => contract.response("POST", "/api/preview/{project}/{unit}/start", 418, {})).toThrow(/No JSON response schema/);
  });

  it("validates the real temporal stream payload against the jobs event", () => {
    expect(() => contract.event("jobs", engineFrame(factory))).not.toThrow();
    expect(() => contract.event("jobs", { ...engineFrame(factory), jobs: "not a list" })).toThrow();
  });

  it("maps the floor's project and the product's key out of legacy frames", () => {
    expect(() => contract.event("update", { kind: "update", project: "example", projects: [], chat: null })).not.toThrow();
    expect(() => contract.event("history", { kind: "history", product: "example", conversation: "c", turns: [], staged: null, earlier: "" })).not.toThrow();
    expect(() => contract.event("history", { kind: "history", conversation: "c", turns: [], staged: null, earlier: "" })).toThrow();
    expect(() => contract.event("history", { kind: "earlier", product: "example", conversation: "c", turns: [], staged: null, earlier: "" })).toThrow();
  });

  it("preserves a log row's kind and a message acknowledgement's id", () => {
    expect(() => contract.event("log", { ts: "now", job_id: "job", ticket_id: "1", kind: "note", message: "working" })).not.toThrow();
    expect(() => contract.event("ack", { kind: "ack", id: "message-1", product: "example", ok: true, text: "received" })).not.toThrow();
    expect(() => contract.event("log", { ts: "now", job_id: "job", ticket_id: "1", kind: "invented", message: "working" })).toThrow();
  });

  it("requires the typed-answer sentence on a proposal confirmation", () => {
    const frame = {
      kind: "reply", product: "example", conversation: "c", seq: 1, id: "reply-1", text: "Confirm?",
      type: "answer", in_reply_to: "message-1", options: { token: "t", approve: "Yes", reject: "No" }, final: true,
      proposal: null, batch: null, took_s: null, filed: [], performed: [],
    };
    expect(() => contract.event("reply", frame)).toThrow();
    expect(() => contract.event("reply", { ...frame, options: { ...frame.options, typed: "Reply yes or no." } })).not.toThrow();
    expect(() => contract.event("reply", { ...frame, options: null })).not.toThrow();
    expect(() => contract.event("reply", { ...frame, options: [] })).toThrow();
  });

  it("validates frames actually sent by the product socket", async () => {
    const room = new ProductRoom(new Factory("http://unused.invalid", 1));
    const server = createServer();
    server.on("upgrade", (req, socket, head) => room.upgrade(req, socket, head));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No listening address");
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/product/stream`);
    const seen = new Set<string>();
    let answered = false;
    let histories = 0;
    /** The proposal staged by the reply being read, until that reply's last frame has arrived. */
    let staged = "";
    let clicks = 0;
    /** The requirement the last reply carried, which the `staged` frame after it must carry too. */
    let replied: unknown = null;
    /** Every frame that arrived while a click was being answered. */
    const afterTheClick: string[] = [];
    /** The answer being written, as last told. */
    let partial = { text: "", n: 0, turn: "" };
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(`Missing product frames; received ${[...seen].join(", ")}`)), 14000);
        /** A click on the proposal, answered while every frame that arrives is counted. */
        const click = async (token: string, answer: "approve" | "reject", id: string) => {
          answered = true;
          const [said, data] = await room.act("product_answer", { project: "example", token, answer, yes: true, message_id: id });
          await new Promise((settled) => setTimeout(settled, 300));
          expect(afterTheClick, "the core sends no frame for a click's answer").toEqual([]);
          answered = false;
          return [said, data] as const;
        };
        socket.on("error", (error) => {
          clearTimeout(timeout);
          reject(error);
        });
        socket.on("message", (raw) => {
          try {
            const frame = JSON.parse(raw.toString()) as Record<string, unknown>;
            const kind = String(frame.kind);
            if (answered && kind !== "history" && kind !== "subscribed") afterTheClick.push(kind);
            if (kind === "reply") {
              expect(frame.type).toBe("answer");
              expect(frame.options).toMatchObject({ token: expect.any(String), approve: expect.any(String), reject: expect.any(String), typed: expect.any(String) });
              // A reply that stages a requirement carries it whole (core 9d040c7d, `engine.proposal_frame`).
              expect(frame.proposal).toMatchObject({ title: expect.any(String), criteria: expect.any(Array), relations: { supersedes: [], affects: [] }, related: [] });
              replied = frame.proposal;
            }
            if (kind === "staged" && frame.staged) expect((frame.staged as { proposal: unknown }).proposal).toEqual(replied);
            contract.event(kind, frame);
            seen.add(kind);
            if (kind === "hello") socket.send(JSON.stringify({ kind: "subscribe", project: "example", session: "one" }));
            if (kind === "history" && ++histories === 1) {
              socket.send(JSON.stringify({ kind: "earlier", before: "0" }));
              socket.send(JSON.stringify({ kind: "say", id: "message-1", text: "I need an export" }));
            }
            // BeeverForge/beeverforge-panel#76. The core records a clicked yes in the conversation —
            // "sim" under the click's id, the answer as the reply to it — and records nothing for a
            // no; it sends no frame for either: the history handed on subscribing again is where a
            // recorded answer is read.
            if (kind === "history" && histories === 2) {
              const turns = frame.turns as { role: string; text: string; id: string; in_reply_to: string }[];
              expect(turns.slice(-2)).toEqual([
                expect.objectContaining({ role: "person", text: "sim", id: "click-0001" }),
                expect.objectContaining({ role: "agent", text: expect.stringMatching(/^Recorded: /), in_reply_to: "click-0001" }),
              ]);
              expect(frame.staged).toBeNull();
              socket.send(JSON.stringify({ kind: "say", id: "message-2", text: "I need the totals row too" }));
            }
            if (kind === "history" && histories === 3) {
              const turns = frame.turns as { role: string; text: string; id: string; in_reply_to: string }[];
              expect(turns.at(-1)).toMatchObject({ role: "agent", in_reply_to: "message-2" });
              expect(turns.filter((t) => t.text === "sim")).toHaveLength(1);
              expect(turns.some((t) => t.in_reply_to === "click-0002")).toBe(false);
              clearTimeout(timeout);
              resolve();
            }
            if (kind === "staged" && frame.staged && typeof frame.staged === "object") staged = (frame.staged as { token: string }).token;
            // BeeverForge/beeverforge-panel#317. The text so far is whole each time, for the message
            // its reply will answer, and the reply holds all of it.
            if (kind === "reply_partial") {
              expect(String(frame.text).startsWith(partial.text)).toBe(true);
              expect(Number(frame.n)).toBeGreaterThan(partial.n);
              partial = { text: String(frame.text), n: Number(frame.n), turn: String(frame.turn) };
            }
            if (kind === "reply") {
              expect(partial).toMatchObject({ turn: frame.in_reply_to, text: expect.stringMatching(/./) });
              expect(String(frame.text).startsWith(partial.text)).toBe(true);
              partial = { text: "", n: 0, turn: "" };
            }
            // THE CLICK WAITS FOR THE REPLY'S LAST FRAME (the `status` that clears the line, sent
            // after `presence: idle`), so no frame of the reply that staged the proposal can arrive
            // in another read and be counted as the click's.
            if (kind === "status" && frame.text === "" && staged) {
              const token = staged;
              staged = "";
              clicks += 1;
              void (async () => {
                if (clicks === 1) {
                  for (const yes of [undefined, false, "false", 1]) {
                    await expect(room.act("product_answer", { project: "example", token, answer: "approve", yes })).rejects.toMatchObject({ status: 400 });
                  }
                  await expect(room.act("product_answer", { project: "example", token, answer: "yes", yes: true })).rejects.toMatchObject({ status: 400 });
                  const [said, data] = await click(token, "approve", "click-0001");
                  expect(data.outcome).toBe("done");
                  expect(said).toMatch(/^Recorded: /);
                } else {
                  const [said, data] = await click(token, "reject", "click-0002");
                  expect(data.outcome).toBe("rejected");
                  expect(said).toBe("Not recorded. Nothing was written.");
                }
                socket.send(JSON.stringify({ kind: "subscribe", project: "example", session: "one" }));
              })().catch((error: unknown) => { clearTimeout(timeout); reject(error); });
            }
          } catch (error) {
            clearTimeout(timeout);
            reject(error);
          }
        });
      });
      for (const kind of ["hello", "subscribed", "history", "earlier", "ack", "said", "presence", "status", "reply_partial", "reply", "staged"]) {
        expect(seen.has(kind), `missing ${kind}`).toBe(true);
      }
    } finally {
      socket.terminate();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 16000);

  // BeeverForge/beeverforge-panel#317. The transcript never holds a text still being written, so a
  // page that joins in the middle of it is handed it after the history, as the core hands it.
  it("hands a page that joins in the middle of an answer what the others were told", async () => {
    const room = new ProductRoom(new Factory("http://unused.invalid", 1));
    const server = createServer();
    server.on("upgrade", (req, socket, head) => room.upgrade(req, socket, head));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No listening address");
    const sockets: WebSocket[] = [];
    const page = (heard: (frame: Record<string, unknown>, send: (frame: unknown) => void) => void) => {
      const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/product/stream`);
      sockets.push(socket);
      const send = (frame: unknown) => socket.send(JSON.stringify(frame));
      socket.on("open", () => send({ kind: "subscribe", project: "example", session: "one" }));
      socket.on("message", (raw) => heard(JSON.parse(raw.toString()) as Record<string, unknown>, send));
    };
    try {
      const joined = await new Promise<Record<string, unknown>[]>((resolve) => {
        let second = false;
        page((frame, send) => {
          if (frame.kind === "history") send({ kind: "say", id: "message-1", text: "Hello there" });
          if (frame.kind !== "reply_partial" || second) return;
          second = true;
          const heard: Record<string, unknown>[] = [];
          page((f) => {
            heard.push(f);
            if (f.kind === "reply_partial") resolve(heard);
          });
        });
      });
      expect(joined.map((f) => f.kind)).toEqual(["hello", "subscribed", "history", "presence", "status", "reply_partial"]);
      expect((joined[2]!.turns as { role: string }[]).map((t) => t.role), "a text still being written is no line of the history").toEqual(["person"]);
      expect(joined[3]).toMatchObject({ state: "thinking", stage: joined[4]!.text });
      expect(joined[5]).toMatchObject({ turn: "message-1", text: expect.stringMatching(/./) });
      for (const frame of joined) contract.event(String(frame.kind), frame);
    } finally {
      for (const socket of sockets) socket.terminate();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 16000);

  it.each<Outcome>([
    "merge_human", "merge_rejected", "merge_comments", "merge_auto", "decision", "repair_then_merge",
    "rate_limit", "fail_hold", "prod_approval", "wedged",
  ])("validates actual job views and log rows through %s", async (outcome) => {
    vi.useFakeTimers();
    const f = new Factory("http://unused.invalid", 1);
    // No background pickup: this test explicitly starts one synthetic card.
    f.projects = [];
    f.force("example", outcome);
    const job = await f.start("example", { ref: "1", column: "TO-DO", title: "Example card" }, false);
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      contract.response("GET", "/api/v1/temporal/jobs", 200, engineFrame(f));
      contract.response("GET", "/api/v1/floor", 200, floor(f));
      contract.response("GET", "/api/v1/inbox", 200, inbox(f));
      contract.response("GET", "/api/v1/decisions", 200, decisions(f));
      contract.response("GET", "/api/v1/jobs", 200, journalJobs(f));
      contract.response("GET", "/api/v1/jobs/{project}/{issue}/detail", 200, jobDetail(f, "example", "1"));
      contract.event("jobs", engineFrame(f));
      speaksTheCoresWords(f);
      for (const event of job.events) contract.event("log", { ...event });
      const step = job.steps[job.step];
      if (step?.park) seen.add(step.park);
      if (job.status !== "running" || (step?.park && step.park !== "rate_limit")) {
        const expected = {
          merge_human: "merge_gate", merge_rejected: "merge_gate", merge_comments: "merge_gate", merge_auto: null,
          decision: "decision", repair_then_merge: "merge_gate", rate_limit: "rate_limit",
          fail_hold: "fail_hold", prod_approval: "prod_approval", wedged: "wedged",
        }[outcome];
        if (expected) expect(seen.has(expected)).toBe(true);
        else expect(job.status).toBe("completed");
        return;
      }
      vi.setSystemTime(job.stepEndsAt + 1);
      f.tick();
    }
    throw new Error(`${outcome} did not finish or park within 50 steps`);
  });
});
