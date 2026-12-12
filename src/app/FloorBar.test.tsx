// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#81. The floor says why nothing moves and how to fix it: the command
// the server sent with its verdict (once), what the poller last did, the causes it demoted, the
// trackers' budget in each of its states, and, when the halves of the deployment run different
// builds, every half that differs with the commands that bring them together. The router, the shell
// and the queries are the real ones; each page is a stand-in, and the server one whose answers a
// test sets.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../api/queries";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

const ARMED = { word: "Armed", level: "ok", clause: "nothing is running", per_project: {} };

const server = vi.hoisted(() => ({
  floor: {} as Record<string, unknown>,
  /** The budget's answer, or the status of a refusal. */
  budget: {} as Record<string, unknown> | number,
  build: null as Record<string, unknown> | null,
  floorFails: false,
  scopes: null as string[] | null,
  /** Every read asked, in order. */
  asked: [] as string[],
}));

vi.mock("../live/engine", () => ({ startEngineStream: () => () => {} }));
vi.mock("../live/floorSocket", () => ({ startFloorSocket: () => ({ follow: () => {}, close: () => {} }) }));
vi.mock("../api/http", async (original) => {
  const http = await original<typeof import("../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      server.asked.push(path);
      if (path === "/api/v1/whoami") return { id: "tester", scopes: server.scopes, logout: null };
      // As the core's gate answers a product credential the floor's routes (`app._scope_of_path`).
      const productOnly = server.scopes?.includes("product") && !server.scopes.includes("floor");
      if (productOnly && (path === "/api/v1/temporal/jobs" || path === "/api/v1/floor")) throw new http.Refusal(403, { detail: "this credential may not read the floor" });
      if (path === "/api/v1/projects") return [{ name: "acme", enabled: true }];
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: [], build: server.build };
      if (path === "/api/v1/floor") {
        if (server.floorFails) throw new http.Refusal(500, { detail: "the floor store is locked" });
        return server.floor;
      }
      if (path === "/api/v1/budget") {
        if (typeof server.budget === "number") throw new http.Refusal(server.budget, { detail: server.budget === 403 ? "this credential may not read the budget" : "the budget store is locked" });
        return server.budget;
      }
      if (path.startsWith("/api/v1/board/")) return { board: true, columns: [], cards: [] };
      return [];
    },
  };
});

const page = vi.hoisted(() => (name: string) => () => <p data-testid="page">{name}</p>);
vi.mock("../features/floor/FloorPage", () => ({ FloorPage: page("floor") }));
vi.mock("../features/line/LinePage", () => ({ LinePage: page("line") }));
vi.mock("../features/board/BoardPage", () => ({ BoardPage: page("board") }));

let client: QueryClient;

function open(address: string) {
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
}

const frame = () => screen.getByRole("region", { name: "The floor" });
/** How many times the floor's frame writes `text`. */
const written = (text: string) => frame().textContent!.split(text).length - 1;
const askAgain = (key: readonly unknown[]) => act(async () => void (await client.refetchQueries({ queryKey: key })));

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
  server.asked = [];
  server.floor = ARMED;
  server.budget = { summary: { state: "not_reported", kind: "local" }, rows: [] };
  server.build = { agree: true, stamp: "abc123", others: {} };
  server.floorFails = false;
  server.scopes = null;
});
afterEach(cleanup);

describe("the floor's verdict, beside its sentence", () => {
  const PROVE = "beeverforge box prove acme";

  it("gives the command that fixes what it names, and what the poller last did", async () => {
    server.floor = { ...ARMED, word: "Stopped", level: "err", clause: "the poller is paused, so nothing is picked up", cmd: "beeverforge schedule resume", meta: "the poller last fired 2 h ago" };
    open("/");
    await waitFor(() => expect(within(frame()).getByRole("heading").textContent).toBe("Stopped — the poller is paused, so nothing is picked up"));
    expect(within(frame()).getByText("beeverforge schedule resume").tagName).toBe("CODE");
    expect(within(frame()).getByText("the poller last fired 2 h ago")).toBeTruthy();
  });

  it("writes a command once where the sentence carries it, and draws its backticks as code", async () => {
    server.floor = { ...ARMED, word: "Stopped", level: "err", clause: `acme will be refused — run \`${PROVE}\``, cmd: PROVE };
    open("/");
    await waitFor(() => expect(within(frame()).getByRole("heading").textContent).toBe(`Stopped — acme will be refused — run ${PROVE}`));
    expect(written(PROVE)).toBe(1);
    expect(within(frame()).getByText(PROVE).tagName).toBe("CODE");
    expect(frame().textContent).not.toContain("`");
  });

  it("lists the causes it demoted, each with its command written once, and how many more", async () => {
    server.floor = {
      ...ARMED,
      also: [
        { level: "err", word: "Stopped", clause: "acme will be refused", cause: "box_gate", project: "acme", cmd: PROVE, pinned: true },
        { level: "err", word: "Stopped", clause: `borea will be refused — run \`beeverforge box prove borea\``, cause: "box_gate", project: "borea", cmd: "beeverforge box prove borea", pinned: true },
      ],
      also_more: 3,
    };
    open("/");
    const others = await screen.findByRole("list", { name: "Also true" });
    expect(frame().contains(others)).toBe(true);
    expect(within(others).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      `Also — acme will be refused ${PROVE}`,
      "Also — borea will be refused — run beeverforge box prove borea",
      "and 3 more",
    ]);
    expect(written("beeverforge box prove borea")).toBe(1);
  });
});

describe("the trackers' budget on the floor", () => {
  const budget = () => within(frame()).getByText(/^Tracker budget/);
  const at = (epoch: number) => new Date(epoch * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const RESET = 1_796_000_000;

  it.each([
    ["ok", { state: "ok", vendor: "github", resource: "core", remaining: 4812, limit: 5000 }, "Tracker budget: github core, 4812 of 5000 left"],
    ["low", { state: "low", vendor: "github", resource: "graphql", remaining: 12, limit: 5000, reset_epoch: RESET, reset_at: "14:20" }, `Tracker budget low: github graphql, 12 of 5000 left, refills at ${at(RESET)}`],
    ["unread", { state: "unread", kind: "github", error: "gh api rate_limit: exit 1" }, "Tracker budget could not be read on github — the poller scans without that safety net (gh api rate_limit: exit 1)"],
    ["not reported", { state: "not_reported", kind: "jira" }, "Tracker budget: not reported by jira"],
  ])("says a budget the server reports as %s", async (_state, summary, said) => {
    server.budget = { summary, rows: [summary] };
    open("/");
    await waitFor(() => expect(budget().textContent).toBe(said));
  });

  it.each([
    ["refused to this session", 403, "Tracker budget not shown — this session may not read it"],
    ["refused for want of a sign-in", 401, "Tracker budget not shown — this session may not read it"],
    ["not answered", 500, "Tracker budget not known — this page could not read it (the budget store is locked)"],
  ])("says a read %s as that, not as anything about the trackers", async (_how, status, said) => {
    server.budget = status;
    open("/");
    await waitFor(() => expect(budget().textContent).toBe(said));
  });

  it("does not repeat the numbers it had once the newest read failed", async () => {
    server.budget = { summary: { state: "ok", vendor: "github", resource: "core", remaining: 4812, limit: 5000 } };
    open("/");
    await waitFor(() => expect(budget().textContent).toContain("4812 of 5000 left"));
    server.budget = 500;
    await askAgain(keys.budget);
    await waitFor(() => expect(budget().textContent).toBe("Tracker budget not known — this page could not read it (the budget store is locked)"));
  });
});

describe("a deployment whose halves run different builds", () => {
  const PULL = "docker compose --env-file .env.compose pull && docker compose --env-file .env.compose up -d";
  const CHECKOUT = "from a checkout, rebuild from its own source instead: docker compose --env-file .env.compose --profile build up -d --build";
  const exact = (iso: string) => new Date(iso).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const split = {
    role: "panel",
    agree: false,
    stamp: "abc123",
    built_at: "2026-12-10T08:00:00Z",
    // The core lists every half that announced, by role, the matching ones too.
    others: { tracker: { stamp: "abc123", built_at: "2026-12-10T08:00:00Z" }, watcher: { stamp: "old777", built_at: "2026-12-01T09:30:00Z" }, worker: { stamp: "def456", built_at: "2026-12-09T17:45:00Z" } },
  };
  const verdict = { ...ARMED, word: "Unknown", level: "unknown", cause: "builds_disagree", clause: "this page was served by build abc123; the tracker is running a different one, so nothing here can be trusted", cmd: PULL, detail: CHECKOUT };
  const banner = () => screen.getByRole("alert");

  it("names every half that differs, with when each was built, and none that matches", async () => {
    server.build = split;
    server.floor = verdict;
    open("/");
    await waitFor(() => expect(banner().textContent).toContain("The API this page reads runs abc123"));
    const said = banner().textContent!;
    expect(said).toContain(`The API this page reads runs abc123, built ${exact(split.built_at)}`);
    expect(said).toContain(`the watcher runs old777, built ${exact("2026-12-01T09:30:00Z")}`);
    expect(said).toContain(`the worker runs def456, built ${exact("2026-12-09T17:45:00Z")}`);
    expect(said).not.toContain("tracker");
  });

  it("gives the commands that bring the halves together, in the server's words, and a way to reload", async () => {
    server.build = split;
    server.floor = verdict;
    open("/");
    await waitFor(() => expect(within(banner()).getByText(PULL).tagName).toBe("CODE"));
    expect(within(banner()).getByText(CHECKOUT)).toBeTruthy();
    expect(within(banner()).getByRole("button", { name: "Reload" })).toBeTruthy();
  });

  it("is said on a line's other pages too, with the commands", async () => {
    server.build = split;
    server.floor = verdict;
    open("/p/acme/board");
    await waitFor(() => expect(screen.getByTestId("page").textContent).toBe("board"));
    await waitFor(() => expect(within(banner()).getByText(PULL)).toBeTruthy());
    expect(banner().textContent).toContain("the worker runs def456");
  });

  // No bar reads the floor on a page outside a line: the banner asks for the verdict itself.
  it("is said with the commands on a page outside any line", async () => {
    server.build = split;
    server.floor = verdict;
    open("/no/such/page");
    await waitFor(() => expect(within(banner()).getByText(PULL)).toBeTruthy());
    expect(screen.queryByRole("region", { name: "The floor" })).toBeNull();
  });

  it("finds the commands among the causes the headline demoted", async () => {
    server.build = split;
    server.floor = { ...ARMED, also: [{ level: "unknown", word: "Unknown", clause: verdict.clause, cause: "builds_disagree", project: "", cmd: PULL, pinned: false }] };
    open("/");
    await waitFor(() => expect(within(banner()).getByText(PULL)).toBeTruthy());
  });

  it("says so when the floor named no commands for it, rather than giving another cause's", async () => {
    server.build = split;
    server.floor = { ...ARMED, word: "Stopped", level: "err", cause: "box_gate", clause: "acme will be refused", cmd: "beeverforge box prove acme" };
    open("/");
    await waitFor(() => expect(banner().textContent).toContain("The floor's verdict does not name the commands that bring the halves together yet."));
    expect(within(banner()).queryByText("beeverforge box prove acme")).toBeNull();
  });

  it("says so when the floor could not be read", async () => {
    server.build = split;
    server.floor = verdict;
    server.floorFails = true;
    open("/");
    await waitFor(() => expect(banner().textContent).toContain("The floor's verdict, which names the commands that bring the halves together, could not be read."));
    expect(within(banner()).queryByText(PULL)).toBeNull();
  });

  // The builds are known from the engine's read, which the core refuses a product credential as it
  // refuses the verdict; the core's page painted this banner from engine frames only, which its
  // product page never read. So a product credential is asked neither, and shown no banner (#247).
  it("is not drawn for a product credential, which is asked neither the engine nor the floor", async () => {
    server.scopes = ["product"];
    server.build = split;
    server.floor = verdict;
    open("/product");
    // The product room's module is the heaviest page to import (see router.test.tsx), so allow it time.
    await waitFor(() => expect(server.asked).toContain("/api/v1/product/projects"), { timeout: 8000 });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(server.asked.filter((p) => p === "/api/v1/temporal/jobs" || p === "/api/v1/floor")).toEqual([]);
    expect(screen.queryByText(/This deployment runs more than one build/)).toBeNull();
  }, 15_000);

  it.each([
    ["agree", true],
    ["cannot tell", null],
  ])("is not drawn when the halves %s", async (_how, agree) => {
    server.build = { ...split, agree };
    server.floor = verdict;
    open("/");
    await waitFor(() => expect(within(frame()).getByRole("heading").textContent).toContain("Unknown"));
    await waitFor(() => expect(client.getQueryData(keys.engine)).toBeDefined());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
