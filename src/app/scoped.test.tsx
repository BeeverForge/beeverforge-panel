// @vitest-environment jsdom
// What a scoped credential is asked and shown. BeeverForge/beeverforge-panel#247 (rows A16 and
// E4): a credential for the product area alone is asked nothing the core keeps for the floor: no
// read, no stream, no socket, on any page it may open, nor before the server has said who it is,
// and the header says nothing about the floor's streams. #249 (rows A19 and E8): a credential
// without the product area is refused the product room by name and asked nothing of that area.
// #248 (rows A17, C66, E6 and E7): the card and preview links the product role sends open for the
// product credential they are sent to, in its own product's room, on the card or into the preview.
// The router, the shell, the live provider with both streams, the product room, the board and its
// drawers and the find box are the real ones; what they ask is recorded at the browser's own doors
// (fetch, EventSource, WebSocket) and read against the core's gate (`src/testing/floorRoute.ts`).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { isFloorRoute, isProductRoute } from "../testing/floorRoute";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

// The pages are the real ones, loaded on demand, and the product room is the heaviest there is. On
// a loaded Windows machine the first test to open them waited more than 10 s for the import alone
// (full parallel runs of 84 to 89 s; alone the file takes 15 s). They are imported once, before
// any test, so each test waits only for what it asks.
beforeAll(async () => {
  await Promise.all([
    import("../features/product/ProductPage"),
    import("../features/board/BoardPage"),
    import("../features/floor/FloorPage"),
    import("../features/line/LinePage"),
    import("../features/logs/LogsPage"),
    import("../features/costs/CostsPage"),
    import("./CommandPalette"),
    import("./LinePicker"),
  ]);
}, 120_000);
vi.setConfig({ testTimeout: 20_000 });

/** Every address the page asked for, in order: reads, writes, streams and sockets alike. */
const asked: string[] = [];
const server = {
  scopes: ["product"] as string[] | null,
  products: ["borea"],
  /** Held until a test lets `whoami` answer. */
  whoami: null as Promise<void> | null,
  /** What the server answers instead of who this is, while it cannot say. */
  whoamiFails: "",
  /** What this person may do on borea (`/api/v1/may`), or the refusal of the read; null is a core that does
   *  not serve it, which keeps the version read from a credential for the product area alone. Its version read
   *  can be the one that fails. */
  may: null as Record<string, { allowed: boolean; why?: string }> | { status: number; detail: string } | null,
  versionFails: "",
  /** Held until a test lets what this person may do be answered. */
  mayHeld: null as Promise<void> | null,
  /** The read of card 7's preview, or "fail" for one the server could not answer. */
  preview: {} as Record<string, unknown> | "fail",
};

// Where the page went when it left the panel, instead of going there.
const left = vi.hoisted(() => [] as string[]);
vi.mock("../features/product/leave", () => ({ leave: (address: string) => left.push(address) }));

class Source {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static all: Source[] = [];
  readyState = 0;
  closed = false;
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string | URL) {
    this.url = String(url);
    asked.push(this.url);
    Source.all.push(this);
  }
  addEventListener() {}
  close() {
    this.closed = true;
    this.readyState = 2;
  }
}

class Socket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static all: Socket[] = [];
  readyState = 0;
  closed = false;
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string | URL) {
    this.url = String(url);
    asked.push(this.url);
    Socket.all.push(this);
  }
  send() {}
  close() {
    this.closed = true;
    this.readyState = 3;
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const CARD = { ref: "7", title: "Export the ledger", column: "Ready for Work" };

async function answer(address: string, init?: RequestInit): Promise<Response> {
  const url = new URL(address, "http://panel.invalid");
  const path = url.pathname;
  if (path === "/api/v1/whoami") {
    await server.whoami;
    if (server.whoamiFails) return json({ detail: server.whoamiFails }, 500);
    return json({ id: "ana", display: "Ana", scopes: server.scopes, logout: null });
  }
  // The core's answer to a route outside this credential's areas.
  // A list of scopes without `floor`, a product credential's or one scoped to no area, is refused the
  // floor's routes, as the core refuses them.
  if (isFloorRoute(address) && Array.isArray(server.scopes) && !server.scopes.includes("floor")) return json({ detail: "this credential may not read the floor" }, 403);
  if (isProductRoute(address) && Array.isArray(server.scopes) && !server.scopes.includes("product")) return json({ detail: "this credential may not reach the product owner's area" }, 403);
  if (path === "/api/v1/product/projects") return json(server.products.map((name) => ({ name })));
  if (path === "/api/v1/version" && !server.may && server.scopes?.join() === "product") return json({ detail: "this credential may not read the floor" }, 403);
  if (path === "/api/v1/version") return server.versionFails ? json({ detail: server.versionFails }, 500) : json({ version: "1", reads: server.may ? ["may", "may_card"] : undefined });
  if (path === "/api/v1/may") {
    await server.mayHeld;
    if (typeof server.may?.status === "number") return json({ detail: server.may.detail }, server.may.status);
    return json({ project: "borea", card: null, roles: [], actions: server.may });
  }
  if (path === "/api/act/product_board") {
    const { params } = JSON.parse(String(init?.body ?? "{}")) as { params: { card?: string } };
    return json({ ok: true, message: "", data: params.card ? { card: { ...CARD, readable: true, body: "", open: true } } : { cards: [CARD] } });
  }
  // What waits for the person, counted in the product room's head (#225): nothing, as the core
  // lists it, so no read of it is said to have failed.
  if (path === "/api/act/product_agenda") return json({ ok: true, message: "", data: { items: [] } });
  if (path.startsWith("/api/act/")) return json({ ok: true, message: "", data: {} });
  if (path === "/api/v1/board/borea") {
    if (url.searchParams.get("card")) return json({ board: true, card: { ...CARD, readable: true, state: "open", open: true, started: true, comments: [], words: {} } });
    return json({ board: true, columns: ["To Do", "Ready for Work"], column_keys: ["backlog", "todo"], backlog_column: "To Do", pickup_column: "Ready for Work", cards: [CARD] });
  }
  if (path === "/api/v1/preview/borea/7") return server.preview === "fail" ? json({ detail: "the preview store is locked" }, 500) : json(server.preview);
  if (path === "/api/v1/projects") return json([{ name: "borea", enabled: true }, { name: "ceres", enabled: true }]);
  if (path === "/api/v1/temporal/jobs") return json({ connected: true, jobs: [] });
  if (path === "/api/v1/floor") return json({ word: "Armed", clause: "nothing is running", level: "ok", per_project: {} });
  if (["/api/v1/inbox", "/api/v1/coordinator/messages", "/api/v1/jobs"].includes(path)) return json([]);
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
  return router;
}

/** Waits until the page has asked for `what`, then a moment more for anything asked after it. */
async function settled(what: (address: string) => boolean) {
  await waitFor(() => expect(asked.some(what)).toBe(true), { timeout: 10_000 });
  await act(() => new Promise((r) => setTimeout(r, 80)));
}

const floorAsked = () => asked.filter(isFloorRoute);
/** The shell's own header, the first banner: a drawer's header is one too, and comes after it. */
const headerState = () => within(screen.getAllByRole("banner")[0]!).queryByRole("status");

beforeEach(() => {
  asked.length = 0;
  Source.all = [];
  Socket.all = [];
  server.scopes = ["product"];
  server.products = ["borea"];
  server.whoami = null;
  server.whoamiFails = "";
  server.may = null;
  server.versionFails = "";
  server.mayHeld = null;
  server.preview = {};
  left.length = 0;
  localStorage.clear();
  // The product room opens on its Cards view, the one that could ask which card a job holds: the
  // view left open is opened again (#225).
  localStorage.setItem("bf.prod.panel", "cards");
  vi.stubGlobal("fetch", vi.fn((address: string, init?: RequestInit) => (asked.push(address), answer(address, init))));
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
  vi.unstubAllGlobals();
});

describe("a credential for the product area alone", () => {
  it.each([
    ["/", (a: string) => a === "/api/act/product_board"],
    ["/p/borea/product", (a: string) => a === "/api/act/product_board"],
    ["/p/borea/logs", (a: string) => a === "/api/act/product_board"],
    ["/costs", (a: string) => a === "/api/act/product_board"],
    ["/p/borea/board", (a: string) => a === "/api/v1/board/borea"],
    ["/p/borea/board?card=7", (a: string) => a === "/api/v1/board/borea?card=7"],
  ])("at %s asks nothing of the floor and shows no floor connection", async (address, until) => {
    await open(address);
    await settled(until);
    expect(floorAsked()).toEqual([]);
    expect(headerState()).toBeNull();
  });

  it("is not asked for a pull request on the board, and is told why", async () => {
    await open("/p/borea/board?pr=12");
    expect(await screen.findByText(/a pull request is the floor's/, undefined, { timeout: 5000 })).toBeTruthy();
    await settled((a) => a === "/api/v1/board/borea");
    expect(floorAsked()).toEqual([]);
  });

  it("is asked nothing of the floor by the line picker, which offers its products", async () => {
    server.products = ["borea", "ceres"];
    await open("/p/borea/product");
    await settled((a) => a === "/api/act/product_board");
    fireEvent.click(await screen.findByRole("button", { name: "borea — choose another line" }, { timeout: 5000 }));
    await waitFor(() => expect(screen.getAllByRole("option").map((o) => o.getAttribute("data-value"))).toEqual(["borea", "ceres"]), { timeout: 5000 });
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(floorAsked()).toEqual([]);
  });

  it("is not told the floor could not be read, nor which card is being built", async () => {
    await open("/p/borea/product");
    await screen.findByRole("button", { name: /#7 / }, { timeout: 5000 });
    await settled((a) => a === "/api/act/product_board");
    expect(screen.queryByText(/could not be read/)).toBeNull();
    expect(screen.getByRole("button", { name: /#7 / }).textContent).not.toMatch(/being built|no work running/);
    // Nor that the jobs are being read, or kept from before: a list nobody asked for is not
    // mentioned at all, so no "reading…" waits on a read that never comes.
    expect(screen.getByRole("complementary", { name: "Cards" }).textContent).not.toMatch(/reading|being read|last read|may have changed|could not/i);
  });

  it("is asked nothing of the floor by the find box", async () => {
    await open("/p/borea/product");
    await settled((a) => a === "/api/act/product_board");
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await screen.findByPlaceholderText(/Find a card/, undefined, { timeout: 5000 });
    await waitFor(() => expect(screen.getAllByRole("option").map((o) => o.textContent?.trim())).toEqual(["borea · Room"]), { timeout: 5000 });
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(floorAsked()).toEqual([]);
  });

  it("is asked nothing of the floor before the server has said who it is", async () => {
    let release = () => {};
    server.whoami = new Promise((r) => (release = r));
    await open("/");
    // The frame is drawn, and says the page is still opening, while the server has not answered.
    await waitFor(() => expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true"), { timeout: 5000 });
    await act(() => new Promise((r) => setTimeout(r, 150)));
    expect(asked).toEqual(["/api/v1/whoami"]);
    expect(floorAsked()).toEqual([]);
    expect(Source.all).toEqual([]);
    expect(Socket.all).toEqual([]);
    expect(headerState()).toBeNull();
    release();
    await settled((a) => a === "/api/act/product_board");
    expect(floorAsked()).toEqual([]);
  });
});

describe("a credential that may read the floor", () => {
  beforeEach(() => {
    server.scopes = ["floor", "product"];
  });

  it("opens both floor streams and reads the floor once the server has said who it is", async () => {
    await open("/p/borea/board");
    await settled((a) => a === "/api/v1/projects");
    expect(Source.all.map((s) => new URL(s.url, "http://panel.invalid").pathname)).toEqual(["/api/temporal/stream"]);
    expect(Socket.all.map((s) => new URL(s.url).pathname)).toEqual(["/api/stream"]);
    expect(headerState()).toBeTruthy();
  });

  it("closes both when the credential under the page becomes a product one, and opens them again when it is not", async () => {
    await open("/p/borea/board");
    await waitFor(() => expect(Socket.all).toHaveLength(1), { timeout: 5000 });
    const [engine, floor] = [Source.all[0]!, Socket.all[0]!];
    server.scopes = ["product"];
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    await waitFor(() => expect([engine.closed, floor.closed]).toEqual([true, true]));
    expect(headerState()).toBeNull();
    server.scopes = null;
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    await waitFor(() => expect(Socket.all).toHaveLength(2));
    expect(Source.all).toHaveLength(2);
    expect([Source.all[1]!.closed, Socket.all[1]!.closed]).toEqual([false, false]);
  });

  // What the floor said to the credential before is not drawn for the product one after it: the
  // line's verdict, the line list, what waits on a card. The board, which both read, is kept.
  it("drops what the floor's reads kept when the credential under the page becomes a product one", async () => {
    await open("/p/borea/board?card=7");
    const kept = [["projects"], ["floor", ""], ["inbox"]];
    await waitFor(() => expect(kept.map((key) => client.getQueryData(key) !== undefined)).toEqual([true, true, true]), { timeout: 5000 });
    server.scopes = ["product"];
    asked.length = 0;
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    await waitFor(() => expect(kept.map((key) => client.getQueryData(key))).toEqual([undefined, undefined, undefined]));
    expect(client.getQueryData(["board", "borea", "", ""])).toBeDefined();
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(floorAsked()).toEqual([]);
    // Kept, so not asked again.
    expect(asked.filter((a) => a.startsWith("/api/v1/board/"))).toEqual([]);
  });
});

// BeeverForge/beeverforge-panel#456. A `whoami` that could not be read is no credential: nothing of the
// floor or of the product area is asked or offered on a guess, the page says so once with the board's
// way to ask again, and what is on screen stays while it is asked.
describe("a credential that could not be read", () => {
  const LOCKED = "the credential store is locked";
  const said = () => screen.findAllByText(new RegExp(`^Who you are could not be read \\(${LOCKED}\\)`), undefined, { timeout: 5000 });
  const again = () => screen.getByRole("button", { name: "Read who you are again" });
  const pages = () => within(within(screen.getAllByRole("banner")[0]!).getByRole("navigation", { name: "Pages of borea" })).getAllByRole("link").map((a) => a.textContent);

  beforeEach(() => {
    server.whoamiFails = LOCKED;
    server.scopes = ["floor", "product"];
  });

  it.each(["/", "/logs", "/costs", "/p/borea", "/p/borea/logs", "/p/borea/product", "/p/borea/product/requirements", "/product", "/p/borea/card/7", "/p/borea/preview/7", "/p/borea/pr/12"])("at %s says so once, and asks nothing else", async (address) => {
    const router = await open(address);
    expect(await said()).toHaveLength(1);
    expect(again()).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(asked).toEqual(["/api/v1/whoami"]);
    expect(router.state.location.pathname).toBe(address);
    expect(headerState()).toBeNull();
    expect(screen.getByRole("main").getAttribute("aria-busy")).toBeNull();
    expect(screen.queryByText("Floor")).toBeNull();
  });

  it.each([
    ["/p/borea/board", "/api/v1/board/borea"],
    ["/p/borea/board?card=7", "/api/v1/board/borea?card=7"],
    ["/p/borea/board?pr=12", "/api/v1/board/borea"],
  ])("at %s draws the board, says so once, and asks nothing of the floor", async (address, until) => {
    await open(address);
    await settled((a) => a === until);
    expect(await said()).toHaveLength(1);
    expect(floorAsked()).toEqual([]);
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
  });

  it("offers the board and the page the address names in the top bar, and says why the lines are not listed", async () => {
    await open("/p/borea/logs");
    await said();
    expect(pages()).toEqual(["Board", "Logs"]);
    fireEvent.click(screen.getByRole("button", { name: /^borea . choose another line$/ }));
    expect(await screen.findByText("The lines are not asked for - who you are could not be read.")).toBeTruthy();
    expect(asked).toEqual(["/api/v1/whoami"]);
  });

  it("offers in the find box neither the floor nor a product, only to ask again", async () => {
    await open("/p/borea/logs");
    await said();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const box = await screen.findByPlaceholderText(/Find a card/, undefined, { timeout: 5000 });
    expect(screen.getAllByRole("option").map((o) => o.textContent?.trim())).toEqual(["Read who you are again"]);
    fireEvent.change(box, { target: { value: "borea" } });
    expect(await screen.findByText("Nothing is looked for: who you are could not be read.")).toBeTruthy();
    fireEvent.change(box, { target: { value: "" } });
    expect(asked).toEqual(["/api/v1/whoami"]);
    server.whoamiFails = "";
    fireEvent.click(await screen.findByRole("option", { name: "Read who you are again" }));
    await settled((a) => a === "/api/v1/projects");
    expect(screen.queryByText(/Who you are could not be read/)).toBeNull();
  });

  it.each([
    ["/p/borea/logs", false],
    ["/p/borea/board", true],
  ])("keeps %s on screen, its button busy, while it is asked again, and says so still when that fails", async (address, board) => {
    await open(address);
    await said();
    const region = board ? await screen.findByRole("region", { name: /^Ready for Work/ }, { timeout: 5000 }) : null;
    const line = (await said())[0]!;
    let release = () => {};
    server.whoami = new Promise((r) => (release = r));
    fireEvent.click(again());
    await waitFor(() => expect(client.getQueryState(["whoami"])?.status).toBe("pending"));
    await waitFor(() => expect(again().getAttribute("aria-busy")).toBe("true"));
    expect(line.isConnected && line.textContent!.includes(LOCKED), "the sentence went away while whoami was asked again").toBe(true);
    expect(screen.getByRole("main").getAttribute("aria-busy")).toBeNull();
    if (region) expect(region.isConnected, "the board was taken away while whoami was asked again").toBe(true);
    release();
    await waitFor(() => expect(again().getAttribute("aria-busy")).not.toBe("true"));
    expect(line.isConnected).toBe(true);
    expect(floorAsked()).toEqual([]);
  });

  it("opens the page and both streams once it answers, as for any floor credential", async () => {
    await open("/p/borea/logs");
    await said();
    server.whoamiFails = "";
    fireEvent.click(again());
    await settled((a) => a === "/api/v1/projects");
    expect(screen.queryByText(/Who you are could not be read/)).toBeNull();
    expect([Source.all.length, Socket.all.length]).toEqual([1, 1]);
    expect(pages()).toHaveLength(6);
  });

  it.each([
    [["floor", "product"], "/p/borea/board"],
    [["product"], "/p/borea/product"],
  ])("a card's link waits for the answer, and for %j lands where it always did", async (scopes, path) => {
    const router = await open("/p/borea/card/7");
    await said();
    server.whoamiFails = "";
    server.scopes = scopes;
    fireEvent.click(again());
    await waitFor(() => expect(router.state.location.pathname).toBe(path), { timeout: 5000 });
    expect(router.state.location.search).toEqual({ card: "7" });
  });

  it("is not said while an earlier answer stands", async () => {
    server.whoamiFails = "";
    await open("/p/borea/board");
    await settled((a) => a === "/api/v1/projects");
    server.whoamiFails = LOCKED;
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    expect(client.getQueryState(["whoami"])?.status).toBe("error");
    expect(screen.queryByText(/Who you are could not be read/)).toBeNull();
    expect(headerState()).toBeTruthy();
    expect(Socket.all.map((x) => x.closed)).toEqual([false]);
  });
});

// BeeverForge/beeverforge-panel#330. What a person may do is asked once for a project, and once that could
// not be read the page says so in its frame, offers nothing on a guess, and asks again when they say so.
describe("what a person may do on a line", () => {
  const NOT_YOURS = { allowed: false, why: "ana does not hold the operator role" };
  const EVERY = { card_move: { allowed: true }, card_create: { allowed: true }, card_close: { allowed: true } };
  const GONE = { status: 404, detail: "there is no project 'borea'" };
  const SAID = /^What you may do could not be read/;
  const said = () => screen.findByText(SAID, undefined, { timeout: 5000 });
  const again = () => screen.getByRole("button", { name: "Read what you may do again" });
  const card = () => screen.findByRole("button", { name: /Export the ledger/ }, { timeout: 5000 });
  const times = (address: string) => asked.filter((a) => a === address).length;
  const MAY = "/api/v1/may?project=borea";

  beforeEach(() => {
    server.scopes = ["floor", "product"];
    server.may = EVERY;
  });

  it("is what the board offers, from one read for the page and the drawers it opens", async () => {
    const router = await open("/p/borea/board");
    expect(await screen.findByRole("button", { name: "New card" }, { timeout: 5000 })).toBeTruthy();
    expect((await card()).getAttribute("aria-roledescription")).toBe("draggable");
    await act(() => router.navigate({ to: "/p/$project/board", params: { project: "borea" }, search: { card: "7" } }));
    expect(await screen.findByRole("button", { name: "Close card" }, { timeout: 5000 })).toBeTruthy();
    expect([times("/api/v1/version"), times(MAY), asked.filter((a) => a.startsWith("/api/v1/may")).length]).toEqual([1, 1, 1]);
    expect(screen.queryByText(SAID)).toBeNull();
  });

  it("is asked once for each line of the floor, whose switch is one line's, and once of no line, for a new one; and not at all by a page with no control that needs it", async () => {
    const reads = () => asked.filter((a) => a === "/api/v1/version" || a.startsWith("/api/v1/may"));
    await open("/");
    await settled((a) => a === MAY);
    expect(reads().sort()).toEqual(["/api/v1/may", MAY, "/api/v1/may?project=ceres", "/api/v1/version"]);
    cleanup();
    asked.length = 0;
    await open("/logs");
    await settled((a) => a === "/api/v1/jobs");
    expect(reads()).toEqual([]);
  });

  it("leaves a person of the floor who may change nothing a board to read, and says nothing failed", async () => {
    server.may = { card_move: NOT_YOURS, card_create: NOT_YOURS };
    await open("/p/borea/board?card=7");
    expect(await screen.findByText("Thread", undefined, { timeout: 5000 })).toBeTruthy();
    await settled((a) => a === MAY);
    expect(screen.queryByRole("button", { name: "Close card" })).toBeNull();
    expect(screen.queryByLabelText("Comment on #7")).toBeNull();
    expect(document.querySelector("[aria-roledescription]")).toBeNull();
    expect(screen.queryByText(SAID)).toBeNull();
    // A stop is said to them on the floor: the product side's read of the card is not theirs to wait for.
    expect(asked).not.toContain("/api/act/product_board");
  });

  it.each([
    ["the answer", () => (server.may = GONE), GONE.detail],
    ["what the server serves", () => (server.versionFails = "the image could not be read"), "the image could not be read"],
  ])("is said once, politely, when %s could not be read, with nothing offered", async (_what, fail, why) => {
    fail();
    await open("/p/borea/board");
    const line = await said();
    expect(line.textContent).toBe(`What you may do could not be read (${why}), so what depends on it is not offered until it is read again.`);
    expect(line.closest('[role="status"]')).toBeTruthy();
    expect(line.closest('[role="alert"]')).toBeNull();
    await card();
    expect(screen.getAllByText(SAID)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
    expect(document.querySelector('[aria-roledescription="draggable"]')).toBeNull();
    // Who they are was read, so it is not said to have failed.
    expect(screen.queryByText(/Who you are could not be read/)).toBeNull();
  });

  it("stays said, its button busy, while it is asked again, and the board then follows the answer", async () => {
    server.may = GONE;
    await open("/p/borea/board");
    const line = await said();
    await card();
    expect(times(MAY)).toBe(1);
    let release = () => {};
    server.mayHeld = new Promise((r) => (release = r));
    fireEvent.click(again());
    await waitFor(() => expect(again().getAttribute("aria-busy")).toBe("true"));
    expect(line.isConnected && line.textContent!.includes(GONE.detail), "the sentence went away while it was asked again").toBe(true);
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
    server.may = EVERY;
    release();
    expect(await screen.findByRole("button", { name: "New card" }, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByText(SAID)).toBeNull();
    // Who this is and what the server serves were asked again with it.
    expect([times("/api/v1/whoami"), times("/api/v1/version"), times(MAY)]).toEqual([2, 2, 2]);
  });

  it("goes away once asked again of a core put in its place that does not serve the answer, and the board is offered as before the panel could ask", async () => {
    server.may = GONE;
    await open("/p/borea/board");
    await said();
    server.may = null;
    fireEvent.click(again());
    expect(await screen.findByRole("button", { name: "New card" }, { timeout: 5000 })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(SAID)).toBeNull());
  });

  it.each(["/p/borea/board?card=7", "/p/borea/board?pr=12"])("is said in the drawer as well at %s, where the frame cannot be pressed", async (address) => {
    server.may = GONE;
    await open(address);
    const drawer = await screen.findByRole("dialog", undefined, { timeout: 5000 });
    expect(await within(drawer).findByText(SAID, undefined, { timeout: 5000 })).toBeTruthy();
    server.may = EVERY;
    fireEvent.click(within(drawer).getByRole("button", { name: "Read what you may do again" }));
    await waitFor(() => expect(screen.queryByText(SAID)).toBeNull());
  });

  it("is asked by a credential for the product area alone too, which the server refuses the board's changes", async () => {
    server.scopes = ["product"];
    server.may = { card_move: NOT_YOURS, card_create: NOT_YOURS, card_close: NOT_YOURS, product_say: { allowed: true } };
    await open("/p/borea/board");
    await card();
    await settled((a) => a === MAY);
    expect(screen.queryByText(SAID)).toBeNull();
    expect(screen.getByText(/^Read only/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
    expect(document.querySelector('[aria-roledescription="draggable"]')).toBeNull();
    expect(floorAsked()).toEqual([]);
  });

  it("is not said to have failed to that credential on an older core, which keeps the version read from it", async () => {
    server.scopes = ["product"];
    server.may = null;
    await open("/p/borea/board");
    await card();
    await settled((a) => a === "/api/v1/version");
    expect(screen.queryByText(SAID)).toBeNull();
    expect(screen.getByText(/^Read only/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
    expect(times("/api/v1/version")).toBe(1);
    expect(asked.some((a) => a.startsWith("/api/v1/may"))).toBe(false);
    expect(floorAsked()).toEqual([]);
  });
});

// BeeverForge/beeverforge-panel#249 (rows A19 and E8). A credential refused the product owner's
// area meets one refusal that names it at a product address, with its board where it has one, and
// is asked nothing of that area; the product room is offered to it nowhere.
describe.each([
  ["a board credential", ["floor"], "is for the board", true],
  ["a credential scoped to no area", [] as string[], "is scoped to no area", false],
])("%s", (_, scopes, said, board) => {
  const refusal = () =>
    screen.findByText(new RegExp(`^This credential ${said}, and the product owner's room is refused to it: it needs a product credential, or the administrator's\\.`), undefined, { timeout: 5000 });

  beforeEach(() => {
    server.scopes = scopes;
  });

  it("is refused a line's product room by name, and asked nothing of the product area", async () => {
    const router = await open("/p/borea/product");
    await refusal();
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(asked.filter(isProductRoute)).toEqual([]);
    const link = screen.queryByRole("link", { name: "Open the board of borea" });
    expect(link?.getAttribute("href") ?? null).toBe(board ? "/p/borea/board" : null);
    if (!link) return;
    fireEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/borea/board"));
    await settled((a) => a === "/api/v1/board/borea");
    expect(asked.filter(isProductRoute)).toEqual([]);
  });

  // The requirements are the product owner's too, at an address under the room's.
  it("is refused the product's requirements by name, and asked nothing of the product area", async () => {
    await open("/p/borea/product/requirements");
    await refusal();
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(asked.filter(isProductRoute)).toEqual([]);
    expect(screen.queryByRole("link", { name: "Open the board of borea" })?.getAttribute("href") ?? null).toBe(board ? "/p/borea/board" : null);
  });

  it("is refused the product room an address names no line of", async () => {
    await open("/product");
    await refusal();
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(asked.filter(isProductRoute)).toEqual([]);
    expect(screen.queryByRole("link", { name: "Choose a board on the floor" })?.getAttribute("href") ?? null).toBe(board ? "/" : null);
  });

  it("is offered the product room in neither the top bar, nor the list of a line's pages, nor the find box", async () => {
    await open("/p/borea/board");
    await settled((a) => a === "/api/v1/board/borea");
    const bar = screen.getAllByRole("banner")[0]!;
    expect(within(within(bar).getByRole("navigation", { name: "Pages of borea" })).getAllByRole("link").map((a) => a.textContent)).toEqual(["Line", "Board", "Logs", "Costs"]);
    fireEvent.click(within(bar).getByRole("button", { name: "Board — choose another page" }));
    const list = await screen.findByRole("dialog", { name: "Pages of borea" });
    expect(within(list).getAllByRole("link").map((a) => a.textContent)).toEqual(["Line", "Board", "Logs", "Costs"]);
    fireEvent.keyDown(list, { key: "Escape" });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByPlaceholderText(/Find a card/, undefined, { timeout: 5000 }), { target: { value: "borea" } });
    const offered = () => screen.queryAllByRole("option").map((o) => o.textContent?.trim());
    // A board credential reads the lines and is offered their pages; one scoped to no area reads none.
    if (board) await waitFor(() => expect(offered()).toContain("borea · Board"), { timeout: 5000 });
    else await act(() => new Promise((r) => setTimeout(r, 80)));
    // Neither the room nor its requirements, which are the product owner's area too (#246).
    expect(offered().filter((o) => / · (Product|Room|Requirements)$/.test(o ?? ""))).toEqual([]);
    expect(asked.filter(isProductRoute)).toEqual([]);
  });

  it.runIf(board)("goes from the refusal to another line's own page, not to another refusal", async () => {
    const router = await open("/p/borea/product");
    await refusal();
    fireEvent.click(await screen.findByRole("button", { name: "borea — choose another line" }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole("option", { name: /^ceres/ }, { timeout: 5000 }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/ceres"));
    expect(asked.filter(isProductRoute)).toEqual([]);
  });
});

// BeeverForge/beeverforge-panel#248 (rows A17, C66, E6 and E7). The card and preview links the
// product role sends open, for the product credential they are sent to, the product room of the
// line they name, with that card open; a preview link walks into the running preview, and where it
// cannot, the card is open and says why.
describe("a link the product role sends, followed by a product credential", () => {
  const roomCard = () => screen.findByRole("heading", { name: "#7 Export the ledger" }, { timeout: 5000 });

  beforeEach(() => {
    // The room was last left on another view (#225), and another product was visited last: the
    // link decides both.
    localStorage.setItem("bf.prod.panel", "reqs");
    localStorage.setItem("bf.line", "ceres");
    server.products = ["ceres", "borea"];
  });

  it("opens the card in the room of the line it names, at the room's own address", async () => {
    const router = await open("/p/borea/card/7");
    await roomCard();
    expect(router.state.location.pathname).toBe("/p/borea/product");
    expect(router.state.location.search).toEqual({ card: "7" });
    expect(within(screen.getByRole("navigation", { name: "The product" })).getByRole("button", { name: "Cards" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByRole("complementary", { name: "Cards" })).getByRole("heading", { name: "#7 Export the ledger" })).toBeTruthy();
    expect(asked.some((a) => a.startsWith("/api/v1/preview/"))).toBe(false);
    expect(floorAsked()).toEqual([]);
  });

  it("walks into a running preview, and forgets the walk so Back lands on the card", async () => {
    server.preview = { live: true, state: "live", services: [{ name: "db" }, { name: "web", url: "https://pv-7.preview.example/?key=k", from_change: true }] };
    const router = await open("/p/borea/preview/7");
    await waitFor(() => expect(left).toEqual(["https://pv-7.preview.example/?key=k"]), { timeout: 5000 });
    await waitFor(() => expect(router.state.location.search).toEqual({ card: "7" }));
    expect(router.state.location.pathname).toBe("/p/borea/product");
    await roomCard();
    expect(floorAsked()).toEqual([]);
  });

  it.each([
    [
      "is not running",
      // An address kept from when it last ran is not one to walk into.
      { live: false, state: "ended", headline: "No preview of this card", why: "nobody started one", services: [{ name: "web", url: "https://pv-7.preview.example/", from_change: true }] },
      /^The preview of #7 is not running, so it was not opened: No preview of this card — nobody started one\. The card is below\.$/,
    ],
    ["could not be read", "fail" as const, /^The preview of #7 could not be read, so it was not opened: the preview store is locked\. The card is below\.$/],
    [
      "is up at an address that is not a web one",
      { live: true, services: [{ name: "web", url: "javascript:alert(1)", from_change: true }] },
      /^The preview of #7 is up, but its address is not a web address, so it was not opened\. The card is below\.$/,
    ],
  ])("shows the card and says why when the preview %s", async (_, preview, said) => {
    server.preview = preview;
    await open("/p/borea/preview/7");
    expect(await screen.findByText(said, undefined, { timeout: 5000 })).toBeTruthy();
    await roomCard();
    expect(left).toEqual([]);
  });

  it("walks once: back to the cards and into the card again opens the card alone", async () => {
    server.preview = { live: false, headline: "No preview of this card" };
    const router = await open("/p/borea/preview/7");
    await screen.findByText(/The preview of #7 is not running/, undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "All cards" }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    fireEvent.click(await screen.findByRole("button", { name: /#7 / }, { timeout: 5000 }));
    await roomCard();
    expect(screen.queryByText(/The preview of #7/)).toBeNull();
  });
});

describe("a link the product role sends, followed by a floor credential", () => {
  beforeEach(() => {
    server.scopes = ["floor", "product"];
  });

  it("walks into a running preview from the board's drawer, and marks that history entry so Back does not walk in again", async () => {
    server.preview = { live: true, state: "live", services: [{ name: "db", url: "https://db-7.preview.example/?key=k", from_change: false }, { name: "web", url: "https://pv-7.preview.example/?key=k", from_change: true }] };
    const router = await open("/p/borea/preview/7");
    await waitFor(() => expect(left).toEqual(["https://db-7.preview.example/?key=k"]), { timeout: 5000 });
    expect(router.state.location.pathname).toBe("/p/borea/board");
    expect(router.state.location.search).toEqual({ card: "7", preview: true });
    expect((window.history.state as { previewWalked?: boolean }).previewWalked).toBe(true);
  });

  it.each([
    ["/p/borea/card/7", { card: "7" }],
    ["/p/borea/preview/7", { card: "7", preview: true }],
    ["/p/borea/pr/12", { pr: "12" }],
  ])("opens %s on the board, as it always did", async (address, search) => {
    const router = await open(address);
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/borea/board"), { timeout: 5000 });
    expect(router.state.location.search).toEqual(search);
    expect(left).toEqual([]);
  });
});
