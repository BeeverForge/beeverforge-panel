// BeeverForge/beeverforge-panel#67. Whose turn a row is comes from the kind the core writes
// (`memory/messages.py`): `told` is a person speaking to the factory and `said` is the factory
// speaking; `asked`, `answered` and `held` are not turns of the conversation. These run the thread
// over rows shaped as the core sends them.
import { describe, expect, it } from "vitest";
import type { ChannelMessage, MessagesRead } from "../../api/types";
import { threadOf } from "./thread";

const row = (kind: string, text: string, ts: string, over: Partial<ChannelMessage> = {}): ChannelMessage => ({ kind, text, ts, token: "", answer: "", by: "", ...over });
const read = (messages: ChannelMessage[], pending: MessagesRead["pending"] = []): MessagesRead => ({ project: "acme", messages, pending, suggestion: null });
const texts = (data: MessagesRead) => threadOf(data).map((it) => (it.kind === "turn" ? it.text : `? ${it.question.text}`));

describe("whose turn a row is", () => {
  it("is a person's when the core wrote `told`, and the factory's when it wrote `said`", () => {
    const thread = threadOf(
      read([row("told", "how is #7 doing?", "2026-12-03T10:00:00Z", { by: "ana" }), row("said", "#7 is at review.", "2026-12-03T10:00:09Z")]),
    );
    expect(thread.map((it) => (it.kind === "turn" ? [it.who, it.text] : null))).toEqual([
      ["you", "how is #7 doing?"],
      ["tl", "#7 is at review."],
    ]);
  });

  it("is not a turn at all for a row that closes a question, opens one, or is the product role's wait", () => {
    const data = read([
      row("said", "Picked up #7.", "2026-12-03T10:00:00Z"),
      row("asked", "Merge #7?", "2026-12-03T10:01:00Z", { token: "t1" }),
      row("answered", "", "2026-12-03T10:02:00Z", { token: "t1", answer: "approve", by: "ana" }),
      row("held", "Which environment?", "2026-12-03T10:03:00Z", { token: "t2" }),
      row("shouted", "a kind a newer core adds", "2026-12-03T10:04:00Z"),
    ]);
    expect(texts(data)).toEqual(["Picked up #7."]);
  });

  it("does not draw a turn that carries no words", () => {
    expect(texts(read([row("said", "", "2026-12-03T10:00:00Z"), row("told", "  \n ", "2026-12-03T10:00:01Z")]))).toEqual([]);
  });
});

describe("the conversation", () => {
  it("keeps every turn the server sent, the earliest included", () => {
    const messages = Array.from({ length: 40 }, (_, i) => row(i % 2 ? "told" : "said", `turn ${i}`, `2026-12-03T10:${String(i).padStart(2, "0")}:00Z`));
    const thread = texts(read(messages));
    expect(thread).toHaveLength(40);
    expect(thread[0]).toBe("turn 0");
    expect(thread.at(-1)).toBe("turn 39");
  });

  it("keeps a turn's line breaks in its text", () => {
    const [turn] = threadOf(read([row("said", "line one\nline two\n\n  line four", "2026-12-03T10:00:00Z")]));
    expect(turn).toMatchObject({ text: "line one\nline two\n\n  line four" });
  });

  it("draws a question that waits once, where it was asked, and not again as the `asked` row it was written as", () => {
    const data = read(
      [row("said", "before", "2026-12-03T10:00:00Z"), row("asked", "Merge #7?", "2026-12-03T10:01:00Z", { token: "t1" }), row("said", "after", "2026-12-03T10:02:00Z")],
      [{ token: "t1", text: "Merge #7?", ts: "2026-12-03T10:01:00Z", options: [{ key: "approve", label: "Merge" }, { key: "reject", label: "Not yet" }] }],
    );
    expect(texts(data)).toEqual(["before", "? Merge #7?", "after"]);
  });

  it("follows time across the two halves, whichever order the server listed them in", () => {
    const data = read([row("said", "late", "2026-12-03T12:00:00Z"), row("told", "early", "2026-12-03T08:00:00Z")], [{ token: "t", text: "middle?", ts: "2026-12-03T10:00:00Z", options: [] }]);
    expect(texts(data)).toEqual(["early", "? middle?", "late"]);
  });

  it("keeps the order of rows with one time, and puts a question with no time last", () => {
    const data = read([row("said", "first", "2026-12-03T10:00:00Z"), row("told", "second", "2026-12-03T10:00:00Z")], [{ token: "t", text: "now?", options: [] }]);
    expect(texts(data)).toEqual(["first", "second", "? now?"]);
  });

  it("is empty for a conversation not yet read", () => {
    expect(threadOf(undefined)).toEqual([]);
  });
});
