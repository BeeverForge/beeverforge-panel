// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#372, held for #14. The core's tests/test_the_panel_says_a_pass_is_running.py
// and tests/test_the_review_is_charged_on_every_surface.py: while the agent rewrites a pull request
// the floor's card says so (not "waiting for your review"), offers no Merge or Discard over a branch
// being rewritten, and a priced `review` event is part of what the card says the run has cost.
// The floor and its cabinet are the real ones; the server is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

const server = vi.hoisted(() => ({
  /** The run's own log, as the card on the cabinet reads it. */
  events: [] as unknown[],
  /** The job's merge wait, as the engine row carries it. */
  action: {} as Record<string, unknown>,
}));

const gateJob = () => ({
  project: "acme",
  issue: "7",
  title: "Add a login",
  run_id: "run-7",
  status: "running",
  state: "awaiting_your_merge",
  // The server asks nobody while a pass runs: no `need`, no options.
  need: null,
  options: [],
  start_time: new Date(Date.now() - 3600_000).toISOString(),
  action: server.action,
});

vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: server.events, link: "live" }) }));
vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/projects") return [{ name: "acme", enabled: true }];
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: [gateJob()] };
      if (path === "/api/v1/inbox") return [];
      if (path.startsWith("/api/factory/")) return {};
      if (path.startsWith("/api/v1/floor")) return { word: "Working", clause: "one pass is running", level: "ok", per_project: {} };
      return [];
    },
  };
});

let client: QueryClient;

function open() {
  const root = createRootRoute({ component: Outlet });
  const floor = createRoute({ getParentRoute: () => root, path: "/", component: FloorPage });
  const router = createRouter({ routeTree: root.addChildren([floor]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

const card = () => screen.findByRole("article", { name: /^#7 Add a login/ });

beforeEach(() => {
  server.events = [];
  server.action = { kind: "merge_wait", pr_url: "https://forge.example/acme/pull/7", auto: false, working: true };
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
});

describe("a pass is rewriting the pull request", () => {
  it("says so on the floor's card, and offers no answer while it runs", async () => {
    open();
    const c = await card();
    expect(within(c).getByText("a pass is rewriting the pull request")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^(Merge|Discard|Adjust)/ })).toBeNull();
  });

  it("does not say it is rewriting when no pass is running: an ordinary gate keeps the wait the server describes", async () => {
    server.action = { kind: "merge_wait", pr_url: "https://forge.example/acme/pull/7", auto: false };
    open();
    const c = await card();
    expect(within(c).queryByText("a pass is rewriting the pull request")).toBeNull();
  });
});

describe("the review is charged on the floor's card", () => {
  it("counts a priced review event with the rest of the run", async () => {
    server.events = [
      { ts: "2026-12-03T09:00:00Z", kind: "note", message: "executor finished", data: { cost_usd: 0.01 } },
      { ts: "2026-12-03T09:05:00Z", kind: "review", message: "approved", data: { cost_usd: 0.25 } },
    ];
    open();
    const c = await card();
    // 0.01 + 0.25: a card that left the review out would say $0.01.
    expect(within(c).getByText("$0.26")).toBeTruthy();
  });
});
