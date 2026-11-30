// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#49. Every address the panel has ever had lands on its page, and one
// that names no line lands on the line visited last. The router, the shell and the line's layout are
// the real ones; each page is a stand-in that says which page opened for which line.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider, useParams } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

const server = vi.hoisted(() => ({
  scopes: ["floor", "product"] as string[],
  projects: ["acme", "borea", "ceres"] as string[],
  products: ["borea", "ceres"] as string[],
  refuseProjects: false,
  failProjects: false,
  failProducts: false,
  spent: [] as string[],
  failSpend: false,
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
      if (path === "/api/v1/whoami") return { id: "tester", scopes: server.scopes };
      if (path === "/api/v1/projects") {
        if (server.refuseProjects) throw new http.Refusal(403, { detail: "not yours" });
        if (server.failProjects) throw new http.Refusal(500, { detail: "the registry is locked" });
        return server.projects.map((name) => ({ name, enabled: true }));
      }
      if (path === "/api/v1/product/projects") {
        if (server.failProducts) throw new http.Refusal(500, { detail: "the registry is locked" });
        return server.products.map((name) => ({ name }));
      }
      if (path.startsWith("/api/v1/metrics")) {
        if (server.failSpend) throw new http.Refusal(500, { detail: "the store would not answer" });
        return { project: server.spent[0] ?? "", projects: server.spent };
      }
      if (path === "/api/v1/temporal/jobs") return { jobs: [] };
      if (path === "/api/v1/floor") return { word: "Armed", clause: "nothing is running", level: "ok" };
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
  return { ProductIndex: real.ProductIndex, ProductPage: page("product") };
});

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

const opened = async (text: string) => waitFor(() => expect(screen.getByTestId("page").textContent).toBe(text));

/** A page draws before the project list answers, so what the list changes is asked after it. */
async function listRead() {
  await waitFor(() => expect(client.getQueryData(["projects"])).toBeDefined());
  await act(() => new Promise((r) => setTimeout(r, 20)));
}

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = () => {};
  server.scopes = ["floor", "product"];
  server.projects = ["acme", "borea", "ceres"];
  server.products = ["borea", "ceres"];
  server.refuseProjects = false;
  server.failProjects = false;
  server.failProducts = false;
  server.spent = [];
  server.failSpend = false;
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
  it.each([
    ["/board", "board acme"],
    ["/costs", "costs acme"],
    ["/product", "product borea"],
  ])("%s opens the first line on a first visit", async (from, shown) => {
    await open(from);
    await opened(shown);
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

  it("opens another line when the one visited last is gone", async () => {
    localStorage.setItem("bf.line", "gone");
    await open("/board");
    await opened("board acme");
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

describe("the top bar's mark of the current page", () => {
  const current = () =>
    Array.from(document.querySelectorAll('header nav [aria-current="page"]')).map((a) => a.textContent);

  it.each([
    ["/p/borea/board", "Board"],
    ["/p/borea/logs", "Logs"],
    ["/p/borea/logs/3", "Logs"],
    ["/p/borea/costs", "Costs"],
    ["/p/borea/product", "Product"],
    ["/logs", "Logs"],
  ])("at %s is on %s", async (address, name) => {
    await open(address);
    await waitFor(() => expect(current()).toEqual([name]));
  });

  it("is on no link at a line's own page", async () => {
    await open("/p/borea");
    await opened("line borea");
    expect(current()).toEqual([]);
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

  it.each(["/p/ceres/board", "/p/ceres/logs", "/", "/costs"])("is taken to the product room from %s", async (address) => {
    const router = await open(address);
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/p\/(borea|ceres)\/product$/));
  });
});
