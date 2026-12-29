// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#416 (E88): a person looking at a card or a pull request can ask the
// product role about it. The drawer is modal, so the top bar's dock is out of reach under it: the
// drawer offers the way itself, and opens the dock's own drawer over it. The address still names the
// card or the pull request, so the message carries it as the core's page sends it. Escape closes the
// dock, gives the focus back to the drawer's button, and leaves the card open. Nothing is offered
// where the page offers no dock.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { AskTheProductContext } from "../../app/askTheProductContext";
import { ProductDock } from "../../app/ProductDock";
import { CardDrawer } from "./CardDrawer";
import { PrDrawer } from "./PrDrawer";
import { mayDoAll } from "../../testing/mayDoAll";

/** What the server says of writing in the product's conversation. */
const server = vi.hoisted(() => ({ maySay: true, /** Keeps the version read from a credential for the product area alone, as a core up to 0.4.2 does. */ older: false }));
vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      const url = new URL(path, "http://panel.invalid");
      if (url.pathname === "/api/v1/board/acme") {
        if (url.searchParams.get("pr")) return { board: true, pr: { ref: "12", state: "open", body: "b", diff: "", events: [], refused: "" } };
        if (url.searchParams.get("card")) return { board: true, card: { ref: "#7", readable: true, title: "T", body: "", state: "open", open: true, comments: [], words: {} } };
        return { board: true, columns: ["To Do"], column_keys: ["backlog"], backlog_column: "To Do", cards: [] };
      }
      if (url.pathname === "/api/v1/version") {
        if (server.older) throw new http.Refusal(403, { detail: "this credential is scoped to product" });
        return { version: "1", reads: ["may"] };
      }
      if (url.pathname === "/api/v1/may") return { actions: { product_say: { allowed: server.maySay } } };
      if (url.pathname === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
      if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false };
      return [];
    },
    post: async () => ({ ok: true, data: { agent: "Tide" } }),
  };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({}),
}));
// The room's own conversation, which has its own tests and sends `pageContext(addressNow(), project)`
// with every message (ProductPage.tsx): here it shows what a message sent now would carry.
vi.mock("../product/ProductPage", async () => {
  const { addressNow, pageContext } = await import("../product/pageContext");
  return {
    Conversation: ({ project }: { project: string }) => (
      <div data-testid="conversation">
        <label>
          Message
          <input />
        </label>
        <output>{JSON.stringify(pageContext(addressNow(), project))}</output>
      </div>
    ),
  };
});

/** The shell's part: the dock, and the way a drawer opens it where the page offers it. */
function Page({ offered, children }: { offered: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <AskTheProductContext.Provider value={offered ? () => setOpen(true) : null}>
      {offered && <ProductDock project="acme" open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)} />}
      {children}
    </AskTheProductContext.Provider>
  );
}

let client: QueryClient;
const show = (ui: ReactNode, offered = true) =>
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <Page offered={offered}>{ui}</Page>
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
const dock = () => screen.findByRole("dialog", { name: "acme's product" });
const carried = (chat: HTMLElement) => JSON.parse(within(chat).getByRole("status").textContent!);

beforeEach(() => {
  localStorage.clear();
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  server.maySay = true;
  server.older = false;
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("a card's drawer", () => {
  beforeEach(() => window.history.replaceState(null, "", "/p/acme/board?card=7"));
  const card = <CardDrawer project="acme" cardRef="7" preview={false} onClose={() => {}} />;

  it("opens the product's conversation over the card, and a message there carries the card", async () => {
    show(card);
    const drawer = await screen.findByRole("dialog", { name: /^#7/ });
    fireEvent.click(within(drawer).getByRole("button", { name: "Ask the product about #7" }));
    const chat = await within(await dock()).findByTestId("conversation");
    expect(carried(chat)).toEqual({ page: "card", project: "acme", card: "7" });
    // The card stays open under it.
    expect(drawer.isConnected).toBe(true);
  });

  it("closes the conversation with Escape, gives the focus back to its button, and keeps the card open", async () => {
    show(card);
    const drawer = await screen.findByRole("dialog", { name: /^#7/ });
    const ask = within(drawer).getByRole("button", { name: "Ask the product about #7" });
    ask.focus();
    fireEvent.click(ask);
    const over = await dock();
    await within(over).findByTestId("conversation");
    fireEvent.keyDown(over, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "acme's product" })).toBeNull());
    expect(screen.getByRole("dialog", { name: /^#7/ })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(ask));
  });

  it("offers nothing where the page offers no dock", async () => {
    show(card, false);
    const drawer = await screen.findByRole("dialog", { name: /^#7/ });
    await within(drawer).findByText("Thread");
    expect(within(drawer).queryByRole("button", { name: /^Ask the product/ })).toBeNull();
  });
});

// It opens a box to write in, so it is for who may write there (#335).
describe.each([
  ["a card's", "?card=7", <CardDrawer key="card" project="acme" cardRef="7" preview={false} onClose={() => {}} />, /^#7/],
  ["a pull request's", "?pr=12", <PrDrawer key="pr" project="acme" pr="12" onClose={() => {}} />, /^Pull request/],
])("%s drawer, by who may write to the product role", (_which, search, drawer, name) => {
  beforeEach(() => window.history.replaceState(null, "", `/p/acme/board${search}`));
  const offered = async () => {
    show(drawer);
    const open = await screen.findByRole("dialog", { name });
    // Past the reads asked one after another: who this is, what the server serves, what they may do.
    await act(async () => {
      for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
    });
    expect(client.isFetching()).toBe(0);
    return within(open).queryByRole("button", { name: /^Ask the product about/ }) !== null;
  };

  it.each([true, false])("offers the way to it only where the server allows it (%s)", async (maySay) => {
    server.maySay = maySay;
    client.setQueryData(keys.version, { version: "1", reads: ["may"] });
    expect(await offered()).toBe(maySay);
  });

  it.each([true, false])("offers it to a credential for the product area alone only where the server allows it (%s)", async (maySay) => {
    server.maySay = maySay;
    client.setQueryData(keys.whoami, { id: "ana", scopes: ["product"] });
    expect(await offered()).toBe(maySay);
  });

  it("offers it to that credential on an older core, which does not tell it that the server can say", async () => {
    Object.assign(server, { older: true, maySay: false });
    client.setQueryData(keys.whoami, { id: "ana", scopes: ["product"] });
    expect(await offered()).toBe(true);
  });
});

describe("a pull request's drawer", () => {
  beforeEach(() => window.history.replaceState(null, "", "/p/acme/board?pr=12"));

  it("opens the product's conversation over it, and a message there names the pull request's page, as the core's does", async () => {
    show(<PrDrawer project="acme" pr="12" onClose={() => {}} />);
    const drawer = await screen.findByRole("dialog", { name: /^Pull request/ });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Ask the product about pull request #12" }));
    const chat = await within(await dock()).findByTestId("conversation");
    expect(carried(chat)).toEqual({ page: "pr", project: "acme" });
  });

  it("offers nothing where the page offers no dock", async () => {
    show(<PrDrawer project="acme" pr="12" onClose={() => {}} />, false);
    const drawer = await screen.findByRole("dialog", { name: /^Pull request/ });
    await within(drawer).findByText("Description");
    expect(within(drawer).queryByRole("button", { name: /^Ask the product/ })).toBeNull();
  });
});
