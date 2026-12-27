// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#331. The board, a card's drawer and a pull request's drawer draw each
// control for whoever the server lets do what it does, and for nobody else: one action is refused at a
// time, and only its own controls go. The page, the hook and the requests are the real ones; `fetch` is
// the server.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { useToasts } from "../../ui/toast";
import { BoardPage } from "./BoardPage";

const ACTIONS = ["card_create", "card_move", "card_edit", "card_close", "card_remove", "card_reopen", "card_comment", "card_check", "pr_merge"] as const;
type Action = (typeof ACTIONS)[number];

const page = vi.hoisted(() => ({ search: {} as Record<string, unknown> }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => async (to: { search: Record<string, unknown> }) => void (page.search = to.search),
  useParams: () => ({ project: "acme" }),
  useSearch: () => page.search,
}));

const NOTE = "Close takes the card off the list with your reason. Remove takes it off the board.";
const ON_THREAD = /say it on the thread below/;
const BOARD = {
  board: true,
  columns: ["BACKLOG", "TO-DO", "DOING"],
  column_keys: ["backlog", "todo", "in_progress"],
  pickup_column: "TO-DO",
  backlog_column: "BACKLOG",
  cards: [{ ref: "7", title: "Card 7", column: "BACKLOG", labels: [] }],
};
const CARDS: Record<string, object> = {
  "7": { state: "open", open: true, started: false },
  "8": { state: "closed", open: false, started: false },
  "9": { state: "open", open: true, started: true },
};
const PR = { ref: "12", state: "open", readable: true, body: "why", diff: "", events: [], refused: "error: src/export.py is in the way", can_merge_here: true };
const FIELDS = { objective: "Export it", context: "", criteria: ["a CSV"], in_scope: [], out_of_scope: [] };

let refused: Set<string>;
/** Paths the server never answers, and paths it fails. */
let never: string[];
let fails: string[];
let inbox: unknown[];
let sent: { name: string; params: Record<string, unknown> }[];
let client: QueryClient;
let rerender: (ui: ReactNode) => void;

const READS = ["/api/v1/whoami", "/api/v1/version", "/api/v1/may?project=acme"];

function answer(path: string, body: string | undefined): unknown {
  const url = new URL(path, "http://panel.invalid");
  if (url.pathname.startsWith("/api/act/")) {
    const name = url.pathname.slice("/api/act/".length);
    const { params } = JSON.parse(body ?? "{}") as { params: Record<string, unknown> };
    sent.push({ name, params });
    return { ok: true, message: "done", data: name === "card_check" ? { refusal: "", fields: FIELDS } : {} };
  }
  if (url.pathname === "/api/v1/whoami") return { id: "ana", scopes: null, roles: ["r"] };
  if (url.pathname === "/api/v1/version") return { version: "1", reads: ["may"] };
  if (url.pathname === "/api/v1/may") return { project: "acme", actions: Object.fromEntries(ACTIONS.map((name) => [name, { allowed: !refused.has(name) }])) };
  if (url.pathname === "/api/v1/board/acme") {
    const card = url.searchParams.get("card");
    if (card) return { board: true, card: { ref: card, readable: true, title: `Card ${card}`, body: "## Objective\nExport it\n\n## Acceptance criteria\n- a CSV\n", comments: [], words: { note: NOTE }, ...CARDS[card] } };
    if (url.searchParams.get("pr")) return { board: true, pr: PR };
    return BOARD;
  }
  if (url.pathname === "/api/v1/inbox") return inbox;
  if (url.pathname === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
  if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: true };
  return [];
}

beforeEach(() => {
  refused = new Set();
  never = [];
  fails = [];
  inbox = [];
  sent = [];
  page.search = {};
  useToasts.setState({ toasts: [] });
  vi.stubGlobal("fetch", async (path: string, init?: { body?: string }) => {
    if (never.includes(path)) return new Promise(() => undefined);
    if (fails.includes(path)) return new Response(JSON.stringify({ detail: "the registry is locked" }), { status: 503 });
    return new Response(JSON.stringify(answer(path, init?.body)), { status: 200 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ui = () => (
  <QueryClientProvider client={client}>
    <WordsContext.Provider value={WORDS}>
      <BoardPage />
    </WordsContext.Provider>
  </QueryClientProvider>
);
/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock: the
 *  stand-in answers in a few, so a slow machine passes no later request by. */
const settled = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });
/** `does`, and whatever it leaves waiting for up to five seconds: on a clock the test moves. */
async function later(does: () => void) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await act(async () => {
      does();
      await vi.advanceTimersByTimeAsync(5_000);
    });
  } finally {
    vi.useRealTimers();
  }
  await settled();
}
const maySaid = () => waitFor(() => expect(client.getQueriesData({ queryKey: ["may", "acme"] }).some(([, said]) => said)).toBe(true));

/** The page at an address, once what it reads and what the person may do are both there. */
async function at(search: Record<string, unknown>, { answered = true } = {}) {
  cleanup();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  page.search = search;
  ({ rerender } = render(ui()));
  if (search.card) await screen.findByRole("heading", { name: "Thread" });
  // A pull request is the floor's, and is not asked for while who this is has not been read.
  else if (search.pr && !answered) await screen.findByRole("dialog");
  else if (search.pr) await screen.findByRole("heading", { name: "Reviews" });
  else await screen.findByRole("region", { name: /^BACKLOG/ });
  // What is absent is looked for once the answer has been drawn, or has had the time to come.
  if (answered) {
    await maySaid();
    await act(async () => {});
  } else await settled();
}
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
const cardFace = () => document.querySelector<HTMLElement>('[data-card="7"]')!;

/** Every control of the three surfaces that changes something, by what a person would call it. */
async function offered(options?: { answered: boolean }): Promise<string[]> {
  const found: string[] = [];
  const see = (what: string, there: unknown) => there && found.push(what);
  await at({}, options);
  see("New card", button("New card"));
  see("drag a card", cardFace().getAttribute("aria-roledescription"));
  await at({ card: "7" }, options);
  for (const name of ["Edit", "Add to TO-DO", "Close card", "Remove from the board"]) see(name, button(name));
  see("the comment box", screen.queryByLabelText("Comment on #7"));
  see("Post comment", button("Post comment"));
  await at({ card: "8" }, options);
  see("Reopen", button("Reopen"));
  await at({ pr: "12" }, options);
  see("Merge", button("Merge"));
  return found;
}

/** Whose controls each action is, in the order they are looked for. */
const CONTROLS: [string, Action][] = [
  ["New card", "card_create"],
  ["drag a card", "card_move"],
  ["Edit", "card_edit"],
  ["Add to TO-DO", "card_move"],
  ["Close card", "card_close"],
  ["Remove from the board", "card_remove"],
  ["the comment box", "card_comment"],
  ["Post comment", "card_comment"],
  ["Reopen", "card_reopen"],
  ["Merge", "pr_merge"],
];

describe("each control follows its own action", () => {
  it("is drawn for whoever may do all of it", async () => {
    expect(await offered()).toEqual(CONTROLS.map(([name]) => name));
  });

  it.each(ACTIONS)("with %s refused, only what does it goes", async (action) => {
    refused = new Set([action]);
    expect(await offered()).toEqual(CONTROLS.filter(([, does]) => does !== action).map(([name]) => name));
  });

  it("is absent for whoever may do none of it, with nothing drawn and disabled in its place, and every card, thread and pull request still read", async () => {
    refused = new Set(ACTIONS);
    expect(await offered()).toEqual([]);
    for (const search of [{}, { card: "7" }, { card: "8" }, { pr: "12" }]) {
      await at(search);
      expect(document.querySelectorAll("button:disabled, input:disabled, textarea:disabled")).toHaveLength(0);
    }
    expect(screen.getByText("why")).toBeTruthy();
    await at({ card: "7" });
    expect(screen.getByRole("heading", { name: "Objective" })).toBeTruthy();
    expect(screen.getByText("No comments yet.")).toBeTruthy();
    await at({});
    fireEvent.click(cardFace());
    expect(page.search).toEqual({ card: "7" });
    expect(sent).toEqual([]);
  });

  it.each(READS)("offers nothing while %s is being asked, nor when it could not be read", async (path) => {
    never = [path];
    expect(await offered({ answered: false })).toEqual([]);
    never = [];
    fails = [path];
    await at({}, { answered: false });
    expect(button("New card")).toBeNull();
    expect(cardFace().getAttribute("aria-roledescription")).toBeNull();
    await at({ card: "7" }, { answered: false });
    for (const [name] of CONTROLS) expect(button(name), name).toBeNull();
    fails = [];
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Read (who you are|what you may do) again$/ }));
    expect(await screen.findByRole("button", { name: "Close card" })).toBeTruthy();
  });
});

describe("moving a card on the board", () => {
  const press = async (key: string) => {
    fireEvent.keyDown(cardFace(), { key });
    await settled();
  };
  const lift = () => {
    fireEvent.mouseDown(cardFace(), { clientX: 10, clientY: 10, button: 0 });
    fireEvent.mouseMove(document, { clientX: 60, clientY: 10 });
  };

  it("is sent by the arrow keys, and a card being dragged is shown where the factory moves cards", async () => {
    await at({});
    lift();
    expect(await screen.findByText("The factory moves cards here")).toBeTruthy();
    // Put down where it was, and waited for: the drag holds the page's clicks until it has ended.
    await later(() => void fireEvent.keyDown(document, { code: "Escape" }));
    expect(screen.queryByText("The factory moves cards here")).toBeNull();
    await press("ArrowRight");
    expect(sent).toEqual([{ name: "card_move", params: { project: "acme", issue: "7", column: "TO-DO" } }]);
  });

  it("is not there when it is refused: no key moves a card, nothing is lifted, and the columns keep their cards", async () => {
    refused = new Set(["card_move"]);
    await at({});
    lift();
    await settled();
    expect(screen.queryByText("The factory moves cards here")).toBeNull();
    expect(document.querySelector("[data-dragging]")).toBeNull();
    await press("ArrowRight");
    expect(sent).toEqual([]);
    expect(within(screen.getByRole("region", { name: "BACKLOG, 1 cards" })).getByText("Card 7")).toBeTruthy();
    expect(button("New card")).toBeTruthy();
  });
});

describe("what the drawer says of its controls", () => {
  it("says what Close and Remove do beside either of them, and to nobody else", async () => {
    await at({ card: "7" });
    expect(screen.getByText(NOTE)).toBeTruthy();
    refused = new Set(["card_close"]);
    await at({ card: "7" });
    expect(screen.getByText(NOTE)).toBeTruthy();
    refused = new Set(["card_close", "card_remove"]);
    await at({ card: "7" });
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(button("Edit")).toBeTruthy();
  });

  it("does not say it on a closed card, where neither is", async () => {
    await at({ card: "8" });
    expect(button("Reopen")).toBeTruthy();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("sends to the thread only a person who may write on it", async () => {
    await at({ card: "9" });
    expect(screen.getByText(ON_THREAD)).toBeTruthy();
    refused = new Set(["card_comment"]);
    await at({ card: "9" });
    expect(screen.queryByText(ON_THREAD)).toBeNull();
  });

  it("tells only a person who may merge to merge again", async () => {
    await at({ pr: "12" });
    expect(screen.getByText(/merge again/)).toBeTruthy();
    refused = new Set(["pr_merge"]);
    await at({ pr: "12" });
    expect(screen.getByText(PR.refused)).toBeTruthy();
    expect(screen.queryByText(/merge again/)).toBeNull();
  });

  // The answers are each their own action's (#333, `AnswersMay.test.tsx`). The preview is, once #336 lands.
  it("asks a held card's question of whoever reads the card, and keeps the preview behind card_move", async () => {
    inbox = [{ project: "acme", issue: "7", title: "Card", options: [] }];
    refused = new Set(ACTIONS.filter((name) => name !== "card_move"));
    await at({ card: "7" });
    expect(await screen.findByText("It stopped and will not restart by itself.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Preview" })).toBeTruthy();
    refused = new Set(ACTIONS);
    await at({ card: "7" });
    expect(await screen.findByText("It stopped and will not restart by itself.")).toBeTruthy();
    await settled();
    expect(screen.queryByRole("heading", { name: "Preview" })).toBeNull();
  });
});
describe("the card form", () => {
  const checksSent = () => sent.filter((a) => a.name === "card_check");
  const title = () => screen.queryByLabelText("Title") as HTMLInputElement | null;
  // Each of these is followed for longer than a draft waits before it is checked.
  const type = (field: HTMLElement, value: string) => later(() => void fireEvent.change(field, { target: { value } }));
  const edit = () => later(() => void fireEvent.click(screen.getByRole("button", { name: "Edit" })));
  /** The server changes its mind about these, and the page asks again. */
  const nowRefuses = (...names: Action[]) =>
    later(() => {
      refused = new Set(names);
      void client.invalidateQueries({ queryKey: ["may"] });
    });

  it("does not open for a person who may not create a card, whatever the address asks for", async () => {
    await at({ create: true });
    expect(title()).toBeTruthy();
    refused = new Set(["card_create"]);
    await at({ create: true });
    expect(title()).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it("asks pickup about a draft as it is written", async () => {
    await at({ create: true });
    await type(title()!, "Export the lines");
    expect(checksSent().map((a) => a.params.title)).toEqual(["Export the lines"]);
    expect(screen.getByText(/Pickup would take this card/)).toBeTruthy();
  });

  it("sends nothing while a new card is written when card_check is refused, and still creates it", async () => {
    refused = new Set(["card_check"]);
    await at({ create: true });
    await type(title()!, "Export the lines");
    expect(sent).toEqual([]);
    expect(screen.queryByText(/pickup's verdict|asking pickup/i)).toBeNull();
    // Only the server's parser can say that a text fits the fields, so there is no way back to them.
    fireEvent.click(screen.getByRole("button", { name: "Write it as markdown" }));
    expect(button("Write it in sections")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create card" }));
    await waitFor(() => expect(sent.map((a) => a.name)).toEqual(["card_create"]));
  });

  it("opens a card as written when card_check is refused, says why, and still saves it", async () => {
    refused = new Set(["card_check"]);
    await at({ card: "7" });
    await edit();
    const body = screen.getByLabelText("Description, as written") as HTMLTextAreaElement;
    expect(body.value).toContain("- a CSV");
    expect(screen.getByText(/you may not ask pickup about a draft.*edited as written/)).toBeTruthy();
    await type(body, "Only this");
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toEqual([{ name: "card_edit", params: { project: "acme", issue: "7", title: "Card 7", body: "Only this" } }]));
  });

  it("closes if card_edit becomes refused, says so, and has the draft when it is allowed again", async () => {
    await at({ card: "7" });
    await edit();
    await type(title()!, "Card 7, corrected");
    await type(screen.getByLabelText("Criterion 1"), "a CSV with one row per line");
    expect(checksSent().at(-1)?.params.title).toBe("Card 7, corrected");
    sent = [];
    await nowRefuses("card_edit");
    expect(sent, "a form nobody sees asks nothing").toEqual([]);
    expect(title()).toBeNull();
    expect(screen.getByRole("heading", { name: "Thread" })).toBeTruthy();
    expect(button("Edit")).toBeNull();
    expect(button("Close card")).toBeTruthy();
    expect(useToasts.getState().toasts.map((t) => t.title)).toEqual(["The form closed"]);
    await nowRefuses();
    expect(title()!.value).toBe("Card 7, corrected");
    expect((screen.getByLabelText("Criterion 1") as HTMLTextAreaElement).value).toBe("a CSV with one row per line");
  });

  it("keeps the draft in its fields if card_check alone becomes refused", async () => {
    await at({ card: "7" });
    await edit();
    await type(screen.getByLabelText("Criterion 1"), "a CSV with one row per line");
    sent = [];
    await nowRefuses("card_check");
    await type(title()!, "Card 7, corrected");
    expect((screen.getByLabelText("Criterion 1") as HTMLTextAreaElement).value).toBe("a CSV with one row per line");
    expect(sent).toEqual([]);
  });

  it("keeps a new card's draft the same way", async () => {
    await at({ create: true });
    await type(title()!, "Export the lines");
    await nowRefuses("card_create");
    expect(title()).toBeNull();
    rerender(ui());
    await nowRefuses();
    expect(title()!.value).toBe("Export the lines");
  });
});

describe("a question already open when the answer changes", () => {
  it.each([
    ["Close card", "card_close"],
    ["Remove from the board", "card_remove"],
    ["Add to TO-DO", "card_move"],
  ] as const)("%s is taken back with its button", async (name, action) => {
    await at({ card: "7" });
    fireEvent.click(screen.getByRole("button", { name }));
    expect(await screen.findByRole("button", { name: "Cancel" })).toBeTruthy();
    refused = new Set([action]);
    await act(() => client.invalidateQueries({ queryKey: ["may"] }));
    await waitFor(() => expect(button("Cancel")).toBeNull());
    expect(button(name)).toBeNull();
    expect(button("Edit")).toBeTruthy();
    expect(sent).toEqual([]);
  });
});
