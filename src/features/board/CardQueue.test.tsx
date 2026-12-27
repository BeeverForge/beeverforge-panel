// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#32. A person queues a card from its drawer, by a named action that
// says where the card goes and that the factory may start it; they can cancel, and a refusal is
// shown as one.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { BoardPage } from "./BoardPage";

const server = vi.hoisted(() => ({ card: {} as Record<string, unknown>, column: "Backlog", moves: [] as unknown[], refuse: "", scopes: undefined as string[] | undefined }));

vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    const url = new URL(path, "http://panel.invalid");
    if (url.pathname === "/api/v1/board/acme") {
      const base = {
        board: true,
        columns: ["Backlog", "TO-DO", "Done"],
        column_keys: ["backlog", "todo", "done"],
        pickup_column: "TO-DO",
        backlog_column: "Backlog",
        cards: [{ ref: "7", title: "Card 7", column: server.column }],
      };
      if (url.search.includes("card")) return { ...base, card: { ref: "7", readable: true, title: "Card 7", body: "", state: "open", open: true, comments: [], words: {}, ...server.card } };
      return base;
    }
    if (url.pathname === "/api/v1/whoami") return { id: "me", scopes: server.scopes };
    if (url.pathname === "/api/v1/version") return { version: "1" };
    if (url.pathname === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
    if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false };
    return [];
  },
}));
vi.mock("../../api/actions", () => ({
  act: (name: string, params: unknown) => {
    if (name !== "card_move") return Promise.resolve({ ok: true, message: "" });
    server.moves.push(params);
    if (server.refuse) return Promise.reject(new Error(server.refuse));
    server.column = (params as { column: string }).column;
    return Promise.resolve({ ok: true, message: "moved" });
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({ card: "7" }),
}));

async function open(card: Record<string, unknown> = {}) {
  server.card = card;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <BoardPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: /^#7 — Card 7$/ });
  // Drawn with the others, once the server has said that this person may change the board.
  if (!server.scopes || server.scopes.includes("floor")) await screen.findByLabelText("Comment on #7");
}
beforeEach(() => Object.assign(server, { column: "Backlog", moves: [], refuse: "", scopes: undefined }));
afterEach(cleanup);

const queueButton = () => screen.queryByRole("button", { name: /^Add to TO-DO/ });

describe("queueing a card from its drawer", () => {
  it("offers a named action on an open Backlog card", async () => {
    await open();
    await waitFor(() => expect(queueButton()).not.toBeNull());
  });

  it("is absent for a read-only credential and present for a floor credential", async () => {
    server.scopes = ["product"];
    await open();
    await screen.findByText(/In Backlog/);
    await screen.findByText("Thread");
    // A read-only board (#11) draws no write control in the drawer, the queue's included.
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(queueButton()).toBeNull();
    cleanup();
    server.scopes = ["floor", "product"];
    await open();
    await waitFor(() => expect(queueButton()).not.toBeNull());
  });

  it("offers nothing on a card a job has started, a closed card, or one already in the queue", async () => {
    await open({ started: true });
    await screen.findByText(/A job has started this card/);
    expect(queueButton()).toBeNull();
    cleanup();
    await open({ open: false, state: "closed" });
    expect(queueButton()).toBeNull();
    cleanup();
    server.column = "TO-DO";
    await open();
    await screen.findByText(/In TO-DO/);
    expect(queueButton()).toBeNull();
  });

  it("names the destination and that the factory may start it, and cancelling moves nothing", async () => {
    await open();
    await waitFor(() => expect(queueButton()).not.toBeNull());
    fireEvent.click(queueButton()!);
    const ask = await screen.findByRole("dialog", { name: /TO-DO/ });
    expect(within(ask).getByText(/may start/i)).toBeTruthy();
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /TO-DO/ })).toBeNull());
    expect(server.moves).toEqual([]);
    expect(queueButton()).not.toBeNull();
  });

  it("moves the card on confirmation and says which column it is in", async () => {
    await open();
    await waitFor(() => expect(queueButton()).not.toBeNull());
    fireEvent.click(queueButton()!);
    fireEvent.click(within(await screen.findByRole("dialog", { name: /TO-DO/ })).getByRole("button", { name: /^Add to TO-DO/ }));
    await waitFor(() => expect(server.moves).toEqual([{ project: "acme", issue: "7", column: "TO-DO" }]));
    const status = await screen.findByText(/In TO-DO/);
    expect(status.closest("[role=status]")).not.toBeNull();
    expect(queueButton()).toBeNull();
  });

  it("shows a refusal as a refusal, and the card stays where it was", async () => {
    server.refuse = "you may only read this board";
    await open();
    await waitFor(() => expect(queueButton()).not.toBeNull());
    fireEvent.click(queueButton()!);
    fireEvent.click(within(await screen.findByRole("dialog", { name: /TO-DO/ })).getByRole("button", { name: /^Add to TO-DO/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/you may only read this board/);
    expect(alert.textContent).toMatch(/Backlog/);
    expect(screen.queryByText(/In TO-DO/)).toBeNull();
  });
});
