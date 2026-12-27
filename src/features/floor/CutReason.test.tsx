// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#465. The core cuts the reason of a job that failed past its retries at
// a fixed length and publishes the rest nowhere. What the panel holds: every word it was sent can be
// read where it is shown, without a hover, and a cut the server made is said as one.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

// As `_the_park_of_a_failed_run_job` writes it: 150 characters of the cause, then an ellipsis.
const CUT = "job errored after retries: ApplicationError: RuntimeError: could not start the box 'beeverforge-beeverforge-demo-13' (docker run exited 125): Unable to find image 'beeverforge-…";
const WHOLE = "the box could not be started: its image beeverforge-python:latest exists nowhere on this machine, so build it or name another in box.image";

const server = vi.hoisted(() => ({ notes: {} as Record<string, string> }));
vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: [], link: "live" }) }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    const names = Object.keys(server.notes);
    if (path === "/api/v1/projects") return names.map((name) => ({ name, enabled: true }));
    if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: names.map((project) => ({ project, issue: "5", title: "Add a login", run_id: project, status: "running", state: "on_hold", need: "impediment", action: { kind: "impediment", note: server.notes[project] } })) };
    if (path === "/api/v1/inbox") return names.map((project) => ({ project, issue: "5", kind: "impediment", note: server.notes[project] }));
    if (path.startsWith("/api/v1/floor")) return { word: "Needs you", clause: "", level: "warn", per_project: {} };
    return path.startsWith("/api/factory/") || path === "/api/v1/whoami" ? {} : [];
  },
}));

let client: QueryClient;
function open(notes: Record<string, string>) {
  server.notes = notes;
  const root = createRootRoute({ component: Outlet });
  const at = (path: string, component: () => React.ReactNode) => createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({ routeTree: root.addChildren([at("/", FloorPage), at("/p/$project", () => null), at("/p/$project/logs/$issue", () => <p>the run's log</p>)]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}
const ask = (name: RegExp) => screen.findByRole("article", { name });

beforeEach(() => {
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

it("says a reason the server cut was cut, on the plate and in Needs you, with the way to the run's log", async () => {
  open({ acme: CUT });
  const plate = await ask(/needs you first/);
  expect(plate.textContent).toContain(CUT);
  const link = within(plate).getByRole("link", { name: "The run's log may hold the rest" });
  expect(link.getAttribute("href")).toBe("/p/acme/logs/5");
  await waitFor(() => expect(screen.getAllByText(/The server cut this reason here/)).toHaveLength(2));
});

it("opens a long reason where it is on a strip, by a button, and says nothing of a cut that is not there", async () => {
  open({ acme: "short", borea: WHOLE });
  const strip = await ask(/needs you: /);
  const text = strip.querySelector("p[title]")!;
  expect(text.textContent).toContain(WHOLE);
  expect(text.hasAttribute("data-whole")).toBe(false);
  const more = within(strip).getByRole("button", { name: "Read all of it" });
  fireEvent.click(more);
  expect(text.hasAttribute("data-whole")).toBe(true);
  expect(within(strip).getByRole("button", { name: "Show one line" }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.queryByText(/The server cut this reason/)).toBeNull();
  expect(within(await ask(/needs you first/)).queryByRole("button", { name: "Read all of it" })).toBeNull();
});
