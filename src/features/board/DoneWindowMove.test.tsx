// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#451. Since #383 the board may show a page of older delivered cards,
// read under its own key (`done:<offset>`). A move is drawn at once on that page as on the window,
// and put back there if the server refuses it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardCard, BoardRead, ColumnWindow } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { BoardPage } from "./BoardPage";

const server = vi.hoisted(() => ({
  /** Where card 1 is, as the server holds it. */
  column: "To Do",
  /** The answer to the move, held until the test lets it go. */
  answer: null as Promise<void> | null,
  refuse: "",
  /** Reads of the board after the page was read, held until the test lets them go. */
  reread: null as Promise<void> | null,
  paged: false,
  asked: [] as string[],
}));

vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    server.asked.push(path);
    const url = new URL(path, "http://panel.invalid");
    if (url.pathname === "/api/v1/projects") return [{ name: "acme" }];
    if (url.pathname === "/api/v1/whoami") return { id: "t" };
    if (url.pathname === "/api/v1/version") return { version: "1" };
    if (url.pathname === "/api/v1/board/acme") {
      const offset = url.searchParams.get("done") === "all" ? Number(url.searchParams.get("done_offset") ?? 0) : -1;
      if (server.paged && server.reread) await server.reread;
      if (offset >= 0) server.paged = true;
      return page(offset);
    }
    if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false };
    return [];
  },
}));
vi.mock("../../api/actions", () => ({
  act: async (name: string, params: { column?: string }) => {
    if (name !== "card_move") return { ok: true, message: "" };
    if (server.answer) await server.answer;
    if (server.refuse) throw new Error(server.refuse);
    server.column = params.column ?? server.column;
    return { ok: true, message: "moved" };
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({}),
}));

const card = (ref: number, column: string): BoardCard => ({ ref: String(ref), column, title: `Card ${ref}` });
const window = (over: ColumnWindow): ColumnWindow => ({ shown: 1, total: 41, days: 14, at_most: 30, offset: 0, more: false, said: "1 delivered in the last 14 days, 41 in all", ...over });
function page(offset: number): BoardRead {
  return {
    board: true,
    columns: ["To Do", "Doing", "Done"],
    column_keys: ["backlog", "todo", "done"],
    backlog_column: "To Do",
    cards: [card(1, server.column), offset < 0 ? card(2, "Done") : card(10, "Done")],
    windows: { done: offset < 0 ? window({}) : window({ shown: 30, days: null, more: true, said: "30 delivered shown, newest first, 41 in all" }) },
  };
}

const column = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name}`) });

/** The board, showing the first page of every delivered card. */
async function onALaterPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WordsContext.Provider value={WORDS}>
        <BoardPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  fireEvent.click(within(await screen.findByRole("region", { name: /^Done/ })).getByRole("button", { name: "Show every delivered card" }));
  await screen.findByRole("region", { name: /^Done, 30 delivered shown/ });
  // Moved by the keyboard once the server has said that this person may.
  await waitFor(() => expect(within(column("To Do")).getByText("Card 1").closest("button")!.getAttribute("aria-roledescription")).toBe("draggable"));
}

beforeEach(() => Object.assign(server, { column: "To Do", answer: null, refuse: "", reread: null, paged: false, asked: [] }));
afterEach(cleanup);

describe("a card moved while a page of older delivered cards shows", () => {
  it("is drawn in its new column at once, before the server answers", async () => {
    let answer = () => {};
    server.answer = new Promise<void>((r) => (answer = r));
    await onALaterPage();
    fireEvent.keyDown(screen.getByText("Card 1").closest("button")!, { key: "ArrowRight" });
    await waitFor(() => expect(within(column("Doing")).getByText("Card 1")).toBeTruthy());
    expect(within(column("To Do")).queryByText("Card 1")).toBeNull();
    // still the page of older delivered cards
    expect(within(column("Done")).getByText("Card 10")).toBeTruthy();
    answer();
  });

  it("is put back where it was when the server refuses the move, before the board is read again", async () => {
    let answer = () => {};
    server.answer = new Promise<void>((r) => (answer = r));
    server.refuse = "the tracker refused the move";
    await onALaterPage();
    server.reread = new Promise<void>(() => {});
    fireEvent.keyDown(screen.getByText("Card 1").closest("button")!, { key: "ArrowRight" });
    await waitFor(() => expect(within(column("Doing")).getByText("Card 1")).toBeTruthy());
    answer();
    await waitFor(() => expect(within(column("To Do")).getByText("Card 1")).toBeTruthy());
    expect(within(column("Doing")).queryByText("Card 1")).toBeNull();
  });
});
