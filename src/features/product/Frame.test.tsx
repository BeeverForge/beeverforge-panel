// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#225, the frame. The conversation is the page: the conversations sit
// on a rail beside it on a wide screen and are a drawer below that, and the product's five views open
// one at a time in a panel, closed until asked for, resizable from 320 to 720 px and remembered.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { keptWidth, PANEL, widest } from "./frame";
import { ProductPage } from "./ProductPage";

const server = vi.hoisted(() => ({ agenda: { items: [{ what: "Did the export work?", said: "you", direction: "awaited" }, { what: "Which bank first?", said: "you", direction: "awaited" }] } as unknown }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => {
    if (name === "product_sessions")
      return {
        ok: true,
        message: "",
        data: {
          agent: "Nina",
          room: { key: "borea", text: "controller: Then I hold the close", ts: new Date(Date.now() - 3 * 60_000).toISOString() },
          sessions: [{ session: "s1", title: "Export of invoices", last: "It is on the board", last_ts: new Date().toISOString() }],
        },
      };
    if (name === "product_agenda") return { ok: true, message: "", data: server.agenda };
    if (name === "product_requirements") return { ok: true, message: "", data: { requirements: [{ number: 7, title: "Export", status: "draft" }] } };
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
  useParams: () => ({ project: "borea" }),
}));

/** The screen the page is drawn on, as the browser's media queries answer it. */
function screenOf(width: number) {
  window.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
    return { matches, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false };
  }) as typeof window.matchMedia;
}

function open(card?: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WordsContext.Provider value={WORDS}>
        <ProductPage card={card} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

const view = (name: string | RegExp) => within(screen.getByRole("navigation", { name: "The product" })).getByRole("button", { name: typeof name === "string" ? new RegExp(`^${name}( \\d|$)`) : name });
const panel = () => screen.queryByRole("complementary", { name: /^(For you|Requirements|Cards|Documents|System)$/ });
const handle = () => screen.getByRole("separator", { name: "Resize the panel" });
const conversation = () => screen.getByRole("region", { name: "Conversation" });

const matchMedia = window.matchMedia;
const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  Element.prototype.scrollTo = () => {};
  server.agenda = { items: [{ what: "Did the export work?", said: "you", direction: "awaited" }, { what: "Which bank first?", said: "you", direction: "awaited" }] };
  // A room as wide as a 1600 px screen leaves the panel its widest beside the rail.
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1600 });
  screenOf(1600);
});
afterEach(() => {
  cleanup();
  window.matchMedia = matchMedia;
  if (clientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
});

describe("the product's panel", () => {
  it("is closed on a first visit, and the conversation's head offers the five views, For you first with its count", async () => {
    open();
    expect(panel()).toBeNull();
    const nav = screen.getByRole("navigation", { name: "The product" });
    await waitFor(() => expect(within(nav).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["For you 2 waiting", "Requirements 1 written down", "Cards", "Documents", "System"]));
    for (const b of within(nav).getAllByRole("button")) expect(b.getAttribute("aria-pressed")).toBe("false");
  });

  it("shows one view at a time, gives it focus on its title, and gives focus back on Escape", async () => {
    open();
    fireEvent.click(view("Requirements"));
    expect(panel()?.getAttribute("aria-labelledby")).toBe("product-panel-title");
    expect(screen.getByRole("complementary", { name: /^Requirements( \d|$)/ })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Requirements( \d|$)/ })));
    fireEvent.click(view(/^For you/));
    expect(screen.queryByRole("complementary", { name: /^Requirements( \d|$)/ })).toBeNull();
    expect(screen.getByRole("complementary", { name: "For you" })).toBeTruthy();
    expect(view(/^For you/).getAttribute("aria-pressed")).toBe("true");
    expect(view("Requirements").getAttribute("aria-pressed")).toBe("false");
    fireEvent.keyDown(screen.getByRole("heading", { name: "For you" }), { key: "Escape" });
    expect(panel()).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(view(/^For you/)));
  });

  it("closes from its own button or its close button, and the next visit opens the view left open", async () => {
    open();
    fireEvent.click(view("Cards"));
    fireEvent.click(view("Cards"));
    expect(panel()).toBeNull();
    fireEvent.click(view("Documents"));
    cleanup();
    open();
    expect(screen.getByRole("complementary", { name: /^Documents( \d|$)/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(panel()).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(view("Documents")));
    cleanup();
    open();
    expect(panel()).toBeNull();
  });

  it("is 440 px wide, resized by the keyboard within 320 px and the widest the room allows, and its width is remembered", () => {
    open();
    fireEvent.click(view("System"));
    const width = () => Number(handle().getAttribute("aria-valuenow"));
    expect(width()).toBe(PANEL.start);
    expect(panel()?.style.width).toBe("440px");
    fireEvent.keyDown(handle(), { key: "ArrowLeft" });
    expect(width()).toBe(456);
    fireEvent.keyDown(handle(), { key: "ArrowLeft", shiftKey: true });
    expect(width()).toBe(520);
    fireEvent.keyDown(handle(), { key: "ArrowRight" });
    expect(width()).toBe(504);
    expect(localStorage.getItem("bf.prod.panelw")).toBe("504");
    fireEvent.keyDown(handle(), { key: "Home" });
    expect(width()).toBe(PANEL.min);
    fireEvent.keyDown(handle(), { key: "ArrowRight" });
    expect(width()).toBe(PANEL.min);
    fireEvent.keyDown(handle(), { key: "End" });
    expect(width()).toBe(PANEL.max);
    expect(handle().getAttribute("aria-valuemax")).toBe(String(PANEL.max));
    cleanup();
    open();
    expect(width()).toBe(PANEL.max);
    fireEvent.keyDown(handle(), { key: "Enter" });
    expect(width()).toBe(PANEL.start);
  });

  it("is resized by dragging its edge: to the left widens it", () => {
    open();
    fireEvent.click(view("System"));
    const edge = handle();
    edge.setPointerCapture = () => {};
    fireEvent.pointerDown(edge, { clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 900, pointerId: 1 });
    expect(edge.getAttribute("aria-valuenow")).toBe("540");
    fireEvent.pointerUp(edge, { clientX: 880, pointerId: 1 });
    expect(edge.getAttribute("aria-valuenow")).toBe("560");
    expect(localStorage.getItem("bf.prod.panelw")).toBe("560");
  });
});

describe("the panel's width", () => {
  it("is 440 px until one between 320 and 720 px is remembered", () => {
    expect(keptWidth()).toBe(440);
    for (const bad of ["", "12", "9000", "wide"]) {
      localStorage.setItem("bf.prod.panelw", bad);
      expect(keptWidth()).toBe(440);
    }
    localStorage.setItem("bf.prod.panelw", "600");
    expect(keptWidth()).toBe(600);
  });

  it("leaves the conversation 420 px beside it, and is never under 320 px", () => {
    expect(widest(1600, 264)).toBe(720);
    expect(widest(1280, 264)).toBe(596);
    expect(widest(1024, 0)).toBe(604);
    expect(widest(600, 0)).toBe(320);
  });
});

describe("the conversations on a wide screen", () => {
  it("sit beside the conversation, and stay hidden once hidden", async () => {
    open();
    const rail = screen.getByRole("complementary", { name: "Conversations" });
    expect(await within(rail).findByText("Export of invoices")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show the conversations" })).toBeNull();
    fireEvent.click(within(rail).getByRole("button", { name: "Hide the conversations" }));
    expect(screen.queryByRole("complementary", { name: "Conversations" })).toBeNull();
    expect(localStorage.getItem("bf.prod.rail")).toBe("0");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show the conversations" })));
    cleanup();
    open();
    expect(screen.queryByRole("complementary", { name: "Conversations" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the conversations" }));
    expect(screen.getByRole("complementary", { name: "Conversations" })).toBeTruthy();
    expect(localStorage.getItem("bf.prod.rail")).toBe("1");
  });

  it("show the project room's last line and when it was said", async () => {
    open();
    const room = await screen.findByRole("button", { name: /# Project room/ });
    await waitFor(() => expect(room.textContent).toContain("controller: Then I hold the close · 3 minutes ago"));
  });
});

describe("the conversations below 1280 px", () => {
  beforeEach(() => screenOf(1024));

  it("are a drawer, closed until asked for, that closes on Escape and gives focus back", async () => {
    open();
    expect(screen.queryByRole("complementary", { name: "Conversations" })).toBeNull();
    const toggle = screen.getByRole("button", { name: "Show the conversations" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    const rail = screen.getByRole("complementary", { name: "Conversations" });
    // What is under the drawer does not answer until it closes.
    expect(conversation().hasAttribute("inert")).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(within(rail).getByRole("button", { name: /Your first conversation/ })));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Conversations" })).toBeNull();
    expect(conversation().hasAttribute("inert")).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show the conversations" })));
  });

  it("close once a conversation is picked, and the message box takes focus", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Show the conversations" }));
    fireEvent.click(await screen.findByRole("button", { name: /Export of invoices/ }));
    expect(screen.queryByRole("complementary", { name: "Conversations" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Export of invoices");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Message Nina")));
  });

  it("do not hide a name being written when Escape gives it up", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Show the conversations" }));
    return waitFor(() => screen.getByRole("button", { name: "Rename" })).then((rename) => {
      fireEvent.click(rename);
      const name = screen.getByRole("textbox", { name: "Conversation name" });
      act(() => fireEvent.keyDown(name, { key: "Escape" }));
      expect(screen.queryByRole("textbox", { name: "Conversation name" })).toBeNull();
      expect(screen.getByRole("complementary", { name: "Conversations" })).toBeTruthy();
    });
  });
});

describe("on a phone", () => {
  beforeEach(() => screenOf(390));

  it("a view is a sheet over the conversation, with a way back, and is not opened again on the next visit", async () => {
    localStorage.setItem("bf.prod.panel", "reqs");
    open();
    expect(panel()).toBeNull();
    fireEvent.click(view("Cards"));
    expect(screen.getByRole("complementary", { name: "Cards" })).toBeTruthy();
    // The conversation keeps its draft behind the sheet, out of sight and out of reach.
    expect(conversation().hasAttribute("inert")).toBe(true);
    expect(conversation().hasAttribute("data-covered")).toBe(true);
    expect(screen.queryByRole("separator")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to the conversation" }));
    expect(panel()).toBeNull();
    expect(conversation().hasAttribute("inert")).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(view("Cards")));
  });

  // #248: a card or preview link the role sends names a card, and the room opens on it.
  it("a card a link names opens in the Cards view all the same", () => {
    open("9");
    expect(screen.getByRole("complementary", { name: "Cards" })).toBeTruthy();
    expect(conversation().hasAttribute("inert")).toBe(true);
  });
});

describe("the conversation's head", () => {
  it("names the conversation open", () => {
    localStorage.setItem("bf.prod.session.borea", "s1");
    open();
    return waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Export of invoices"));
  });

  it("says For you could not be read, never that nothing waits", async () => {
    server.agenda = {};
    open();
    await waitFor(() => expect(view(/^For you/).textContent).toBe("For you: what waits could not be read"));
    expect(view(/^For you/).hasAttribute("data-waiting")).toBe(false);
  });

  it("marks For you while anything waits", async () => {
    open();
    await waitFor(() => expect(view(/^For you/).hasAttribute("data-waiting")).toBe(true));
    server.agenda = { items: [] };
    cleanup();
    open();
    await waitFor(() => expect(view(/^For you/).textContent).toBe("For you 0 waiting"));
    expect(view(/^For you/).hasAttribute("data-waiting")).toBe(false);
  });
});
