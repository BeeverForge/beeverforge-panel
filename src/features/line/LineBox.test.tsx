// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#258 (part of #82). A line's page says the state of the box its
// cards run in and the whole reason, as text rather than a title, so whoever cannot hover reads it:
// `unknown` never as `unproven`, a box the newest read could not give as unknown, and a box the
// server did not report as that. The page and its queries are the real ones; the server is a
// stand-in whose project row is shaped as the core's (`box_prove.health`).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { LinePage } from "./LinePage";

const UNPROVEN = "the box for acme has never been proven — run `beeverforge box prove acme`";

const server = vi.hoisted(() => ({
  box: null as unknown,
  projectsFail: false,
  cockpitFails: false,
  /** The line's verdict, when a test needs one other than an armed line's. */
  floor: null as unknown,
}));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/projects") {
        if (server.projectsFail) throw new http.Refusal(500, { detail: "the registry is locked" });
        return [{ name: "acme", enabled: true, ...(server.box === undefined ? {} : { box: server.box }) }];
      }
      if (path === "/api/v1/floor/acme") return server.floor ?? { word: "Armed", clause: "nothing is running", level: "ok" };
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
      if (path.startsWith("/api/factory/")) {
        if (server.cockpitFails) throw new http.Refusal(500, { detail: "the registry is locked" });
        return { harness: "Claude Code", single_agent: true };
      }
      return [];
    },
  };
});
vi.mock("./TechLead", () => ({ TechLead: () => null }));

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

/** What "How this line runs" says beside "Box". */
const boxSaid = async () => (await screen.findByText("Box", { selector: "dt" })).nextElementSibling as HTMLElement;

beforeEach(() => {
  server.box = null;
  server.projectsFail = false;
  server.cockpitFails = false;
  server.floor = null;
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

describe("a line's box on its page", () => {
  it("is said with the server's whole reason, as text, its command drawn as code", async () => {
    server.box = { state: "unproven", gate: UNPROVEN, detail: UNPROVEN, image: "", at: "" };
    open();
    const dd = await boxSaid();
    const state = await within(dd).findByText("unproven");
    expect(state.dataset.tone).toBe("alarm");
    expect(dd.textContent).toBe("unproventhe box for acme has never been proven — run beeverforge box prove acme");
    expect(within(dd).getByText("beeverforge box prove acme").tagName).toBe("CODE");
    expect(dd.querySelector("[title]")).toBeNull();
  });

  it("points at the verdict rather than writing a stopped box's reason and command a second time", async () => {
    // The core's ladder: "<line> will be refused — <detail>", with the command that proves it (#81
    // draws it once, and not beside a sentence that carries it).
    server.box = { state: "unproven", gate: UNPROVEN, detail: UNPROVEN, image: "", at: "" };
    server.floor = { word: "Stopped", short: "Stopped", level: "err", cause: "box_gate", clause: `acme will be refused — ${UNPROVEN}`, cmd: "beeverforge box prove acme" };
    open();
    const dd = await boxSaid();
    expect(await within(dd).findByText("unproven")).toBeTruthy();
    expect(await within(dd).findByText("the reason is the line's verdict, above")).toBeTruthy();
    await waitFor(() => expect(document.body.textContent).toContain("acme will be refused"));
    expect(document.body.textContent!.split("beeverforge box prove acme").length - 1).toBe(1);
  });

  it("tells a proof nobody could read from a box with none", async () => {
    server.box = { state: "unknown", gate: "", detail: "the proof could not be read from here", image: "", at: "" };
    open();
    const dd = await boxSaid();
    const state = await within(dd).findByText("unknown");
    expect(state.dataset.tone).toBe("unknown");
    expect(within(dd).getByText("the proof could not be read from here")).toBeTruthy();
    expect(dd.textContent).not.toContain("unproven");
  });

  it("says when and on what a proven box was proven", async () => {
    server.box = { state: "proven", gate: "", detail: "", image: "beeverforge-python:3.12", at: "2026-12-09T10:04:00Z" };
    open();
    const dd = await boxSaid();
    expect(await within(dd).findByText("proven")).toBeTruthy();
    expect(dd.textContent).toMatch(/proven .*2026.* on beeverforge-python:3\.12$/);
  });

  it("is said even when the line's settings could not be read", async () => {
    server.cockpitFails = true;
    server.box = { state: "proven", gate: "", detail: "", image: "", at: "2026-12-09T10:04:00Z" };
    open();
    expect(await screen.findByText(/The line's settings could not be read/)).toBeTruthy();
    expect(await within(await boxSaid()).findByText("proven")).toBeTruthy();
  });

  it("is unknown, not the one last read, once the newest read of the project list failed", async () => {
    server.box = { state: "proven", gate: "", detail: "", image: "", at: "2026-12-09T10:04:00Z" };
    open();
    const dd = await boxSaid();
    await within(dd).findByText("proven");
    server.projectsFail = true;
    await act(async () => void (await client.refetchQueries({ queryKey: keys.projects })));
    expect(await within(dd).findByText("unknown")).toBeTruthy();
    expect(dd.textContent).toMatch(/project list could not be read/);
    expect(within(dd).queryByText("proven")).toBeNull();
  });

  it("is said as not reported when the project row carries none", async () => {
    server.box = undefined;
    open();
    expect(await within(await boxSaid()).findByText("not reported by the server")).toBeTruthy();
  });

  it("is unknown, not 'not reported', when the project list was never read", async () => {
    server.projectsFail = true;
    open();
    const dd = await boxSaid();
    expect(await within(dd).findByText("unknown")).toBeTruthy();
    expect(dd.textContent).toMatch(/project list could not be read/);
    expect(within(dd).queryByText("not reported by the server")).toBeNull();
  });

  it("is not made up by a failed read where the row carried none", async () => {
    server.box = undefined;
    open();
    const dd = await boxSaid();
    await within(dd).findByText("not reported by the server");
    server.projectsFail = true;
    await act(async () => void (await client.refetchQueries({ queryKey: keys.projects })));
    // The page has taken the failed read in: its pickup, beside the title, is unknown now.
    await screen.findByText("Pickup unknown");
    expect(within(dd).getByText("not reported by the server")).toBeTruthy();
    expect(within(dd).queryByText("unknown")).toBeNull();
  });
});
