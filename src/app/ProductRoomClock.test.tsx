// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#269. The core's tests/test_the_panel_is_a_chat.py:
// test_the_product_page_boots_as_the_product_page_for_an_operator_too. For an operator (a credential
// that reads the floor too), the product room polls nothing on the floor's behalf: the shell's
// narration read is on no clock there, and on its 30 s clock on a floor page. The router, the shell,
// the live provider and the pages are the real ones; what the page asks is recorded at the browser's
// own door (fetch).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

beforeAll(async () => {
  await Promise.all([import("../features/product/ProductPage"), import("../features/floor/FloorPage")]);
}, 120_000);
vi.setConfig({ testTimeout: 30_000 });

const asked: string[] = [];
const NARRATION = "/api/v1/coordinator/messages";

class Source {
  constructor(url: string | URL) {
    asked.push(String(url));
  }
  readyState = 0;
  onopen = null;
  onmessage = null;
  onerror = null;
  addEventListener() {}
  close() {}
}
class Socket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  constructor(url: string | URL) {
    asked.push(String(url));
  }
  readyState = 0;
  onopen = null;
  onmessage = null;
  onclose = null;
  onerror = null;
  send() {}
  close() {}
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
async function answer(address: string): Promise<Response> {
  const path = new URL(address, "http://panel.invalid").pathname;
  if (path === "/api/v1/whoami") return json({ id: "ana", display: "Ana", scopes: ["floor", "product"], logout: null });
  if (path === "/api/v1/projects") return json([{ name: "borea", enabled: true }]);
  if (path === "/api/v1/product/projects") return json([{ name: "borea" }]);
  if (path === "/api/v1/temporal/jobs") return json({ connected: true, jobs: [] });
  if (path === "/api/v1/floor" || path.startsWith("/api/v1/floor/")) return json({ word: "Armed", clause: "nothing is running", level: "ok", per_project: {} });
  if (["/api/v1/inbox", NARRATION, "/api/v1/jobs"].includes(path)) return json([]);
  if (path === "/api/act/product_agenda") return json({ ok: true, message: "", data: { items: [] } });
  if (path.startsWith("/api/act/")) return json({ ok: true, message: "", data: {} });
  return json({});
}

let client: QueryClient;
async function open(address: string) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [address] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <LiveProvider>
          <RouterProvider router={router} />
        </LiveProvider>
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  // The narration's first read is the page's opening, not a clock.
  await waitFor(() => expect(asked.filter((a) => a === NARRATION)).toHaveLength(1), { timeout: 15_000 });
  await act(() => new Promise((r) => setTimeout(r, 100)));
}
const narrationReads = () => asked.filter((a) => a === NARRATION).length;

beforeEach(() => {
  // Installed before the page opens, so the read's interval is scheduled on the page's clock.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  asked.length = 0;
  localStorage.clear();
  localStorage.setItem("bf.prod.panel", "");
  vi.stubGlobal("fetch", vi.fn((address: string) => (asked.push(address), answer(address))));
  vi.stubGlobal("EventSource", Source);
  vi.stubGlobal("WebSocket", Socket);
  window.scrollTo = () => {};
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the tech lead's narration, read by an operator", () => {
  it("is read on no clock in the product room", async () => {
    await open("/p/borea/product");
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(narrationReads(), "the product room read the narration on a clock").toBe(1);
  });

  it("is read on its 30 s clock on a floor page", async () => {
    await open("/");
    await act(() => vi.advanceTimersByTimeAsync(95_000));
    expect(narrationReads()).toBeGreaterThanOrEqual(3);
  });
});
