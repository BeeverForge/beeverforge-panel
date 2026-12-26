// @vitest-environment jsdom
/// <reference types="node" />
// A finger on a board card: one that moves at once is scrolling the board, one that holds still first
// lifts the card. A mouse lifts it as it moves.
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act as inAct, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { BoardPage } from "./BoardPage";

const server = vi.hoisted(() => ({ moves: [] as unknown[] }));
const BOARD = { board: true, columns: ["To Do", "Ready for Work"], column_keys: ["backlog", "todo"], pickup_column: "Ready for Work", backlog_column: "To Do", cards: [{ ref: "7", title: "Seven", column: "To Do" }] };
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) =>
    path === "/api/v1/projects" ? [{ name: "acme" }] : path === "/api/v1/whoami" ? { id: "t" } : path === "/api/v1/messages/acme" ? { project: "acme", messages: [], pending: [], suggestion: null } : BOARD,
}));
vi.mock("../../api/actions", async (original) => ({
  ...(await original<typeof import("../../api/actions")>()),
  act: async (name: string, params: unknown) => (server.moves.push([name, params]), { message: "moved", data: {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({}),
}));

// jsdom lays nothing out: To Do is the left 200px, Ready for Work the 200px beside it.
beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const label = this.getAttribute("aria-label") ?? "";
    if (label.startsWith("To Do")) return new DOMRect(0, 0, 200, 600);
    if (label.startsWith("Ready for Work")) return new DOMRect(200, 0, 200, 600);
    return this.querySelector(":scope > [data-card]") ? new DOMRect(10, 50, 180, 80) : new DOMRect(0, 0, 0, 0);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  server.moves = [];
});

async function card() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WordsContext.Provider value={WORDS}>
        <BoardPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  const button = await screen.findByRole("button", { name: /Seven/ });
  // Read only until whoami is answered, and nothing can be lifted meanwhile.
  await vi.waitFor(() => expect(button.getAttribute("aria-roledescription")).toBe("draggable"));
  vi.useFakeTimers();
  return button;
}
const lifted = () => document.querySelector("li[data-dragging]") !== null;
const wait = (ms: number) => inAct(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** What a browser sends for a finger: the pointer's event, then the touch's. Says whether the page may
 *  still scroll with it, which a touch move that was prevented forbids. */
function finger(el: Element, step: "Start" | "Move" | "End", x: number, y: number) {
  const at = { clientX: x, clientY: y, identifier: 1, target: el };
  const pointer = { Start: "pointerDown", Move: "pointerMove", End: "pointerUp" } as const;
  fireEvent[pointer[step]](el, { clientX: x, clientY: y, isPrimary: true, button: 0, pointerType: "touch" });
  const touch = createEvent[`touch${step}`](el, { cancelable: true });
  Object.defineProperty(touch, "touches", { value: step === "End" ? [] : [at] });
  Object.defineProperty(touch, "changedTouches", { value: [at] });
  return fireEvent(el, touch);
}

describe("a finger on a card", () => {
  it("that swipes at once scrolls: the card is not lifted and changes no column", async () => {
    const el = await card();
    finger(el, "Start", 100, 90);
    await wait(40);
    const scrolls = [130, 200, 300].map((x) => finger(el, "Move", x, 90));
    await wait(400);
    expect(scrolls).toEqual([true, true, true]);
    expect(lifted()).toBe(false);
    finger(el, "End", 300, 90);
    await wait(50);
    expect(server.moves).toEqual([]);
  });

  it("is not yet a hold just before 250 ms, and is one after", async () => {
    const el = await card();
    finger(el, "Start", 100, 90);
    await wait(240);
    expect(lifted()).toBe(false);
    await wait(20);
    expect(lifted()).toBe(true);
    finger(el, "End", 100, 90);
  });

  it("that held it carries it to the column it is let go over", async () => {
    const el = await card();
    finger(el, "Start", 100, 90);
    await wait(260);
    for (const x of [150, 250, 300]) {
      expect(finger(el, "Move", x, 90)).toBe(false);
      await wait(20);
    }
    finger(el, "End", 300, 90);
    await wait(50);
    expect(server.moves).toEqual([["card_move", expect.objectContaining({ issue: "7", column: "Ready for Work" })]]);
  });

  it("is left to the browser to scroll with, by the card's own style", () => {
    const css = readFileSync("src/features/board/board.module.css", "utf8");
    expect(css.match(/touch-action: [\w-]+/g)).toEqual(["touch-action: manipulation"]);
  });
});

it("a mouse lifts a card as it moves, with no wait", async () => {
  const el = await card();
  fireEvent.mouseDown(el, { clientX: 100, clientY: 90, button: 0 });
  fireEvent.mouseMove(document, { clientX: 103, clientY: 90 });
  await wait(0);
  expect(lifted()).toBe(false);
  fireEvent.mouseMove(document, { clientX: 112, clientY: 90 });
  await wait(0);
  expect(lifted()).toBe(true);
  fireEvent.mouseUp(document);
});