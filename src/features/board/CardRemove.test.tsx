// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#372, held for #15. The core's tests/test_a_card_nobody_started_can_be_closed_and_removed.py:
// a card nobody has started can be closed, and removed, from the card itself, and the two are not
// the same row: Remove writes `card_remove` (the tracker decides what removing means) and Close
// writes `card_close`, each with the reason the person gave.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { BoardPage } from "./BoardPage";

const server = vi.hoisted(() => ({ acts: [] as { name: string; params: Record<string, unknown> }[] }));

vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    const url = new URL(path, "http://panel.invalid");
    if (url.pathname === "/api/v1/board/acme") {
      return { board: true, card: { ref: "#7", readable: true, title: "Card 7", body: "", state: "open", open: true, started: false, removes: true, comments: [], words: {} } };
    }
    if (url.pathname === "/api/v1/version") return { version: "1" };
    if (url.pathname === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
    if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false };
    return [];
  },
}));
vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, unknown>) => {
    server.acts.push({ name, params });
    return { ok: true, message: "done" };
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({ card: "7" }),
}));

const writes = () => server.acts.filter((a) => a.name.startsWith("card_") && a.name !== "card_check");

async function answer(button: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WordsContext.Provider value={WORDS}>
        <BoardPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: button }));
  fireEvent.change(await screen.findByLabelText(/^Why/), { target: { value: "  filed twice  " } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(writes()).toHaveLength(1));
}

beforeEach(() => {
  server.acts.length = 0;
});
afterEach(cleanup);

describe("a card nobody started", () => {
  it("is removed with card_remove, and the reason the person gave", async () => {
    await answer("Remove from the board");
    expect(writes()[0]).toEqual({ name: "card_remove", params: { project: "acme", issue: "7", reason: "filed twice" } });
  });

  it("is closed with card_close, not removed", async () => {
    await answer("Close card");
    expect(writes()[0]).toEqual({ name: "card_close", params: { project: "acme", issue: "7", reason: "filed twice" } });
  });
});
