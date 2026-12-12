// @vitest-environment node
// BeeverForge/beeverforge-panel#67. The simulator writes the conversation's rows as the core does
// (`memory/messages.py`): `told` is a person speaking to the factory, `said` is the factory
// speaking, `asked` opens a question that waits, and `answered` closes it with the person's
// `answer` and no words of its own. It had them the other way round, so the panel that drew them
// the wrong way round was drawn right by its own test bed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Factory } from "./factory.ts";
import { decisionFor } from "./scenarios.ts";
import type { Job } from "./types.ts";

const project = "example";
let factory: Factory;
const rows = () => factory.chat.get(project) ?? [];

beforeEach(() => {
  vi.useFakeTimers();
  factory = new Factory("http://127.0.0.1:1", 1);
});
afterEach(() => vi.useRealTimers());

describe("what a person says to the tech lead", () => {
  it("is written as `told`, by them, and the answer to it as `said`", () => {
    void factory.askTechLead(project, "How is it going?");
    expect(rows().map((m) => [m.kind, m.text, m.by])).toEqual([["told", "How is it going?", "you"]]);
    vi.advanceTimersByTime(10_000);
    expect(rows().map((m) => m.kind)).toEqual(["told", "said"]);
    expect(rows()[1]!.by).toBeUndefined();
  });

  // BeeverForge/beeverforge-panel#262. The core's `ask` returns the answer it wrote down, once the
  // work is done; the panel draws it from there when the conversation cannot be read again.
  it("is answered by the action itself, once the answer is written down, in the same words", async () => {
    let answered: string | undefined;
    void factory.askTechLead(project, "How is it going?").then((text) => (answered = text));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(answered).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(answered).toBeTruthy();
    expect(answered).toBe(rows().at(-1)!.text);
    expect(rows().at(-1)!.kind).toBe("said");
  });
});

describe("what the factory says of its own accord", () => {
  it("is written as `said`", () => {
    const job = { project, issue: "7", status: "running", action: { kind: "decision", decision: decisionFor("Add a login", project) } } as unknown as Job;
    (factory as unknown as { ask(j: Job): void }).ask(job);
    vi.advanceTimersByTime(10_000);
    expect(rows().map((m) => m.kind)).toEqual(["said"]);
    expect(rows()[0]!.text).toContain("stopped on a decision");
  });
});

// BeeverForge/beeverforge-panel#77. The core parks a decision with no take, and the tech lead's
// take reaches the parked job later (`advise_decision`): the test bed does the same, so the panel is
// held to drawing a take that arrives after the decision it is about.
describe("the tech lead's take on a decision", () => {
  const parked = () => {
    const decision = decisionFor("Add a login", project);
    const job = { project, issue: "7", status: "running", action: { kind: "decision", decision } } as unknown as Job;
    (factory as unknown as { ask(j: Job): void }).ask(job);
    return { job, decision };
  };

  it("is not there when the decision parks, and is attached in the core's shape once it arrives", () => {
    const { decision } = parked();
    const frames: string[] = [];
    factory.on("engine", () => frames.push("engine"));
    expect(decision.advice).toBeNull();
    vi.advanceTimersByTime(10_000);
    expect(Object.keys(decision.advice ?? {}).sort()).toEqual(["rationale", "recommend", "summary", "watch_outs"]);
    expect(decision.options.map((o) => o.key)).toContain(decision.advice!.recommend);
    expect(frames, "a take that arrives is a change the engine's next frame carries").toEqual(["engine"]);
  });

  it("is dropped when the job no longer waits on that decision", () => {
    const { job, decision } = parked();
    job.action = null;
    vi.advanceTimersByTime(10_000);
    expect(decision.advice).toBeNull();
    expect(rows()).toEqual([]);
  });
});

describe("a question that waits", () => {
  it("is a pending entry and an `asked` row of the same token, as the core writes it", () => {
    const token = factory.confirm(project, "Merge #7?");
    expect(factory.pending.get(project)?.map((p) => p.token)).toEqual([token]);
    expect(rows()).toEqual([expect.objectContaining({ kind: "asked", text: "Merge #7?", token })]);
  });

  it("is closed by an `answered` row with no words, which says what the person answered", () => {
    const token = factory.confirm(project, "Merge #7?");
    factory.answer(project, token, "approve");
    expect(factory.pending.get(project)).toEqual([]);
    expect(rows().at(-1)).toMatchObject({ kind: "answered", text: "", token, answer: "approve" });
  });
});

describe("a suggestion", () => {
  it("is proposed under the token of the `said` row that carries it, so the panel can hang it there", () => {
    const job = { project, issue: "7" } as unknown as Job;
    const token = (factory as unknown as { stage(j: Job): string }).stage(job);
    expect(factory.suggestion.get(project)?.token).toBe(token);
  });

  it("is approved by an `answered` row with no words, under its token", () => {
    const job = { project, issue: "7" } as unknown as Job;
    const token = (factory as unknown as { stage(j: Job): string }).stage(job);
    factory.resume = () => "resumed";
    factory.approveSuggestion(project, token);
    expect(rows().at(-1)).toMatchObject({ kind: "answered", text: "", token, answer: "approve" });
  });
});

describe("what a suggestion carries", () => {
  const job = { project, issue: "7" } as unknown as Job;
  const stage = (action?: string, params?: Record<string, string>) => (factory as unknown as { stage(j: Job, a?: string, p?: Record<string, string>): string }).stage(job, action, params);

  it("is, for a resume, nothing beyond the card, and the description of each parameter of the verb, as the core stages it", () => {
    stage();
    const s = factory.suggestion.get(project)!;
    expect([s.action, s.issue, s.params]).toEqual(["resume", "7", {}]);
    expect(Object.keys(s.labels)).toEqual(["project", "issue", "choice"]);
    // Descriptions, never the card's number or the verb's name.
    expect(Object.values(s.labels).join(" ")).not.toContain("#7");
    expect(s.labels.issue).toContain("the ticket's number on the client's board");
  });

  it("is, for an adjust, its instruction, and the description of what an instruction is", () => {
    stage("adjust", { instruction: "Keep the header row on an empty week." });
    const s = factory.suggestion.get(project)!;
    expect(s.params).toEqual({ instruction: "Keep the header row on an empty week." });
    expect(s.labels.instruction).toMatch(/^WHAT TO CHANGE/);
    expect(Object.keys(s.labels)).toContain("instruction");
  });
});
describe("a preview of a card whose reference is not a number", () => {
  it("is found by the card's trailing number, as the core's `card_of` does", async () => {
    const { Previews } = await import("./previews.ts");
    const job = { project, issue: "PROJ-12", prNumber: 5 } as unknown as Job;
    factory.jobs.push(job);
    const previews = new Previews(factory);
    expect(previews.jobOf(project, "12")).toBe(job);
    expect(previews.read(project, "12").can_start).toBe(true);
    expect(previews.jobOf(project, "13")).toBeUndefined();
  });
});
