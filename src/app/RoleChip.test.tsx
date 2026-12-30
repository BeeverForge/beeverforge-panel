// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#339. What a person is on a line is said once, in the bar every page of that line
// shares, in the server's own names, and only once the server has said it. The router, the shell, the line's
// bar and the requests are the real ones; each page is a stand-in, and the server one at the browser's own door.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { q } from "../api/queries";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

vi.mock("../live/engine", () => ({ startEngineStream: () => () => {} }));
vi.mock("../live/floorSocket", () => ({ startFloorSocket: () => ({ follow: () => {}, close: () => {} }) }));
vi.mock("../features/floor/FloorPage", () => ({ FloorPage: () => <p data-testid="page">floor</p> }));
vi.mock("../features/line/LinePage", () => ({ LinePage: () => <p data-testid="page">line</p> }));
vi.mock("../features/board/BoardPage", () => ({ BoardPage: () => <p data-testid="page">board</p> }));
vi.mock("../features/logs/LogsPage", () => ({ LogsPage: () => <p data-testid="page">runs</p> }));
vi.mock("../features/costs/CostsPage", () => ({ CostsPage: () => <p data-testid="page">costs</p> }));
vi.mock("../features/product/ProductPage", () => ({ ProductRoute: () => <p data-testid="page">room</p>, ProductIndex: () => null }));
vi.mock("../features/requirements/RequirementsPage", () => ({ RequirementsPage: () => <p data-testid="page">requirements</p> }));

const server = {
  scopes: null as string[] | null,
  /** The person's roles on each line; the read of a line it does not name fails. */
  roles: {} as Record<string, string[] | null>,
  reads: ["may"] as string[] | undefined,
  held: null as Promise<void> | null,
  linesHeld: null as Promise<void> | null,
};
let asked: string[];
let client: QueryClient;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function answer(address: string, init?: RequestInit): Promise<Response> {
  const url = new URL(address, "http://panel.invalid");
  const path = url.pathname;
  asked.push(`${init?.method ?? "GET"} ${path}${url.search}`);
  if (path === "/api/v1/whoami") return json({ id: "vera", display: "Vera", scopes: server.scopes, roles: [], projects: null });
  if (path === "/api/v1/version") return json({ version: "1", reads: server.reads });
  if (path === "/api/v1/may") {
    await server.held;
    const project = url.searchParams.get("project")!;
    return project in server.roles ? json({ project, card: null, roles: server.roles[project], actions: {} }) : json({ detail: "the grants could not be read" }, 500);
  }
  if (path === "/api/v1/projects") await server.linesHeld;
  if (path === "/api/v1/projects" || path === "/api/v1/product/projects") return json(["acme", "borea"].map((name) => ({ name, enabled: true })));
  if (path === "/api/v1/temporal/jobs") return json({ connected: true, jobs: [] });
  if (path.startsWith("/api/v1/floor")) return json({ word: "Armed", clause: "nothing is running", level: "ok", per_project: {} });
  return json([]);
}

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
  await screen.findByTestId("page", undefined, { timeout: 5000 });
  return router;
}

const mays = () => asked.filter((a) => a.startsWith("GET /api/v1/may"));
const chip = () => screen.queryByTestId("your-role");
const signedIn = () => screen.getByTestId("signed-in-as").textContent;
/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock: the
 *  stand-in answers in a few, so a slow machine passes no later request by. */
const quiet = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(() => {
  asked = [];
  Object.assign(server, { scopes: null, roles: { acme: ["viewer"], borea: ["approver", "operator"] }, reads: ["may"], held: null, linesHeld: null });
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

describe("what the person is on the line on screen", () => {
  it.each([
    ["line", "/p/acme"],
    ["board", "/p/acme/board"],
    ["runs", "/p/acme/logs"],
    ["costs", "/p/acme/costs"],
    ["room", "/p/acme/product"],
    ["requirements", "/p/acme/product/requirements"],
  ])("is said once on its %s page, in its bar, and by one read", async (_, address) => {
    await open(address);
    await waitFor(() => expect(chip()).not.toBeNull());
    // Named whole for whoever does not see where it stands, and no control.
    expect(chip()!.textContent).toBe("Your role on acme: Viewer");
    expect(within(screen.getByRole("banner")).getAllByText("Viewer")).toHaveLength(1);
    expect(screen.getAllByText(/viewer/i)).toHaveLength(1);
    expect(chip()!.querySelector("button, a, [tabindex]")).toBeNull();
    await quiet();
    expect(mays()).toEqual(["GET /api/v1/may?project=acme"]);
  });

  it("is every role the server names, in its order and by its names, and the next line's on the next line", async () => {
    server.roles.acme = ["operator", "product-owner", "a-role-of-tomorrow"];
    const router = await open("/p/acme/board");
    await waitFor(() => expect(chip()?.textContent).toBe("Your role on acme: Operator \u00b7 Product-owner \u00b7 A-role-of-tomorrow"));
    // What a full bar cuts is on the chip.
    expect(chip()!.firstElementChild!.getAttribute("title")).toBe(chip()!.textContent);
    await act(() => router.navigate({ to: "/p/$project/board", params: { project: "borea" } }));
    await waitFor(() => expect(chip()?.textContent).toBe("Your role on borea: Approver \u00b7 Operator"));
  });

  it("is not guessed while the server is asked", async () => {
    let release = () => {};
    server.held = new Promise((r) => (release = r));
    server.scopes = ["floor", "product"];
    await open("/p/acme/board");
    await waitFor(() => expect(mays()).toHaveLength(1));
    await quiet();
    expect(chip()).toBeNull();
    expect(signedIn()).toBe("Vera \u00b7 floor, product");
    release();
    await waitFor(() => expect(chip()).not.toBeNull());
    expect(signedIn()).toBe("Vera");
  });

  it("is not drawn when it could not be read, which the page's banner says", async () => {
    server.roles = {};
    server.scopes = ["floor", "product"];
    await open("/p/acme/board");
    expect(await screen.findByRole("button", { name: "Read what you may do again" })).toBeTruthy();
    await quiet();
    expect(mays()).toHaveLength(1);
    expect(chip()).toBeNull();
    expect(signedIn()).toBe("Vera \u00b7 floor, product");
    server.roles = { acme: ["viewer"] };
    fireEvent.click(screen.getByRole("button", { name: "Read what you may do again" }));
    await waitFor(() => expect(chip()?.textContent).toBe("Your role on acme: Viewer"));
  });

  it("is not asked for again by coming back to a line whose answer failed: the person asks again", async () => {
    delete server.roles.borea;
    const router = await open("/p/borea/board");
    await screen.findByRole("button", { name: "Read what you may do again" });
    const go = (project: string) => act(() => router.navigate({ to: "/p/$project/board", params: { project } }));
    await go("acme");
    await waitFor(() => expect(chip()?.textContent).toBe("Your role on acme: Viewer"));
    await go("borea");
    await quiet();
    expect(chip()).toBeNull();
    expect(mays()).toEqual(["GET /api/v1/may?project=borea", "GET /api/v1/may?project=acme"]);
  });

  it.each([
    ["none", []],
    ["nothing at all", null],
  ])("is not drawn empty when the server names %s", async (_, roles) => {
    server.roles.acme = roles;
    server.scopes = ["floor", "product"];
    await open("/p/acme/board");
    await waitFor(() => expect(mays()).toHaveLength(1));
    await quiet();
    expect(chip()).toBeNull();
    expect(signedIn()).toBe("Vera \u00b7 floor, product");
  });

  it("is not drawn off a line, nor asked for, and the areas stay beside the name there", async () => {
    server.scopes = ["floor", "product"];
    const router = await open("/p/acme");
    await waitFor(() => expect(chip()).not.toBeNull());
    await act(() => router.navigate({ to: "/" }));
    await waitFor(() => expect(screen.getByTestId("page").textContent).toBe("floor"));
    expect(chip()).toBeNull();
    expect(signedIn()).toBe("Vera \u00b7 floor, product");
    await quiet();
    expect(mays()).toEqual(["GET /api/v1/may?project=acme"]);
  });

  // The list of lines takes the core over a second. The chip came with it, and moved a phone's page already in use.
  it("is said as soon as the page's own read has it, before the list of lines, and taken back where that has no such line", async () => {
    let release = () => {};
    server.linesHeld = new Promise((r) => (release = r));
    server.roles.gone = ["viewer"];
    await open("/p/gone/logs");
    await quiet();
    expect([chip(), mays()]).toEqual([null, []]);
    // As a page asks it (`useMay`): whether the core serves it, and then of the line, for who `whoami` says this is.
    await act(() => client.fetchQuery(q.version()));
    await act(() => client.fetchQuery(q.may({ project: "gone", who: JSON.stringify(["vera", null, [], null]) })));
    await waitFor(() => expect(chip()?.textContent).toBe("Your role on gone: Viewer"));
    release();
    await waitFor(() => expect(chip()).toBeNull());
    expect(mays()).toHaveLength(1);
  });

  it("is not asked of a line that was removed, whose runs still open with nothing said to have failed", async () => {
    await open("/p/gone/logs");
    await waitFor(() => expect(asked).toContain("GET /api/v1/projects"));
    await quiet();
    expect([chip(), mays()]).toEqual([null, []]);
    expect(screen.queryByRole("button", { name: "Read what you may do again" })).toBeNull();
  });

  it("is not asked of a core that does not serve it, which keeps the areas", async () => {
    server.reads = undefined;
    server.scopes = ["floor", "product"];
    await open("/p/acme/board");
    await waitFor(() => expect(asked).toContain("GET /api/v1/version"));
    await quiet();
    expect([chip(), mays()]).toEqual([null, []]);
    expect(signedIn()).toBe("Vera \u00b7 floor, product");
  });

  it("is not asked for a credential of the product area alone, which keeps its area", async () => {
    server.scopes = ["product"];
    await open("/p/acme/product");
    await quiet();
    expect([chip(), mays()]).toEqual([null, []]);
    expect(signedIn()).toBe("Vera \u00b7 product");
  });
});

it("takes the place of the areas in More as well, which does not repeat it", async () => {
  server.scopes = ["floor", "product"];
  await open("/p/acme");
  await waitFor(() => expect(chip()).not.toBeNull());
  expect(signedIn()).toBe("Vera");
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  const menu = await screen.findByRole("dialog", { name: "More" });
  expect(within(menu).getByText(/^Signed in as/).textContent).toBe("Signed in as Vera");
  expect(menu.textContent).not.toMatch(/viewer/i);
});
