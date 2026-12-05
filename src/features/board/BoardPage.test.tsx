// @vitest-environment jsdom
// The board's own words about a project's columns: what each is for, from the server, and a queue
// the board does not have, said out loud.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardRead } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { BoardPage } from "./BoardPage";

const server = vi.hoisted(() => ({ board: undefined as unknown }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => (path === "/api/v1/projects" ? [{ name: "acme" }] : server.board),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({}),
}));

const BOARD: BoardRead = {
  board: true,
  columns: ["To Do", "Ready for Work"],
  column_keys: ["backlog", "todo"],
  pickup_column: "Ready for Work",
  backlog_column: "To Do",
  cards: [],
};

const open = async (board: BoardRead) => {
  server.board = board;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WordsContext.Provider value={WORDS}>
        <BoardPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  return screen.findByRole("region", { name: /^To Do, \d+ cards$/ });
};

afterEach(cleanup);

describe("a project's board", () => {
  it("says what each column is for in the server's words", async () => {
    const column = await open(BOARD);
    expect(column.querySelector("header")?.getAttribute("title")).toBe(WORDS.stages.get("backlog"));
    expect(screen.queryByText(/which this board does not have/)).toBeNull();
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

  describe("filtering by label", () => {
    const CARDS = [
      { ref: "1", title: "Alpha", column: "To Do", labels: ["bug"] },
      { ref: "2", title: "Beta", column: "To Do", labels: ["ui", "bug"] },
      { ref: "3", title: "Gamma", column: "Ready for Work", labels: ["ui"] },
      { ref: "4", title: "Delta", column: "Ready for Work", labels: [] },
    ];
    const filter = () => screen.getByRole("group", { name: "Filter by label" });
    const shown = () => ["Alpha", "Beta", "Gamma", "Delta"].filter((t) => screen.queryByText(t));

    it("lists the labels on the cards and shows every card with none chosen", async () => {
      await open({ ...BOARD, cards: CARDS } as BoardRead);
      expect(within(filter()).getAllByRole("button", { pressed: false }).map((b) => b.textContent)).toEqual(["bug", "ui"]);
      expect(shown()).toEqual(["Alpha", "Beta", "Gamma", "Delta"]);
    });

    it("shows the cards carrying any chosen label in every column, keeping empty columns", async () => {
      await open({ ...BOARD, cards: CARDS } as BoardRead);
      fireEvent.click(within(filter()).getByRole("button", { name: "bug" }));
      expect(shown()).toEqual(["Alpha", "Beta"]);
      expect(screen.getByRole("region", { name: "Ready for Work, 0 cards" })).toBeTruthy();
      expect(within(filter()).getByRole("button", { name: "bug" }).getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(within(filter()).getByRole("button", { name: "ui" }));
      expect(shown()).toEqual(["Alpha", "Beta", "Gamma"]);
    });

    it("clears the filter in one action", async () => {
      await open({ ...BOARD, cards: CARDS } as BoardRead);
      fireEvent.click(within(filter()).getByRole("button", { name: "bug" }));
      fireEvent.click(within(filter()).getByRole("button", { name: "ui" }));
      fireEvent.click(screen.getByRole("button", { name: "Clear" }));
      expect(shown()).toEqual(["Alpha", "Beta", "Gamma", "Delta"]);
      expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    });
  });
});
