// @vitest-environment jsdom
// An open pull request's drawer follows the polled board as a card's does (`DrawerPoll.test.tsx`):
// its merge state changes without reopening it, it keeps what it shows until the answer lands, it
// reads once with no `poll_seconds`, and a closed drawer reads nothing more.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrDrawer } from "./PrDrawer";

const server = vi.hoisted(() => ({ poll: 1 as number | null, body: "first", prReads: 0, slow: null as null | Promise<void> }));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      const url = new URL(path, "http://panel.invalid");
      if (url.pathname !== "/api/v1/board/acme") return [];
      if (url.searchParams.get("pr")) {
        server.prReads += 1;
        const body = server.body;
        if (server.slow && server.prReads > 1) await server.slow;
        return { board: true, pr: { ref: "#12", state: "open", readable: true, body, diff: "", events: [], refused: "", can_merge_here: false } };
      }
      return { board: true, columns: ["To Do"], column_keys: ["backlog"], backlog_column: "To Do", cards: [], poll_seconds: server.poll };
    },
  };
});

let client: QueryClient;
const open = () =>
  render(
    <QueryClientProvider client={client}>
      <PrDrawer project="acme" pr="12" onClose={() => {}} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  server.poll = 1;
  server.body = "first";
  server.prReads = 0;
  server.slow = null;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(cleanup);

describe("an open pull request drawer and poll_seconds", () => {
  it("shows what changed on the pull request after it was opened, without closing", async () => {
    open();
    await screen.findByText("first");
    server.body = "second";
    expect(await screen.findByText("second", {}, { timeout: 4000 })).toBeTruthy();
  });

  it("keeps what it shows while a read is still on its way", async () => {
    let land!: () => void;
    server.slow = new Promise<void>((r) => (land = r));
    open();
    await screen.findByText("first");
    server.body = "second";
    const before = server.prReads;
    await vi.waitFor(() => expect(server.prReads).toBeGreaterThan(before), { timeout: 4000 });
    expect(screen.getByText("first")).toBeTruthy();
    expect(screen.queryByText("This pull request could not be read.")).toBeNull();
    land();
    expect(await screen.findByText("second")).toBeTruthy();
  });

  it("reads the pull request once when poll_seconds is unset", async () => {
    server.poll = null;
    open();
    await screen.findByText("first");
    await new Promise((r) => setTimeout(r, 1500));
    expect(server.prReads).toBe(1);
  });

  it("reads the pull request once when poll_seconds is zero", async () => {
    server.poll = 0;
    open();
    await screen.findByText("first");
    await new Promise((r) => setTimeout(r, 1500));
    expect(server.prReads).toBe(1);
  });

  it("reads nothing more once it is closed", async () => {
    const view = open();
    await screen.findByText("first");
    view.unmount();
    const after = server.prReads;
    await new Promise((r) => setTimeout(r, 2500));
    expect(server.prReads).toBe(after);
  });
});
