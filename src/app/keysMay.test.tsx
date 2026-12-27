// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#337. A key that writes does nothing unless its control is offered, so that no
// keystroke outlives its button. Each is pressed where a person presses it, on the real page, and what is
// held is that nothing leaves the browser: the board's moves, the find box's scan, and the product room's two,
// Enter in the message box and in a conversation's new name (#335).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

vi.mock("../live/engine", () => ({ startEngineStream: () => () => {} }));
vi.mock("../live/floorSocket", () => ({ startFloorSocket: () => ({ follow: () => {}, close: () => {} }) }));

/** The actions a key asks for, or none: what the server's answer allows. */
let allowed: string[];
let sent: string[];
let client: QueryClient;

const ROWS = ["card_move", "card_create", "scan", "product_say", "product_session_rename"];
/** What the product room reads as it opens, asked for as acts are: none of them changes anything. */
const READS: Record<string, unknown> = {
  product_sessions: { agent: "Nina", keyed: true, sessions: [{ session: "", title: "Exports", last: "Which week?", last_ts: "2026-12-04T10:00:00Z" }] },
  product_agenda: { items: [] },
  product_requirements: { requirements: [] },
};
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

async function answer(address: string, init?: RequestInit): Promise<Response> {
  const path = new URL(address, "http://panel.invalid").pathname;
  const read = READS[path.replace("/api/act/", "")];
  if (read) return json({ ok: true, message: "", data: read });
  if (init?.method === "POST") return sent.push(path), json({ ok: true, message: "", data: {} });
  if (path === "/api/v1/whoami") return json({ id: "vera", scopes: null, roles: [], projects: null });
  if (path === "/api/v1/version") return json({ version: "1", reads: ["may"] });
  if (path === "/api/v1/may") return json({ project: "acme", card: null, roles: [], actions: Object.fromEntries(ROWS.map((row) => [row, { allowed: allowed.includes(row) }])) });
  if (path === "/api/v1/projects") return json([{ name: "acme", enabled: true }]);
  if (path === "/api/v1/temporal/jobs") return json({ connected: true, jobs: [] });
  if (path.startsWith("/api/v1/floor")) return json({ word: "Armed", clause: "nothing is running", level: "ok", per_project: {} });
  if (path === "/api/v1/board/acme") return json({ board: true, columns: ["To Do", "Ready"], column_keys: ["backlog", "todo"], backlog_column: "To Do", pickup_column: "Ready", cards: [{ ref: "7", title: "Export the ledger", column: "To Do" }] });
  return json([]);
}

/** The product room's connection, on which a message goes: it opens the person's own conversation, empty. */
class Socket {
  static OPEN = 1;
  readyState = Socket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  constructor() {
    queueMicrotask(() => this.onopen?.());
  }
  send(frame: string) {
    const { kind, id } = JSON.parse(frame) as { kind: string; id?: string };
    if (kind !== "subscribe") sent.push(kind);
    // A message the server never answered for is sent again by the next page that opens its conversation.
    const answers = kind === "subscribe" ? [{ kind: "subscribed", private: true }, { kind: "history", turns: [], staged: null }] : [{ kind: "ack", id, ok: true }];
    for (const told of answers) this.onmessage?.({ data: JSON.stringify(told) });
  }
  close() {}
}

beforeEach(() => {
  sent = [];
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  vi.stubGlobal("fetch", answer);
  vi.stubGlobal("WebSocket", Socket);
  Element.prototype.scrollTo = () => {};
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock: the
 *  stand-in answers in a few, so a slow machine passes no later request by. */
const quiet = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });

async function open(page: string) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [`/p/acme/${page}`] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <LiveProvider>
          <RouterProvider router={router} />
        </LiveProvider>
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await (page === "board" ? screen.findByRole("button", { name: /Export the ledger/ }, { timeout: 15_000 }) : screen.findByLabelText("Message Nina", undefined, { timeout: 15_000 }));
  await waitFor(() => expect(client.getQueriesData({ queryKey: ["may", "acme"] })[0]?.[1]).toBeDefined());
  await quiet();
}

const KEYS: [string, string, string, string, () => Promise<void>][] = [
  [
    "an arrow on a card",
    "board",
    "card_move",
    "/api/act/card_move",
    async () => {
      const card = screen.getByRole("button", { name: /Export the ledger/ });
      card.focus();
      fireEvent.keyDown(card, { key: "ArrowRight" });
    },
  ],
  [
    "Enter on what the find box found",
    "board",
    "scan",
    "/api/projects/acme/scan",
    async () => {
      fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      const input = await screen.findByPlaceholderText(/Find a card/, undefined, { timeout: 15_000 });
      await screen.findByRole("option", { name: "acme" });
      fireEvent.change(input, { target: { value: "scan to-do acme" } });
      await quiet();
      fireEvent.keyDown(input, { key: "Enter" });
    },
  ],
  [
    "Enter in the product's message box",
    "product",
    "product_say",
    "say",
    async () => {
      const box = screen.getByLabelText<HTMLTextAreaElement>("Message Nina");
      fireEvent.input(box, { target: { value: "Is it built?" } });
      fireEvent.keyDown(box, { key: "Enter" });
    },
  ],
  [
    "Enter in a conversation's new name",
    "product",
    "product_session_rename",
    "/api/act/product_session_rename",
    async () => {
      if (!document.getElementById("product-rail")) fireEvent.click(screen.getByRole("button", { name: "Show the conversations" }));
      await quiet();
      // Whoever may not name one is offered no field to press the key in.
      const rename = document.querySelector<HTMLElement>(`#product-rail button[aria-label="Rename"]`);
      if (!rename) return;
      fireEvent.click(rename);
      const name = screen.getByLabelText("Conversation name");
      fireEvent.change(name, { target: { value: "Year-end" } });
      fireEvent.keyDown(name, { key: "Enter" });
    },
  ],
];

it.each(KEYS)("%s sends nothing to a person who may not do it, and asks for it once they may", async (_key, page, action, route, press) => {
  allowed = [];
  await open(page);
  await press();
  await quiet();
  expect(sent).toEqual([]);
  cleanup();
  allowed = [action];
  await open(page);
  await press();
  await waitFor(() => expect(sent).toEqual([route]));
}, 60_000);
