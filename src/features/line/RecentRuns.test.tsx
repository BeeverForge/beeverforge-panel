// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#372, held for #14. The core's tests/test_recent_runs_outlives_the_engine.py:
// a line's runs are read from the engine AND the journals on disk, so history outlives the engine's
// retention. One job in both is one row (the engine's); a ticket the two spell differently is still one
// job; the list is newest first; a journal that could not be read is said apart from an empty one; and
// the journals are read once, not on every engine frame. The page and its queries are the real ones;
// the server is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { LinePage } from "./LinePage";

const server = vi.hoisted(() => ({
  jobs: [] as unknown[],
  /** The journals on disk: a list, or a read that failed. */
  journal: [] as unknown[] | "fails",
  /** How many times the journals were read. */
  journalReads: 0,
}));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/whoami") return { id: "tester", logout: null };
      if (path === "/api/v1/projects") return [{ name: "acme", enabled: true }];
      if (path === "/api/v1/floor/acme") return { word: "Armed", clause: "nothing is running", level: "ok" };
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: server.jobs };
      if (path === "/api/v1/jobs") {
        server.journalReads += 1;
        if (server.journal === "fails") throw new http.Refusal(500, { detail: "the journal directory could not be read" });
        return server.journal;
      }
      if (path === "/api/v1/inbox") return [];
      if (path.startsWith("/api/factory/")) return {};
      return [];
    },
  };
});
vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: [], link: "live" }) }));
vi.mock("./TechLead", () => ({ TechLead: () => null }));

const engine = (issue: unknown, over: Record<string, unknown> = {}) => ({ project: "acme", issue, workflow_id: `wf-${issue}`, status: "completed", state: "merged", title: `from the engine ${issue}`, close_time: "2026-08-17T10:00:00Z", ...over });
const journal = (issue: string, over: Record<string, unknown> = {}) => ({ project: "acme", issue, state: "reviewing", updated: "2026-08-16T15:41:00Z", events: 12, cost_usd: 0.4, ...over });

let client: QueryClient;
function open() {
  const root = createRootRoute({ component: Outlet });
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: LinePage });
  const router = createRouter({ routeTree: root.addChildren([line]), history: createMemoryHistory({ initialEntries: ["/p/acme"] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}
const runs = async () => within((await screen.findByRole("heading", { name: /^Runs/ })).closest("section")!);
/** The runs listed, top to bottom, by ticket number. */
const order = async () => (await runs()).queryAllByText(/^#\d+$/).map((n) => n.textContent);
const askAgain = (...queries: (readonly unknown[])[]) => act(async () => void (await Promise.all(queries.map((queryKey) => client.refetchQueries({ queryKey })))));

beforeEach(() => {
  server.jobs = [];
  server.journal = [];
  server.journalReads = 0;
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

describe("a ticket both records hold", () => {
  it("is one row, and the engine's: its title is the one the journal does not carry", async () => {
    server.jobs = [engine("89")];
    server.journal = [journal("89")];
    open();
    await waitFor(async () => expect(await order()).toEqual(["#89"]));
    const row = (await runs()).getByText("#89").closest("li")!;
    expect(row.textContent).toContain("from the engine 89");
    expect(row.textContent).not.toMatch(/past retention/);
  });

  // The core's guard also holds that `89` and `"89"` are one ticket. Both of this panel's sources
  // type `issue` as a string (the engine reads it off a workflow id, the journal off a file name),
  // so there is no second spelling to hold.
  it("is one row for a run that is still going, and the journal does not list it again", async () => {
    server.jobs = [engine("89", { status: "running", state: "implementing", close_time: null })];
    server.journal = [journal("89")];
    open();
    await waitFor(() => expect(client.getQueryState(keys.journal)?.status).toBe("success"));
    await screen.findByRole("heading", { name: /^Runs/ });
    expect(await order()).toEqual([]);
  });
});

describe("a run only the journal has", () => {
  it("is carried over, and marked as one the engine no longer lists", async () => {
    server.journal = [journal("87", { state: "pr_open", updated: "2026-08-15T09:00:00Z" })];
    open();
    await waitFor(async () => expect(await order()).toEqual(["#87"]));
    expect((await runs()).getByText("#87").closest("li")!.textContent).toMatch(/past retention/);
  });
});

describe("the runs list", () => {
  it("is newest first, whichever record each run came from", async () => {
    server.jobs = [engine("90", { close_time: "2026-08-17T10:00:00Z" })];
    server.journal = [journal("87", { updated: "2026-08-15T09:00:00Z" }), journal("89", { updated: "2026-08-16T15:41:00Z" })];
    open();
    await waitFor(async () => expect(await order()).toEqual(["#90", "#89", "#87"]));
  });
});

describe("a journal that could not be read", () => {
  it("is said, and is not an empty history", async () => {
    server.journal = "fails";
    open();
    expect(await screen.findByText(/the journals could not be read .* this is not evidence that nothing ran/)).toBeTruthy();
    expect(screen.queryByText("Nothing ran on this line yet.")).toBeNull();
  });

  it("leaves the engine's runs on the page", async () => {
    server.jobs = [engine("90")];
    server.journal = "fails";
    open();
    await waitFor(async () => expect(await order()).toEqual(["#90"]));
  });

  it("says nothing ran only where both records answered and are empty", async () => {
    open();
    expect(await screen.findByText("Nothing ran on this line yet.")).toBeTruthy();
    expect(screen.queryByText(/not evidence/)).toBeNull();
  });
});

describe("the journals", () => {
  it("are read once, not again on every engine frame", async () => {
    server.jobs = [engine("90")];
    server.journal = [journal("87")];
    open();
    await waitFor(async () => expect(await order()).toEqual(["#90", "#87"]));
    expect(server.journalReads).toBe(1);
    for (let frame = 0; frame < 3; frame++) await askAgain(keys.engine);
    expect(server.journalReads).toBe(1);
  });
});
