// @vitest-environment jsdom
// PANEL-21. A line's page lists every card its line is building, and opens the one a person picks,
// its live log included; with one card on the line it is the page it was. Its header says how many
// of the line's cards run of as many as its lane holds, in the server's numbers (`per_project[*].lane`
// of the floor's read), and only the count where the server says no lane. A scan is offered where
// the lane has room. The page and its queries are the real ones; the server is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineJob } from "../../api/types";
import { WordsContext } from "../../api/words";
import { mayDoAll } from "../../testing/may";
import { WORDS } from "../../testing/words";
import { LinePage } from "./LinePage";

const server = vi.hoisted(() => ({
  jobs: [] as unknown[],
  inbox: [] as unknown[],
  /** The line's lane beside its verdict on the floor's read; `undefined` for a core that says none. */
  lane: undefined as Record<string, unknown> | undefined,
  /** Each run's own log, by its card's number. */
  events: {} as Record<string, unknown[]>,
}));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/projects") return [{ name: "acme", enabled: true }];
      if (path === "/api/v1/floor/acme") return { word: "Working", clause: "acme is building", level: "ok" };
      if (path === "/api/v1/floor") {
        const acme = { word: "Working", short: "Working", level: "ok", cause: "running", clause: "acme is building", cmd: "" };
        return { word: "Working", clause: "acme is building", level: "ok", per_project: { acme: server.lane ? { ...acme, lane: server.lane } : acme } };
      }
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: server.jobs };
      if (path === "/api/v1/inbox") return server.inbox;
      if (path.startsWith("/api/factory/")) return {};
      return [];
    },
  };
});
vi.mock("../../live/jobLog", () => ({ useJobLog: (_project: string, issue: string) => ({ events: server.events[issue] ?? [], link: "live" }) }));
vi.mock("./TechLead", () => ({ TechLead: () => null }));

const job = (issue: string, title: string, state: string, start: string, extra: Partial<EngineJob> = {}): EngineJob => ({ project: "acme", issue, title, run_id: `r${issue}`, status: "running", state, start_time: start, ...extra });
const SEVEN = job("7", "Add a login", "implementing", "2027-01-02T09:40:00Z");
const EIGHT = job("8", "Export the ledger", "reviewing", "2027-01-02T09:15:00Z");
const NINE = job("9", "Fix the rounding", "validating", "2027-01-02T09:50:00Z");

let client: QueryClient;

function open() {
  const root = createRootRoute({ component: Outlet });
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: LinePage });
  const router = createRouter({ routeTree: root.addChildren([line]), history: createMemoryHistory({ initialEntries: ["/p/acme"] }) });
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

const scan = () => screen.queryByRole("button", { name: /Pick up the next card now/ });
const cards = () => screen.queryByRole("list", { name: "Cards on acme" });
/** The page's header: the line's name, its verdict and its controls. */
const header = async () => (await screen.findByRole("heading", { level: 1, name: "acme" })).closest("header")!;

beforeEach(() => {
  server.jobs = [];
  server.inbox = [];
  server.lane = undefined;
  server.events = {
    "7": [{ kind: "note", message: "writing the login form" }],
    "8": [{ kind: "note", message: "reading the ledger export" }],
  };
  window.scrollTo = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  client.clear();
});

describe("a line's page with two cards on its line", () => {
  it("lists both, opens the one that started first, and opens the other's run and live log when it is picked", async () => {
    server.jobs = [SEVEN, EIGHT];
    open();
    const list = await screen.findByRole("list", { name: "Cards on acme" });
    const picks = within(list).getAllByRole("button");
    expect(picks.map((b) => b.textContent)).toEqual([expect.stringMatching(/^#8\s*Export the ledger/), expect.stringMatching(/^#7\s*Add a login/)]);
    expect(picks.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(screen.getByRole("heading", { level: 2, name: "Export the ledger" })).toBeTruthy();
    // The run's own log: a feed is drawn only over lines read, and each card's are its own.
    expect(screen.getByRole("log", { name: "Live log of #8" })).toBeTruthy();

    fireEvent.click(within(list).getByRole("button", { name: /^#7/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "Add a login" })).toBeTruthy();
    expect(screen.getByRole("log", { name: "Live log of #7" })).toBeTruthy();
    expect(screen.queryByRole("log", { name: "Live log of #8" })).toBeNull();
    expect(within(list).getByRole("button", { name: /^#7/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says on each card it lists what it is doing, and which one asks for a person", async () => {
    server.jobs = [SEVEN, { ...EIGHT, state: "on_hold", need: "impediment", attention: true, action: { kind: "impediment", note: "The spec is unclear." } }];
    server.inbox = [{ project: "acme", issue: "8", title: "Export the ledger", kind: "impediment", note: "The spec is unclear.", parked_at: "2027-01-02T09:55:00Z" }];
    open();
    const list = await screen.findByRole("list", { name: "Cards on acme" });
    expect(within(list).getByRole("button", { name: /^#8/ }).textContent).toContain("On hold");
    expect(within(list).getByRole("button", { name: /^#7/ }).textContent).toContain(WORDS.states.get("implementing")!.now);
  });

  it("says in its header how many run of as many as the server says the lane holds", async () => {
    server.jobs = [SEVEN, EIGHT];
    server.lane = { lane: 3, running: 2, cards: ["7", "8"] };
    open();
    expect(await within(await header()).findByText("2 of 3 running")).toBeTruthy();
  });

  it("says only how many run where the server says no lane: it never guesses one", async () => {
    server.jobs = [SEVEN, EIGHT, NINE];
    open();
    await screen.findByRole("list", { name: "Cards on acme" });
    expect(await within(await header()).findByText("3 running")).toBeTruthy();
    expect(within(await header()).queryByText(/ of /)).toBeNull();
  });
});

describe("a line's page with one card on its line", () => {
  it("is the page it was: no list of cards, the card open, nothing said of a lane of one", async () => {
    server.jobs = [SEVEN];
    server.lane = { lane: 1, running: 1, cards: ["7"] };
    open();
    expect(await screen.findByRole("heading", { level: 2, name: "Add a login" })).toBeTruthy();
    expect(screen.getByRole("log", { name: "Live log of #7" })).toBeTruthy();
    expect(cards()).toBeNull();
    expect(within(await header()).queryByText(/running/)).toBeNull();
  });

  it("says how many run of the lane where the lane holds more than one", async () => {
    server.jobs = [SEVEN];
    server.lane = { lane: 2, running: 1, cards: ["7"] };
    open();
    expect(await within(await header()).findByText("1 of 2 running")).toBeTruthy();
    expect(cards()).toBeNull();
  });
});

describe("a scan on a line's page", () => {
  it("is offered on a lane of two with one card running: the lane has room", async () => {
    server.jobs = [SEVEN];
    server.lane = { lane: 2, running: 1, cards: ["7"] };
    open();
    await within(await header()).findByText("1 of 2 running");
    expect(scan()).not.toBeNull();
  });

  it("is not offered on a lane of two with two cards running: the lane is full", async () => {
    server.jobs = [SEVEN, EIGHT];
    server.lane = { lane: 2, running: 2, cards: ["7", "8"] };
    open();
    await within(await header()).findByText("2 of 2 running");
    expect(scan()).toBeNull();
  });

  it("is not offered under a card where the server says no lane: only a line no job holds is sure to have room", async () => {
    server.jobs = [SEVEN];
    open();
    await screen.findByRole("heading", { level: 2, name: "Add a login" });
    expect(scan()).toBeNull();
  });
});
