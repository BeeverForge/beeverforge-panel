// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#88. A card offers what the server accepts: product-role cards
// offer no Edit or Reopen (a closed one says where to ask), Remove shows exactly when the card is
// open and not started, and a started card says to use the thread.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { BoardPage } from "./BoardPage";

const server = vi.hoisted(() => ({ card: {} as Record<string, unknown> }));

vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    const url = new URL(path, "http://panel.invalid");
    if (url.pathname === "/api/v1/board/acme") {
      return { board: true, card: { ref: "#7", readable: true, title: "Card 7", body: "", state: "open", open: true, comments: [], words: {}, ...server.card } };
    }
    if (url.pathname === "/api/v1/version") return { version: "1" };
    if (url.pathname === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
    if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false };
    return [];
  },
}));
vi.mock("../../api/actions", () => ({ act: () => Promise.resolve({ ok: true, message: "" }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({ card: "7" }),
}));

async function open(card: Record<string, unknown>) {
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
  await screen.findByLabelText("Comment on #7");
}
const has = (name: string) => screen.queryByRole("button", { name }) !== null;
afterEach(cleanup);

describe("a product-role card", () => {
  it("offers no Edit", async () => {
    await open({ opened_by_product: "acme", started: false, removes: true });
    expect(has("Edit")).toBe(false);
  });
  it("closed offers no Reopen and says where to ask", async () => {
    await open({ opened_by_product: "acme", open: false, state: "closed" });
    expect(has("Reopen")).toBe(false);
    expect(screen.getByText(/ask .*product/i)).toBeTruthy();
  });
});

describe("a card nobody product-opened", () => {
  it("closed still offers Reopen", async () => {
    await open({ open: false, state: "closed" });
    expect(has("Reopen")).toBe(true);
  });
  it("open and unstarted offers Edit", async () => {
    await open({ started: false });
    expect(has("Edit")).toBe(true);
  });
});

describe("Remove", () => {
  it("shows on an open unstarted card even when the tracker only closes", async () => {
    await open({ started: false, removes: false });
    expect(has("Remove from the board")).toBe(true);
  });
  it("is absent on a started card even when the tracker removes", async () => {
    await open({ started: true, removes: true });
    expect(has("Remove from the board")).toBe(false);
  });
  it("is absent on a closed card", async () => {
    await open({ open: false, state: "closed", started: false, removes: true });
    expect(has("Remove from the board")).toBe(false);
  });
});

describe("a started card", () => {
  it("says to use the thread", async () => {
    await open({ started: true });
    expect(screen.getByText(/say it on the thread/i)).toBeTruthy();
  });
  it("an unstarted card does not", async () => {
    await open({ started: false });
    expect(screen.queryByText(/say it on the thread/i)).toBeNull();
  });
});
