// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#315. The conversation as #225 decided it: the ask printed on the reply
// that asked (3), long answers cut (6), and what is sent offline kept in the thread (9). The page and
// the conversation's hook are the real ones; the socket and the server's answers are stand-ins.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLive } from "../../live/status";
import { conversationKey, forgetUnsent } from "../../live/unsent";
import { useToasts } from "../../ui/toast";
import { useAnswers } from "./answers";
import { ProductPage } from "./ProductPage";

const server = vi.hoisted(() => ({
  clicks: [] as Record<string, string>[],
  answer: (async () => ({ ok: true, message: "", data: {} })) as (params: Record<string, string>) => Promise<unknown>,
}));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, string>) => {
    if (name === "product_sessions") return { ok: true, message: "", data: { agent: "Nina", sessions: [{ session: "", title: "Exports", last: "Shall I record it?", last_ts: "2026-12-04T10:00:00Z" }] } };
    if (name !== "product_answer") return { ok: true, message: "", data: {} };
    server.clicks.push(params);
    return server.answer(params);
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

class Socket {
  static all: Socket[] = [];
  static OPEN = 1;
  readyState = Socket.OPEN;
  sent: { kind: string; id?: string; text?: string; room?: boolean; session?: string; attachments?: string[] }[] = [];
  told = false;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    Socket.all.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  send(frame: string) {
    this.sent.push(JSON.parse(frame));
  }
  close() {}
}
const socket = () => Socket.all.at(-1)!;
/** A frame from the server. The core says which conversation it opened before it hands its history: the
 *  one that was asked for, where the test does not say another. */
const hear = (frame: Record<string, unknown>) => {
  const sock = socket();
  if (frame.kind === "subscribed") sock.told = true;
  if (frame.kind === "history" && !sock.told) {
    const room = Boolean(sock.sent.findLast((f) => f.kind === "subscribe")?.room);
    hear({ kind: "subscribed", private: !room, room });
  }
  act(() => sock.onmessage?.({ data: JSON.stringify(frame) }));
};
const drop = () => {
  socket().readyState = 3;
  act(() => socket().onclose?.());
};

/** The thread's own scroll and the ask's place in it, which jsdom has none of. */
let onScreen: ((e: Partial<IntersectionObserverEntry>) => void) | null = null;
class Observer {
  constructor(seen: IntersectionObserverCallback) {
    onScreen = (e) => act(() => seen([e as IntersectionObserverEntry], this as unknown as IntersectionObserver));
  }
  observe() {}
  disconnect() {
    onScreen = null;
  }
}

const row = (role: string, text: string, id: string, in_reply_to = "", more = {}) => ({ role, text, id, in_reply_to, actor: role === "agent" ? "Nina" : "you", ts: "2026-12-04T10:00:00Z", mine: role !== "agent", ...more });
const STAGED = { token: "t1", approve: "Confirm and record", reject: "Do not record", proposal: { title: "Export the trail list" } };
const ASKED = { kind: "reply", id: "12.0", text: "Shall I record it?", in_reply_to: "m1", options: { ...STAGED, typed: "Or say yes, and I record it." } };

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  forgetUnsent(conversationKey("borea", false, ""));
  useToasts.setState({ toasts: [] });
  useAnswers.setState({ given: {} });
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("IntersectionObserver", Observer);
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  server.clicks = [];
  server.answer = async (p) => ({ ok: true, message: p.answer === "approve" ? "Recorded: a proposed requirement." : "Not recorded. Nothing was written.", data: {} });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProductPage />
    </QueryClientProvider>,
  );
  await screen.findByLabelText("Message Nina");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  useLive.getState().set({ product: "connecting", productEnded: null });
});

const bubble = (text: string) => screen.getByText(text).closest<HTMLElement>("[data-who]")!;
const waiting = (at: HTMLElement = document.body) => within(at).queryByRole("group", { name: "Waiting for your answer" });
const answered = (at: HTMLElement = document.body) => within(at).queryByRole("group", { name: "Your answer" });
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message Nina");
const send = (text: string) => {
  fireEvent.input(box(), { target: { value: text } });
  fireEvent.keyDown(box(), { key: "Enter" });
};

/** Nina's question about an export, and then something said after it. */
const ask = () => {
  hear({ kind: "history", turns: [row("person", "I need an export", "m1")], staged: null });
  hear(ASKED);
  hear({ kind: "staged", staged: STAGED });
  hear({ kind: "reply", id: "13.0", text: "The totals are on the card.", in_reply_to: "m2", options: null });
};

describe("a proposal that waits", () => {
  it("is drawn on the reply that asked for it, and not on a later one, with its two buttons in the server's words", () => {
    ask();
    const strip = waiting(bubble("Shall I record it?"))!;
    expect(within(strip).getAllByRole("button").map((b) => b.textContent)).toEqual(["Confirm and record", "Do not record"]);
    expect(strip.textContent).toContain("Or say yes, and I record it.");
    expect(strip.getAttribute("data-notch")).toBe("true");
    expect(waiting(bubble("The totals are on the card."))).toBeNull();
    expect(screen.getAllByRole("group", { name: "Waiting for your answer" })).toHaveLength(1);
  });

  it("stays on it when the conversation is read again, and is found again after a reload by the proposal written in it", () => {
    ask();
    hear({ kind: "history", turns: [row("person", "I need an export", "m1"), row("agent", "Shall I record it?", "row-7", "m1"), row("agent", "The totals are on the card.", "row-8", "m2")], staged: STAGED });
    expect(waiting(bubble("Shall I record it?"))).toBeTruthy();
    hear({ kind: "history", turns: [row("agent", "It would say this.", "row-9", "m8", { folds: [{ title: "Export the trail list", start: 0, end: 4, terms: 1, out: 0, decided: 0 }] }), row("agent", "Something else.", "row-10", "m9")], staged: STAGED });
    expect(waiting(bubble("It would say this."))).toBeTruthy();
  });

  it("is drawn under the thread, pointing at no reply, where nothing says which one asked", () => {
    hear({ kind: "history", turns: [row("person", "I need an export", "x1"), row("agent", "The totals are on the card.", "x2", "x1")], staged: STAGED });
    const strip = waiting()!;
    expect(strip.closest("[data-who]")).toBeNull();
    expect(strip.getAttribute("data-notch")).toBeNull();
    // What it would write down is named, since no message above it does.
    expect(strip.textContent).toContain("Export the trail list");
  });
});

describe("a proposal once answered", () => {
  it.each([
    ["Confirm and record", "recorded", "Recorded: a proposed requirement."],
    ["Do not record", "declined", "Not recorded. Nothing was written."],
  ])("keeps, on the reply that asked, the server's sentence for “%s” on the band of its outcome", async (button, outcome, said) => {
    ask();
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(answered()?.getAttribute("data-state")).toBe(outcome));
    const strip = answered(bubble("Shall I record it?"))!;
    expect(strip.textContent).toContain(said);
    expect(strip.textContent).toContain(`Your answer: ${button}`);
    expect(waiting()).toBeNull();
  });

  it("says a refusal is one, in the server's words, and offers the buttons for as long as the server says it waits", async () => {
    const { Refusal } = await import("../../api/http");
    server.answer = async () => {
      throw new Refusal(403, { ok: false, detail: "only an approver of this product says yes" });
    };
    ask();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and record" }));
    await screen.findByText("only an approver of this product says yes");
    const strip = waiting(bubble("Shall I record it?"))!;
    expect(strip.textContent).toMatch(/^Refused/);
    hear({ kind: "staged", staged: null });
    expect(waiting()).toBeNull();
    expect(answered(bubble("Shall I record it?"))?.getAttribute("data-state")).toBe("refused");
  });

  it("does not call a connection that dropped a refusal", async () => {
    const { Unreachable } = await import("../../api/http");
    server.answer = async () => {
      throw new Unreachable(new TypeError("Failed to fetch"));
    };
    ask();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and record" }));
    expect((await screen.findByText(/^Whether your answer was recorded is not known/)).closest("[role=group]")!.textContent).toMatch(/^Not confirmed/);
    expect(screen.queryByText("Refused")).toBeNull();
  });

  it("is drawn at once as on its way, with nothing left to press twice, and keeps the focus", async () => {
    let done = () => {};
    server.answer = () => new Promise((ok) => (done = () => ok({ ok: true, message: "Recorded: a proposed requirement.", data: {} })));
    ask();
    const button = screen.getByRole("button", { name: "Confirm and record" });
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(answered()?.textContent).toBe("Your answer: Confirm and recordsending…"));
    expect(document.activeElement).toBe(answered());
    await act(async () => done());
    await screen.findByText("Recorded: a proposed requirement.");
    expect(document.activeElement).toBe(answered());
  });

  it("is said once after the conversation is read again: on its reply, and not in the two lines recorded for the click", async () => {
    ask();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and record" }));
    await screen.findByText("Recorded: a proposed requirement.");
    const click = server.clicks[0]!.message_id!;
    hear({
      kind: "history",
      turns: [row("person", "I need an export", "m1"), row("agent", "Shall I record it?", "row-7", "m1"), row("person", "sim", click), row("agent", "Recorded: a proposed requirement.", "row-9", click)],
      staged: null,
    });
    expect(screen.getAllByText("Recorded: a proposed requirement.")).toHaveLength(1);
    expect(answered(bubble("Shall I record it?"))?.getAttribute("data-state")).toBe("recorded");
    expect(screen.queryByText("sim")).toBeNull();
  });

  it("does not take away a question that came while the answer was on its way", async () => {
    let done = () => {};
    server.answer = () => new Promise((ok) => (done = () => ok({ ok: true, message: "Recorded: a proposed requirement.", data: {} })));
    ask();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and record" }));
    await waitFor(() => expect(server.clicks).toHaveLength(1));
    hear({ kind: "staged", staged: { token: "t2", approve: "It works", reject: "It does not" } });
    await act(async () => done());
    expect(await screen.findByRole("button", { name: "It works" })).toBeTruthy();
  });
});

describe("the pill back to the ask", () => {
  const pill = () => screen.queryByRole("button", { name: "Nina waits for your answer" });
  const at = (top: number, isIntersecting = false) => onScreen!({ isIntersecting, boundingClientRect: { top } as DOMRect, rootBounds: { top: 100 } as DOMRect });

  it("is there only while a waiting ask is out of view, and leads to the ask, not to its yes", () => {
    ask();
    expect(pill()).toBeNull();
    at(20);
    const went: Element[] = [];
    Element.prototype.scrollIntoView = function () {
      went.push(this);
    };
    fireEvent.click(pill()!);
    expect(went).toEqual([waiting()]);
    expect(document.activeElement).toBe(waiting());
    at(300, true);
    expect(pill()).toBeNull();
  });

  it("goes with the ask", () => {
    ask();
    at(20);
    expect(pill()).toBeTruthy();
    hear({ kind: "staged", staged: null });
    expect(pill()).toBeNull();
  });
});

describe("a long answer", () => {
  const words = (n: number, w: string) => Array.from({ length: n }, () => w).join(" ");
  const LONG = `${words(110, "first")}\n\n${words(90, "second")}`;
  const rest = () => screen.getByRole("button", { name: "Read the rest of the answer" });

  it("is cut between two blocks, says how many words are left, and opens and closes in place with the focus on its button", () => {
    hear({ kind: "history", turns: [row("agent", LONG, "r1", "m1")], staged: null });
    const button = rest();
    expect(screen.queryByText(/second/)).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toBe("about 90 more words");
    button.focus();
    fireEvent.click(button);
    expect(screen.getByText(/second/)).toBeTruthy();
    expect(document.activeElement).toBe(button);
    expect(button.textContent).toBe("Show less");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(button);
    expect(screen.queryByText(/second/)).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("closes with its button where it was: the thread moves by what the answer gave back", () => {
    hear({ kind: "history", turns: [row("agent", LONG, "r1", "m1")], staged: null });
    const log = screen.getByRole("log");
    let scrolled = 900;
    Object.defineProperty(log, "scrollTop", { configurable: true, get: () => scrolled, set: (v: number) => void (scrolled = v) });
    fireEvent.click(rest());
    expect(scrolled, "opening moves nothing: the rest begins where the button was").toBe(900);
    const button = screen.getByRole("button", { name: "Show less" });
    button.getBoundingClientRect = () => ({ top: button.textContent === "Show less" ? 500 : -200 }) as DOMRect;
    fireEvent.click(button);
    expect(scrolled).toBe(200);
  });

  it("stays as the person left it when the conversation is read again", () => {
    hear({ kind: "history", turns: [], staged: null });
    hear({ kind: "reply", id: "12.0", text: LONG, in_reply_to: "m1" });
    fireEvent.click(rest());
    hear({ kind: "history", turns: [row("agent", LONG, "row-7", "m1")], staged: null });
    expect(screen.getByText(/second/)).toBeTruthy();
  });

  it("is not folded under the eyes of who read it being written, and can be", () => {
    hear({ kind: "history", turns: [], staged: null });
    hear({ kind: "reply_partial", turn: "m1", text: LONG.slice(0, -40) });
    hear({ kind: "reply", id: "12.0", text: LONG, in_reply_to: "m1" });
    expect(screen.getByText(/second/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(rest()).toBeTruthy();
  });

  it("does not hide a short one", () => {
    hear({ kind: "history", turns: [row("agent", words(119, "first"), "r1", "m1")], staged: null });
    expect(screen.queryByRole("button", { name: "Read the rest of the answer" })).toBeNull();
  });
});

describe("a reply", () => {
  it("is drawn as it was written: its paragraphs, its single line breaks and its lists", () => {
    hear({ kind: "history", turns: [row("agent", "One line.\nThe next line.\n\nA paragraph.\n\n- a thing\n- another", "r1", "m1")], staged: null });
    const reply = screen.getByText("A paragraph.").closest<HTMLElement>("[data-who]")!;
    expect(reply.querySelectorAll("p")).toHaveLength(2);
    expect(reply.querySelector("p")!.querySelectorAll("br")).toHaveLength(1);
    expect([...reply.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["a thing", "another"]);
  });
});

// The core marks a line `mine` by the person's name. On a panel with no sign-in nobody has one, so it
// marks none (`api/product_chat.py`), and names nobody as who said it.
describe("whose a line is, where nobody signed in", () => {
  const visitors = (text: string, id: string) => row("person", text, id, "", { actor: "", mine: false });
  const opens = (priv: boolean) => hear({ kind: "subscribed", project: "borea", private: priv, room: !priv, session: "" });
  const who = (text: string) => bubble(text).getAttribute("data-who");

  it("is the reader's in their private conversation: read after a reload, on a page before, and said in another tab", () => {
    opens(true);
    hear({ kind: "history", turns: [visitors("I need an export", "m1"), row("agent", "Shall I record it?", "r1", "m1")], staged: null, earlier: "c1" });
    hear({ kind: "earlier", turns: [visitors("What shipped last week?", "m0")], earlier: "" });
    hear({ kind: "said", id: "m2", text: "And the prices?", speaker: "", mine: false });
    for (const text of ["I need an export", "What shipped last week?", "And the prices?"]) expect(who(text), text).toBe("me");
    expect(who("Shall I record it?"), "what the role said is the role's").toBe("agent");
    expect(screen.queryByText("someone")).toBeNull();
  });

  it("is not the reader's in the project room, where another visitor's looks the same", async () => {
    fireEvent.click(screen.getByRole("button", { name: /^# Project room/ }));
    await act(async () => {});
    opens(false);
    hear({ kind: "history", turns: [visitors("Is the tide table updated hourly?", "m1")], staged: null, earlier: "c1" });
    hear({ kind: "earlier", turns: [visitors("What shipped last week?", "m0")], earlier: "" });
    hear({ kind: "said", id: "m2", text: "And the prices?", speaker: "", mine: false });
    for (const text of ["Is the tide table updated hourly?", "What shipped last week?", "And the prices?"]) expect(who(text), text).toBe("person");
    expect(screen.getAllByText("someone")).toHaveLength(3);
  });

  it("is what the server says of the conversation it opened, not what the page asked for", () => {
    // Asked for one's own by a browser with no key of its own, the core opens the project's room.
    expect(socket().sent[0]).toMatchObject({ kind: "subscribe", room: false });
    opens(false);
    hear({ kind: "history", turns: [visitors("Is the tide table updated hourly?", "m1")], staged: null });
    expect(who("Is the tide table updated hourly?")).toBe("person");
    // Opened again as the person's own, it is theirs; and as the room once more, it is not.
    opens(true);
    hear({ kind: "history", turns: [visitors("I need an export", "m2")], staged: null });
    expect(who("I need an export")).toBe("me");
    opens(false);
    hear({ kind: "history", turns: [visitors("Is the tide table updated hourly?", "m1")], staged: null });
    expect(who("Is the tide table updated hourly?")).toBe("person");
  });
});

describe("a message sent while the conversation is not there", () => {
  const says = () => socket().sent.filter((f) => f.kind === "say");
  const row_ = () => screen.queryByRole("group", { name: "The connection" });

  it.each([
    ["reconnecting", "Reconnecting"],
    ["offline", "Offline"],
  ] as const)("waits in the thread while it is %s, is refused by no toast, and goes when it is back", async (link, word) => {
    vi.useFakeTimers();
    hear({ kind: "history", turns: [], staged: null });
    expect(row_()).toBeNull();
    drop();
    act(() => useLive.getState().set({ product: link }));
    expect(row_()!.textContent).toContain(word);
    expect(box().disabled).toBe(false);
    send("Are you there?");
    expect(box().value).toBe("");
    expect(bubble("Are you there?").textContent).toContain("Waits to send: it goes when the conversation is back");
    expect(useToasts.getState().toasts).toEqual([]);
    expect(box().disabled).toBe(false);

    await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));
    hear({ kind: "history", turns: [], staged: null });
    expect(says().map((f) => f.text)).toEqual(["Are you there?"]);
    expect(bubble("Are you there?").textContent).toContain("sending…");
    expect(row_()).toBeNull();
  });

  it("goes when the person asks to reconnect, after the page stopped trying", async () => {
    hear({ kind: "history", turns: [], staged: null });
    drop();
    act(() => useLive.getState().set({ product: "offline" }));
    send("Are you there?");
    const before = Socket.all.length;
    await act(async () => fireEvent.click(within(row_()!).getByRole("button", { name: "Reconnect now" })));
    expect(Socket.all).toHaveLength(before + 1);
    expect(document.activeElement).toBe(box());
    hear({ kind: "history", turns: [], staged: null });
    expect(says()).toHaveLength(1);
  });

  it("can be written while the history is still being read", () => {
    expect(box().disabled).toBe(false);
    send("Are you there?");
    expect(bubble("Are you there?").textContent).toContain("sending…");
    hear({ kind: "history", turns: [], staged: null });
    expect(says()).toHaveLength(1);
  });

  it("is said on its conversation's row while the person is in another one", async () => {
    hear({ kind: "history", turns: [], staged: null });
    drop();
    send("Are you there?");
    fireEvent.click(screen.getByRole("button", { name: /^# Project room/ }));
    const rail = screen.getByRole("complementary", { name: "Conversations" });
    expect(within(rail).getByRole("button", { name: /^Exports/ }).textContent).toContain("A message waits to send");
    fireEvent.click(within(rail).getByRole("button", { name: /^Exports/ }));
    expect(bubble("Are you there?").textContent).toContain("Waits to send");
  });

  it("keeps a conversation just started in the list, with a draft or without, until it is confirmed", async () => {
    const rail = screen.getByRole("complementary", { name: "Conversations" });
    const toRoom = () => fireEvent.click(within(rail).getByRole("button", { name: /^# Project room/ }));
    const unsaid = () => within(rail).queryAllByRole("button", { name: /^New conversation\s*\S/ });
    await within(rail).findByRole("button", { name: /^Exports/ });
    fireEvent.click(within(rail).getByRole("button", { name: "New conversation" }));
    await act(async () => {});
    hear({ kind: "history", turns: [], staged: null });
    drop();
    send("Are you there?");
    toRoom();
    expect(unsaid().map((r) => r.textContent)).toEqual(["New conversationA message waits to send: open it to send it"]);
    fireEvent.click(unsaid()[0]!);
    fireEvent.input(box(), { target: { value: "And the prices?" } });
    toRoom();
    expect(unsaid().map((r) => r.textContent)).toEqual(["New conversationA message and a draft wait: open it to send them"]);
    // Opened, the message goes to its own conversation and the draft is in the box, for the person to send.
    fireEvent.click(unsaid()[0]!);
    await act(async () => {});
    hear({ kind: "history", turns: [], staged: null });
    expect(says().map((f) => f.text)).toEqual(["Are you there?"]);
    expect(box().value).toBe("And the prices?");
    hear({ kind: "ack", id: says()[0]!.id, ok: true, text: "Received" });
    fireEvent.input(box(), { target: { value: "" } });
    toRoom();
    expect(unsaid()).toEqual([]);
  });
});
