// @vitest-environment jsdom
// An open card drawer follows the polled board: a comment added after it opened appears without
// reopening it, and with no `poll_seconds` the card is read once.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { CardDrawer } from "./CardDrawer";

const server = vi.hoisted(() => ({ poll: 1 as number | null, comments: [] as { author: string; body: string }[], cardReads: 0 }));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      const url = new URL(path, "http://panel.invalid");
      if (url.pathname === "/api/v1/board/acme") {
        if (url.searchParams.get("card")) {
          server.cardReads += 1;
          return { board: true, card: { ref: "#7", readable: true, title: "T", body: "", state: "open", open: true, comments: server.comments, words: {} } };
        }
        return { board: true, columns: ["To Do"], column_keys: ["backlog"], backlog_column: "To Do", cards: [], poll_seconds: server.poll };
      }
      if (url.pathname === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
      if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false };
      return [];
    },
  };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => async () => {},
}));

let client: QueryClient;
const open = () =>
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <CardDrawer project="acme" cardRef="7" preview={false} onClose={() => {}} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  server.poll = 1;
  server.comments = [];
  server.cardReads = 0;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(cleanup);

describe("an open card drawer and poll_seconds", () => {
  it("shows a comment added after it was opened, without closing", async () => {
    open();
    await screen.findByText("No comments yet.");
    server.comments = [{ author: "ana", body: "late news" }];
    expect(await screen.findByText("late news", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("Thread")).toBeTruthy();
  });

  it("keeps the same drawer body, and its scroll position, when a poll lands", async () => {
    server.comments = Array.from({ length: 40 }, (_, i) => ({ author: "ana", body: `note ${i}` }));
    open();
    await screen.findByText("note 39");
    const body = screen.getByText("Thread").closest("div") as HTMLElement;
    Object.defineProperty(body, "scrollTop", { value: 300, writable: true });
    server.comments = [...server.comments, { author: "ana", body: "late news" }];
    await screen.findByText("late news", {}, { timeout: 4000 });
    expect(screen.getByText("Thread").closest("div")).toBe(body);
    expect(body.isConnected).toBe(true);
    expect(body.scrollTop).toBe(300);
  });

  it("reads the card once when poll_seconds is unset", async () => {
    server.poll = null;
    open();
    await screen.findByText("No comments yet.");
    await new Promise((r) => setTimeout(r, 1500));
    expect(server.cardReads).toBe(1);
  });
});
