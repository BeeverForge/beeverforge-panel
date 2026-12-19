// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#368. A card parked after CI failed carries, under the note's first
// line, the failing check, its step, a link to the run and an excerpt of its log, one to a line
// (core #1046). The first line is the question; the lines under it are drawn as lines, apart from
// it, and a web address among them is a link: on the red plate, in the Needs you column and on the
// line's page. The floor and the page are the real ones; the server is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { LinePage } from "../line/LinePage";
import { FloorPage } from "./FloorPage";

const RUN = "https://forge.example/acme/web/actions/runs/412";
const FIRST = "CI still failing after 2 repair attempt(s) - needs a human";
const NOTE = [FIRST, "failing check: 'backend / test'", `  step: Run pytest, log: ${RUN}.`, "  FAILED tests/test_login.py::test_it - assert 1 == 2", "  see javascript:alert(1) and data:text/html,hi"].join("\n");

const job = {
  project: "acme",
  issue: "7",
  title: "Add a login",
  run_id: "r7",
  status: "running",
  state: "parked",
  need: "parked",
  start_time: new Date(Date.now() - 3600_000).toISOString(),
  action: { kind: "park", note: NOTE, parked_at: "2026-12-03T09:00:00Z" },
};
const ask = { project: "acme", issue: "7", title: "Add a login", kind: "parked", note: NOTE, parked_at: "2026-12-03T09:00:00Z" };

vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: [], link: "live" }) }));
vi.mock("../line/TechLead", () => ({ TechLead: () => null }));
vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/whoami") return { id: "tester", logout: null };
      if (path === "/api/v1/projects") return [{ name: "acme", enabled: true }];
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: [job] };
      if (path === "/api/v1/inbox") return [ask];
      if (path.startsWith("/api/factory/")) return {};
      if (path.startsWith("/api/v1/floor")) return { word: "Needs you", clause: "a card is parked", level: "warn", per_project: {} };
      return [];
    },
  };
});

let client: QueryClient;
function open(at: "/" | "/p/acme") {
  const root = createRootRoute({ component: Outlet });
  const floor = createRoute({ getParentRoute: () => root, path: "/", component: FloorPage });
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: LinePage });
  const router = createRouter({ routeTree: root.addChildren([floor, line]), history: createMemoryHistory({ initialEntries: [at] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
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

/** What the page holds in the block of its own: the lines, the links among them, and the question. */
function holds(where: HTMLElement) {
  const block = where.querySelector("pre[data-park-evidence]") as HTMLElement;
  expect(block, "the lines under the question have a block of their own").toBeTruthy();
  expect(block.textContent).toBe(NOTE.split("\n").slice(1).join("\n"));
  expect([...block.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([[RUN, RUN]]);
  expect(block.querySelector("a")?.getAttribute("target")).toBe("_blank");
  // An address that is not on the web stays words.
  expect(block.textContent).toContain("javascript:alert(1)");
  // The question is the first line alone, outside the block.
  expect(where.textContent).toContain(FIRST);
  expect(block.textContent).not.toContain(FIRST);
}

describe("a card parked after CI failed", () => {
  it("draws the lines under the question apart from it, with the link followable, on the red plate", async () => {
    open("/");
    const plate = await screen.findByRole("article", { name: /#7 needs you first/ });
    expect(within(plate).getByText(FIRST).tagName).toBe("P");
    holds(plate);
  });

  it("does the same in the Needs you column", async () => {
    open("/");
    const column = await screen.findByRole("complementary", { name: /Needs you/ });
    expect(await within(column).findByText(FIRST)).toBeTruthy();
    holds(column);
  });

  it("does the same on the line's page", async () => {
    open("/p/acme");
    const question = await screen.findByText(new RegExp(FIRST.replace(/[()]/g, "\\$&")));
    holds(question.closest("main") ?? document.body);
  });
});
