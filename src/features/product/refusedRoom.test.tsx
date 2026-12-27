// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#338. Each act of the product's room, done by somebody whose role was taken
// away since the page was drawn: the server's sentence is said where it was asked and stays when the control
// goes; a question stays open with what was typed, and sends nothing more; the focus is never lost. The page,
// the card, the gate, the hooks and the requests are the real ones; the server is a stand-in at `fetch` and
// the socket. The floor's are held by `app/refusedStays.test.tsx`.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { AuthGate } from "../../app/AuthGate";
import { useLive } from "../../live/status";
import { WORDS } from "../../testing/words";
import { useToasts } from "../../ui/toast";
import { useAnswers } from "./answers";
import { ProductCard } from "./ProductCard";
import { ProductPage } from "./ProductPage";

const at = vi.hoisted(() => ({ project: "", n: 0 }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: at.project }),
}));

const SENTENCE = "vera no longer holds the operator role that this requires";
const REASON = "not_role";
const ACTIONS = ["product_say", "product_answer", "product_session_rename", "product_session_delete", "product_break_down", "product_accept", "product_drop", "product_triage", "product_pending", "product_file_attachment", "product_discard_attachment", "product_withdraw_card"];
const READS = ["product_sessions", "product_agenda", "product_requirements", "product_board", "product_status"];
const STAGED = { token: "t1", approve: "Confirm and record", reject: "Do not record", proposal: { title: "Export the trail list" } };

/** The role is gone: every act is refused, and so says the next read of what the person may do. */
let gone: boolean;
let sent: string[];
let client: QueryClient;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A card's own view, whose offers are this person's (`catalog.card_view`). */
const card = () => ({
  ref: "7",
  readable: true,
  title: "Export",
  state: "open",
  open: true,
  words: { close: "Close it", confirm: "Yes, close it", reason: "Why?", cancel: "Leave it" },
  queue: { offered: !gone, words: { queue: "Queue it" } },
  adjust: { offered: !gone, words: { adjust: "Another pass", instruction: "What is wrong", send: "Send it" } },
  parked: { offered: !gone, line: "Its work stopped.", words: { send_back: "Send it back", instruction: "What next", send: "Send it on" } },
});

async function answer(address: string, init?: RequestInit): Promise<Response> {
  const url = new URL(address, "http://panel.invalid");
  const path = url.pathname;
  if (path === "/api/v1/whoami") return json({ id: "vera", display: "Vera", known: true, scopes: null, roles: ["viewer"], projects: null, logout: null });
  if (path === "/api/v1/version") return json({ version: "1", reads: ["may"] });
  if (path === "/api/v1/may") return json({ actions: Object.fromEntries(ACTIONS.map((name) => [name, { allowed: !gone }])) });
  const name = path.startsWith("/api/act/") ? path.slice("/api/act/".length) : "";
  if (READS.includes(name)) {
    const { params } = JSON.parse(String(init!.body)) as { params: { card?: string } };
    const data: Record<string, unknown> = {
      product_sessions: { agent: "Nina", keyed: true, sessions: [{ session: "k3f9a2", title: "Month-end", last: "Which week?", last_ts: "2026-12-04T10:00:00Z" }] },
      product_agenda: { items: [] },
      product_requirements: { requirements: [{ number: 2, title: "Export the list", status: "proposed" }, { number: 1, title: "Print the list", status: "accepted" }] },
      product_board: params.card ? { card: card() } : { cards: [] },
    };
    return json({ ok: true, message: "", data: data[name] ?? {} });
  }
  if (init?.method === "POST") {
    sent.push(name || "upload");
    if (gone) return json({ ok: false, message: SENTENCE, code: "denied", data: { reason: REASON }, detail: SENTENCE }, 403);
    return json({ ok: true, message: "It was done.", data: {} });
  }
  if (path === `/api/product/${at.project}/attachments`) return json({ files: [{ id: "f1", name: "plan.md", size: 12, filed: "" }] });
  if (path.endsWith("/documents")) return json({ checked_at: "2026-12-04T10:00:00Z", documents: [] });
  return json({});
}

class Socket {
  static last: Socket;
  static OPEN = 1;
  readyState = Socket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    Socket.last = this;
    queueMicrotask(() => this.onopen?.());
  }
  send(frame: string) {
    const m = JSON.parse(frame) as { kind: string; id?: string };
    if (m.kind !== "say") return;
    sent.push("say");
    // As the core answers it (`product_chat.py::_say`): the sentence, and no reason.
    queueMicrotask(() => hear({ kind: "ack", id: m.id, ok: !gone, text: gone ? SENTENCE : "" }));
  }
  close() {}
}
const hear = (...frames: Record<string, unknown>[]) => act(() => frames.forEach((f) => Socket.last.onmessage?.({ data: JSON.stringify(f) })));

const settled = () =>
  act(async () => {
    for (let turn = 0; turn < 12; turn++) await new Promise((r) => setTimeout(r, 0));
  });
const mount = async (what: ReactNode) => {
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <AuthGate>{what}</AuthGate>
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await settled();
};
const openRoom = async (view = "") => {
  await mount(<ProductPage />);
  hear({ kind: "subscribed", private: true }, { kind: "history", turns: [], staged: STAGED });
  if (view) fireEvent.click(document.querySelector(`[data-panel="${view}"]`)!);
  await settled();
};
const openCard = () => mount(<ProductCard project={at.project} cardRef="7" onBack={() => {}} />);

const button = (name: string) => [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const press = (name: string) => {
  const el = button(name)!;
  el.focus();
  fireEvent.click(el);
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  at.project = `quarry${++at.n}`;
  gone = false;
  sent = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAnswers.setState({ given: {} });
  useToasts.setState({ toasts: [] });
  vi.stubGlobal("fetch", answer);
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  window.matchMedia = ((query: string) => ({ matches: /min-width/.test(query), media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1600 });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  useLive.getState().set({ product: "connecting", productEnded: null });
});

interface Case {
  open: () => Promise<void>;
  /** The questions asked and what is typed before the last press. */
  before?: () => unknown;
  press: string;
  /** Where the sentence stays, if not in a `Refused`. */
  said?: string;
  /** The question stays open, off, and what was typed in it with it; else the control goes. */
  off?: true;
  keeps?: [label: string, typed: string];
}

const CASES: [string, Case][] = [
  ["a requirement broken down", { open: () => openRoom("reqs"), before: () => press("Break down…"), press: "File the cards", off: true }],
  ["a requirement accepted", { open: () => openRoom("reqs"), before: () => press("Accept"), press: "Accept requirement 2", off: true }],
  ["a requirement dropped", { open: () => openRoom("reqs"), before: () => (press("Drop"), type("Why is it dropped?", "out of date")), press: "Drop requirement 2", off: true, keeps: ["Why is it dropped?", "out of date"] }],
  ["a conversation deleted", { open: () => openRoom(), before: () => press("Delete"), press: "Delete conversation", off: true }],
  ["the board's triage", { open: () => openRoom("cards"), press: "Triage the board" }],
  ["a file filed", { open: () => openRoom("docs"), before: () => press("File into the product"), press: "File it", off: true }],
  ["a file discarded", { open: () => openRoom("docs"), before: () => press("Discard"), press: "Discard it", off: true }],
  ["a proposal answered", { open: () => openRoom(), press: STAGED.approve, said: "[data-state=refused]" }],
  ["a card closed", { open: openCard, before: () => (press("Close it"), type("Why?", "not needed")), press: "Yes, close it", said: "[data-ok=false]", off: true, keeps: ["Why?", "not needed"] }],
  ["a card queued", { open: openCard, before: () => press("Queue it"), press: "Queue it", said: "[data-ok=false]", off: true }],
  ["a card sent back", { open: openCard, before: () => (press("Another pass"), type("What is wrong", "the header")), press: "Send it", said: "[data-ok=false]", off: true, keeps: ["What is wrong", "the header"] }],
  ["a stopped card sent on", { open: openCard, before: () => (press("Send it back"), type("What next", "try the other file")), press: "Send it on", said: "[data-ok=false]", off: true, keeps: ["What next", "try the other file"] }],
];

describe.each(CASES)("%s", (_what, c) => {
  const sentence = () => [...document.querySelectorAll(c.said ?? "[data-refused]")].filter((el) => el.textContent?.includes(SENTENCE));

  it("says the server's sentence where it was asked, and keeps it when the control goes", async () => {
    await c.open();
    c.before?.();
    await settled();
    gone = true;
    press(c.press);
    await waitFor(() => expect(sentence()).toHaveLength(1));
    await waitFor(() => (c.off ? expect(button(c.press)!.disabled).toBe(true) : expect(button(c.press)).toBeUndefined()));
    await settled();
    expect(sentence()).toHaveLength(1);
    if (c.keeps) expect(screen.getByLabelText<HTMLInputElement>(c.keeps[0]).value).toBe(c.keeps[1]);
    expect(sent).toHaveLength(1);
    expect(document.body.textContent).not.toContain(REASON);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement!.matches(":disabled")).toBe(false);
  });
});

it("says a name that was refused on its row, once the row offers no other", async () => {
  await openRoom();
  press("Rename");
  gone = true;
  const name = screen.getByLabelText("Conversation name");
  fireEvent.input(name, { target: { value: "The month's end" } });
  fireEvent.keyDown(name, { key: "Enter" });
  await waitFor(() => expect(button("Rename")).toBeUndefined());
  expect(document.querySelector("[data-refused]")!.textContent).toBe(SENTENCE);
  expect(document.activeElement).toBe(document.querySelector("[data-refused]"));
});

it("closes a refused question when the person says so, and the focus goes to its row", async () => {
  await openRoom("reqs");
  press("Drop");
  type("Why is it dropped?", "out of date");
  gone = true;
  press("Drop requirement 2");
  await waitFor(() => expect(button("Drop requirement 2")!.disabled).toBe(true));
  press("Cancel");
  await settled();
  expect(button("Drop requirement 2")).toBeUndefined();
  expect(document.querySelector("[data-refused]")).toBeNull();
  expect(document.activeElement!.id).toBe("requirement-2");
});

it("shuts the message box once a message is refused, with the sentence in the conversation", async () => {
  await openRoom();
  const box = screen.getByLabelText<HTMLTextAreaElement>("Message Nina");
  gone = true;
  fireEvent.input(box, { target: { value: "Is the export done?" } });
  press("Send");
  await waitFor(() => expect(box.readOnly).toBe(true));
  await settled();
  expect(document.body.textContent).toContain(SENTENCE);
  expect(document.body.textContent).toContain("Is the export done?");
  expect(sent).toEqual(["say"]);
});

it("says a refused file on its chip, and asks again what the person may do", async () => {
  await openRoom();
  gone = true;
  const plan = new File(["# Plan"], "plan.md", { type: "text/markdown" });
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [plan] } });
  await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>("Message Nina").readOnly).toBe(true));
  await settled();
  expect(document.body.textContent).toContain(SENTENCE);
  expect(sent).toEqual(["upload"]);
});

it("closes the question by itself when it stops being theirs with nothing refused, and hands its focus on", async () => {
  await openCard();
  press("Close it");
  screen.getByLabelText("Why?").focus();
  gone = true;
  void client.invalidateQueries({ queryKey: ["may"] });
  await waitFor(() => expect(button("Yes, close it")).toBeUndefined());
  await settled();
  expect(document.activeElement).toBe(document.querySelector('[data-focus-key="room-card"]'));
});
