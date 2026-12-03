// @vitest-environment node
// BeeverForge/beeverforge-panel#67. The simulator writes the conversation's rows as the core does
// (`memory/messages.py`): `told` is a person speaking to the factory, `said` is the factory
// speaking, `asked` opens a question that waits, and `answered` closes it with the person's
// `answer` and no words of its own. It had them the other way round, so the panel that drew them
// the wrong way round was drawn right by its own test bed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Factory } from "./factory.ts";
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
    factory.askTechLead(project, "How is it going?");
    expect(rows().map((m) => [m.kind, m.text, m.by])).toEqual([["told", "How is it going?", "you"]]);
    vi.advanceTimersByTime(10_000);
    expect(rows().map((m) => m.kind)).toEqual(["told", "said"]);
    expect(rows()[1]!.by).toBeUndefined();
  });
});

describe("what the factory says of its own accord", () => {
  it("is written as `said`", () => {
    const job = { project, issue: "7", action: { kind: "decision", decision: { advice: { take: "A", why: "it is smaller" } } } } as unknown as Job;
    (factory as unknown as { ask(j: Job): void }).ask(job);
    expect(rows().map((m) => m.kind)).toEqual(["said"]);
    expect(rows()[0]!.text).toContain("stopped on a decision");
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
