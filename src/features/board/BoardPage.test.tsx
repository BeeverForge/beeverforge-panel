// @vitest-environment jsdom
// The board's own words about a project's columns: what each is for, from the server, and a queue
// the board does not have, said out loud.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act as inAct, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardRead } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { BoardPage } from "./BoardPage";

const server = vi.hoisted(() => ({ board: undefined as unknown, scopes: undefined as string[] | undefined, search: {} as Record<string, string>, whoamis: 0, whoamiFails: false, asked: [] as string[], navigated: [] as unknown[] }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => (
    server.asked.push(path),
    path === "/api/v1/projects"
      ? [{ name: "acme" }]
      : path === "/api/v1/whoami"
        ? (server.whoamis++, server.whoamiFails ? Promise.reject(new Error("the registry is locked")) : { id: "t", scopes: server.scopes })
        : path === "/api/v1/messages/acme"
          ? { project: "acme", messages: [], pending: [{ token: "t1", text: "Merge #7?", ts: "2026-12-03T10:01:00Z", options: [] }], suggestion: null }
          : server.board
  ),
}));
vi.mock("../../api/actions", async (original) => ({
  ...(await original<typeof import("../../api/actions")>()),
  act: async (_name: string, params: { issue?: string; column?: string }) => {
    // The server accepts the move: its board now has the card in the new column.
    const board = server.board as BoardRead;
    server.board = { ...board, cards: (board.cards ?? []).map((c) => (c.ref === params.issue ? { ...c, column: params.column } : c)) };
    return { message: "moved", data: {} };
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useNavigate: () => async (to: unknown) => void server.navigated.push(to),
  useParams: () => ({ project: "acme" }),
  useSearch: () => server.search,
}));

const BOARD: BoardRead = {
  board: true,
  columns: ["To Do", "Ready for Work"],
  column_keys: ["backlog", "todo"],
  pickup_column: "Ready for Work",
  backlog_column: "To Do",
  cards: [],
};

async function open(board: BoardRead, wait?: true): Promise<HTMLElement>;
async function open(board: BoardRead, wait: false): Promise<undefined>;
async function open(board: BoardRead, wait = true): Promise<HTMLElement | undefined> {
  server.board = board;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WordsContext.Provider value={WORDS}>
        <BoardPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  return wait ? screen.findByRole("region", { name: "To Do, 0 cards" }) : undefined;
}

afterEach(() => {
  cleanup();
  server.scopes = undefined;
  server.search = {};
  server.whoamis = 0;
  server.whoamiFails = false;
  server.asked = [];
  server.navigated = [];
});

describe("a project's board", () => {
  it("says what each column is for in the server's words", async () => {
    const column = await open(BOARD);
    expect(column.querySelector("header")?.getAttribute("title")).toBe(WORDS.stages.get("backlog"));
    expect(screen.queryByText(/which this board does not have/)).toBeNull();
  });

  it("marks the pickup column with words, not only a colour", async () => {
    const column = await open(BOARD);
    expect(column.querySelector("header")?.textContent).not.toContain("Pickup");
    expect(screen.getByRole("region", { name: /^Ready for Work/ }).querySelector("header")?.textContent).toContain("Pickup");
  });

  it("says that pickup reads a column the board does not have", async () => {
    await open({ ...BOARD, pickup_column: "TO-DO" });
    expect(screen.getByText(/Pickup reads the column “TO-DO”, which this board does not have/)).toBeTruthy();
  });
});

// BeeverForge/beeverforge-panel#63, the core's #689: a board that was read and has no columns is
// answered as `columns: null` with the sentence that says what makes them. It is not a read that
// failed, and nothing can be placed on it.
describe("a board read with no columns", () => {
  const WHY = "acme's board has no columns, so no card can be placed on it — `beeverforge project init acme` creates them";
  const draw = async (board: BoardRead) => {
    server.board = board;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <WordsContext.Provider value={WORDS}>
          <BoardPage />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
    return screen.findByRole("status");
  };

  it("says the server's why, not that the board could not be read", async () => {
    const said = await draw({ project: "acme", board: true, columns: null, column_keys: null, pickup_column: null, backlog_column: null, cards: null, why: WHY });
    expect(said.textContent).toBe(WHY);
    expect(screen.queryByText(/could not be read/)).toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("still says a board it could not read could not be read", async () => {
    const said = await draw({ project: "acme", board: true, columns: null, cards: null });
    expect(said.textContent).toMatch(/^The board could not be read — this is not evidence that it is empty/);
  });
});

// After a move focus returns to the card once; a later poll does not pull it back, a second move does.
describe("focus after a move", () => {
  const CARDS = [{ ref: "7", title: "Seven", column: "To Do" }, { ref: "8", title: "Eight", column: "To Do" }];
  const card = (ref: string) => document.querySelector<HTMLElement>(`[data-card="${ref}"]`)!;

  it("returns to the moved card once, and again for a second move", async () => {
    server.board = { ...BOARD, cards: CARDS };
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <WordsContext.Provider value={WORDS}>
          <BoardPage />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
    await screen.findByRole("region", { name: "To Do, 2 cards" });
    // Moved by the keyboard once the server has said that this person may.
    await waitFor(() => expect(card("7").getAttribute("aria-roledescription")).toBe("draggable"));
    const before = card("7");
    fireEvent.keyDown(before, { key: "ArrowRight" });
    await screen.findByRole("region", { name: "Ready for Work, 1 cards" });
    await waitFor(() => expect(document.activeElement).toBe(card("7")));
    expect(card("7")).not.toBe(before);

    // A later poll that brings new data (card 8 renamed, card 7 still where it was moved) leaves
    // focus where the person put it.
    card("8").focus();
    const now = server.board as BoardRead;
    server.board = { ...now, cards: (now.cards ?? []).map((c) => (c.ref === "8" ? { ...c, title: "Eight renamed" } : c)) };
    await inAct(async () => {
      await client.invalidateQueries({ queryKey: ["board", "acme"] });
    });
    await waitFor(() => expect(card("8").textContent).toContain("Eight renamed"));
    expect(document.activeElement).toBe(card("8"));

    card("8").blur();
    fireEvent.keyDown(card("8"), { key: "ArrowRight" });
    await screen.findByRole("region", { name: "Ready for Work, 2 cards" });
    await waitFor(() => expect(document.activeElement).toBe(card("8")));
  });
});

describe("a board read by a credential for the product area alone", () => {
  const CARDS: BoardRead = { ...BOARD, cards: [{ ref: "7", title: "Seven", column: "Ready for Work", labels: [] }] };

  it("carries no write control: no New card, no drag handle, no keyboard move", async () => {
    server.scopes = ["product"];
    await open(CARDS);
    const card = await screen.findByRole("button", { name: /Seven/ });
    // Read-only is also what a pending whoami reads as: wait until it has been answered.
    await waitFor(() => expect(server.whoamis).toBeGreaterThan(0));
    await inAct(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
    expect(card.getAttribute("aria-roledescription")).toBeNull();
    expect(card.getAttribute("tabindex")).not.toBe("-1");
    fireEvent.keyDown(card, { key: "ArrowLeft" });
    await inAct(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getByRole("region", { name: /^Ready for Work, 1 cards/ })).toBeTruthy();
  });

  const PR = { ref: "#12", state: "open", readable: true, body: "b", diff: "", events: [], refused: "", can_merge_here: true };

  // The core keeps a pull request on the floor even for the product owner's read of a board
  // (`?pr=` is refused it): the drawer says so, asks nothing, and offers nothing (#247).
  it("asks for no pull request, says why, and offers no Merge button", async () => {
    server.scopes = ["product"];
    server.search = { pr: "12" };
    await open({ ...BOARD, pr: PR } as BoardRead, false);
    await screen.findByText(/This credential is for the product area, and a pull request is the floor's/);
    await inAct(() => new Promise((r) => setTimeout(r, 20)));
    expect(server.asked.filter((p) => p.includes("pr="))).toEqual([]);
    expect(screen.queryByRole("heading", { name: "Description" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
  });

  it("keeps the read controls", async () => {
    server.scopes = ["product"];
    await open(CARDS);
    expect(await screen.findByRole("button", { name: "Read again" })).toBeTruthy();
  });

  // BeeverForge/beeverforge-panel#435 (PARITY C13). The core's page heads this board "read only";
  // the panel says it and why, once the server has named the credential.
  it("says it is read only, and why", async () => {
    server.scopes = ["product"];
    await open(CARDS);
    expect((await screen.findByText(/^Read only/)).textContent).toBe("Read only — this sign-in is for the product, so the board is read here and not changed.");
  });

  it("opens a card in the board's own drawer, not on the product page", async () => {
    server.scopes = ["product"];
    await open(CARDS);
    await screen.findByText(/^Read only/);
    fireEvent.click(await screen.findByRole("button", { name: /Seven/ }));
    expect(server.navigated).toEqual([{ search: { card: "7" } }]);
  });

  it("is not said to a credential that may write when the credential is replaced by another", async () => {
    server.scopes = ["floor", "product"];
    server.board = BOARD;
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <WordsContext.Provider value={WORDS}>
          <BoardPage />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
    await screen.findByRole("button", { name: "New card" });
    server.scopes = ["floor"];
    await inAct(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    await waitFor(() => expect(server.whoamis).toBe(2));
    await inAct(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getByRole("button", { name: "New card" })).toBeTruthy();
    expect(screen.queryByText(/Read only/)).toBeNull();
  });

  it("is not said to a credential that may write, before or after the server names it", async () => {
    server.scopes = ["floor", "product"];
    await open(BOARD, false);
    expect(screen.queryByText(/Read only/)).toBeNull();
    await screen.findByRole("button", { name: "New card" });
    expect(screen.queryByText(/Read only/)).toBeNull();
  });

  it("still offers Merge to a credential that may write", async () => {
    server.scopes = ["floor", "product"];
    server.search = { pr: "12" };
    await open({ ...BOARD, pr: PR } as BoardRead, false);
    expect(await screen.findByRole("button", { name: "Merge" })).toBeTruthy();
  });

  it("still offers New card to a credential that may write", async () => {
    server.scopes = ["floor", "product"];
    await open(CARDS);
    expect(await screen.findByRole("button", { name: "New card" })).toBeTruthy();
  });
});

// BeeverForge/beeverforge-panel#302. A `whoami` that could not be read is said as a failure, with a
// way to ask again; the board is read only on no guess, either way. The core's page took it as an
// unscoped credential and drew every control; the panel does not.
describe("a board whose credential could not be read", () => {
  const CARDS: BoardRead = { ...BOARD, cards: [{ ref: "7", title: "Seven", column: "Ready for Work", labels: [] }] };
  const draw = () => {
    server.board = CARDS;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WordsContext.Provider value={WORDS}>
          <BoardPage />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
  };

  it("says so, and offers no write control", async () => {
    server.whoamiFails = true;
    draw();
    const said = await screen.findByText(/^Who you are could not be read \(the registry is locked\)/);
    expect(said.textContent).toContain("this board is read only");
    const card = await screen.findByRole("button", { name: /Seven/ });
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
    expect(card.getAttribute("aria-roledescription")).toBeNull();
    fireEvent.keyDown(card, { key: "ArrowRight" });
    await inAct(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getByRole("region", { name: /^Ready for Work, 1 cards/ })).toBeTruthy();
    // It is not the product-only sentence: nobody named this credential.
    expect(screen.queryByText(/^Read only/)).toBeNull();
  });

  it("reads again on request, and follows the scopes once it answers", async () => {
    server.whoamiFails = true;
    draw();
    const again = await screen.findByRole("button", { name: "Read who you are again" });
    server.whoamiFails = false;
    server.scopes = ["floor", "product"];
    fireEvent.click(again);
    expect(await screen.findByRole("button", { name: "New card" })).toBeTruthy();
    expect(screen.queryByText(/Who you are could not be read/)).toBeNull();
  });

  it("answered product-only: read only, and not said to have failed", async () => {
    server.scopes = ["product"];
    draw();
    await screen.findByText(/^Read only/);
    expect(screen.queryByText(/Who you are could not be read/)).toBeNull();
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
  });

  it("is not said while the read is still asked, and offers nothing meanwhile", async () => {
    server.scopes = ["floor", "product"];
    draw();
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
    expect(screen.queryByText(/Who you are could not be read/)).toBeNull();
    await screen.findByRole("button", { name: "New card" });
  });
});

// BeeverForge/beeverforge-panel#264. The tech lead is a button away from a line's board, for a
// credential the floor is open to.
describe("the line's tech lead from its board", () => {
  it("is offered to a credential that reads the floor, with how many of its questions wait", async () => {
    server.scopes = ["floor"];
    await open(BOARD);
    expect(await screen.findByRole("button", { name: "Tech lead 1 question waits on you" })).toBeTruthy();
  });

  it("is not offered to a credential for the product area alone", async () => {
    server.scopes = ["product"];
    await open(BOARD);
    await waitFor(() => expect(server.whoamis).toBeGreaterThan(0));
    await inAct(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.queryByRole("button", { name: /^Tech lead/ })).toBeNull();
  });
});
