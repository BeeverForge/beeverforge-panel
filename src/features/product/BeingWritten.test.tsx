// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#317. The answer is drawn as it is written: what the role is doing,
// then its words, with a caret. The person reads, scrolls and writes meanwhile, a pill brings them
// back to the newest, and a screen reader is told the answer once, when it lands.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductPage } from "./ProductPage";

interface Line { id: string; who: string; speaker: string; text: string; ts: string; mine: boolean }
const chat = vi.hoisted(() => ({
  turns: [] as Line[],
  writing: null as { turn: string; text: string } | null,
  presence: { state: "idle", ahead: 0 } as { state: string; ahead: number; stage?: string },
  staged: null as { token: string; approve: string; reject: string } | null,
  said: [] as string[],
}));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({ act: async (name: string) => ({ ok: true, message: "", data: name === "product_sessions" ? { sessions: [], agent: "Nina" } : {} }) }));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ ...chat, ready: true, earlier: "", refusal: "", setStaged: () => {}, say: (text: string) => (chat.said.push(text), true), loadEarlier: () => {}, note: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

const line = (id: string, who: "person" | "agent" = "person", text = id): Line => ({ id, who, speaker: "you", text, ts: "2026-12-23T10:00:00Z", mine: who === "person" });
const thinking = { state: "thinking", ahead: 0, stage: "reading the board" };

let client: QueryClient;
let view: ReturnType<typeof render>;
const page = () => (
  <QueryClientProvider client={client}>
    <ProductPage />
  </QueryClientProvider>
);
const open = async () => {
  view = render(page());
  await screen.findByText("with Nina");
};
/** What the server said next. */
const next = (change: Partial<typeof chat>) => {
  Object.assign(chat, change);
  act(() => view.rerender(page()));
};
const log = () => screen.getByRole("log", { name: "Conversation with Nina" });
const answer = () => document.querySelector<HTMLElement>('[data-who="writing"]');
const lines = () => [...log().querySelectorAll('[data-who="agent"], [data-who="me"]')].map((el) => el.querySelector("p")?.textContent);
const caret = () => answer()?.querySelector("span[aria-hidden='true']") ?? null;
const pill = () => screen.queryByRole("button", { name: /Jump to the newest/ });

// jsdom has no layout: the thread shows 100 of what it holds, which is `height`.
let height = 1000;
let tops = new WeakMap<Element, number>();
let moves: { top: number; behavior?: string }[] = [];
beforeEach(() => {
  client = new QueryClient();
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  Object.assign(chat, { turns: [line("q1")], writing: null, presence: { state: "idle", ahead: 0 }, staged: null, said: [] });
  height = 1000;
  tops = new WeakMap();
  moves = [];
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 100 });
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => height });
  Object.defineProperty(HTMLElement.prototype, "scrollTop", { configurable: true, get() { return tops.get(this) ?? 0; }, set(v: number) { tops.set(this, v); } });
  Element.prototype.scrollTo = function (o: unknown) {
    moves.push(o as { top: number });
    tops.set(this, (o as { top: number }).top - 100);
  };
});
afterEach(cleanup);

/** The reader's own scroll, to `top`. */
const scroll = (top: number) => {
  tops.set(log(), top);
  fireEvent.wheel(log());
  fireEvent.scroll(log());
};

describe("the answer being written", () => {
  it("says what the role is doing until its first words, then the words as they come, with a caret", async () => {
    await open();
    expect(answer()).toBeNull();
    next({ presence: thinking });
    expect(answer()!.textContent).toContain("Nina is reading the board");
    expect(caret()?.parentElement?.textContent, "the dots are the stage line's").toContain("reading the board");
    next({ writing: { turn: "q1", text: "The export is **being" } });
    expect(answer()!.textContent).toContain("The export is **being");
    expect(answer()!.textContent).not.toContain("reading the board");
    next({ writing: { turn: "q1", text: "The export is **being built** on\n\n- one" } });
    expect(within(answer()!).getByText("being built").tagName).toBe("STRONG");
    expect(caret()!.parentElement!.tagName).toBe("LI");
  });

  it("is no line of the conversation, and the answer that lands takes its place, once", async () => {
    await open();
    next({ presence: thinking, writing: { turn: "q1", text: "The export" } });
    expect(lines()).toEqual(["q1"]);
    next({ presence: { state: "idle", ahead: 0 }, writing: null, turns: [line("q1"), line("r1", "agent", "The export is built.")] });
    expect(answer()).toBeNull();
    expect(lines()).toEqual(["q1", "The export is built."]);
  });

  it("is busy and tells a screen reader nothing of its own, inside a log that says each line as it lands", async () => {
    await open();
    next({ presence: thinking, writing: { turn: "q1", text: "The export" } });
    expect(log().getAttribute("aria-live")).toBe("polite");
    expect(log().contains(answer())).toBe(true);
    expect(answer()!.getAttribute("aria-busy")).toBe("true");
    expect(answer()!.getAttribute("aria-live")).toBe("off");
    // one element says what the role is doing, and it is not this one
    expect(within(answer()!).queryByRole("status")).toBeNull();
    next({ presence: { state: "idle", ahead: 0 }, writing: null, turns: [line("q1"), line("r1", "agent", "Built.")] });
    expect(log().querySelector("[aria-busy], [aria-live]")).toBeNull();
  });

  it("is read while a message of the person's waits behind it", async () => {
    await open();
    next({ presence: { ...thinking, ahead: 1 }, writing: { turn: "q1", text: "The export" }, turns: [line("q1"), line("q2")] });
    expect(answer()!.textContent).toContain("The export");
  });

  it("keeps what was read when the connection drops, still, and says it is not finished", async () => {
    await open();
    next({ presence: thinking, writing: { turn: "q1", text: "The export" } });
    next({ presence: { state: "connecting", ahead: 0 } });
    expect(answer()!.textContent).toContain("The export");
    expect(answer()!.textContent).toContain("not finished");
    expect(caret()).toBeNull();
  });

  it("leaves out the role's signature, as the answer does", async () => {
    await open();
    next({ presence: thinking, writing: { turn: "q1", text: "The export is built.\n\n— Nina" } });
    expect(answer()!.textContent).not.toContain("— Nina");
  });
});

describe("while an answer is written, the person", () => {
  it("writes and sends", async () => {
    await open();
    next({ presence: thinking, writing: { turn: "q1", text: "The export" } });
    const box = screen.getByLabelText<HTMLTextAreaElement>("Message Nina");
    expect(box.disabled).toBe(false);
    fireEvent.input(box, { target: { value: "And the totals?" } });
    next({ writing: { turn: "q1", text: "The export is" } });
    expect(box.value).toBe("And the totals?");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(chat.said).toEqual(["And the totals?"]);
  });

  it("is kept at its end, at once and not by a smooth scroll that each word would start again", async () => {
    await open();
    next({ presence: thinking });
    moves = [];
    for (const text of ["The", "The export", "The export is"]) {
      height += 40;
      next({ writing: { turn: "q1", text } });
    }
    expect(moves).toEqual([1040, 1080, 1120].map((top) => ({ top, behavior: "instant" })));
  });

  it("is left where they scrolled to, and a pill brings them back to the newest", async () => {
    await open();
    next({ presence: thinking, writing: { turn: "q1", text: "The" } });
    expect(pill()).toBeNull();
    scroll(300);
    moves = [];
    height = 1200;
    next({ writing: { turn: "q1", text: "The export" } });
    expect(moves).toEqual([]);
    expect(log().scrollTop).toBe(300);
    expect(pill()!.textContent).toBe("Nina is still answering · Jump to the newest");

    fireEvent.click(pill()!);
    expect(moves).toEqual([{ top: 1200, behavior: "smooth" }]);
    expect(pill()).toBeNull();
    expect(document.activeElement, "the pill took the focus away with it").toBe(log());
    // and they are followed again
    height = 1240;
    next({ writing: { turn: "q1", text: "The export is" } });
    expect(moves.at(-1)).toEqual({ top: 1240, behavior: "instant" });
  });
});

// The browser moves the thread a moment after the wheel is turned, and words that come in that moment find
// the reader still at the end.
describe("words that come between the reader's hand and the scroll it makes", () => {
  for (const [added, what] of [[0, "add no height"], [400, "add more than was scrolled"]] as const) {
    it(`leave the reader where they scrolled to, with the pill, when they ${what}`, async () => {
      await open();
      next({ presence: thinking, writing: { turn: "q1", text: "The" } });
      fireEvent.scroll(log());
      fireEvent.wheel(log());
      height += added;
      next({ writing: { turn: "q1", text: "The export" } });
      const at = log().scrollTop - 300;
      tops.set(log(), at);
      fireEvent.scroll(log());
      expect(pill()).not.toBeNull();
      moves = [];
      next({ writing: { turn: "q1", text: "The export is" } });
      expect(moves, "the next word brought them back down").toEqual([]);
      expect(log().scrollTop).toBe(at);
    });
  }
});

describe("the pill back to the newest", () => {
  it("is not drawn for a reader who only looks back, and is once a line lands", async () => {
    chat.turns = [line("q1"), line("r1", "agent"), line("q2")];
    await open();
    scroll(200);
    expect(pill()).toBeNull();
    next({ turns: [...chat.turns, line("r2", "agent")] });
    expect(pill()!.textContent).toBe("Jump to the newest");
  });

  it("is not drawn for earlier messages put above, and goes when the reader gets to the end", async () => {
    chat.turns = [line("q2"), line("r2", "agent")];
    await open();
    scroll(200);
    next({ turns: [line("q1"), line("r1", "agent"), ...chat.turns] });
    expect(pill()).toBeNull();
    next({ turns: [...chat.turns, line("q3")] });
    expect(pill()).not.toBeNull();
    scroll(height - 100);
    expect(pill()).toBeNull();
  });
});
