// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#49. Every address the panel has ever had lands on its page, one
// that names no line lands on the line visited last, and the top bar offers a line's pages and the
// other lines. The router, the shell and the line's layout are the real ones; each page is a
// stand-in that says which page opened for which line.
import { QueryClient, focusManager, QueryClientProvider, type DefaultOptions } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider, useParams } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { useLive, type Link } from "../live/status";
import { WORDS } from "../testing/words";
import { retryRead } from "./queryClient";
import { routeTree } from "./router";
import { SIGN_OUT_UNREADABLE } from "./SignOut";

const server = vi.hoisted(() => ({
  who: "tester",
  scopes: ["floor", "product"] as string[],
  projects: ["acme", "borea", "ceres"] as string[],
  products: ["borea", "ceres"] as string[],
  words: {} as Record<string, string>,
  refuseProjects: false,
  refuseProducts: false,
  floorFails: false,
  floorRefused: false,
  jobs: [] as unknown[] | null,
  gatewayDown: false,
  failProjects: false,
  failProducts: false,
  spent: [] as string[],
  failSpend: false,
  logout: "",
}));

// The live provider is the real one; its two streams are not opened, and what the floor socket is
// asked to follow is written down.
const followed = vi.hoisted(() => [] as string[]);
vi.mock("../live/engine", () => ({ startEngineStream: () => () => {} }));
vi.mock("../live/floorSocket", () => ({ startFloorSocket: () => ({ follow: (p: string) => followed.push(p), close: () => {} }) }));

vi.mock("../api/http", async (original) => {
  const http = await original<typeof import("../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/whoami") return { id: server.who, scopes: server.scopes, logout: server.logout || null };
      // A core that does not say what a person may do: every control is offered, as before (CommandPaletteMay.test.tsx).
      if (path === "/api/v1/version") return { version: "1" };
      if (path === "/api/v1/projects") {
        if (server.gatewayDown) throw new http.Refusal(504, { detail: "the BeeverForge core did not answer in time" });
        if (server.refuseProjects) throw new http.Refusal(403, { detail: "not yours" });
        if (server.failProjects) throw new http.Refusal(500, { detail: "the registry is locked" });
        return server.projects.map((name) => ({ name, enabled: true }));
      }
      if (path === "/api/v1/product/projects") {
        if (server.refuseProducts) throw new http.Refusal(403, { detail: "not yours" });
        if (server.failProducts) throw new http.Refusal(500, { detail: "the registry is locked" });
        return server.products.map((name) => ({ name }));
      }
      if (path.startsWith("/api/v1/metrics")) {
        if (server.failSpend) throw new http.Refusal(500, { detail: "the store would not answer" });
        return { project: server.spent[0] ?? "", projects: server.spent };
      }
      if (path === "/api/v1/temporal/jobs") return server.jobs === null ? { connected: false, jobs: null, error: "the engine did not answer the job list" } : { connected: true, jobs: server.jobs };
      if (path === "/api/v1/floor") {
        if (server.floorFails) throw new http.Refusal(500, { detail: "the floor store is locked" });
        if (server.floorRefused) throw new http.Refusal(403, { detail: "this credential may not read the floor" });
        const per_project = Object.fromEntries(Object.entries(server.words).map(([name, short]) => [name, { short, word: short, level: "ok", cause: "armed", clause: "", cmd: "" }]));
        return { word: "Armed", clause: "nothing is running", level: "ok", per_project };
      }
      if (path.startsWith("/api/v1/board/")) return { board: true, columns: [], cards: [] };
      return [];
    },
  };
});

const page = vi.hoisted(() => (name: string) => () => {
  const { project, issue } = useParams({ strict: false }) as { project?: string; issue?: string };
  return <p data-testid="page">{[name, project, issue].filter(Boolean).join(" ")}</p>;
});
vi.mock("../features/floor/FloorPage", () => ({ FloorPage: page("floor") }));
vi.mock("../features/line/LinePage", () => ({ LinePage: page("line") }));
vi.mock("../features/board/BoardPage", () => ({ BoardPage: page("board") }));
vi.mock("../features/logs/LogsPage", () => ({ LogsPage: page("logs") }));
vi.mock("../features/costs/CostsPage", () => ({ CostsPage: page("costs") }));
vi.mock("../features/product/ProductPage", async () => {
  const real = await vi.importActual<typeof import("../features/product/ProductPage")>("../features/product/ProductPage");
  return { ProductIndex: real.ProductIndex, ProductPage: page("product"), ProductRoute: page("product") };
});
vi.mock("../features/requirements/RequirementsPage", () => ({ RequirementsPage: page("requirements") }));

let client: QueryClient;

async function open(address: string, queries: DefaultOptions["queries"] = { retry: false }) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [address] }) });
  client = new QueryClient({ defaultOptions: { queries } });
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

// A page is a lazy import, and the product's is the real module (its `ProductIndex` is kept), the
// heaviest of them: the first test to open it waits for that import. Measured on Windows with one
// more test file in the run: `/product/borea` missed the default one second in 3 full runs of 5,
// and passed every time alone.
const opened = async (text: string) => waitFor(() => expect(screen.getByTestId("page").textContent).toBe(text), { timeout: 5000 });

/** A page draws before the project list answers, so what the list changes is asked after it. */
async function listRead() {
  await waitFor(() => expect(client.getQueryData(["projects"])).toBeDefined());
  await act(() => new Promise((r) => setTimeout(r, 20)));
}

/** The line's pages as the wide bar links them. */
const pages = () => {
  const bar = screen.queryByRole("banner");
  const nav = bar && within(bar).queryByRole("navigation");
  return nav ? within(nav).getAllByRole("link") : [];
};

/** Opens the line picker and answers the names it offers. */
async function choices() {
  fireEvent.click(await screen.findByRole("button", { name: /choose another line/ }));
  const options = await screen.findAllByRole("option");
  return options.map((o) => o.getAttribute("data-value"));
}

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = () => {};
  // What the pickers' list library asks of a browser, and jsdom does not have.
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
  server.who = "tester";
  server.scopes = ["floor", "product"];
  server.projects = ["acme", "borea", "ceres"];
  server.products = ["borea", "ceres"];
  server.words = {};
  server.refuseProjects = false;
  server.refuseProducts = false;
  server.floorFails = false;
  server.floorRefused = false;
  server.jobs = [];
  server.gatewayDown = false;
  server.failProjects = false;
  server.failProducts = false;
  server.spent = [];
  server.failSpend = false;
  server.logout = "";
  followed.length = 0;
});
afterEach(cleanup);

describe("an address the panel had before lands on the line's page", () => {
  it.each([
    ["/logs/borea", "/p/borea/logs", "logs borea"],
    ["/logs/borea/7", "/p/borea/logs/7", "logs borea 7"],
    ["/costs?project=borea", "/p/borea/costs", "costs borea"],
    ["/product/borea", "/p/borea/product", "product borea"],
  ])("%s", async (from, to, shown) => {
    const router = await open(from);
    await opened(shown);
    expect(router.state.location.pathname).toBe(to);
  });

  it.each([
    ["/p/borea/card/7", { card: "7" }],
    ["/p/borea/pr/12", { pr: "12" }],
    ["/p/borea/preview/7", { card: "7", preview: true }],
  ])("%s", async (from, search) => {
    const router = await open(from);
    await opened("board borea");
    expect(router.state.location.pathname).toBe("/p/borea/board");
    expect(router.state.location.search).toEqual(search);
  });

  it("keeps every run of every line at /logs", async () => {
    const router = await open("/logs");
    await opened("logs");
    expect(router.state.location.pathname).toBe("/logs");
  });
});

describe("an address that names no line", () => {
  it.each(["/board", "/costs"])("%s opens the floor on a first visit", async (from) => {
    const router = await open(from);
    await opened("floor");
    expect(router.state.location.pathname).toBe("/");
  });

  it("/product opens the first product on a first visit", async () => {
    await open("/product");
    await opened("product borea");
  });

  it.each([
    ["/board", "board ceres"],
    ["/costs", "costs ceres"],
    ["/product", "product ceres"],
  ])("%s opens the line visited last", async (from, shown) => {
    await open("/p/ceres/board");
    await waitFor(() => expect(localStorage.getItem("bf.line")).toBe("ceres"));
    cleanup();
    await open(from);
    await opened(shown);
  });

  it("opens the floor when the line visited last is gone", async () => {
    localStorage.setItem("bf.line", "gone");
    await open("/board");
    await opened("floor");
  });

  it("opens a product the line visited last has no role for", async () => {
    localStorage.setItem("bf.line", "acme");
    await open("/product");
    await opened("product borea");
  });
});

describe("a name the registry does not hold", () => {
  it.each(["", "/board", "/product"])("says so at /p/gone%s", async (tail) => {
    await open(`/p/gone${tail}`);
    expect(await screen.findByText(/No project named “gone” is registered here/)).toBeTruthy();
    expect(screen.queryByTestId("page")).toBeNull();
  });

  it.each([
    ["/p/gone/logs/3", "logs gone 3"],
    ["/p/gone/costs", "costs gone"],
  ])("still opens what is kept on disk at %s", async (address, shown) => {
    await open(address);
    await listRead();
    expect(screen.getByTestId("page").textContent).toBe(shown);
  });

  it("is neither remembered as the line visited last nor followed", async () => {
    localStorage.setItem("bf.line", "ceres");
    await open("/p/gone/logs");
    await listRead();
    expect(localStorage.getItem("bf.line")).toBe("ceres");
    expect(followed).toEqual([]);
  });
});

describe("the line on screen", () => {
  it.each(["/p/borea", "/p/borea/logs", "/p/borea/costs"])("is followed and remembered at %s", async (address) => {
    await open(address);
    await waitFor(() => expect(followed).toContain("borea"));
    expect(localStorage.getItem("bf.line")).toBe("borea");
  });

  it("is taken as named by a credential refused the list", async () => {
    server.scopes = ["product"];
    server.refuseProjects = true;
    await open("/p/ceres/product");
    await waitFor(() => expect(localStorage.getItem("bf.line")).toBe("ceres"));
  });

  it("waits for a list that failed for another reason", async () => {
    localStorage.setItem("bf.line", "ceres");
    server.failProjects = true;
    await open("/p/typo/board");
    await opened("board typo");
    await waitFor(() => expect(client.getQueryState(["projects"])?.status).toBe("error"));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(localStorage.getItem("bf.line")).toBe("ceres");
    expect(followed).toEqual([]);
  });
});

describe("a read that failed is said as one, never as nothing there", () => {
  it.each(["/board", "/costs"])("at %s", async (address) => {
    server.failProjects = true;
    await open(address);
    expect(await screen.findByText(/The project list could not be read.*the registry is locked/)).toBeTruthy();
    expect(screen.queryByText(/No project is registered/)).toBeNull();
  });

  it("at /product", async () => {
    server.failProducts = true;
    await open("/product");
    expect(await screen.findByText(/The projects with a product role could not be read.*the registry is locked/)).toBeTruthy();
    expect(screen.queryByText(/No project here has a product role/)).toBeNull();
  });
});

describe("spend kept on disk, when the project list names no line", () => {
  beforeEach(() => {
    server.spent = ["gone", "borea"];
  });

  it("is reached from /costs while the list cannot be read", async () => {
    server.failProjects = true;
    const router = await open("/costs");
    await opened("costs gone");
    expect(router.state.location.pathname).toBe("/p/gone/costs");
  });

  it("is reached from /costs when no project is registered", async () => {
    server.projects = [];
    await open("/costs");
    await opened("costs gone");
  });

  it("opens on the line visited last, where that line has spend", async () => {
    localStorage.setItem("bf.line", "borea");
    server.failProjects = true;
    await open("/costs");
    await opened("costs borea");
  });

  it.each([
    ["the list cannot be read", true],
    ["no project is registered", false],
  ])("is said as unread when it cannot be read and %s", async (_, failProjects) => {
    server.failProjects = failProjects;
    server.projects = [];
    server.failSpend = true;
    await open("/costs");
    expect(await screen.findByText(/Spend could not be read.*the store would not answer/)).toBeTruthy();
    expect(screen.queryByText(/No project is registered/)).toBeNull();
  });

  it("is said as none only when there is no project and no spend", async () => {
    server.projects = [];
    server.spent = [];
    await open("/costs");
    expect(await screen.findByText(/No project is registered yet, so there is no spend to show/)).toBeTruthy();
  });
});

describe("a credential for the product area alone", () => {
  beforeEach(() => {
    server.scopes = ["product"];
    server.refuseProjects = true;
  });

  it("opens the product room of its line", async () => {
    const router = await open("/p/ceres/product");
    await opened("product ceres");
    expect(router.state.location.pathname).toBe("/p/ceres/product");
  });

  it("opens the board of its line, and is not taken to the product room", async () => {
    const router = await open("/p/ceres/board");
    await opened("board ceres");
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(router.state.location.pathname).toBe("/p/ceres/board");
  });

  it.each(["/p/ceres/logs", "/p/ceres/costs", "/p/ceres", "/", "/costs"])("is taken to the product room from %s", async (address) => {
    const router = await open(address);
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/p\/(borea|ceres)\/product$/));
  });

  // BeeverForge/beeverforge-panel#248. The links the product role sends keep their product, even
  // where another was visited last, and name the card for the room to open.
  it.each([
    ["/p/ceres/card/7", { card: "7" }],
    ["/p/ceres/preview/7", { card: "7", preview: true }],
    ["/p/ceres/pr/12", {}],
  ])("follows %s into the product room of the line it names", async (address, search) => {
    localStorage.setItem("bf.line", "borea");
    const router = await open(address);
    await opened("product ceres");
    expect(router.state.location.pathname).toBe("/p/ceres/product");
    expect(router.state.location.search).toEqual(search);
  });

  // The requirements are a page of the line beside the product's (#225, decision 7), under its address.
  it("is offered the board, the product room and its requirements, and no other page", async () => {
    await open("/p/ceres/product");
    await opened("product ceres");
    await waitFor(() => expect(pages().map((a) => a.textContent)).toEqual(["Board", "Room", "Requirements"]));
  });

  it("opens the requirements of its line, and is not taken to the product room", async () => {
    const router = await open("/p/ceres/product/requirements");
    await opened("requirements ceres");
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(router.state.location.pathname).toBe("/p/ceres/product/requirements");
    expect(pages().filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent)).toEqual(["Requirements"]);
  });

  it("chooses among the products, and stays in the product room", async () => {
    const router = await open("/p/ceres/product");
    await opened("product ceres");
    expect(await choices()).toEqual(["borea", "ceres"]);
    fireEvent.click(screen.getByRole("option", { name: /borea/ }));
    await opened("product borea");
    expect(router.state.location.pathname).toBe("/p/borea/product");
  });
});

describe("the top bar outside a line", () => {
  it.each(["/", "/logs"])("links no page at %s: the floor is the list of lines", async (address) => {
    await open(address);
    await opened(address === "/" ? "floor" : "logs");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    const bar = screen.getByRole("banner");
    expect(within(bar).queryByRole("navigation")).toBeNull();
    expect(within(bar).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/"]);
    expect(within(bar).queryByRole("button", { name: /choose another/ })).toBeNull();
  });
});

describe("the top bar inside a line", () => {
  it("links the line's six pages and marks the one on screen", async () => {
    await open("/p/borea/board");
    await opened("board borea");
    await listRead();
    expect(pages().map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Line", "/p/borea"],
      ["Board", "/p/borea/board"],
      ["Logs", "/p/borea/logs"],
      ["Costs", "/p/borea/costs"],
      ["Room", "/p/borea/product"],
      ["Requirements", "/p/borea/product/requirements"],
    ]);
    expect(pages().filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent)).toEqual(["Board"]);
  });

  it.each([
    ["/p/borea", "Line"],
    ["/p/borea/logs", "Logs"],
    ["/p/borea/logs/3", "Logs"],
    ["/p/borea/board?card=7", "Board"],
    ["/p/borea/costs", "Costs"],
    ["/p/borea/product", "Room"],
    // The requirements lie under the product's address, and only they are marked.
    ["/p/borea/product/requirements", "Requirements"],
  ])("marks the page of %s", async (address, label) => {
    await open(address);
    await waitFor(() => expect(pages().filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent)).toEqual([label]));
  });

  it("offers no product room to a line without a product role", async () => {
    await open("/p/acme");
    await opened("line acme");
    await waitFor(() => expect(pages().map((a) => a.textContent)).toEqual(["Line", "Board", "Logs", "Costs"]));
  });

  it("keeps the product room offered while its list cannot be read", async () => {
    server.refuseProducts = true;
    await open("/p/acme");
    await opened("line acme");
    await waitFor(() => expect(client.getQueryState(["product-projects"])?.status).toBe("error"));
    expect(pages().map((a) => a.textContent)).toContain("Room");
  });

  it("keeps the product room named while it is the page on screen", async () => {
    await open("/p/acme/product");
    await opened("product acme");
    await waitFor(() => expect(client.getQueryData(["product-projects"])).toBeDefined());
    expect(pages().map((a) => a.textContent)).toContain("Room");
  });

  it("lists the same pages under the current one, where the narrow bar shows that", async () => {
    const router = await open("/p/borea/board");
    await opened("board borea");
    await listRead();
    fireEvent.click(screen.getByRole("button", { name: "Board — choose another page" }));
    const list = await screen.findByRole("dialog", { name: "Pages of borea" });
    expect(within(list).getAllByRole("link").map((a) => a.textContent)).toEqual(["Line", "Board", "Logs", "Costs", "Room", "Requirements"]);
    fireEvent.click(within(list).getByRole("link", { name: "Costs" }));
    await opened("costs borea");
    expect(router.state.location.pathname).toBe("/p/borea/costs");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the link back to the floor", () => {
  const home = () => within(screen.getByRole("banner")).getByRole("link", { name: /— the floor$/ });

  it("says so in a word beside the mark, inside a line", async () => {
    await open("/p/borea/board");
    await opened("board borea");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    expect(home().textContent).toBe("Floor");
  });

  it("offers a product credential, which has no floor, no word for it", async () => {
    server.scopes = ["product"];
    server.refuseProjects = true;
    await open("/p/ceres/product");
    await opened("product ceres");
    await waitFor(() => expect(home().textContent).toBe(""));
  });

  it("is the panel's name on the floor", async () => {
    await open("/");
    await opened("floor");
    expect(home().textContent).toBe(WORDS.brand);
  });
});

// The narrow bar shows a live page as a dot alone, and a connection only just begun the same way.
describe("a connection that has not opened", () => {
  const state = () => within(screen.getByRole("banner")).getByRole("status");
  const link = (engine: Link) => act(() => useLive.getState().set({ engine }));
  afterEach(() => useLive.setState({ engine: "connecting" }));

  it("is quiet at first, and told apart once it takes long", async () => {
    await open("/p/borea");
    await opened("line borea");
    expect(state().dataset.opening).toBe("true");
    await waitFor(() => expect(state().dataset.opening).toBeUndefined(), { timeout: 4000 });
    expect(state().textContent).toBe("connecting");
  });

  it("is not quiet again when a retry starts connecting anew", async () => {
    await open("/p/borea");
    await opened("line borea");
    await link("offline");
    expect(state().dataset.opening).toBeUndefined();
    await act(() => new Promise((r) => setTimeout(r, 2100)));
    await link("connecting");
    expect(state().dataset.opening).toBeUndefined();
  });

  it("is not what a live page is", async () => {
    await open("/p/borea");
    await opened("line borea");
    await link("live");
    expect(state().dataset.tone).toBe("ok");
    expect(state().dataset.opening).toBeUndefined();
  });
});

describe("a stream the server ended", () => {
  const state = () => within(screen.getByRole("banner")).getByRole("status");
  const ended = (why: string) => act(() => useLive.getState().set({ engine: "ended", engineEnded: { why, detail: "x" } }));
  afterEach(() => useLive.setState({ engine: "connecting", engineEnded: null }));

  it.each([
    ["signed_out", "signed out"],
    ["not_allowed", "not allowed"],
    ["unavailable", "unavailable"],
  ])("says %s as %s, and only signed_out says signed out", async (why, word) => {
    await open("/p/borea");
    await opened("line borea");
    await ended(why);
    expect(state().textContent).toBe(word);
  });
});

describe("the narrow bar's More", () => {
  const more = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "More" }));
    return screen.findByRole("dialog", { name: "More" });
  };
  const named = (menu: HTMLElement) => Array.from(menu.querySelectorAll("a, button")).map((el) => el.textContent);

  it("names the floor, the theme and signing out inside a line", async () => {
    server.logout = "/auth/logout";
    await open("/p/borea");
    await opened("line borea");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    // On a project's page it also names the way into the product role (#96).
    expect(named(await more())).toEqual(["The floor", "Ask the product", "Switch to the light theme", "Sign out"]);
  });

  it("offers no floor to a product credential", async () => {
    server.scopes = ["product"];
    server.refuseProjects = true;
    server.logout = "/auth/logout";
    await open("/p/ceres/product");
    await opened("product ceres");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    expect(named(await more())).toEqual(["Switch to the light theme", "Sign out"]);
  });

  it("is on the floor only where there is signing out or a person to name", async () => {
    server.who = "";
    await open("/");
    await opened("floor");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    cleanup();
    // No signing out, but somebody signed in: More says who, where the bar has no room for it.
    server.who = "tester";
    await open("/");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    const menu = await more();
    expect(menu.textContent).toContain("Signed in as tester");
    expect(named(menu)).toEqual(["Switch to the light theme"]);
    cleanup();
    server.logout = "/auth/logout";
    await open("/");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    expect(named(await more())).toEqual(["Switch to the light theme", "Sign out"]);
  });
});

// BeeverForge/beeverforge-panel#228. The server's sign-out page is followed only at a web address
// or on this deployment.
describe("signing out", () => {
  it("links to the server's page on this deployment", async () => {
    server.logout = "/auth/logout";
    await open("/");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    expect((await screen.findAllByRole("link", { name: "Sign out" })).map((a) => a.getAttribute("href"))).toEqual([`${window.location.origin}/auth/logout`]);
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "//evil.example/logout"])("at %s is a way out that says why it cannot be followed, in the bar and under More", async (address) => {
    server.logout = address;
    server.who = "";
    await open("/");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    const named = /^Sign out\s*—\s*unavailable/;
    const unfollowed = (link: HTMLElement) => [link.getAttribute("href"), link.getAttribute("aria-disabled"), link.getAttribute("title")];
    expect((await screen.findAllByRole("link", { name: named })).map(unfollowed)).toEqual([[null, "true", SIGN_OUT_UNREADABLE]]);
    // With nobody named, More is there for signing out alone: it stays, and says the same.
    fireEvent.click(await screen.findByRole("button", { name: "More" }));
    const menu = await screen.findByRole("dialog", { name: "More" });
    expect(within(menu).getAllByRole("link", { name: named }).map(unfollowed)).toEqual([[null, "true", SIGN_OUT_UNREADABLE]]);
    expect([...document.querySelectorAll("a[href]")].filter((a) => a.textContent?.includes("Sign out"))).toEqual([]);
  });
});

describe("who is signed in", () => {
  it("is named in the bar with a narrowed credential's scopes", async () => {
    server.scopes = ["product"];
    server.refuseProjects = true;
    await open("/p/ceres/product");
    await opened("product ceres");
    expect((await screen.findByTestId("signed-in-as")).textContent).toBe("tester · product");
  });

  it("is named in the narrow menu", async () => {
    server.logout = "/auth/logout";
    await open("/p/borea");
    await opened("line borea");
    fireEvent.click(await screen.findByRole("button", { name: "More" }));
    const menu = await screen.findByRole("dialog", { name: "More" });
    expect(menu.textContent).toContain("Signed in as tester · floor, product");
  });
});

describe("a credential replaced under an open page", () => {
  it("says it moved the person, with Sign out and Stay here", async () => {
    server.logout = "/auth/logout";
    const router = await open("/p/borea/logs");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    expect(screen.queryByText(/session changed/)).toBeNull();
    server.who = "newcomer";
    server.scopes = ["product"];
    server.refuseProjects = true;
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    const notice = await screen.findByText(/This browser's session changed/);
    expect(notice.textContent).toContain("now newcomer · product");
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/borea/product"));
    const box = notice.closest("[role=alert]") as HTMLElement;
    expect(within(box).getByRole("link", { name: "Sign out" })).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Stay here" }));
    expect(screen.queryByText(/session changed/)).toBeNull();
  });
});

describe("a credential read again when the window regains focus", () => {
  const refocus = async () => {
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["whoami"], refetchType: "none" });
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
  };

  it("says it moved the person when the identity differs", async () => {
    await open("/p/borea/logs");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    server.who = "newcomer";
    server.scopes = ["product"];
    server.refuseProjects = true;
    await refocus();
    expect(await screen.findByText(/This browser's session changed/)).toBeTruthy();
  });

  it("says nothing when the identity is the same", async () => {
    await open("/p/borea/logs");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    await refocus();
    await waitFor(() => expect(client.getQueryState(["whoami"])?.isInvalidated).toBe(false));
    expect(screen.queryByText(/session changed/)).toBeNull();
  });
});

describe("a credential replaced that does not move the page", () => {
  it("shows no notice", async () => {
    await open("/p/borea/board");
    await waitFor(() => expect(client.getQueryData(["whoami"])).toBeDefined());
    server.who = "newcomer";
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    await waitFor(() => expect(screen.getByTestId("signed-in-as").textContent).toContain("newcomer"));
    expect(screen.queryByText(/session changed/)).toBeNull();
  });

  // BeeverForge/beeverforge-panel#435 (PARITY C13). The board stays, and turns read only under the
  // person: the core's page says the floor was replaced by "the board, read only".
  it("says a board turned read only, with Sign out and Stay here", async () => {
    server.logout = "/auth/logout";
    const router = await open("/p/borea/board");
    await opened("board borea");
    server.who = "newcomer";
    server.scopes = ["product"];
    server.refuseProjects = true;
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    const notice = await screen.findByText(/This browser's session changed/);
    expect(notice.textContent).toBe("This browser's session changed — now newcomer · product, and that sign-in may only read this board, so it is read only now.");
    expect(router.state.location.pathname).toBe("/p/borea/board");
    const box = notice.closest("[role=alert]") as HTMLElement;
    expect(within(box).getByRole("link", { name: "Sign out" })).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Stay here" }));
    expect(screen.queryByText(/session changed/)).toBeNull();
  });

  it("says nothing of a read-only board to a credential that may still write it", async () => {
    await open("/p/borea/board");
    await opened("board borea");
    server.who = "newcomer";
    server.scopes = ["floor"];
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    await waitFor(() => expect(screen.getByTestId("signed-in-as").textContent).toContain("newcomer · floor"));
    expect(screen.queryByText(/session changed/)).toBeNull();
    expect(screen.queryByText(/read only/)).toBeNull();
  });

  it("says nothing when a product credential's board was read only already", async () => {
    server.scopes = ["product"];
    server.refuseProjects = true;
    await open("/p/borea/board");
    await opened("board borea");
    server.who = "newcomer";
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    await waitFor(() => expect(screen.getByTestId("signed-in-as").textContent).toContain("newcomer"));
    expect(screen.queryByText(/session changed/)).toBeNull();
  });
});

describe("a line with nowhere else to go", () => {
  const picker = () => screen.queryByRole("button", { name: /choose another line/ });

  it("is named, with nothing to choose, for a credential with one product", async () => {
    server.scopes = ["product"];
    server.refuseProjects = true;
    server.products = ["ceres"];
    await open("/p/ceres/product");
    await opened("product ceres");
    await waitFor(() => expect(picker()).toBeNull());
    expect(within(screen.getByRole("banner")).getByText("ceres")).toBeTruthy();
  });

  it("is named, with nothing to choose, on a floor of one line", async () => {
    server.projects = ["acme"];
    await open("/p/acme");
    await opened("line acme");
    await listRead();
    expect(picker()).toBeNull();
    expect(within(screen.getByRole("banner")).getByText("acme")).toBeTruthy();
  });

  it("is named, with nothing to choose, beside a registry row that has no name", async () => {
    server.projects = ["acme", ""];
    await open("/p/acme");
    await opened("line acme");
    await listRead();
    expect(picker()).toBeNull();
  });

  it("is still a choice when the one line listed is another", async () => {
    server.projects = ["acme"];
    await open("/p/gone/logs");
    await opened("logs gone");
    await listRead();
    expect(picker()).toBeTruthy();
  });
});

describe("choosing another line", () => {
  it("offers every line, in the floor's order, with the server's word", async () => {
    server.words = { acme: "Armed", borea: "Needs you", ceres: "Stopped" };
    await open("/p/borea/board");
    await opened("board borea");
    await choices();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["acmearmed", "boreaneeds youcurrent line", "ceresstopped"]);
  });

  it.each([
    ["/p/borea", "ceres", "/p/ceres", "line ceres"],
    ["/p/borea/board", "ceres", "/p/ceres/board", "board ceres"],
    ["/p/borea/board?card=7", "ceres", "/p/ceres/board", "board ceres"],
    ["/p/borea/logs", "ceres", "/p/ceres/logs", "logs ceres"],
    ["/p/borea/logs/3", "ceres", "/p/ceres/logs", "logs ceres"],
    ["/p/borea/costs", "ceres", "/p/ceres/costs", "costs ceres"],
    ["/p/borea/product", "ceres", "/p/ceres/product", "product ceres"],
    ["/p/borea/product", "acme", "/p/acme", "line acme"],
  ])("from %s to %s opens %s", async (from, line, to, shown) => {
    const router = await open(from);
    await listRead();
    await waitFor(() => expect(client.getQueryData(["product-projects"])).toBeDefined());
    await choices();
    fireEvent.click(screen.getByRole("option", { name: new RegExp(`^${line}`) }));
    await opened(shown);
    expect(router.state.location.pathname + router.state.location.searchStr).toBe(to);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("filters the lines as they are typed", async () => {
    await open("/p/borea");
    await opened("line borea");
    await choices();
    fireEvent.change(screen.getByPlaceholderText("Find a line"), { target: { value: "cer" } });
    await waitFor(() => expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringMatching(/^ceres/)]));
  });

  it("says that the lines could not be read, never that there are none", async () => {
    server.refuseProjects = true;
    await open("/p/borea/logs");
    await opened("logs borea");
    fireEvent.click(screen.getByRole("button", { name: "borea — choose another line" }));
    expect(await screen.findByText(/The lines could not be read — not yours/)).toBeTruthy();
  });

  it("starts the next line's page afresh", async () => {
    await open("/p/borea/product");
    await opened("product borea");
    const first = screen.getByTestId("page");
    await choices();
    fireEvent.click(screen.getByRole("option", { name: /^ceres/ }));
    await opened("product ceres");
    expect(screen.getByTestId("page")).not.toBe(first);
  });
});

describe("the command palette", () => {
  const find = async (term: string) => {
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByPlaceholderText(/Find a card/);
    fireEvent.change(input, { target: { value: term } });
  };
  const offered = () => screen.queryAllByRole("option").map((o) => o.textContent?.trim());

  it("reaches a page of a line by typing both", async () => {
    const router = await open("/");
    await opened("floor");
    await find("cere board");
    fireEvent.click(await screen.findByRole("option", { name: "ceres · Board" }));
    await opened("board ceres");
    expect(router.state.location.pathname).toBe("/p/ceres/board");
  });

  it("offers every run, and no page that names no line", async () => {
    await open("/");
    await opened("floor");
    await find("");
    await waitFor(() => expect(offered()).toContain("acme"));
    expect(offered()).toContain("All runs");
    for (const old of ["Board", "Logs", "Costs", "Room"]) expect(offered()).not.toContain(old);
    expect(offered()).not.toContain("acme · Board");
  });

  it("offers the product room on a line with a product role, and not on one without", async () => {
    await open("/");
    await opened("floor");
    await find("product");
    await waitFor(() => expect(offered()).toContain("borea · Room"));
    await waitFor(() => expect(offered()).not.toContain("acme · Room"));
  });

  // BeeverForge/beeverforge-panel#367. "Product" names no page, and what somebody types from habit
  // still finds the room, at the address it always had.
  it.each(["borea product", "product", "borea room"])("finds the product owner's room by %j, and opens it at its address", async (term) => {
    const router = await open("/");
    await opened("floor");
    await find(term);
    fireEvent.click(await screen.findByRole("option", { name: "borea · Room" }));
    await opened("product borea");
    expect(router.state.location.pathname).toBe("/p/borea/product");
  });

  it("finds a product credential's room by its old name too", async () => {
    server.scopes = ["product"];
    server.refuseProjects = true;
    await open("/p/ceres/product");
    await opened("product ceres");
    await find("borea product");
    await waitFor(() => expect(offered()).toContain("borea · Room"));
  });

  it("offers a product credential its products and no other page", async () => {
    server.scopes = ["product"];
    server.refuseProjects = true;
    await open("/p/ceres/product");
    await opened("product ceres");
    await find("");
    await waitFor(() => expect(screen.getAllByRole("option").map((o) => o.textContent?.trim())).toEqual(["borea · Room", "ceres · Room"]));
  });
});

describe("the floor's verdict in the frame", () => {
  const frame = () => screen.getByRole("region", { name: "The floor" });
  const verdict = () => within(frame()).getByRole("heading").textContent;
  const askAgain = () => act(() => client.invalidateQueries({ queryKey: ["floor"] }));

  it("is the server's while the newest read answered", async () => {
    await open("/");
    await opened("floor");
    await waitFor(() => expect(verdict()).toBe("Armed — nothing is running"));
    expect(frame().getAttribute("data-level")).toBe("ok");
  });

  it("is not repeated once the newest read failed: it is unknown, quotes the server and keeps the last answer as detail", async () => {
    await open("/");
    await opened("floor");
    await waitFor(() => expect(verdict()).toBe("Armed — nothing is running"));
    server.floorFails = true;
    await askAgain();
    await waitFor(() => expect(verdict()).toBe("Unknown — this page could not reach its own API — nothing here is current"));
    expect(frame().getAttribute("data-level")).toBe("unknown");
    expect(frame().textContent).toContain("the floor store is locked. The last answer said: Armed — nothing is running.");
    expect(within(frame()).queryByText("Armed")).toBeNull();
  });

  it("is refused once the session is declined, says who is signed in and quotes the server", async () => {
    await open("/");
    await opened("floor");
    await waitFor(() => expect(verdict()).toBe("Armed — nothing is running"));
    server.floorRefused = true;
    await askAgain();
    await waitFor(() => expect(verdict()).toBe("Refused — this browser is signed in as tester, which may not read the floor — reload and present a credential that may"));
    expect(frame().getAttribute("data-level")).toBe("warn");
    expect(frame().textContent).toContain("this credential may not read the floor");
    expect(within(frame()).queryByText("Armed")).toBeNull();
  });

  it("offers signing out as the remedy when the deployment has a sign-in", async () => {
    server.logout = "/auth/logout";
    await open("/");
    await opened("floor");
    await waitFor(() => expect(verdict()).toBe("Armed — nothing is running"));
    server.floorRefused = true;
    await askAgain();
    await waitFor(() => expect(verdict()).toContain("sign out (top right) to use another identity"));
  });

  it("is the server's again once a read answers", async () => {
    await open("/");
    await opened("floor");
    server.floorFails = true;
    await askAgain();
    await waitFor(() => expect(verdict()).toContain("Unknown"));
    server.floorFails = false;
    await askAgain();
    await waitFor(() => expect(verdict()).toBe("Armed — nothing is running"));
  });
});

describe("the command palette's actions", () => {
  const find = async () => {
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByPlaceholderText(/Find a card/), { target: { value: "scan to-do" } });
  };
  const offered = () => screen.queryAllByRole("option").map((o) => o.textContent?.trim());

  it("offers to pick up the next card on a line no job holds, and not on one a job holds", async () => {
    server.jobs = [{ project: "borea", issue: "4", status: "running", state: "implementing" }];
    await open("/");
    await opened("floor");
    await find();
    await waitFor(() => expect(offered()).toContain("Pick up the next card on acme now"));
    expect(offered()).toContain("Pick up the next card on ceres now");
    expect(offered()).not.toContain("Pick up the next card on borea now");
  });

  it("offers none while the engine's job list could not be read", async () => {
    server.jobs = null;
    await open("/");
    await opened("floor");
    await find();
    await waitFor(() => expect(client.getQueryData(["engine"])).toBeDefined());
    // The lines are known before it is asked: with none, there would be no scan to offer either.
    const input = screen.getByPlaceholderText(/Find a card/);
    fireEvent.change(input, { target: { value: "acme" } });
    await screen.findByRole("option", { name: "acme" });
    fireEvent.change(input, { target: { value: "scan to-do" } });
    await waitFor(() => expect(screen.queryAllByRole("option")).toEqual([]));
  });
});

describe("a gateway that answers for an API that did not", () => {
  // The retry timer of a read still being asked again does not outlive the test.
  afterEach(() => client.clear());

  it("is said in the frame of every page while the read is asked again, and ends with it", async () => {
    server.gatewayDown = true;
    // The client the panel really builds asks again after a delay; this one waits long enough for
    // the test to see the notice and for nothing to be asked again behind its back.
    await open("/p/borea/board", { retry: retryRead, retryDelay: 60_000 });
    const notice = await screen.findByText(/asking again/);
    expect(notice.closest("[role=status]")?.textContent).toBe("The API answered 504: the BeeverForge core did not answer in time — asking again.");
    // The page is the real shell's; the read it wanted is not drawn as an empty list.
    expect(screen.getByRole("banner")).toBeTruthy();
    expect(client.getQueryData(["projects"])).toBeUndefined();
  });
});
