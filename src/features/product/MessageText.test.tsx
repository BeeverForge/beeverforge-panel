// @vitest-environment jsdom
// A message is drawn as its author wrote it: line breaks kept, markup shown as text, receipt shown.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductPage } from "./ProductPage";

const chat = vi.hoisted(() => ({ turns: [] as Record<string, unknown>[] }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({ act: async () => ({ ok: true, message: "", data: {} }) }));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ turns: chat.turns, presence: { state: "idle" }, ready: true, earlier: "", refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {}, note: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));
afterEach(cleanup);
Element.prototype.scrollTo = () => {};

const show = (turn: Record<string, unknown>) => {
  chat.turns = [{ id: "m1", who: "person", speaker: "ana", text: "x", ts: "2026-12-04T10:00:00Z", mine: false, ...turn }];
  localStorage.setItem("bf.prod.room", "0");
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ProductPage />
    </QueryClientProvider>,
  );
};

describe("a message in the thread", () => {
  it("shows the server's receipt for a sent message", () => {
    show({ mine: true, receipt: "Received — 2 ahead of it" });
    expect(screen.getByText(/Received — 2 ahead of it/)).toBeTruthy();
  });

  it("keeps the line breaks of a received message", () => {
    const { container } = show({ text: "one\ntwo" });
    const p = [...container.querySelectorAll("p")].find((x) => x.textContent === "one\ntwo")!;
    expect(p.textContent).toBe("one\ntwo");
    // The text keeps its newline; that the browser draws it as a line is checked in e2e/stage/product.spec.ts.
  });

  it("shows markup in it as text", () => {
    const { container } = show({ text: "<b>bold</b>" });
    expect(container.querySelector("[data-who] b")).toBeNull();
    expect(screen.getByText("<b>bold</b>")).toBeTruthy();
  });
});
