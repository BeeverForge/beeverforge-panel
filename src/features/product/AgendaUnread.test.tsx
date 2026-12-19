// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#369 (core #482, ADR-0041). When the parked cards could not be read,
// For you says so in the server's words and never that nothing is waiting; what it could list stays,
// and a read that says nothing about it draws the server's "nothing waits" sentence as before.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductPage } from "./ProductPage";

const server = vi.hoisted(() => ({ agenda: {} as Record<string, unknown> }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => ({ ok: true, message: "", data: name === "product_agenda" ? server.agenda : {} }),
}));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ turns: [], presence: { state: "idle", ahead: 0 }, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

const UNREAD = "The cards that are stopped could not be read just now, so this list may be missing some.";
const ITEM = { direction: "awaited", what: "Which date?", said: "a decision from you", chip: "awaited", when: "since 2026-11-26", card: "", opens: "conversation", at: "room", session: "" };

async function forYou() {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  Element.prototype.scrollTo = () => {};
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProductPage />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: /^For you/ }));
  return screen.findByRole("heading", { name: "For you" });
}

beforeEach(() => (server.agenda = {}));
afterEach(cleanup);

describe("For you when the parked cards could not be read", () => {
  it("says so, and not that nothing is waiting, when nothing else is listed", async () => {
    server.agenda = { items: [], unread: UNREAD, empty: "Nothing is waiting on you here." };
    await forYou();
    expect((await screen.findByText(UNREAD)).closest("[data-unread]")).toBeTruthy();
    expect(screen.queryByText("Nothing is waiting on you here.")).toBeNull();
  });

  it("says so above what it could list, which stays", async () => {
    server.agenda = { items: [ITEM], unread: UNREAD };
    await forYou();
    expect(await screen.findByText(UNREAD)).toBeTruthy();
    expect(screen.getByText("Which date?")).toBeTruthy();
  });

  it("says the server's nothing-waits sentence when it said nothing was unread", async () => {
    server.agenda = { items: [], unread: "", empty: "Nothing is waiting on you here." };
    await forYou();
    expect(await screen.findByText("Nothing is waiting on you here.")).toBeTruthy();
    expect(document.querySelector("[data-unread]")).toBeNull();
  });

  it("keeps the button named by what was listed, with the unread beside it", async () => {
    server.agenda = { items: [], unread: UNREAD };
    await forYou();
    // The name the e2e specs hold, "For you N waiting", is made of this text; jsdom does not compute it.
    const sw = (await within(screen.getByRole("navigation", { name: "The product" })).findAllByRole("button"))[0] as HTMLElement;
    expect(sw.getAttribute("data-panel")).toBe("you");
    expect(sw.textContent?.replace(/\s+/g, " ").trim()).toBe("For you 0 waiting");
    expect(sw.querySelector("svg")).not.toBeNull();
    expect(sw.getAttribute("aria-description")).toBe(UNREAD);
  });

  it("counts what it could list beside an unreadable park", async () => {
    server.agenda = { items: [ITEM], unread: UNREAD };
    await forYou();
    const sw = (await within(screen.getByRole("navigation", { name: "The product" })).findAllByRole("button"))[0] as HTMLElement;
    expect(sw.textContent?.replace(/\s+/g, " ").trim()).toBe("For you 1 waiting");
  });
});
