// @vitest-environment jsdom
// The thread follows a new message only when the reader was already at its end, and loading
// earlier messages keeps the message the reader was looking at where it was.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductPage } from "./ProductPage";

const chat = vi.hoisted(() => ({ turns: [] as { id: string; who: string; speaker: string; text: string; ts: string; mine: boolean }[] }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({ act: async () => ({ ok: true, message: "", data: {} }) }));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ turns: chat.turns, presence: { state: "idle" }, ready: true, earlier: "x", refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {}, note: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

const turn = (id: string) => ({ id, who: "person", speaker: "you", text: id, ts: "2026-12-04T10:00:00Z", mine: true });
const page = () => (
  <QueryClientProvider client={client}>
    <ProductPage />
  </QueryClientProvider>
);
const client = new QueryClient();

// jsdom has no layout: the thread is 1000 tall, shows 100, and grows 100 per message.
let height = 0;
let tops = new WeakMap<Element, number>();
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  tops = new WeakMap();
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 100 });
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => height });
  Object.defineProperty(HTMLElement.prototype, "scrollTop", { configurable: true, get() { return tops.get(this) ?? 0; }, set(v: number) { tops.set(this, v); } });
  Element.prototype.scrollTo = function (o: unknown) {
    tops.set(this, (o as { top: number }).top);
  };
});
afterEach(cleanup);

const mount = (ids: string[]) => {
  chat.turns = ids.map(turn);
  height = ids.length * 100;
  const view = render(page());
  const el = view.container.querySelector('[aria-live="polite"]') as HTMLElement;
  return { view, el };
};
const grow = (view: ReturnType<typeof render>, ids: string[]) => {
  chat.turns = ids.map(turn);
  height = ids.length * 100;
  act(() => view.rerender(page()));
};

describe("the thread's position", () => {
  it("follows a new message when the reader was at the end", () => {
    const { view, el } = mount(["a", "b", "c"]);
    tops.set(el, 200);
    act(() => void el.dispatchEvent(new Event("scroll")));
    grow(view, ["a", "b", "c", "d"]);
    expect(el.scrollTop).toBe(400);
  });

  it("stays where it is when the reader had scrolled up", () => {
    const { view, el } = mount(["a", "b", "c"]);
    tops.set(el, 50);
    act(() => void el.dispatchEvent(new Event("scroll")));
    grow(view, ["a", "b", "c", "d"]);
    expect(el.scrollTop).toBe(50);
  });

  it("keeps the visible message in place when earlier ones are put before it", () => {
    const { view, el } = mount(["c", "d", "e"]);
    tops.set(el, 50);
    act(() => void el.dispatchEvent(new Event("scroll")));
    grow(view, ["a", "b", "c", "d", "e"]);
    expect(el.scrollTop).toBe(250);
  });
});
