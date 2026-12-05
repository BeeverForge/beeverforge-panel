// @vitest-environment jsdom
// REQ-0001: choose labels to filter the cards in every column; display only.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardRead } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { BoardPage } from "./BoardPage";

const server = vi.hoisted(() => ({ board: undefined as unknown, posts: 0, project: "acme" }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => (path === "/api/v1/projects" ? [{ name: "acme" }] : server.board),
  post: async () => {
    server.posts++;
    return {};
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useNavigate: () => async () => {},
  useParams: () => ({ project: server.project }),
  useSearch: () => ({}),
}));

const BOARD = {
  board: true,
  columns: ["To Do", "Ready for Work", "Done"],
  column_keys: ["backlog", "todo", "done"],
  pickup_column: "Ready for Work",
  backlog_column: "To Do",
  cards: [
    { ref: "1", title: "Alpha", column: "To Do", labels: ["bug"] },
    { ref: "2", title: "Beta", column: "To Do", labels: ["ui"] },
    { ref: "3", title: "Gamma", column: "Ready for Work", labels: ["bug", "ui"] },
    { ref: "4", title: "Delta", column: "Ready for Work", labels: [] },
  ],
} as unknown as BoardRead;

const open = async () => {
  server.board = BOARD;
  server.posts = 0;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WordsContext.Provider value={WORDS}>
        <BoardPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByText("Alpha");
};
const filter = () => screen.getByRole("group", { name: "Filter by label" });
const choose = (name: string) => fireEvent.click(within(filter()).getByRole("button", { name }));
const shown = () => screen.queryAllByText(/^(Alpha|Beta|Gamma|Delta)$/).map((e) => e.textContent);

afterEach(() => {
  cleanup();
  localStorage.clear();
  server.project = "acme";
});

describe("filtering the board by label", () => {
  it("lists the labels on the cards, and shows every card with none chosen", async () => {
    await open();
    const names = within(filter()).getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["bug", "ui"]);
    expect(shown()).toEqual(["Alpha", "Beta", "Gamma", "Delta"]);
  });

  it("shows only cards with the chosen label, keeping empty columns", async () => {
    await open();
    choose("bug");
    expect(shown()).toEqual(["Alpha", "Gamma"]);
    expect(screen.getByRole("region", { name: "Done, 0 cards" })).toBeTruthy();
    expect(within(filter()).getByRole("button", { name: "bug" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(filter()).getByRole("button", { name: "ui" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("shows cards carrying ANY of several chosen labels", async () => {
    await open();
    choose("bug");
    choose("ui");
    expect(shown()).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("choosing a chosen label again unchooses it; one action clears all", async () => {
    await open();
    choose("bug");
    choose("bug");
    expect(shown()).toHaveLength(4);
    choose("bug");
    choose("ui");
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(shown()).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Clear filter" })).toBeNull();
    expect(server.posts).toBe(0);
  });

  it("draws a column whose cards the filter hid, and says so rather than that it is empty", async () => {
    server.board = { ...BOARD, cards: [...BOARD.cards!, { ref: "5", title: "Eps", column: "Ready for Work", labels: ["ui"] }].filter((c) => c.ref !== "3" && c.ref !== "4") };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <WordsContext.Provider value={WORDS}>
          <BoardPage />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
    await screen.findByText("Alpha");
    choose("bug");
    const col = screen.getByRole("region", { name: /^Ready for Work, 1 cards, none shown/ });
    expect(within(col).getByText("No card in this column carries the chosen labels")).toBeTruthy();
    expect(within(col).queryByText(/nothing to take/)).toBeNull();
  });
});

describe("column header counts", () => {
  const count = (col: string) => within(screen.getByRole("heading", { name: col }).parentElement!).getByText(/^\d+\/\d+$/).textContent;
  it("shows displayed over total, equal when nothing is chosen, 0/total when none match, and follows the choice", async () => {
    await open();
    expect([count("To Do"), count("Ready for Work"), count("Done")]).toEqual(["2/2", "2/2", "0/0"]);
    choose("bug");
    expect([count("To Do"), count("Ready for Work"), count("Done")]).toEqual(["1/2", "1/2", "0/0"]);
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(count("To Do")).toBe("2/2");
  });
  it("shows 0/total when the filter hides every card of a column", async () => {
    server.board = { ...BOARD, cards: BOARD.cards!.filter((c) => c.ref !== "3") };
    render(<QueryClientProvider client={new QueryClient()}><WordsContext.Provider value={WORDS}><BoardPage /></WordsContext.Provider></QueryClientProvider>);
    await screen.findByText("Alpha");
    choose("bug");
    expect(count("Ready for Work")).toBe("0/1");
    expect(count("To Do")).toBe("1/2");
  });
});

describe("remembering the chosen labels", () => {
  it("applies the same labels when the person leaves the Board and returns", async () => {
    await open();
    choose("bug");
    cleanup();
    await open();
    expect(shown()).toEqual(["Alpha", "Gamma"]);
    expect(within(filter()).getByRole("button", { name: "bug" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the filter per project", async () => {
    await open();
    choose("bug");
    cleanup();
    server.project = "other";
    await open();
    expect(shown()).toHaveLength(4);
    cleanup();
    server.project = "acme";
    await open();
    expect(shown()).toEqual(["Alpha", "Gamma"]);
  });

  it("drops a remembered label no card carries, silently, and forgets it", async () => {
    await open();
    choose("bug");
    cleanup();
    server.board = { ...BOARD, cards: BOARD.cards!.filter((c) => c.ref === "2") };
    render(<QueryClientProvider client={new QueryClient()}><WordsContext.Provider value={WORDS}><BoardPage /></WordsContext.Provider></QueryClientProvider>);
    await screen.findByText("Beta");
    expect(within(filter()).getByRole("button", { name: "ui" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("button", { name: "Clear filter" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("clearing the filter removes what is remembered, so the next visit is the full Board", async () => {
    await open();
    choose("bug");
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(localStorage.length).toBe(0);
    cleanup();
    await open();
    expect(shown()).toHaveLength(4);
  });

  it("ignores a malformed memory", async () => {
    localStorage.setItem("bf.board.labels.acme", "{not json");
    await open();
    expect(shown()).toHaveLength(4);
  });
});
