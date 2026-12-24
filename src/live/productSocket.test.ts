// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#76. What a click on a proposal came to is drawn at once, and once:
// the core records the answer as the reply to the click (`in_reply_to` is the click's
// `message_id`) and sends no frame for it, so the page draws the sentence the row returned, and
// when the conversation is read again (a reconnect, a resubscribe) the recorded row replaces it.
// One nothing recorded, a rejection, stays. The hook is the real one; the socket is a stand-in.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HEALTHY_AFTER_MS, MAX_ATTEMPTS } from "./gate";
import { useProductConversation } from "./productSocket";
import { useLive } from "./status";

class Socket {
  static last: Socket | null = null;
  static OPEN = 1;
  readyState = Socket.OPEN;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    Socket.last = this;
    queueMicrotask(() => this.onopen?.());
  }
  send(frame: string) {
    this.sent.push(frame);
  }
  close() {}
  /** A frame from the server. */
  hear(frame: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

const turn = (role: string, text: string, id: string, in_reply_to = "") => ({ role, text, id, in_reply_to, actor: role === "agent" ? "Nina" : "you", ts: "2026-12-04T10:00:00Z", mine: role !== "agent" });

beforeEach(() => vi.stubGlobal("WebSocket", Socket));
afterEach(() => vi.unstubAllGlobals());

async function open() {
  const hook = renderHook(() => useProductConversation("borea", false, "s1"));
  await act(async () => {});
  act(() => Socket.last!.hear({ kind: "history", turns: [turn("person", "I need an export", "m1"), turn("agent", "Shall I record it?", "r1", "m1")], staged: { token: "t1", approve: "Yes", reject: "No" } }));
  return hook;
}

// BeeverForge/beeverforge-panel#75. The sender's own message carries its files from the moment it
// is sent: the server's `said` only confirms it, and a message of files alone was drawn blank.
describe("a message sent with files", () => {
  it("is drawn with them at once, and the frame names them by id", async () => {
    const { result } = await open();
    const files = [{ id: "a".repeat(64), name: "shot.png", type: "image/png", size: 2048, url: "blob:picture" }];
    act(() => void result.current.say("", files));
    expect(result.current.turns.at(-1)).toMatchObject({ who: "person", text: "", mine: true, attachments: files });
    expect(JSON.parse(Socket.last!.sent.at(-1)!)).toMatchObject({ kind: "say", text: "", attachments: ["a".repeat(64)] });
  });
});

// A line sent but not yet stored by the server stays drawn when the conversation is read again
// (a reconnect), and is drawn once when the history later holds it.
describe("a line the server has not stored yet", () => {
  it("stays visible after a reconnect's history that does not hold it", async () => {
    const { result } = await open();
    act(() => void result.current.say("Are you there?"));
    const sent = JSON.parse(Socket.last!.sent.at(-1)!).id;
    act(() => Socket.last!.hear({ kind: "history", turns: [turn("person", "I need an export", "m1"), turn("agent", "Shall I record it?", "r1", "m1")], staged: null }));
    expect(result.current.turns.at(-1)).toMatchObject({ id: sent, text: "Are you there?", sending: true });
  });

  it("is not drawn twice once the history holds it", async () => {
    const { result } = await open();
    act(() => void result.current.say("Are you there?"));
    const sent = JSON.parse(Socket.last!.sent.at(-1)!).id;
    act(() => Socket.last!.hear({ kind: "history", turns: [turn("person", "I need an export", "m1")], staged: null }));
    act(() => Socket.last!.hear({ kind: "history", turns: [turn("person", "I need an export", "m1"), turn("person", "Are you there?", sent)], staged: null }));
    expect(result.current.turns.filter((t) => t.text === "Are you there?")).toHaveLength(1);
    expect(result.current.turns.at(-1)?.sending).toBeFalsy();
  });

  it("is not drawn twice when the server confirms it after the reconnect", async () => {
    const { result } = await open();
    act(() => void result.current.say("Are you there?"));
    const sent = JSON.parse(Socket.last!.sent.at(-1)!).id;
    act(() => Socket.last!.hear({ kind: "history", turns: [turn("person", "I need an export", "m1")], staged: null }));
    act(() => Socket.last!.hear({ kind: "said", id: sent, text: "Are you there?", mine: true }));
    act(() => Socket.last!.hear({ kind: "ack", id: sent, ok: true }));
    expect(result.current.turns.filter((t) => t.text === "Are you there?")).toHaveLength(1);
    expect(result.current.turns.at(-1)?.sending).toBe(false);
  });

  it("keeps the server's receipt on the message it confirms", async () => {
    const { result } = await open();
    act(() => void result.current.say("Are you there?"));
    const sent = JSON.parse(Socket.last!.sent.at(-1)!).id;
    act(() => Socket.last!.hear({ kind: "ack", id: sent, ok: true, text: "Received — 2 ahead of it" }));
    expect(result.current.turns.at(-1)).toMatchObject({ sending: false, receipt: "Received — 2 ahead of it" });
    expect(result.current.turns.at(-1)?.refused).toBeUndefined();
  });

  it("keeps the receipt already shown when a later ack carries no text", async () => {
    const { result } = await open();
    act(() => void result.current.say("Are you there?"));
    const sent = JSON.parse(Socket.last!.sent.at(-1)!).id;
    act(() => Socket.last!.hear({ kind: "ack", id: sent, ok: true, text: "Received — 2 ahead of it" }));
    act(() => Socket.last!.hear({ kind: "ack", id: sent, ok: true }));
    expect(result.current.turns.at(-1)?.receipt).toBe("Received — 2 ahead of it");
  });
});

describe("what a click came to", () => {
  it("is drawn at once, as the answer to that click", async () => {
    const { result } = await open();
    act(() => result.current.note("Recorded: a proposed requirement", { answers: "click-1" }));
    expect(result.current.turns.at(-1)).toMatchObject({ who: "agent", text: "Recorded: a proposed requirement", local: true, answers: "click-1" });
  });

  it("is drawn once after the conversation is read again: the recorded reply replaces it", async () => {
    const { result } = await open();
    act(() => result.current.note("Recorded: a proposed requirement", { answers: "click-1" }));
    act(() =>
      Socket.last!.hear({
        kind: "history",
        turns: [turn("person", "I need an export", "m1"), turn("agent", "Shall I record it?", "r1", "m1"), turn("person", "sim", "click-1"), turn("agent", "Recorded: a proposed requirement", "r2", "click-1")],
        staged: null,
      }),
    );
    expect(result.current.turns.filter((t) => t.text === "Recorded: a proposed requirement")).toHaveLength(1);
    expect(result.current.turns.at(-1)?.id).toBe("r2");
    expect(result.current.turns.some((t) => t.local)).toBe(false);
  });

  // The review of #127: a click whose answer did not come back (a gateway, a dropped connection)
  // may still have been recorded; its note gives way to the recorded reply like any other.
  it("not confirmed, gives way to the recorded reply when the history holds it", async () => {
    const { result } = await open();
    act(() => result.current.note("Whether your answer was recorded is not known: the API answered 504.", { answers: "click-3", label: "Not confirmed" }));
    act(() =>
      Socket.last!.hear({
        kind: "history",
        turns: [turn("person", "I need an export", "m1"), turn("agent", "Shall I record it?", "r1", "m1"), turn("person", "sim", "click-3"), turn("agent", "Recorded: a proposed requirement", "r2", "click-3")],
        staged: null,
      }),
    );
    expect(result.current.turns.map((t) => t.text)).toEqual(["I need an export", "Shall I record it?", "sim", "Recorded: a proposed requirement"]);
  });

  it("is not drawn beside the recorded reply a history already brought in", async () => {
    const { result } = await open();
    act(() => Socket.last!.hear({ kind: "history", turns: [turn("person", "sim", "click-4"), turn("agent", "Recorded: a proposed requirement", "r2", "click-4")], staged: null }));
    act(() => result.current.note("Recorded: a proposed requirement", { answers: "click-4" }));
    expect(result.current.turns.filter((t) => t.text === "Recorded: a proposed requirement")).toHaveLength(1);
  });

  it("keeps its place in time when the conversation is read again", async () => {
    const { result } = await open();
    act(() => result.current.note("Not recorded. Nothing was written.", { answers: "click-5" }));
    const said = result.current.turns.at(-1)!.ts;
    const later = new Date(Date.parse(said) + 60_000).toISOString();
    act(() =>
      Socket.last!.hear({
        kind: "history",
        turns: [turn("person", "I need an export", "m1"), turn("agent", "Shall I record it?", "r1", "m1"), { ...turn("person", "And the totals?", "m2"), ts: later }, { ...turn("agent", "They are on the card.", "r3", "m2"), ts: later }],
        staged: null,
      }),
    );
    expect(result.current.turns.map((t) => t.text)).toEqual(["I need an export", "Shall I record it?", "Not recorded. Nothing was written.", "And the totals?", "They are on the card."]);
  });

  it("stays when nothing recorded it, as a rejection or a refusal", async () => {
    const { result } = await open();
    act(() => result.current.note("Not recorded. Nothing was written.", { answers: "click-2" }));
    act(() => result.current.note("that proposal changed or was already answered", { label: "Refused" }));
    act(() => Socket.last!.hear({ kind: "history", turns: [turn("person", "I need an export", "m1"), turn("agent", "Shall I record it?", "r1", "m1")], staged: null }));
    expect(result.current.turns.slice(-2).map((t) => [t.text, t.label])).toEqual([
      ["Not recorded. Nothing was written.", undefined],
      ["that proposal changed or was already answered", "Refused"],
    ]);
  });
});

describe("after the server says bye", () => {
  it("says ended, not reconnecting, asks the gate, and reopens once it answers", async () => {
    vi.useFakeTimers();
    const gate = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", gate);
    const opened: Socket[] = [];
    class Counting extends Socket {
      constructor() {
        super();
        opened.push(this);
      }
    }
    vi.stubGlobal("WebSocket", Counting);
    renderHook(() => useProductConversation("borea", false, "s9"));
    await act(async () => {});
    const sock = Socket.last!;
    act(() => sock.hear({ kind: "bye", data: { reason: "ended", ended: { why: "signed_out", status: 401, detail: "signed out" } } }));
    act(() => sock.onclose!());
    expect(useLive.getState().product).toBe("ended");
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(gate).toHaveBeenCalled();
    expect(opened).toHaveLength(2);
    vi.useRealTimers();
  });

  it("stops reconnecting after a bounded number of tries", async () => {
    vi.useFakeTimers();
    const opened: Socket[] = [];
    // A socket that never opens: each one closes at once.
    class Refused {
      readyState = 3;
      onclose: (() => void) | null = null;
      constructor() {
        opened.push(this as unknown as Socket);
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", Refused);
    renderHook(() => useProductConversation("borea", false, "s10"));
    for (let i = 0; i < 30; i++) {
      await act(async () => {
        opened.at(-1)!.onclose?.();
        await vi.advanceTimersByTimeAsync(60_000);
      });
    }
    expect(opened.length).toBeLessThanOrEqual(10);
    expect(useLive.getState().product).toBe("offline");
    vi.useRealTimers();
  });

  it("checks a product-only credential with the product room's read, and stops on a 403", async () => {
    vi.useFakeTimers();
    const gate = vi.fn(async (_url: string) => new Response("{}", { status: 403 }));
    vi.stubGlobal("fetch", gate);
    renderHook(() => useProductConversation("borea", false, "s11"));
    await act(async () => {});
    const sock = Socket.last!;
    act(() => sock.hear({ kind: "bye", data: { reason: "ended", ended: { why: "signed_out", status: 401, detail: "x" } } }));
    act(() => sock.onclose!());
    await act(async () => void (await vi.advanceTimersByTimeAsync(10 * 60_000)));
    expect(gate).toHaveBeenCalledTimes(1);
    expect(String(gate.mock.calls[0]![0])).toBe("/api/v1/product/projects");
    expect(useLive.getState()).toMatchObject({ product: "ended", productEnded: { why: "not_allowed" } });
    vi.useRealTimers();
  });

  it("is bounded when the server accepts and says bye at once, and keeps the ended state", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const opened: Socket[] = [];
    class Counting extends Socket {
      constructor() {
        super();
        opened.push(this);
      }
    }
    vi.stubGlobal("WebSocket", Counting);
    renderHook(() => useProductConversation("borea", false, "s12"));
    for (let i = 0; i < 40; i++) {
      await act(async () => {
        const sock = opened.at(-1)!;
        sock.onopen?.();
        sock.hear({ kind: "bye", data: { reason: "ended", ended: { why: "signed_out", status: 401, detail: "x" } } });
        sock.onclose?.();
        await vi.advanceTimersByTimeAsync(15_000);
      });
    }
    expect(opened.length).toBeLessThanOrEqual(10);
    expect(useLive.getState()).toMatchObject({ product: "ended", productEnded: { why: "signed_out" } });
    vi.useRealTimers();
  });

  // A frame is not health. Every reopen is answered with the history, so a server that sends it and
  // then ends the socket used to start the count over each time and was reopened without limit.
  it("is bounded when the server sends the history before it says bye", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const opened: Socket[] = [];
    class Counting extends Socket {
      constructor() {
        super();
        opened.push(this);
      }
    }
    vi.stubGlobal("WebSocket", Counting);
    renderHook(() => useProductConversation("borea", false, "s13"));
    for (let i = 0; i < 40; i++) {
      await act(async () => {
        const sock = opened.at(-1)!;
        sock.onopen?.();
        sock.hear({ kind: "history", turns: [], staged: null });
        sock.hear({ kind: "bye", data: { reason: "ended", ended: { why: "signed_out", status: 401, detail: "x" } } });
        sock.onclose?.();
        await vi.advanceTimersByTimeAsync(15_000);
      });
    }
    expect(opened.length).toBeLessThanOrEqual(10);
    expect(useLive.getState()).toMatchObject({ product: "ended", productEnded: { why: "signed_out" } });
    vi.useRealTimers();
  });

  it("starts the attempts over once a connection has stayed up", async () => {
    vi.useFakeTimers();
    const opened: Socket[] = [];
    class Counting extends Socket {
      constructor() {
        super();
        opened.push(this);
      }
    }
    vi.stubGlobal("WebSocket", Counting);
    renderHook(() => useProductConversation("borea", false, "s14"));
    for (let i = 0; i < 15; i++) {
      await act(async () => {
        const sock = opened.at(-1)!;
        sock.onopen?.();
        await vi.advanceTimersByTimeAsync(HEALTHY_AFTER_MS + 1000);
        sock.onclose?.();
        await vi.advanceTimersByTimeAsync(40_000);
      });
    }
    // More reopenings than the bound allows in a row, and never given up on.
    expect(opened.length).toBeGreaterThan(MAX_ATTEMPTS + 2);
    expect(useLive.getState().product).not.toBe("offline");
    vi.useRealTimers();
  });

  // After a reopen that sends no `presence` frame the head of the conversation must not stay on
  // what the closed socket left: the subscription's own frames clear it.
  it.each([["history", { kind: "history", turns: [], staged: null }], ["subscribed", { kind: "subscribed" }]])("is idle again once a reopened socket sends %s alone", async (_name, frame) => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { result } = renderHook(() => useProductConversation("borea", false, `s15-${_name}`));
    await act(async () => {});
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    act(() => Socket.last!.hear({ kind: "presence", state: "answering", ahead: 0 }));
    const first = Socket.last!;
    act(() => first.hear({ kind: "bye", data: { reason: "ended", ended: { why: "signed_out", status: 401, detail: "x" } } }));
    act(() => first.onclose!());
    expect(useLive.getState().product).toBe("ended");
    expect(result.current.presence.state).toBe("connecting");
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(Socket.last).not.toBe(first);
    act(() => Socket.last!.hear(frame));
    expect(useLive.getState().product).toBe("live");
    expect(result.current.presence).toMatchObject({ state: "idle", ahead: 0 });
    vi.useRealTimers();
  });
});

// Loading earlier messages: a page that overlaps what is drawn never draws a message twice.
describe("earlier messages", () => {
  it("are put before the thread, and one already drawn is not drawn again", async () => {
    const { result } = await open();
    act(() => Socket.last!.hear({ kind: "earlier", turns: [turn("person", "first", "m0"), turn("person", "I need an export", "m1")], earlier: "" }));
    expect(result.current.turns.map((t) => t.id)).toEqual(["m0", "m1", "r1"]);
  });

  const bare = (text: string, ts: string) => ({ role: "person", text, actor: "you", ts, mine: true });
  it("are not drawn twice when a turn has no id and the pages overlap", async () => {
    const { result } = await open();
    act(() => Socket.last!.hear({ kind: "earlier", turns: [bare("old", "2026-12-03T10:00:00Z"), bare("older", "2026-12-02T10:00:00Z")], earlier: "x" }));
    act(() => Socket.last!.hear({ kind: "earlier", turns: [bare("older", "2026-12-02T10:00:00Z"), bare("oldest", "2026-12-01T10:00:00Z")], earlier: "" }));
    expect(result.current.turns.map((t) => t.text)).toEqual(["oldest", "old", "older", "I need an export", "Shall I record it?"]);
  });

  it("are not drawn twice inside one page", async () => {
    const { result } = await open();
    act(() => Socket.last!.hear({ kind: "earlier", turns: [turn("person", "first", "m0"), turn("person", "first", "m0")], earlier: "" }));
    expect(result.current.turns.map((t) => t.id)).toEqual(["m0", "m1", "r1"]);
  });
});

describe("presence", () => {
  const start = async () => {
    const hook = renderHook(() => useProductConversation("borea", false, "s1"));
    await act(async () => {});
    return hook;
  };
  it("is connecting at first and idle once the history is read", async () => {
    const { result } = await start();
    expect(result.current.presence.state).toBe("connecting");
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    expect(result.current.presence.state).toBe("idle");
  });
  it("is idle once the subscription is confirmed", async () => {
    const { result } = await start();
    act(() => Socket.last!.hear({ kind: "subscribed" }));
    expect(result.current.presence.state).toBe("idle");
  });
  it("is not left connecting by a refused subscription", async () => {
    const { result } = await start();
    act(() => Socket.last!.hear({ kind: "refused", why: "No such product" }));
    expect(result.current.refusal).toBe("No such product");
    expect(result.current.presence.state).toBe("idle");
  });
  it("is connecting, not offline, when the socket closes", async () => {
    const { result } = await open();
    act(() => Socket.last!.hear({ kind: "presence", state: "answering", ahead: 0 }));
    vi.useFakeTimers();
    act(() => Socket.last!.onclose?.());
    vi.useRealTimers();
    expect(result.current.presence).toMatchObject({ state: "connecting", ahead: 0 });
  });
  it("is offline when the server says the role is", async () => {
    const { result } = await open();
    act(() => Socket.last!.hear({ kind: "presence", state: "offline", ahead: 0 }));
    expect(result.current.presence.state).toBe("offline");
  });
});

// BeeverForge/beeverforge-panel#317. The core tells the answer as it is written (`reply_partial`, the
// text so far, whole), and then the answer (`reply`), which alone is a line of the conversation.
describe("the answer being written", () => {
  const partial = (text: string, turn = "m2") => ({ kind: "reply_partial", conversation: "c", turn, text, n: text.length });
  const hear = (frame: Record<string, unknown>) => act(() => Socket.last!.hear(frame));
  const thinking = { kind: "presence", state: "thinking", ahead: 0, stage: "writing the answer" };

  it("is the text so far as last told, and no line of the conversation", async () => {
    const { result } = await open();
    const lines = result.current.turns;
    hear(thinking);
    hear(partial("The export"));
    hear(partial("The export is being built"));
    expect(result.current.writing).toEqual({ turn: "m2", text: "The export is being built" });
    expect(result.current.turns).toBe(lines);
  });

  it("gives way to its reply, which is drawn once and in the reply's own words", async () => {
    const { result } = await open();
    hear(partial("The export is being"));
    hear({ kind: "reply", id: "2.0", text: "The export is being built.", in_reply_to: "m2" });
    expect(result.current.writing).toBeNull();
    expect(result.current.turns.filter((t) => t.text.startsWith("The export"))).toEqual([expect.objectContaining({ id: "2.0", text: "The export is being built." })]);
  });

  it.each([["another message", "m1"], ["no message", ""]])("stays while a line that answers %s lands", async (_what, answers) => {
    const { result } = await open();
    hear(partial("The export"));
    hear({ kind: "reply", id: "2.0", text: "Card #7 shipped.", in_reply_to: answers });
    expect(result.current.writing?.text).toBe("The export");
    expect(result.current.turns.at(-1)?.text).toBe("Card #7 shipped.");
  });

  it("stays through the hand-off of a long turn, which is a line but not the answer", async () => {
    const { result } = await open();
    hear(partial("The export"));
    hear({ kind: "reply", id: "2.0", text: "I am still on it.", in_reply_to: "m2", type: "handoff", final: false });
    expect(result.current.writing?.text).toBe("The export");
    expect(result.current.turns.at(-1)?.text).toBe("I am still on it.");
    hear({ kind: "reply", id: "3.0", text: "The export is built.", in_reply_to: "m2", type: "answer", final: true });
    expect(result.current.writing).toBeNull();
  });

  // The core's `_Watch._stream`: with a message waiting, a turn that ends with no answer is followed
  // by the next one's stage, or by its own line cleared, and never by a rest.
  it.each([
    ["another turn's stage", { turn: "m3", text: "reading the board" }],
    ["its own line cleared", { turn: "m2", text: "" }],
  ])("goes when the server tells of %s, though the role does not rest", async (_what, status) => {
    const { result } = await open();
    hear(thinking);
    hear(partial("The export"));
    hear({ kind: "status", conversation: "c", ...status });
    expect(result.current.presence.state).toBe("thinking");
    expect(result.current.writing).toBeNull();
  });

  it("stays while the stage of its own turn moves", async () => {
    const { result } = await open();
    hear(partial("The export"));
    hear({ kind: "status", conversation: "c", turn: "m2", text: "checking the numbers" });
    expect(result.current.writing?.text).toBe("The export");
  });

  it("goes when the role rests without having answered", async () => {
    const { result } = await open();
    hear(partial("The export"));
    hear({ kind: "presence", state: "idle", ahead: 0 });
    expect(result.current.writing).toBeNull();
  });

  it("stays while the role cannot be reached, and while the connection is opened again", async () => {
    const { result } = await open();
    hear(partial("The export"));
    hear({ kind: "presence", state: "offline", ahead: 0 });
    expect(result.current.writing?.text).toBe("The export");
    act(() => Socket.last!.onclose?.());
    expect(result.current.presence.state).toBe("connecting");
    expect(result.current.writing?.text).toBe("The export");
    // the history says nothing of a text that is still being written: it is no line yet
    hear({ kind: "history", turns: [turn("person", "And the totals?", "m2")], staged: null });
    expect(result.current.writing?.text).toBe("The export");
  });

  it("is gone once the history holds the reply that landed meanwhile", async () => {
    const { result } = await open();
    hear(partial("The export"));
    hear({ kind: "history", turns: [turn("person", "And the totals?", "m2"), turn("agent", "The export is built.", "r2", "m2")], staged: null });
    expect(result.current.writing).toBeNull();
    expect(result.current.turns.filter((t) => t.text.startsWith("The export"))).toHaveLength(1);
  });
});
