// @vitest-environment jsdom
// The board's own words about a project's columns: what each is for, from the server, and a queue
// the board does not have, said out loud.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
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
  return screen.findByRole("region", { name: "To Do, 0 cards" });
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
