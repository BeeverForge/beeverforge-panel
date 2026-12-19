// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#268. The core's tests/test_the_product_owner_s_page.py:
// test_a_new_conversation_is_listed_before_its_first_message and
// test_only_one_s_own_kept_conversations_carry_a_menu. A conversation just started is listed first,
// marked as the one open, before its first message is stored, and offers no rename or delete until
// something was said in it. The page is the real one; the server lists only what was said.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductPage } from "./ProductPage";

const server = vi.hoisted(() => ({ sessions: [] as unknown[] | null }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => {
    if (name === "product_sessions") {
      if (server.sessions === null) throw new Error("the conversations could not be read");
      return { ok: true, message: "", data: { agent: "Nina", room: null, sessions: server.sessions } };
    }
    return { ok: true, message: "", data: {} };
  },
}));
/** The conversation's lines, told by the test: the page redraws as they come, as it does from its socket. */
const socket = vi.hoisted(() => ({ push: (_line: Record<string, unknown>) => {} }));
vi.mock("../../live/productSocket", async () => {
  const { useEffect, useState } = await import("react");
  return {
    newSession: () => "fresh9",
    useProductConversation: () => {
      const [turns, setTurns] = useState<Record<string, unknown>[]>([]);
      useEffect(() => {
        socket.push = (line) => setTurns((t) => [...t, line]);
      }, []);
      return { turns, presence: { state: "idle", ahead: 0 }, ready: true, earlier: "", refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {} };
    },
  };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "books" }),
}));

const KEPT = { session: "aaaa1", title: "Valor mensal", last: "Depende do plano.", last_ts: "2026-09-25T10:00:00+00:00" };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  Element.prototype.scrollTo = () => {};
  window.matchMedia = ((query: string) => ({ matches: /min-width/.test(query), media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1600 });
  server.sessions = [KEPT];
});
afterEach(cleanup);

async function started() {
  const rail = await opened();
  await within(rail).findByText("Valor mensal");
  fireEvent.click(within(rail).getByRole("button", { name: "New conversation" }));
  return rail;
}
async function opened() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProductPage />
    </QueryClientProvider>,
  );
  return screen.findByRole("complementary", { name: "Conversations" });
}
const entry = (rail: HTMLElement) => within(rail).getByRole("button", { name: /^New conversation\s*say something/ });

describe("a conversation just started", () => {
  it("is listed before its first message, marked as the one open, and the others are not", async () => {
    const rail = await started();
    expect(entry(rail).getAttribute("aria-current")).toBe("true");
    expect(within(rail).getByRole("button", { name: /Valor mensal/ }).hasAttribute("aria-current")).toBe(false);
    expect(within(rail).getByRole("button", { name: /Your first conversation/ }).hasAttribute("aria-current")).toBe(false);
    // First among the person's own, above the one the server lists.
    const own = within(rail).getAllByRole("button").map((b) => b.textContent ?? "");
    expect(own.findIndex((t) => /^New conversation\s*say something/.test(t))).toBeLessThan(own.findIndex((t) => t.startsWith("Valor mensal")));
  });

  it("offers no rename or delete until something was said in it, as a kept one does", async () => {
    const rail = await started();
    const row = entry(rail).closest("div")!;
    expect(within(row).queryByRole("button", { name: "Rename" })).toBeNull();
    expect(within(row).queryByRole("button", { name: "Delete" })).toBeNull();
    const kept = within(rail).getByRole("button", { name: /Valor mensal/ }).closest("div")!;
    expect(within(kept).getByRole("button", { name: "Rename" })).toBeTruthy();
    expect(within(kept).getByRole("button", { name: "Delete" })).toBeTruthy();
  });

  it("is not listed twice once the server lists it", async () => {
    server.sessions = [KEPT, { session: "fresh9", title: "Saying hello", last: "hi", last_ts: "2026-12-04T10:00:00+00:00" }];
    const rail = await started();
    expect(within(rail).queryByRole("button", { name: /^New conversation\s*say something/ })).toBeNull();
    expect(within(rail).getByRole("button", { name: /Saying hello/ }).getAttribute("aria-current")).toBe("true");
  });

  it("gives way to the server's row once something was said, though the list was first read before it was stored", async () => {
    const rail = await started();
    expect(entry(rail)).toBeTruthy();
    // The first line is sent and the list read again, but the server has not stored it yet; it has by the reply.
    act(() => socket.push({ id: "t1", role: "person", mine: true, actor: "ana", text: "hello", ts: "2026-12-04T10:00:00Z" }));
    server.sessions = [KEPT, { session: "fresh9", title: "Saying hello", last: "hello", last_ts: "2026-12-04T10:00:00+00:00" }];
    act(() => socket.push({ id: "t2", role: "agent", actor: "Nina", text: "Hi.", ts: "2026-12-04T10:00:05Z" }));
    const row = (await within(rail).findByRole("button", { name: /Saying hello/ })).closest("div")!;
    expect(within(rail).queryByRole("button", { name: /^New conversation\s*say something/ })).toBeNull();
    expect(within(row).getByRole("button", { name: "Rename" })).toBeTruthy();
  });
});

describe("when the conversations could not be read", () => {
  it("draws no entry and marks nothing as open: it is not known whether this one is listed", async () => {
    server.sessions = null;
    const rail = await opened();
    fireEvent.click(await within(rail).findByRole("button", { name: "New conversation" }));
    await waitFor(() => expect(within(rail).getByRole("button", { name: /Your first conversation/ })).toBeTruthy());
    expect(within(rail).queryByRole("button", { name: /^New conversation\s*say something/ })).toBeNull();
    expect(rail.querySelector("[aria-current]")).toBeNull();
  });
});
