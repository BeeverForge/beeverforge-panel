// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#332. A line's page offers pickup and a scan to who may, each by its own row
// of the server's answer, and asks for the board's columns by theirs (#340). The page, the line's layout, the
// queries, the hook and the requests are the real ones; the server is a stand-in at the browser's own door. The
// run's log and the tech lead are other tests'.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { LineLayout } from "../../app/LineLayout";
import { WORDS } from "../../testing/words";
import { LinePage } from "./LinePage";

vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: [], link: "live" }) }));
vi.mock("./TechLead", () => ({ TechLead: () => null }));

const WHY = "vera does not hold the operator role that enable requires: ask somebody who holds the operator role";
const NO = { allowed: false, reason: "not_role", why: WHY };
const YES = { allowed: true };

const server = { actions: {} as Record<string, unknown> | "fails", held: null as Promise<void> | null, refuses: "" };
let sent: string[];
let client: QueryClient;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function answer(address: string, init?: RequestInit): Promise<Response> {
  const path = new URL(address, "http://panel.invalid").pathname;
  if (init?.method === "POST") sent.push(path);
  if (init?.method === "POST" && server.refuses && sent.includes(path)) return json({ detail: server.refuses }, 403);
  if (init?.method === "POST") return json({ ok: true, message: "" });
  if (path === "/api/v1/whoami") return json({ id: "ana", scopes: null, roles: [], projects: null });
  if (path === "/api/v1/version") return json({ version: "1", reads: ["may"] });
  if (path === "/api/v1/may") {
    await server.held;
    return server.actions === "fails" ? json({ detail: "the grants could not be read" }, 500) : json({ project: "acme", card: null, roles: [], actions: server.actions });
  }
  if (path === "/api/v1/projects") return json(["acme", "borea"].map((name) => ({ name, enabled: false })));
  if (path === "/api/v1/temporal/jobs") return json({ connected: true, jobs: [] });
  if (path.startsWith("/api/v1/floor")) return json({ word: "Armed", clause: "nothing is running", level: "ok" });
  if (path.startsWith("/api/factory/")) return json({});
  return json([]);
}

function open() {
  const root = createRootRoute({ component: Outlet });
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: LineLayout });
  const page = createRoute({ getParentRoute: () => line, path: "/", component: LinePage });
  const router = createRouter({ routeTree: root.addChildren([line.addChildren([page])]), history: createMemoryHistory({ initialEntries: ["/p/acme"] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  return router;
}

const scan = () => screen.queryByRole("button", { name: "Pick up the next card now" });
const pickup = () => screen.findByRole<HTMLButtonElement>("switch", { name: "Pickup for acme" });
/** Once the line is read, and long enough for whatever is on its way to arrive: by turns of the event loop and
 *  not by the clock, since the stand-in answers in a few, however slow the machine. */
async function settled() {
  await screen.findByText("No card is on this line.");
  await act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  sent = [];
  Object.assign(server, { actions: { enable: YES, scan: YES }, held: null, refuses: "" });
  vi.stubGlobal("fetch", answer);
  window.scrollTo = () => {};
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

it("offers a scan and turns pickup for who may do both", async () => {
  open();
  await waitFor(() => expect(scan()).toBeTruthy());
  fireEvent.click(scan()!);
  await waitFor(() => expect(sent).toEqual(["/api/projects/acme/scan"]));
  fireEvent.click(await pickup());
  await waitFor(() => expect(sent).toEqual(["/api/projects/acme/scan", "/api/projects/acme/enabled"]));
});

// BeeverForge/beeverforge-panel#338.
it("leaves a refused scan's sentence on its own line", async () => {
  server.refuses = "ana no longer operates acme";
  const router = open();
  await waitFor(() => expect(scan()).toBeTruthy());
  fireEvent.click(scan()!);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(server.refuses));
  await act(() => router.navigate({ href: "/p/borea" }));
  expect(await screen.findByRole("heading", { level: 1, name: "borea" })).toBeTruthy();
  await waitFor(() => expect(scan()).toBeTruthy());
  expect(screen.queryByRole("alert")).toBeNull();
});

it("offers a scan by its own row, and not by pickup's", async () => {
  server.actions = { enable: NO, scan: YES };
  open();
  await waitFor(() => expect(scan()).toBeTruthy());
  cleanup();
  server.actions = { enable: YES, scan: { allowed: false } };
  open();
  await waitFor(async () => expect((await pickup()).hasAttribute("aria-disabled")).toBe(false));
  await settled();
  expect(scan()).toBeNull();
});

it("says to who may not turn pickup whether it is on, and why they may not", async () => {
  server.actions = { enable: NO, scan: NO };
  open();
  const at = await screen.findByRole<HTMLButtonElement>("switch", { name: "Pickup for acme", description: WHY });
  expect(screen.getByText("Pickup off")).toBeTruthy();
  expect([at.disabled, at.tabIndex, at.getAttribute("aria-disabled")]).toEqual([false, 0, "true"]);
  act(() => at.focus());
  expect(document.activeElement).toBe(at);
  fireEvent.click(at);
  await settled();
  expect(at.getAttribute("aria-checked")).toBe("false");
  expect(sent).toEqual([]);
});

// BeeverForge/beeverforge-panel#340. The core refuses this row to who may only read, and does not mark it as one
// that only reads: the page sent it for them all the same, as it opened.
describe("the board's columns", () => {
  const COLUMNS = "/api/act/project_board_columns";
  const strip = () => screen.findByRole("region", { name: "Board columns" });

  it("are asked for by who may, once the server has said so", async () => {
    let answered = () => {};
    Object.assign(server, { actions: { project_board_columns: YES }, held: new Promise<void>((done) => (answered = done)) });
    open();
    await strip();
    await settled();
    expect(sent).toEqual([]);
    answered();
    await waitFor(() => expect(sent).toEqual([COLUMNS]));
  });

  it.each([
    ["in the server's words", { ...NO, why: "ask an operator" }, "ask an operator"],
    ["in the panel's where it gave none", { allowed: false }, "The server does not let you read this board's columns."],
  ])("are not asked for by who may not, who is told why, %s", async (_how, no, said) => {
    server.actions = { enable: YES, scan: YES, project_board_columns: no };
    open();
    await waitFor(async () => expect((await strip()).textContent).toContain(said));
    await settled();
    expect(sent).toEqual([]);
  });

  it("are not asked for on a guess", async () => {
    server.actions = "fails";
    open();
    await waitFor(async () => expect((await strip()).textContent).toContain("The board's columns are not asked for until what you may do is read again."));
    expect(sent).toEqual([]);
  });
});

describe("before there is an answer, and without one", () => {
  it.each([
    ["is on its way", () => (server.held = new Promise(() => {}))],
    ["could not be read", () => (server.actions = "fails")],
    ["says nothing of either", () => (server.actions = {})],
  ])("offers neither when what the person may do %s, and still says that pickup is off", async (_how, given) => {
    given();
    open();
    const at = await pickup();
    await settled();
    expect(scan()).toBeNull();
    expect(screen.getByText("Pickup off")).toBeTruthy();
    expect(at.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(at);
    await settled();
    expect(sent).toEqual([]);
  });
});
