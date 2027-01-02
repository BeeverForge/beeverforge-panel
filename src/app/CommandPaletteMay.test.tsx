// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#337. The ways to a write that are no button of a page: the find box offers a
// scan only on a line where the server lets this person ask for one, and an address opens a new card's form
// only for whoever may create one. The router, the shell, the line's layout, the find box and the requests are
// the real ones; each page is a stand-in, and the server one at the browser's own door.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

vi.mock("../live/engine", () => ({ startEngineStream: () => () => {} }));
vi.mock("../live/floorSocket", () => ({ startFloorSocket: () => ({ follow: () => {}, close: () => {} }) }));
vi.mock("../features/logs/LogsPage", () => ({ LogsPage: () => <p data-testid="page">runs</p> }));
vi.mock("../features/board/BoardPage", () => ({ BoardPage: () => <p data-testid="page">board</p> }));

type Rows = Record<string, { allowed: boolean; why?: string }>;
const YES = { allowed: true };
const NO = { allowed: false, why: "vera does not hold the operator role" };
const server = {
  scopes: null as string[] | null,
  /** What may be done on each line; a line it does not name could not be read. */
  may: {} as Record<string, Rows>,
  reads: ["may"] as string[] | undefined,
  jobs: [] as unknown[],
  held: null as Promise<void> | null,
  /** Each line's verdict on the floor's read, where a test needs its lane. */
  perProject: {} as Record<string, unknown>,
};
let asked: string[];
let client: QueryClient;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function answer(address: string, init?: RequestInit): Promise<Response> {
  const url = new URL(address, "http://panel.invalid");
  const path = url.pathname;
  asked.push(`${init?.method ?? "GET"} ${path}${url.search}`);
  if (init?.method === "POST") return json({ ok: true, message: "" });
  if (path === "/api/v1/whoami") return json({ id: "vera", scopes: server.scopes, roles: [], projects: null });
  // An older core keeps this read from a credential for the product area alone.
  if (path === "/api/v1/version" && !server.reads && server.scopes?.join() === "product") return json({ detail: "this credential is scoped to product" }, 403);
  if (path === "/api/v1/version") return json({ version: "1", reads: server.reads });
  if (path === "/api/v1/may") {
    await server.held;
    const project = url.searchParams.get("project")!;
    return server.may[project] ? json({ project, card: null, roles: [], actions: server.may[project] }) : json({ detail: "the grants could not be read" }, 500);
  }
  if (path === "/api/v1/projects" || path === "/api/v1/product/projects") return json(["acme", "borea", "ceres"].map((name) => ({ name, enabled: true })));
  if (path === "/api/v1/temporal/jobs") return json({ connected: true, jobs: server.jobs });
  if (path.startsWith("/api/v1/floor")) return json({ word: "Armed", clause: "nothing is running", level: "ok", per_project: server.perProject });
  if (path.startsWith("/api/v1/board/")) return json({ board: true, columns: [], cards: [] });
  return json([]);
}

async function open(address: string) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/logs", address] }) });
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
  await screen.findByTestId("page", undefined, { timeout: 5000 });
  return router;
}

const mays = () => asked.filter((a) => a.startsWith("GET /api/v1/may")).sort();
/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock: the
 *  stand-in answers in a few, so a slow machine passes no later request by. */
const quiet = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(() => {
  asked = [];
  Object.assign(server, { scopes: null, may: {}, reads: ["may"], jobs: [], held: null, perProject: {} });
  localStorage.clear();
  vi.stubGlobal("fetch", answer);
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe("the find box's scan", () => {
  const find = async () => {
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await screen.findByPlaceholderText(/Find a card/, undefined, { timeout: 5000 });
    // The lines are listed from the same read the scans are offered over.
    await screen.findByRole("option", { name: "ceres" });
    await waitFor(() => expect(client.getQueryData(["engine"])).toBeDefined());
  };
  const scans = () => screen.queryAllByRole("option", { name: /^Pick up the next card/ }).map((o) => o.textContent!.trim());
  const heading = () => screen.queryByText("Do", { exact: true });

  it("is offered on each line where the server allows it, and Enter asks for that one", async () => {
    server.may = { acme: { scan: NO }, borea: { scan: YES }, ceres: { scan: YES, enable: NO } };
    await open("/logs");
    await find();
    await waitFor(() => expect(scans()).toEqual(["Pick up the next card on borea now", "Pick up the next card on ceres now"]));
    expect(heading()).toBeTruthy();
    const input = screen.getByPlaceholderText(/Find a card/);
    fireEvent.change(input, { target: { value: "scan to-do borea" } });
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(asked.filter((a) => a.startsWith("POST"))).toEqual(["POST /api/projects/borea/scan"]));
  });

  it("is not offered, nor its group, to a person who may ask for none", async () => {
    server.may = { acme: { scan: NO }, borea: { scan: NO }, ceres: { enable: YES } };
    await open("/logs");
    await find();
    await waitFor(() => expect(mays()).toHaveLength(3));
    await quiet();
    expect([scans(), heading()]).toEqual([[], null]);
    // What the box finds is read, and stays.
    expect(screen.getByRole("option", { name: "All runs" })).toBeTruthy();
    // Nor by the words that find it.
    const input = screen.getByPlaceholderText(/Find a card/);
    fireEvent.change(input, { target: { value: "scan to-do" } });
    await waitFor(() => expect(screen.queryAllByRole("option")).toEqual([]));
    fireEvent.keyDown(input, { key: "Enter" });
    await quiet();
    expect(asked.filter((a) => a.startsWith("POST"))).toEqual([]);
  });

  it("is not offered on a guess, while the answer is on its way or once it could not be read", async () => {
    let release = () => {};
    server.held = new Promise((r) => (release = r));
    server.may = { acme: { scan: YES } };
    await open("/logs");
    await find();
    await waitFor(() => expect(mays()).toHaveLength(3));
    expect([scans(), heading()]).toEqual([[], null]);
    release();
    // acme's answer came, and the other two failed.
    await waitFor(() => expect(scans()).toEqual(["Pick up the next card on acme now"]));
  });

  it("asks nothing until the box is open, and then once for each line where a scan could start something", async () => {
    server.may = { acme: { scan: YES }, borea: { scan: YES }, ceres: { scan: YES } };
    server.jobs = [{ project: "borea", issue: "4", status: "running", state: "implementing" }];
    await open("/logs");
    await quiet();
    expect(asked.filter((a) => /\/(may|version)\b/.test(a))).toEqual([]);
    await find();
    await waitFor(() => expect(scans()).toHaveLength(2));
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await waitFor(() => expect(screen.queryByPlaceholderText(/Find a card/)).toBeNull());
    await find();
    await quiet();
    expect(mays()).toEqual(["GET /api/v1/may?project=acme", "GET /api/v1/may?project=ceres"]);
  });

  // PANEL-21. A line builds as many cards at once as its lane holds: where the server says the lane has room
  // beside the card it runs, a scan could start the next one. Where it says no lane, a line a job holds has none.
  it("is offered on a line whose lane, as the server says it, has room beside the card it runs", async () => {
    server.may = { acme: { scan: YES }, borea: { scan: YES }, ceres: { scan: YES } };
    server.jobs = [
      { project: "borea", issue: "4", status: "running", state: "implementing" },
      { project: "ceres", issue: "5", status: "running", state: "implementing" },
    ];
    const verdict = { word: "Working", short: "Working", level: "ok", cause: "running", clause: "a card is on the line", cmd: "" };
    server.perProject = { borea: { ...verdict, lane: { lane: 2, running: 1, cards: ["4"] } }, ceres: verdict };
    await open("/logs");
    await find();
    await waitFor(() => expect(scans()).toEqual(["Pick up the next card on acme now", "Pick up the next card on borea now"]));
  });

  it("is offered as before on a core that does not say what a person may do", async () => {
    server.reads = undefined;
    await open("/logs");
    await find();
    await waitFor(() => expect(scans()).toHaveLength(3));
    expect(mays()).toEqual([]);
  });
});

describe("an address that opens a new card's form", () => {
  const LINK = "/p/borea/board?create=1";
  const search = (router: Awaited<ReturnType<typeof open>>) => router.state.location.searchStr;

  it("keeps what it asks for, for whoever may create a card", async () => {
    server.may = { borea: { card_create: YES } };
    const router = await open(LINK);
    await waitFor(() => expect(mays()).toHaveLength(1));
    await quiet();
    expect(router.state.location.search).toEqual({ create: true });
  });

  it("drops it for whoever may not, and leaves the board, the rest of the address and no step back to it", async () => {
    server.may = { borea: { card_create: NO, card_move: YES } };
    const router = await open(`${LINK}&card=7`);
    await waitFor(() => expect(router.state.location.search).toEqual({ card: "7" }));
    expect(search(router)).not.toContain("create");
    expect(screen.getByTestId("page").textContent).toBe("board");
    await act(async () => void router.history.back());
    await waitFor(() => expect(router.state.location.pathname).toBe("/logs"));
  });

  it.each([
    ["which the server refuses it", ["may"]],
    ["on an older core, which does not tell it so", undefined],
  ])("drops it for a credential of the product area alone, whose board is read only, %s", async (_core, reads) => {
    Object.assign(server, { scopes: ["product"], reads, may: { borea: { card_create: NO } } });
    const router = await open(LINK);
    await waitFor(() => expect(search(router)).not.toContain("create"));
    expect(router.state.location.pathname).toBe("/p/borea/board");
  });

  it("keeps it until the server has answered, and through a read that failed, which refuses nothing", async () => {
    let release = () => {};
    server.held = new Promise((r) => (release = r));
    const router = await open(LINK);
    await waitFor(() => expect(mays()).toHaveLength(1));
    await quiet();
    expect(router.state.location.search).toEqual({ create: true });
    release();
    fireEvent.click(await screen.findByRole("button", { name: "Read what you may do again" }));
    await quiet();
    expect(router.state.location.search).toEqual({ create: true });
    server.may = { borea: { card_create: NO } };
    fireEvent.click(screen.getByRole("button", { name: "Read what you may do again" }));
    await waitFor(() => expect(search(router)).not.toContain("create"));
  });

  it("keeps it when what they may do is taken back while the form is open: the draft in it is the form's to keep", async () => {
    server.may = { borea: { card_create: YES } };
    const router = await open(LINK);
    await waitFor(() => expect(mays()).toHaveLength(1));
    await quiet();
    server.may = { borea: { card_create: NO } };
    await act(async () => void (await client.refetchQueries({ queryKey: ["may"] })));
    await quiet();
    expect(router.state.location.search).toEqual({ create: true });
  });
});
