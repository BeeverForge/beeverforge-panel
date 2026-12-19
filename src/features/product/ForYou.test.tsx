// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#372, held for #14. The core's tests/test_the_requester_hears_the_change_is_theirs_to_try.py:
// "the agenda's lines, chip, date, empty message and the sentence saying what the tab is come in the
// project's language". For you says the server's `empty` sentence when nothing waits, and each item's
// own `what`, `said`, `when` and `chip`: the panel keeps no English of its own for them.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductPage } from "./ProductPage";

const server = vi.hoisted(() => ({ agenda: {} as unknown }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => {
    if (name === "product_sessions") return { ok: true, message: "", data: { agent: "Nina", room: null, sessions: [{ session: "s1", title: "Exportar faturas", last: "", last_ts: new Date().toISOString() }] } };
    if (name === "product_agenda") return { ok: true, message: "", data: server.agenda };
    return { ok: true, message: "", data: {} };
  },
}));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ turns: [], presence: { state: "idle", ahead: 0 }, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="/" className={className}>
      {children}
    </a>
  ),
  Navigate: () => null,
  useParams: () => ({ project: "books" }),
}));

async function forYou() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProductPage />
    </QueryClientProvider>,
  );
  const nav = await screen.findByRole("navigation", { name: "The product" });
  fireEvent.click(within(nav).getByRole("button", { name: /^For you/ }));
  return screen.findByRole("complementary", { name: "For you" });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  Element.prototype.scrollTo = () => {};
  window.matchMedia = ((query: string) => ({ matches: /min-width/.test(query), media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1600 });
});
afterEach(cleanup);

describe("For you, when nothing waits", () => {
  it("says the server's sentence, in the project's language", async () => {
    server.agenda = { items: [], about: "O que você deve e o que lhe devem.", empty: "Nada espera por você aqui." };
    const panel = await forYou();
    expect(await within(panel).findByText("Nada espera por você aqui.")).toBeTruthy();
    expect(within(panel).getByText("O que você deve e o que lhe devem.")).toBeTruthy();
    expect(within(panel).queryByText(/Nothing is waiting/)).toBeNull();
  });
});

describe("For you, when something waits", () => {
  it("says each item's own date, who said it and its chip", async () => {
    server.agenda = {
      items: [
        { what: "avisar quando o problema estiver corrigido", said: "você", when: "29 set", direction: "owed", chip: "devido", card: "500", opens: "card" },
        { what: "Qual banco primeiro?", said: "Nina", since: "ontem", direction: "awaited", chip: "aguardando" },
      ],
      empty: "Nada espera por você aqui.",
    };
    const panel = await forYou();
    const items = await within(panel).findAllByRole("listitem");
    expect(items.map((li) => li.querySelector("p")?.textContent)).toEqual(["você · 29 set", "Nina · ontem"]);
    expect(items.map((li) => li.querySelector("b")?.textContent)).toEqual(["avisar quando o problema estiver corrigido", "Qual banco primeiro?"]);
    expect(items.map((li) => li.querySelector("span")?.textContent)).toEqual(["devido", "aguardando"]);
    expect(within(panel).queryByText("Nada espera por você aqui.")).toBeNull();
    await waitFor(() => expect(within(panel).getByRole("button", { name: "#500" })).toBeTruthy());
  });
});
