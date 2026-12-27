// BeeverForge/beeverforge-panel#315. The ask is drawn on the reply that asked, and on no other: where
// neither the reply nor the history can say which one it was, none is named.
import { describe, expect, it } from "vitest";
import { askedOn, lineOf, standsOn } from "./asked";
import type { Turn } from "./productSocket";

const reply = (id: string, more: Partial<Turn> = {}): Turn => ({ id, who: "agent", speaker: "", text: id, ts: "2026-12-04T10:00:00Z", mine: false, ...more });
const staged = (title?: string) => ({ token: "t2", approve: "Yes", reject: "No", proposal: title ? { title } : null });

describe("the reply that asked", () => {
  it("is the one that named the proposal, not the newest", () => {
    const turns = [reply("a", { asks: "t1" }), reply("b", { asks: "t2" }), reply("c")];
    expect(askedOn(turns, staged())?.id).toBe("b");
  });

  it("is, after a reload, the newest that holds the proposal written whole", () => {
    const turns = [reply("a", { proposes: ["Export"] }), reply("b", { proposes: ["Totals", "Export"] }), reply("c", { proposes: ["Totals"] })];
    expect(askedOn(turns, staged("Export"))?.id).toBe("b");
  });

  it("is none where nothing says which: not the last one, and not one that only mentions it", () => {
    const turns = [reply("a", { asks: "t1" }), reply("b", { text: "The Export is still waiting for your yes." })];
    expect(askedOn(turns, staged())).toBeUndefined();
    expect(askedOn(turns, staged("Export"))).toBeUndefined();
  });

  it("is never a line this page drew, nor a person's", () => {
    const turns = [reply("a", { asks: "t2", local: true }), reply("b", { asks: "t2", who: "person" })];
    expect(askedOn(turns, staged())).toBeUndefined();
  });
});

describe("a line known again after the conversation is read again", () => {
  it("is found by its id, or by the message it answers", () => {
    const turns = [reply("row-1", { inReplyTo: "m1" }), reply("row-2", { inReplyTo: "m2" })];
    expect(lineOf(turns, { id: "row-1", reply: "m2" })?.id).toBe("row-1");
    expect(lineOf(turns, { id: "12.0", reply: "m2" })?.id).toBe("row-2");
    expect(lineOf(turns, { id: "12.0", reply: "" })).toBeUndefined();
  });

  it("holds the outcome of the click that answered it, and not one nobody could confirm", () => {
    const turns = [reply("row-1", { inReplyTo: "m1" })];
    const on = { id: "12.0", reply: "m1" };
    expect(standsOn(turns, reply("n", { local: true, outcome: "recorded", on }))).toBe(true);
    expect(standsOn(turns, reply("n", { local: true, outcome: "unknown", on }))).toBe(false);
    expect(standsOn(turns, reply("n", { local: true, outcome: "recorded" }))).toBe(false);
    expect(standsOn(turns, reply("n", { local: true, outcome: "recorded", on: { id: "x", reply: "m9" } }))).toBe(false);
  });
});
