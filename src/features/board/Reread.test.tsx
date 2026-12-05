// @vitest-environment jsdom
// A re-read of the board, a card or a pull request that fails says so, with the reason, over what
// was last read; the notice goes when a later read lands. The reason is shown as text, never markup.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { BoardPage } from "./BoardPage";
import { CardDrawer } from "./CardDrawer";
import { PrDrawer } from "./PrDrawer";

const server = vi.hoisted(() => ({ fails: null as string | null }));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      const url = new URL(path, "http://panel.invalid");
      if (url.pathname === "/api/v1/board/acme") {
        if (server.fails) throw new Error(server.fails);
        if (url.searchParams.get("pr")) return { board: true, pr: { ref: "#12", state: "open", body: "b", diff: "", events: [], refused: "" } };
        if (url.searchParams.get("card")) return { board: true, card: { ref: "#7", readable: true, title: "T", body: "", state: "open", open: true, comments: [], words: {} } };
        return { board: true, columns: ["To Do"], column_keys: ["backlog"], backlog_column: "To Do", cards: [] };
      }
      if (url.pathname === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
      if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false };
      return [];
    },
  };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({}),
}));

let client: QueryClient;
const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={client}>
    <WordsContext.Provider value={WORDS}>{ui}</WordsContext.Provider>
  </QueryClientProvider>
);
const reread = () => client.invalidateQueries({ queryKey: ["board", "acme"] });

beforeEach(() => {
  server.fails = null;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(cleanup);

const cases: [string, ReactNode, string][] = [
  ["board", <BoardPage key="b" />, "To Do, 0 cards"],
  ["card", <CardDrawer key="c" project="acme" cardRef="7" preview={false} onClose={() => {}} />, "Thread"],
  ["pull request", <PrDrawer key="p" project="acme" pr="12" onClose={() => {}} />, "Description"],
];

describe.each(cases)("a failed re-read of the %s", (_, ui, shown) => {
  const seen = () => screen.findByText(shown, { selector: "h3, section" }).catch(() => screen.findByRole("region", { name: shown }));

  it("says it could not be read, with the reason, over what was read", async () => {
    render(wrap(ui));
    await seen();
    server.fails = "the forge said 502";
    await reread();
    expect((await screen.findByText(/could not be read just now/)).textContent).toMatch(/could not be read.*the forge said 502/);
    await seen();
  });

  it("shows the reason as text, not markup", async () => {
    render(wrap(ui));
    await seen();
    server.fails = "<img src=x onerror=alert(1)>";
    await reread();
    const note = await screen.findByText(/could not be read just now/);
    expect(note.querySelector("img")).toBeNull();
    expect(note.textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("goes when a later read lands", async () => {
    render(wrap(ui));
    await seen();
    server.fails = "down";
    await reread();
    await screen.findByText(/could not be read just now/);
    server.fails = null;
    await reread();
    await waitFor(() => expect(screen.queryByText(/could not be read just now/)).toBeNull());
  });
});
