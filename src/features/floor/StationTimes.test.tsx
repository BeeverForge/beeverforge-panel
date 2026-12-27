// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#463. The floor says how long each station a card has passed took. The
// slots print it, and where the cabinet is too narrow for slots the small strip in their place does too.
// The times are the run's own log, which the floor already reads for its card: nothing more is asked.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

const server = vi.hoisted(() => ({ events: [] as unknown[], asked: [] as string[] }));
vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: server.events, link: "live" }) }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    server.asked.push(path);
    if (path === "/api/v1/projects") return [{ name: "acme", enabled: true }];
    if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: [{ project: "acme", issue: "7", title: "Add a login", run_id: "r7", status: "running", state: "reviewing" }] };
    if (path.startsWith("/api/v1/floor")) return { word: "Working", clause: "", level: "ok", per_project: {} };
    return path.startsWith("/api/factory/") ? { single_agent: true } : [];
  },
}));

const START = Date.parse("2026-12-20T09:00:00Z");
/** The run's `state` lines, each at so many seconds from its start. */
const states = (...at: [string, number][]) => at.map(([message, s]) => ({ kind: "state", message, ts: new Date(START + s * 1000).toISOString() }));

let client: QueryClient;
async function open() {
  const root = createRootRoute({ component: Outlet });
  const at = (path: string, component: () => React.ReactNode) => createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({ routeTree: root.addChildren([at("/", FloorPage), at("/p/$project", () => null)]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  return within(await screen.findByRole("list", { name: "Stations of acme" })).getAllByRole("listitem").map((li) => li.textContent);
}

beforeEach(() => {
  server.asked = [];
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

it("says the time of every station before the card's, on the small strip as in the slots, and asks nothing more for it", async () => {
  server.events = states(["spec_validation", 0], ["preparing", 1], ["implementing", 11], ["validating", 18], ["reviewing", 27]);
  expect(await open()).toEqual(["Spec: passed1s", "Prep: passed10s", "Code: passed7s", "Test: passed9s", "Review: here", "PR: ahead", "Merge: ahead"]);
  const row = screen.getByRole("link", { name: "acme" }).parentElement!.parentElement!;
  for (const [station, took] of [["Spec", "1s"], ["Prep", "10s"], ["Code", "7s"], ["Test", "9s"]]) expect(within(row).getByRole("img", { name: `${station} passed` }).parentElement!.textContent).toBe(took);
  expect(server.asked.filter((path) => /\/jobs\/acme\//.test(path))).toEqual([]);
});

it("makes up no time for a station whose log does not say", async () => {
  server.events = states(["preparing", 0], ["implementing", 10], ["validating", 17], ["reviewing", 26]);
  expect((await open()).slice(0, 2)).toEqual(["Spec: passed", "Prep: passed10s"]);
});
