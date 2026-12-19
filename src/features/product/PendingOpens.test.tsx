// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#95. Each item in For you opens where it is answered (ADR-0055 D11,
// core #717): the card it is about, in the Cards view, or the conversation it was asked in, with the
// cursor in its box: the room, or which of the person's own, as the server says (`opens`, `at`,
// `session`). The page is the real one; the server and the conversation's socket are stand-ins.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductPage } from "./ProductPage";

const room = vi.hoisted(() => ({ opened: [] as string[] }));
const ITEMS = [
  { kind: "parked", direction: "awaited", what: "7 needs you", said: "stopped", chip: "awaited", when: "since 2026-12-03", card: "7", opens: "card", at: "room", subject: "7" },
  { direction: "awaited", what: "Which date?", said: "a decision from you", chip: "awaited", when: "since 2026-11-26", card: "", opens: "conversation", at: "own", session: "k3f9a2c1" },
  { direction: "awaited", what: "Did it work?", said: "a change to try", chip: "awaited", when: "since 2026-11-27", card: "9", opens: "conversation", at: "room", session: "" },
  { direction: "awaited", what: "Old", said: "", chip: "", when: "", card: "", opens: "conversation", at: "own", session: "../person:bruno" },
  { direction: "awaited", what: "Nowhere", said: "", chip: "", when: "", card: "", opens: "conversation", at: "", session: "" },
];
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => ({
    ok: true,
    message: "",
    data: name === "product_agenda" ? { items: ITEMS } : name === "product_sessions" ? { agent: "Pia", sessions: [{ session: "k3f9a2c1", title: "Dates", last: "", last_ts: "" }] } : {},
  }),
}));
vi.mock("./ProductCard", () => ({ ProductCard: ({ cardRef }: { cardRef: string }) => <p>the card {cardRef} is open</p> }));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: (_project: string, shared: boolean, session: string) => {
    room.opened.push(shared ? "room" : session || "first");
    return { turns: [], presence: { state: "idle", ahead: 0 }, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {} };
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  localStorage.setItem("bf.prod.session.borea", "other123");
  room.opened = [];
  Element.prototype.scrollTo = () => {};
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProductPage />
    </QueryClientProvider>,
  );
});
afterEach(cleanup);

const forYou = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /^For you/ }));
  await screen.findByText("Which date?");
};
const say = () => screen.getByLabelText("Message Pia");

describe("an item in For you", () => {
  it("opens the card it is about, in the Cards view, whenever the server says it opens a card", async () => {
    await forYou();
    fireEvent.click(screen.getByRole("button", { name: "#7" }));
    expect(await screen.findByText("the card 7 is open")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Cards" })).toBeTruthy();
  });

  // In the order the items are sent: the person's own, the room's (about card 9), an id the page
  // would not mint, and one that cannot say where.
  const returns = () => screen.getAllByRole("button", { name: /^Open the conversation/ });

  it("opens the person's own conversation it was asked in, and puts the cursor in its box", async () => {
    await forYou();
    expect(room.opened.at(-1)).toBe("other123");
    fireEvent.click(returns()[0]!);
    await waitFor(() => expect(room.opened.at(-1)).toBe("k3f9a2c1"));
    expect(localStorage.getItem("bf.prod.session.borea")).toBe("k3f9a2c1");
    await waitFor(() => expect(document.activeElement).toBe(say()));
  });

  it("opens the project room when it was asked there, naming its card beside the return", async () => {
    await forYou();
    expect(returns()[1]!.textContent).toBe("#9 · ↩");
    fireEvent.click(returns()[1]!);
    await waitFor(() => expect(room.opened.at(-1)).toBe("room"));
    await waitFor(() => expect(document.activeElement).toBe(say()));
  });

  it("opens the first conversation for an id the page would not mint, never one it names", async () => {
    await forYou();
    fireEvent.click(returns()[2]!);
    await waitFor(() => expect(room.opened.at(-1)).toBe("first"));
    expect(localStorage.getItem("bf.prod.session.borea")).toBe("");
  });

  it("keeps the conversation open, and only puts the cursor in its box, when the row cannot say where", async () => {
    await forYou();
    fireEvent.click(returns()[3]!);
    await waitFor(() => expect(document.activeElement).toBe(say()));
    // The hook is asked at every render; what matters is that no other conversation was asked for.
    expect(new Set(room.opened)).toEqual(new Set(["other123"]));
    expect(localStorage.getItem("bf.prod.session.borea")).toBe("other123");
  });
});
