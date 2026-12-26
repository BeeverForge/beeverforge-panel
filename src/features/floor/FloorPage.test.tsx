// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#64. The floor never draws a job list it could not read as a floor
// with nothing on it: what it kept is marked with when it was read and why the newest read failed,
// and a list nobody read says so. The page, the cabinet and the queries are the real ones; the
// server is a stand-in whose answers a test changes between reads.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

const DEADLINE = "the engine did not answer the job list within 3s (BEEVERFORGE_ENGINE_DEADLINE)";
const server = vi.hoisted(() => ({ jobs: [] as unknown[] | null, projectsFail: false, inbox: null as Promise<void> | null }));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/projects") {
        if (server.projectsFail) throw new http.Refusal(500, { detail: "the registry is locked" });
        return [{ name: "acme", enabled: true }];
      }
      if (path === "/api/v1/temporal/jobs") return server.jobs === null ? { connected: false, jobs: null, error: DEADLINE } : { connected: true, jobs: server.jobs };
      if (path.includes("/inbox") && server.inbox) await server.inbox;
      if (path.startsWith("/api/factory/")) return {};
      if (path.startsWith("/api/v1/floor")) return { word: "Armed", clause: "nothing is running", level: "ok", per_project: {} };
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

const askAgain = () => act(async () => void (await client.refetchQueries({ queryKey: keys.engine })));

beforeEach(() => {
  server.jobs = [];
  server.projectsFail = false;
  server.inbox = null;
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

describe("the floor's job list", () => {
  it("carries no mark over a list the engine answered", async () => {
    open();
    await screen.findByRole("heading", { name: /Needs you/ });
    await waitFor(() => expect(client.getQueryData(keys.engine)).toBeDefined());
    expect(screen.queryByText(/could not be read/)).toBeNull();
  });

  it("says so when no list was ever read", async () => {
    server.jobs = null;
    open();
    expect(await screen.findByText(/The job list could not be read — nothing here says what is running \(the engine did not answer the job list within 3s/)).toBeTruthy();
  });

  it("marks the list it kept with when it was read and why the newest read failed, until a read answers", async () => {
    open();
    await waitFor(() => expect(client.getQueryData(keys.engine)).toBeDefined());
    expect(screen.queryByText(/could not be read/)).toBeNull();

    server.jobs = null;
    await askAgain();
    const mark = await screen.findByText(/what is shown is what the engine said \d+s ago, and it may have changed/);
    expect(mark.textContent).toContain(DEADLINE);

    server.jobs = [];
    await askAgain();
    await waitFor(() => expect(screen.queryByText(/could not be read just now/)).toBeNull());
  });
});

// A row drawn idle and then again as an ask pushed everything under it down the page.
describe("the floor as it opens", () => {
  const line = () => screen.queryByRole("link", { name: "acme" });
  const finished = () => screen.queryByRole("heading", { name: "Recently finished" });

  it("draws its lines once, when what shapes them is read", async () => {
    let answer = () => {};
    server.inbox = new Promise((r) => (answer = r));
    open();
    await waitFor(() => expect(client.getQueryData(keys.engine)).toBeDefined());
    expect(line()).toBeNull();
    expect(finished()).toBeNull();
    await act(async () => answer());
    await waitFor(() => expect(line()).toBeTruthy());
    expect(finished()).toBeTruthy();
  });

  it("waits a second at most for a read that does not answer", async () => {
    server.inbox = new Promise(() => {});
    open();
    await waitFor(() => expect(client.getQueryData(keys.engine)).toBeDefined());
    expect(line()).toBeNull();
    await waitFor(() => expect(line()).toBeTruthy(), { timeout: 3000 });
    expect(finished()).toBeTruthy();
  });
});

describe("a line's pickup on the cabinet", () => {
  const askAgain = (key: readonly unknown[]) => act(async () => void (await client.refetchQueries({ queryKey: key })));

  it("is on while the project list answers", async () => {
    open();
    expect(await screen.findByText("Pickup on")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Pickup for acme" }).getAttribute("aria-checked")).toBe("true");
  });

  it("is unknown once the newest read of the project list failed: the row it kept is not this moment's", async () => {
    open();
    await screen.findByText("Pickup on");
    server.projectsFail = true;
    await askAgain(keys.projects);
    expect(await screen.findByText("Pickup unknown")).toBeTruthy();
    expect(screen.queryByText("Pickup on")).toBeNull();
    const toggle = screen.getByRole("switch", { name: "Pickup for acme is unknown" }) as HTMLButtonElement;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(toggle.disabled).toBe(true);
    server.projectsFail = false;
    await askAgain(keys.projects);
    expect(await screen.findByText("Pickup on")).toBeTruthy();
  });
});

