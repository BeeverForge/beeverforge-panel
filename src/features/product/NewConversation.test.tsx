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
import { mayDoAll } from "../../testing/mayDoAll";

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
/** The product open, and the number of the next conversation started: a draft outlives the page, as it
 *  does in a browser, so a test that leaves one has a product of its own. */
const page = vi.hoisted(() => ({ project: "books", minted: 9 }));
/** The conversation's lines, told by the test: the page redraws as they come, as it does from its socket. */
const socket = vi.hoisted(() => ({ push: (_line: Record<string, unknown>) => {} }));
vi.mock("../../live/productSocket", async () => {
  const { useEffect, useState } = await import("react");
  return {
    newSession: () => `fresh${page.minted++}`,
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
  useParams: () => ({ project: page.project }),
}));

const KEPT = { session: "aaaa1", title: "Valor mensal", last: "Depende do plano.", last_ts: "2026-09-25T10:00:00+00:00" };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  Element.prototype.scrollTo = () => {};
  window.matchMedia = ((query: string) => ({ matches: /min-width/.test(query), media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1600 });
  server.sessions = [KEPT];
  Object.assign(page, { project: "books", minted: 9 });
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
    <QueryClientProvider client={mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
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

// The server lists a conversation once something was said in it, so a draft in one just started had no
// way back once the person opened another.
describe("a conversation just started, left with a draft", () => {
  const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message Nina");
  const type = (value: string) => fireEvent.input(box(), { target: { value } });
  const start = (rail: HTMLElement) => fireEvent.click(within(rail).getByRole("button", { name: "New conversation" }));
  const toRoom = (rail: HTMLElement) => fireEvent.click(within(rail).getByRole("button", { name: /^# Project room/ }));
  /** The rows of the conversations the server does not list, as they read. */
  const rows = (rail: HTMLElement) => within(rail).getAllByRole("button", { name: /^New conversation\s*\S/ });
  const none = (rail: HTMLElement) => expect(within(rail).queryAllByRole("button", { name: /^New conversation\s*\S/ })).toEqual([]);

  it.each([
    ["the project room", toRoom],
    ["one the server lists", (rail: HTMLElement) => fireEvent.click(within(rail).getByRole("button", { name: /^Valor mensal/ }))],
  ])("stays in the list when the person opens %s, says its draft, and opening it shows the text", async (_other, leave) => {
    page.project = `kept-${_other}`;
    const rail = await started();
    type("Can the export\nhold the prices?");
    leave(rail);
    expect(box().value).toBe("");
    const [row, ...others] = rows(rail);
    expect(others).toEqual([]);
    expect(row!.textContent).toBe("New conversationDraft: Can the export\nhold the prices?");
    expect(row!.hasAttribute("aria-current")).toBe(false);
    fireEvent.click(row!);
    expect(box().value).toBe("Can the export\nhold the prices?");
    expect(entry(rail).getAttribute("aria-current")).toBe("true");
  });

  it("is a row of its own beside another one started after it, the last begun first", async () => {
    page.project = "two";
    const rail = await started();
    type("first draft");
    start(rail);
    expect(rows(rail).map((r) => r.textContent)).toEqual(["New conversationsay something to start it", "New conversationDraft: first draft"]);
    type("second draft");
    toRoom(rail);
    expect(rows(rail).map((r) => r.textContent)).toEqual(["New conversationDraft: second draft", "New conversationDraft: first draft"]);
    fireEvent.click(rows(rail)[1]!);
    expect(box().value).toBe("first draft");
  });

  it.each([
    ["nothing was typed in it", () => {}],
    ["only blanks were typed in it", () => type("  \n ")],
    ["its draft was cleared", () => (type("half a thought"), type(""))],
    ["its draft was sent", () => (type("half a thought"), fireEvent.keyDown(box(), { key: "Enter" }))],
  ])("leaves the list when another is opened and %s", async (what, write) => {
    page.project = `gone-${what}`;
    const rail = await started();
    write();
    expect(entry(rail)).toBeTruthy();
    toRoom(rail);
    none(rail);
  });

  it("is of its own product: another one's list does not hold it", async () => {
    page.project = "mine";
    const rail = await started();
    type("half a thought");
    toRoom(rail);
    expect(rows(rail)).toHaveLength(1);
    cleanup();
    page.project = "other";
    const there = await opened();
    await within(there).findByText("Valor mensal");
    none(there);
  });

  it("gives way to the server's row, once the server lists it", async () => {
    page.project = "listed";
    server.sessions = [KEPT, { session: "fresh9", title: "Saying hello", last: "hi", last_ts: "2026-12-04T10:00:00+00:00" }];
    const rail = await started();
    type("half a thought");
    toRoom(rail);
    none(rail);
    fireEvent.click(within(rail).getByRole("button", { name: /^Saying hello/ }));
    expect(box().value).toBe("half a thought");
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
