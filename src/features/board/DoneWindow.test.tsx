// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#383. The board reads Done through a window (core `done_of` and
// `done_window`, 9d040c7d): the header says the server's sentence and never a count of what was read
// as if it were all, a control reads the next page of delivered cards, and a total nobody could
// count is said as that, never as none.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardCard, BoardRead, ColumnWindow } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { rememberedLabels } from "./boardFilter";
import { BoardPage } from "./BoardPage";
import { CardDrawer } from "./CardDrawer";

const server = vi.hoisted(() => ({
  /** What each read of the board answers, by `done_offset` (`-1` for no `done`). */
  board: (_offset: number): unknown => ({}),
  search: {} as Record<string, string>,
  /** The project the page is on, and a read of `beta`'s board that waits for this. */
  project: "acme",
  held: null as Promise<void> | null,
  asked: [] as string[],
}));

vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    server.asked.push(path);
    const url = new URL(path, "http://panel.invalid");
    if (url.pathname === "/api/v1/projects") return [{ name: "acme" }];
    if (url.pathname === "/api/v1/whoami") return { id: "t" };
    if (url.pathname === "/api/v1/board/beta") {
      if (server.held) await server.held;
      return { board: true, columns: ["To Do"], column_keys: ["backlog"], backlog_column: "To Do", cards: [{ ref: "50", column: "To Do", title: "Beta card" }], windows: {} };
    }
    if (url.pathname === "/api/v1/board/acme") {
      if (url.searchParams.has("card")) return { board: true, card: { ref: url.searchParams.get("card"), readable: true, title: "A card", body: "", state: "open", open: true, comments: [], words: {} } };
      return server.board(url.searchParams.get("done") === "all" ? Number(url.searchParams.get("done_offset") ?? 0) : -1);
    }
    if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false };
    return [];
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useNavigate: () => async () => {},
  useParams: () => ({ project: server.project }),
  useSearch: () => server.search,
}));

const card = (ref: number, column: string, labels: string[] = []): BoardCard => ({ ref: String(ref), column, title: `Card ${ref}`, labels });
const BOARD = (cards: BoardCard[], windows?: BoardRead["windows"]): BoardRead => ({
  board: true,
  columns: ["To Do", "Done"],
  column_keys: ["backlog", "done"],
  backlog_column: "To Do",
  cards,
  ...(windows === undefined ? {} : { windows }),
});
const window = (over: ColumnWindow): ColumnWindow => ({ shown: 3, total: 53, days: 14, at_most: 30, offset: 0, more: false, said: "3 delivered in the last 14 days, 53 in all", ...over });

const draw = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WordsContext.Provider value={WORDS}>
        <BoardPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
const done = () => screen.findByRole("region", { name: /^Done/ });

beforeEach(() => {
  server.asked = [];
  server.search = {};
  server.project = "acme";
  server.held = null;
  localStorage.clear();
});
afterEach(cleanup);

describe("the Done column's header", () => {
  it("says the server's sentence, not a count of what was read", async () => {
    server.board = () => BOARD([card(1, "To Do"), card(2, "Done"), card(3, "Done"), card(4, "Done")], { done: window({}) });
    draw();
    const column = await done();
    expect(within(column).getByText("3 delivered in the last 14 days, 53 in all")).toBeTruthy();
    expect(column.querySelector("header")?.textContent).not.toMatch(/\d\/\d/);
    expect(column.getAttribute("aria-label")).toBe("Done, 3 delivered in the last 14 days, 53 in all");
    // The other columns keep their count.
    expect(screen.getByRole("region", { name: "To Do, 1 cards" }).querySelector("header")?.textContent).toContain("1/1");
  });

  it("says the total could not be counted when the server says so, and does not say none", async () => {
    server.board = () => BOARD([card(2, "Done")], { done: window({ shown: 1, total: null, said: "1 delivered in the last 14 days, the total could not be counted" }) });
    draw();
    const column = await done();
    expect(within(column).getByText("1 delivered in the last 14 days, the total could not be counted")).toBeTruthy();
    // It cannot be told whether more are delivered, so the rest can be read.
    expect(within(column).getByRole("button", { name: "Show every delivered card" })).toBeTruthy();
  });

  it("says the delivered cards could not be counted when the server gave no window, and not that none were delivered", async () => {
    server.board = () => BOARD([card(1, "To Do")], {});
    draw();
    const column = await done();
    expect(within(column).getByText(/delivered cards could not be counted - this is not evidence that none were delivered/)).toBeTruthy();
    expect(column.textContent).not.toMatch(/0 delivered|0\/0/);
    expect(within(column).queryByRole("button")).toBeNull();
  });

  it("keeps the count of a server that says nothing of a window", async () => {
    server.board = () => BOARD([card(2, "Done"), card(3, "Done")]);
    draw();
    expect((await done()).querySelector("header")?.textContent).toContain("2/2");
  });
});

describe("reading the delivered cards past the window", () => {
  it("is offered where the window holds less than the whole column, and not where it holds all", async () => {
    server.board = () => BOARD([card(2, "Done")], { done: window({ shown: 1, total: 1, said: "1 delivered in the last 14 days, 1 in all" }) });
    draw();
    const column = await done();
    expect(within(column).queryByRole("button", { name: "Show every delivered card" })).toBeNull();
  });

  it("reads the page with done=all, then the older and the newer pages, then the window again", async () => {
    const page = (offset: number): unknown =>
      offset < 0
        ? BOARD([card(1, "To Do"), card(2, "Done")], { done: window({ shown: 1, total: 41, said: "1 delivered in the last 14 days, 41 in all" }) })
        : offset === 0
          ? BOARD([card(1, "To Do"), card(10, "Done")], { done: window({ shown: 30, total: 41, days: null, more: true, said: "30 delivered shown, newest first, 41 in all" }) })
          : BOARD([card(1, "To Do"), card(11, "Done")], { done: window({ shown: 11, total: 41, days: null, offset: 30, more: false, said: "11 delivered shown, from number 31, newest first, 41 in all" }) });
    server.board = page;
    draw();
    let column = await done();
    fireEvent.click(within(column).getByRole("button", { name: "Show every delivered card" }));
    await waitFor(() => expect(server.asked).toContain("/api/v1/board/acme?done=all&done_offset=0"));
    column = await screen.findByRole("region", { name: /^Done, 30 delivered shown, newest first, 41 in all/ });
    expect(within(column).getByText("Card 10")).toBeTruthy();
    expect(within(column).queryByRole("button", { name: "Newer" })).toBeNull();

    fireEvent.click(within(column).getByRole("button", { name: "Older" }));
    await waitFor(() => expect(server.asked).toContain("/api/v1/board/acme?done=all&done_offset=30"));
    column = await screen.findByRole("region", { name: /^Done, 11 delivered shown, from number 31/ });
    expect(within(column).getByText("Card 11")).toBeTruthy();
    // The last page has no Older.
    expect(within(column).queryByRole("button", { name: "Older" })).toBeNull();

    fireEvent.click(within(column).getByRole("button", { name: "Newer" }));
    await screen.findByRole("region", { name: /^Done, 30 delivered shown, newest first/ });
    fireEvent.click(within(screen.getByRole("region", { name: /^Done/ })).getByRole("button", { name: "Only the recent ones" }));
    await screen.findByRole("region", { name: /^Done, 1 delivered in the last 14 days, 41 in all/ });
    // The cards of the other columns were there all along.
    expect(screen.getByText("Card 1")).toBeTruthy();
  });

  it("keeps the open card and the label filter while the page changes", async () => {
    server.board = (offset) =>
      BOARD([card(1, "To Do", ["bug"]), card(5, "To Do", ["chore"]), card(2, "Done", ["bug"]), ...(offset === 0 ? [card(3, "Done", ["bug"])] : [])], {
        done: offset < 0 ? window({ shown: 1, total: 2, said: "1 delivered in the last 14 days, 2 in all" }) : window({ shown: 2, total: 2, days: null, said: "2 delivered shown, newest first, 2 in all" }),
      });
    const view = draw();
    fireEvent.click(await screen.findByRole("button", { name: "bug" }));
    expect(screen.queryByText("Card 5")).toBeNull();
    // A card is opened (its address names it), and the drawer holds the page from then on.
    server.search = { card: "7" };
    view.rerender(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WordsContext.Provider value={WORDS}>
          <BoardPage />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
    await screen.findByRole("dialog");
    fireEvent.click(within(await screen.findByRole("region", { name: /^Done/, hidden: true })).getByRole("button", { name: "Show every delivered card", hidden: true }));
    await screen.findByRole("region", { name: /^Done, 2 delivered shown/, hidden: true });
    expect(screen.getByRole("button", { name: "bug", hidden: true }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Card 5")).toBeNull();
    expect(screen.getByText("Card 3")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
describe("a page of delivered cards is the project's own", () => {
  const page = (client: QueryClient) => (
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <BoardPage />
      </WordsContext.Provider>
    </QueryClientProvider>
  );

  it("does not draw one project's board under another while the other is read", async () => {
    server.board = () => BOARD([card(1, "To Do"), card(2, "Done")], { done: window({ shown: 1, total: 1, said: "1 delivered in the last 14 days, 1 in all" }) });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(page(client));
    await done();
    // The person goes to another project, whose board is not yet read.
    let answer = () => {};
    server.held = new Promise<void>((resolve) => (answer = resolve));
    server.project = "beta";
    view.rerender(page(client));
    await waitFor(() => expect(server.asked).toContain("/api/v1/board/beta"));
    expect(screen.queryByText("Card 1")).toBeNull();
    expect(screen.queryByRole("region", { name: /^Done/ })).toBeNull();
    answer();
    expect(await screen.findByText("Beta card")).toBeTruthy();
  });

  it("gives the open card's drawer the card as the page lists it, when it is on a page past the window", async () => {
    server.search = { card: "10" };
    server.board = (offset) =>
      offset < 0
        ? BOARD([card(1, "To Do"), card(2, "Done")], { done: window({ shown: 1, total: 41, said: "1 delivered in the last 14 days, 41 in all" }) })
        : BOARD([card(1, "To Do"), { ...card(10, "Done"), areas: ["billing"], areas_said: "touches billing" }], { done: window({ shown: 30, total: 41, days: null, more: true, said: "30 delivered shown, newest first, 41 in all" }) });
    draw();
    await screen.findByRole("dialog");
    expect(document.querySelector('[data-part="areas"]')).toBeNull();
    fireEvent.click(within(await screen.findByRole("region", { name: /^Done/, hidden: true })).getByRole("button", { name: "Show every delivered card", hidden: true }));
    await waitFor(() => expect(document.querySelector('[data-part="areas"]')?.textContent).toContain("touches billing"));
  });
  it("does not forget a remembered label because the page past the window does not show it", async () => {
    localStorage.setItem("bf.board.labels.acme", JSON.stringify(["bug"]));
    server.board = (offset) =>
      offset < 0
        ? BOARD([card(1, "To Do"), card(2, "Done", ["bug"])], { done: window({ shown: 1, total: 41, said: "1 delivered in the last 14 days, 41 in all" }) })
        : BOARD([card(1, "To Do"), card(10, "Done")], { done: window({ shown: 30, total: 41, days: null, more: true, said: "30 delivered shown, newest first, 41 in all" }) });
    draw();
    fireEvent.click(within(await done()).getByRole("button", { name: "Show every delivered card" }));
    await screen.findByRole("region", { name: /^Done, 30 delivered shown/ });
    expect(rememberedLabels("acme")).toEqual(["bug"]);
  });
});
// The areas a card touches are the board read's, drawn in the drawer in the server's sentence.
describe("a card's areas in its drawer", () => {
  const open = (c: BoardCard) => {
    server.board = () => BOARD([c], {});
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WordsContext.Provider value={WORDS}>
          <CardDrawer project="acme" cardRef={c.ref ?? ""} preview={false} onClose={() => {}} />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
  };

  it("shows each area and the sentence the server says of them", async () => {
    open({ ...card(7, "To Do"), areas: ["billing", "reports"], areas_source: "declared", areas_said: "touches billing and reports, as the card says" });
    const part = await waitFor(() => {
      const el = document.querySelector('[data-part="areas"]');
      if (!el) throw new Error("not drawn yet");
      return el as HTMLElement;
    });
    expect([...part.querySelectorAll("span span")].map((x) => x.textContent)).toEqual(["billing", "reports"]);
    expect(part.textContent).toContain("touches billing and reports, as the card says");
  });

  it("shows the areas of a card that is on a page of delivered cards the drawer's own read does not hold", async () => {
    server.board = () => BOARD([], {});
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WordsContext.Provider value={WORDS}>
          <CardDrawer project="acme" cardRef="7" listed={{ ...card(7, "Done"), areas: ["billing"], areas_said: "touches billing" }} preview={false} onClose={() => {}} />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(document.querySelector('[data-part="areas"]')?.textContent).toContain("touches billing"));
  });

  it("says nothing of areas when the server has none to say", async () => {
    open({ ...card(7, "To Do"), areas: [], areas_said: "" });
    await screen.findByText("Preview");
    expect(document.querySelector('[data-part="areas"]')).toBeNull();
  });
});
