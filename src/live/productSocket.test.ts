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
import { conversationKey, forgetUnsent } from "./unsent";

class Socket {
  static last: Socket | null = null;
  static OPEN = 1;
  /** Whether a connection made now is answered. */
  static answered = true;
  readyState = Socket.OPEN;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    Socket.last = this;
    if (Socket.answered) queueMicrotask(() => this.onopen?.());
  }
  send(frame: string) {
    this.sent.push(frame);
  }
  close() {
    this.closed = true;
  }
  closed = false;
  told = false;
  /** A frame from the server. The core says which conversation it opened before it hands its history:
   *  the one that was asked for, where the test does not say another. */
  hear(frame: Record<string, unknown>) {
    if (frame.kind === "subscribed") this.told = true;
    if (frame.kind === "history" && !this.told) {
      const asked = this.sent.map((f) => JSON.parse(f) as { kind: string; room?: boolean }).findLast((f) => f.kind === "subscribe");
      this.hear({ kind: "subscribed", private: !asked?.room, room: Boolean(asked?.room) });
    }
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

const turn = (role: string, text: string, id: string, in_reply_to = "") => ({ role, text, id, in_reply_to, actor: role === "agent" ? "Nina" : "you", ts: "2026-12-04T10:00:00Z", mine: role !== "agent" });

beforeEach(() => vi.stubGlobal("WebSocket", Socket));
// What one test said and the server never confirmed is kept past its hook, as past a conversation left.
afterEach(() => forgetUnsent(conversationKey("borea", false, "s1")));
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

// BeeverForge/beeverforge-panel#315. What is sent while the conversation is not there waits in the
// thread and goes when it is back, once: under the id it was first given, which the core keeps one of.
describe("a message sent while the conversation is not there", () => {
  const says = (sock: Socket) => sock.sent.map((f) => JSON.parse(f) as { kind: string; id: string; text: string }).filter((f) => f.kind === "say");
  const drop = () => {
    const sock = Socket.last!;
    sock.readyState = 3;
    act(() => sock.onclose!());
    return sock;
  };
  const back = async (turns: unknown[] = []) => {
    await act(async () => void (await vi.advanceTimersByTimeAsync(40_000)));
    act(() => Socket.last!.hear({ kind: "history", turns, staged: null }));
    return Socket.last!;
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is kept as waiting, and goes once when it is back", async () => {
    const { result } = await open();
    const before = drop();
    act(() => void result.current.say("Are you there?"));
    expect(result.current.turns.at(-1)).toMatchObject({ text: "Are you there?", mine: true, waits: true });
    expect(says(before)).toHaveLength(0);
    const after = await back();
    expect(after).not.toBe(before);
    expect(says(after)).toMatchObject([{ id: result.current.turns.at(-1)!.id, text: "Are you there?" }]);
    expect(result.current.turns.at(-1)).toMatchObject({ waits: false, sending: true });
    // Read again on the same connection, before its receipt: it is on its way already.
    act(() => after.hear({ kind: "history", turns: [], staged: null }));
    expect(says(after)).toHaveLength(1);
    act(() => after.hear({ kind: "ack", id: result.current.turns.at(-1)!.id, ok: true, text: "Received" }));
    expect(result.current.turns.at(-1)).toMatchObject({ sending: false, waits: false, receipt: "Received" });
  });

  it("goes in the order it was written", async () => {
    const { result } = await open();
    drop();
    act(() => void result.current.say("first"));
    act(() => void result.current.say("second"));
    expect(says(await back()).map((f) => f.text)).toEqual(["first", "second"]);
  });

  it("goes again, under the same id, when the connection dropped before the server confirmed it", async () => {
    const { result } = await open();
    act(() => void result.current.say("Are you there?"));
    const [sent] = says(Socket.last!);
    expect(result.current.turns.at(-1)?.waits).toBe(false);
    drop();
    expect(result.current.turns.at(-1)?.waits).toBe(true);
    expect(says(await back())).toMatchObject([{ id: sent!.id }]);
  });

  it("does not go again once the server confirmed it, or its history holds it", async () => {
    const { result } = await open();
    act(() => void result.current.say("confirmed"));
    act(() => void result.current.say("stored"));
    const [confirmed, stored] = says(Socket.last!);
    act(() => Socket.last!.hear({ kind: "ack", id: confirmed!.id, ok: true }));
    drop();
    // The core writes a line down when its turn begins, so the history can be read before it holds one
    // that was confirmed: the receipt alone is enough.
    const after = await back([turn("person", "stored", stored!.id)]);
    expect(says(after)).toEqual([]);
    expect(result.current.turns.find((t) => t.text === "stored")?.waits).toBeFalsy();
  });

  it("is still there, and goes, when the person comes back from another conversation", async () => {
    const first = await open();
    drop();
    act(() => void first.result.current.say("Are you there?"));
    const id = first.result.current.turns.at(-1)!.id;
    first.unmount();
    const again = renderHook(() => useProductConversation("borea", false, "s1"));
    await act(async () => {});
    expect(again.result.current.turns).toMatchObject([{ id, text: "Are you there?", waits: true }]);
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    expect(says(Socket.last!)).toMatchObject([{ id }]);
  });

  it.each([
    ["another conversation of the person's", false, "s2"],
    ["the project room", true, ""],
  ])("is never sent to %s, opened in between, and goes to its own once the person is back", async (_where, room, session) => {
    const first = await open();
    const left = drop();
    act(() => void first.result.current.say("Are you there?"));
    const id = first.result.current.turns.at(-1)!.id;
    first.unmount();
    const other = renderHook(() => useProductConversation("borea", room, session));
    await act(async () => {});
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    const there = Socket.last!;
    expect(there).not.toBe(left);
    expect(JSON.parse(there.sent[0]!)).toMatchObject({ kind: "subscribe", room });
    // Its connection drops and comes back too: what waits is sent then, and this is not its to send.
    drop();
    const again = await back();
    expect(again).not.toBe(there);
    expect([left, there, again].flatMap(says)).toEqual([]);
    expect(other.result.current.turns).toEqual([]);
    other.unmount();
    renderHook(() => useProductConversation("borea", false, "s1"));
    await act(async () => {});
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    expect(JSON.parse(Socket.last!.sent[0]!)).toMatchObject({ kind: "subscribe", room: false, session: "s1" });
    expect(says(Socket.last!)).toMatchObject([{ id, text: "Are you there?" }]);
  });

  it("is on its way, not waiting, while the conversation is opened for the first time", async () => {
    const { result } = renderHook(() => useProductConversation("borea", false, "s1"));
    act(() => void result.current.say("Are you there?"));
    expect(result.current.turns.at(-1)).toMatchObject({ sending: true, waits: false });
    await act(async () => {});
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    expect(says(Socket.last!)).toHaveLength(1);
  });

  it.each([
    ["the person asks", (hook: Awaited<ReturnType<typeof open>>) => hook.result.current.reconnect()],
    ["the network is back", () => void window.dispatchEvent(new Event("online"))],
  ])("goes once %s, after the page ran out of tries", async (_when, ask) => {
    const hook = await open();
    act(() => void hook.result.current.say("Are you there?"));
    Socket.answered = false;
    for (let i = 0; i <= MAX_ATTEMPTS; i++) {
      drop();
      await act(async () => void (await vi.advanceTimersByTimeAsync(40_000)));
    }
    Socket.answered = true;
    expect(useLive.getState().product).toBe("offline");
    const gone = Socket.last!;
    await act(async () => ask(hook));
    expect(Socket.last).not.toBe(gone);
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    expect(says(Socket.last!)).toHaveLength(1);
    expect(useLive.getState().product).toBe("live");
    // One conversation, one connection: asked again while it is open, it stays.
    const open_ = Socket.last!;
    await act(async () => ask(hook));
    expect(Socket.last).toBe(open_);
  });
});

// The core opens the project's room to a browser it cannot tell from another that asks for its own
// conversation, and says so (`subscribed`). What was written for the person's own goes only to it.
describe("a message written in one's own conversation, where the server opened the project's room", () => {
  const says = (sock: Socket) => sock.sent.map((f) => JSON.parse(f) as { kind: string; id: string; text: string }).filter((f) => f.kind === "say");
  const opens = (priv: boolean, turns: unknown[] = []) =>
    act(() => {
      Socket.last!.hear({ kind: "subscribed", private: priv, room: !priv });
      Socket.last!.hear({ kind: "history", turns, staged: null });
    });
  const first = () => renderHook(() => useProductConversation("borea", false, "s1"));
  const drop = () => {
    Socket.last!.readyState = 3;
    act(() => Socket.last!.onclose!());
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("says who reads it by the server's word alone, and nothing before that", async () => {
    const { result } = first();
    await act(async () => {});
    expect(result.current.readers).toBe("");
    opens(false);
    expect(result.current.readers).toBe("project");
    opens(true);
    expect(result.current.readers).toBe("own");
    // Kept while the connection is opened again: it is still what was said of the lines on screen.
    drop();
    expect(result.current.readers).toBe("own");
  });

  it("does not go when it was sent before the server said, nor after", async () => {
    const { result } = first();
    act(() => void result.current.say("before"));
    await act(async () => {});
    opens(false, [turn("person", "Is it built?", "x1")]);
    act(() => void result.current.say("after"));
    // Read again on the same connection, and earlier than its receipt.
    opens(false);
    expect(says(Socket.last!)).toEqual([]);
    expect(result.current.turns.filter((t) => t.mine).map((t) => [t.text, t.waits])).toEqual([["before", true], ["after", true]]);
  });

  it("does not go between that word and the history after it, on a connection that was the person's a moment before", async () => {
    const { result } = first();
    await act(async () => {});
    opens(true);
    act(() => Socket.last!.hear({ kind: "subscribed", private: false, room: true }));
    act(() => void result.current.say("Are you there?"));
    expect(says(Socket.last!)).toEqual([]);
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    expect(result.current.turns.map((t) => t.waits)).toEqual([true]);
  });

  it("does not go when it waited from a moment when the conversation was the person's, and goes once it is again", async () => {
    const { result } = first();
    await act(async () => {});
    opens(true);
    act(() => void result.current.say("on its way"));
    expect(says(Socket.last!)).toHaveLength(1);
    drop();
    act(() => void result.current.say("written while it was down"));
    await act(async () => void (await vi.advanceTimersByTimeAsync(40_000)));
    opens(false);
    expect(says(Socket.last!)).toEqual([]);
    expect(result.current.turns.map((t) => t.waits)).toEqual([true, true]);
    drop();
    await act(async () => void (await vi.advanceTimersByTimeAsync(40_000)));
    opens(true);
    expect(says(Socket.last!).map((f) => f.text)).toEqual(["on its way", "written while it was down"]);
  });

  it("goes at once, in the person's own conversation, as soon as its history is read", async () => {
    const { result } = first();
    act(() => void result.current.say("Are you there?"));
    await act(async () => {});
    expect(says(Socket.last!)).toEqual([]);
    opens(true);
    expect(says(Socket.last!)).toHaveLength(1);
    act(() => void result.current.say("And the prices?"));
    expect(says(Socket.last!)).toHaveLength(2);
  });

  it("is asked for again on another connection, under a cookie made again, when the person tries again", async () => {
    document.cookie = "beeverforge_visitor=; max-age=0; path=/";
    const { result } = first();
    await act(async () => {});
    expect(document.cookie, "a browser that lost its cookie while the page was open is given another").toMatch(/beeverforge_visitor=[0-9a-f]{32}/);
    opens(false);
    const refused = Socket.last!;
    act(() => void result.current.say("Are you there?"));
    await act(async () => result.current.reconnect(true));
    expect(Socket.last).not.toBe(refused);
    expect(refused.closed).toBe(true);
    expect(result.current.readers, "what was said of the last connection is said no more").toBe("");
    opens(true);
    expect(says(Socket.last!).map((f) => f.text)).toEqual(["Are you there?"]);
  });

  it("is refused by the core for a named one, in its words, until a conversation opens", async () => {
    const { result } = first();
    await act(async () => {});
    act(() => Socket.last!.hear({ kind: "refused", why: "that is not a conversation of yours this page can open." }));
    expect(result.current.refusal).toBe("that is not a conversation of yours this page can open.");
    expect(result.current.readers).toBe("");
    opens(true);
    expect(result.current.refusal).toBe("");
  });

  it("leaves the conversation when it is taken back, and is not sent later", async () => {
    const { result } = first();
    await act(async () => {});
    opens(false);
    act(() => void result.current.say("Are you there?"));
    act(() => result.current.withdraw(result.current.turns.at(-1)!.id));
    expect(result.current.turns).toEqual([]);
    opens(true);
    expect(says(Socket.last!)).toEqual([]);
  });
});

// The core cannot say whose a visitor's line is in the room, and this page can, for what it sent.
describe("a line this page sent to the project room", () => {
  const nameless = (text: string, id: string) => ({ ...turn("person", text, id), actor: "", mine: false });
  const room = () => renderHook(() => useProductConversation("borea", true, ""));
  const mine = (hook: ReturnType<typeof room>) => hook.result.current.turns.map((t) => [t.text, t.mine]);

  it("stays the reader's when the history hands it back, there and after another conversation, and nobody else's line does", async () => {
    const hook = room();
    await act(async () => {});
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    act(() => void hook.result.current.say("Is it built?"));
    const id = hook.result.current.turns.at(-1)!.id;
    const history = { kind: "history", turns: [nameless("Is it built?", id), nameless("And the prices?", "x2")], staged: null };
    act(() => Socket.last!.hear({ kind: "ack", id, ok: true }));
    act(() => Socket.last!.hear(history));
    expect(mine(hook)).toEqual([["Is it built?", true], ["And the prices?", false]]);
    hook.unmount();
    const again = room();
    await act(async () => {});
    act(() => Socket.last!.hear(history));
    expect(mine(again)).toEqual([["Is it built?", true], ["And the prices?", false]]);
  });

  it("is the reader's when the room tells of it after they left and came back, and another's is not", async () => {
    const hook = room();
    await act(async () => {});
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    act(() => void hook.result.current.say("Is it built?"));
    const id = hook.result.current.turns.at(-1)!.id;
    act(() => Socket.last!.hear({ kind: "ack", id, ok: true }));
    hook.unmount();
    const again = room();
    await act(async () => {});
    act(() => Socket.last!.hear({ kind: "history", turns: [], staged: null }));
    act(() => Socket.last!.hear({ kind: "said", id, text: "Is it built?", speaker: "", mine: false }));
    act(() => Socket.last!.hear({ kind: "said", id: "x2", text: "And the prices?", speaker: "", mine: false }));
    expect(mine(again)).toEqual([["Is it built?", true], ["And the prices?", false]]);
  });

  it("is nobody's after a reload: the page no longer knows", async () => {
    vi.resetModules();
    const reloaded = await import("./productSocket");
    const hook = renderHook(() => reloaded.useProductConversation("borea", true, ""));
    await act(async () => {});
    act(() => Socket.last!.hear({ kind: "history", turns: [nameless("Is it built?", "sent-before-the-reload")], staged: null }));
    expect(hook.result.current.turns.map((t) => t.mine)).toEqual([false]);
  });
});

// BeeverForge/beeverforge-panel#315. Which reply asked is told by the reply itself, and kept when the
// history, which does not say it, takes that reply's place.
describe("the reply that asked", () => {
  const reply = { kind: "reply", id: "12.0", text: "Shall I record it?", in_reply_to: "m1", options: { token: "t1", approve: "Yes", reject: "No", typed: "Say yes to record it." } };

  it("names what it asked about, before and after the conversation is read again", async () => {
    const { result } = await open();
    act(() => Socket.last!.hear(reply));
    expect(result.current.turns.at(-1)).toMatchObject({ id: "12.0", asks: "t1", typed: "Say yes to record it.", inReplyTo: "m1" });
    act(() => Socket.last!.hear({ kind: "history", turns: [turn("person", "I need an export", "m1"), turn("agent", "Shall I record it?", "row-7", "m1")], staged: null }));
    expect(result.current.turns.at(-1)).toMatchObject({ id: "row-7", asks: "t1", typed: "Say yes to record it." });
  });

  it("keeps what the answer came to, though the history holds the answer, unless nobody could confirm it", async () => {
    const { result } = await open();
    act(() => Socket.last!.hear(reply));
    const on = { id: "12.0", reply: "m1" };
    act(() => result.current.note("Recorded: a proposed requirement", { answers: "click-6", outcome: "recorded", on }));
    act(() => result.current.note("Whether your answer was recorded is not known.", { answers: "click-7", outcome: "unknown", on }));
    const pair = (click: string) => [turn("person", "sim", click), turn("agent", "Recorded: a proposed requirement", `r-${click}`, click)];
    act(() => Socket.last!.hear({ kind: "history", turns: [turn("person", "I need an export", "m1"), turn("agent", "Shall I record it?", "row-7", "m1"), ...pair("click-6"), ...pair("click-7")], staged: null }));
    expect(result.current.turns.filter((t) => t.local).map((t) => t.answers)).toEqual(["click-6"]);
  });

  it("is marked as read while it was written, when it was", async () => {
    const { result } = await open();
    act(() => Socket.last!.hear({ kind: "reply_partial", turn: "m1", text: "Shall I" }));
    act(() => Socket.last!.hear(reply));
    expect(result.current.turns.at(-1)?.watched).toBe(true);
    act(() => Socket.last!.hear({ ...reply, id: "13.0", in_reply_to: "m2" }));
    expect(result.current.turns.at(-1)?.watched).toBe(false);
  });
});
