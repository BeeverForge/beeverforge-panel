// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#258 (part of #82). Every line on the floor says the server's
// sentence for it, whether a card is on it or not, and the state of the box its cards run in,
// beside its pickup switch: proven, expired, unproven or unknown, with why. `unknown` never reads as
// `unproven`. The floor, its cabinet and its queries are the real ones; the server is a stand-in
// whose answers are shaped as the core's (`floor/ladder.py`, `box_prove.health`).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

const PICKUP_OFF = "pickup for acme is off — a card in TO-DO will not be taken, whatever the engine is doing";
const UNPROVEN = "the box for borea has never been proven — run `beeverforge box prove borea`";
const UNREAD_PROOF = "the proof could not be read from here";

const server = vi.hoisted(() => ({
  projects: [] as unknown[],
  projectsFail: false,
  jobs: [] as unknown[],
  inbox: [] as unknown[],
  perProject: {} as Record<string, unknown>,
  floorFail: false,
}));

vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: [], link: "live" }) }));
vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/projects") {
        if (server.projectsFail) throw new http.Refusal(500, { detail: "the registry is locked" });
        return server.projects;
      }
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: server.jobs };
      if (path === "/api/v1/inbox") return server.inbox;
      if (path.startsWith("/api/factory/")) return {};
      if (path.startsWith("/api/v1/floor")) {
        if (server.floorFail) throw new Error("the floor did not answer");
        return { word: "Working", clause: "a card is on the line", level: "ok", per_project: server.perProject };
      }
      return [];
    },
  };
});

const verdict = (word: string, level: string, cause: string, clause: string) => ({ word, short: word, level, cause, clause, cmd: "" });
const running = (project: string, issue: string, extra: Record<string, unknown> = {}) => ({
  project,
  issue,
  title: "Add a login",
  run_id: `run-${project}-${issue}`,
  status: "running",
  state: "implementing",
  start_time: new Date(Date.now() - 600_000).toISOString(),
  ...extra,
});

let client: QueryClient;

function open() {
  const root = createRootRoute({ component: Outlet });
  const floor = createRoute({ getParentRoute: () => root, path: "/", component: FloorPage });
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: () => null });
  const router = createRouter({ routeTree: root.addChildren([floor, line]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

/** The line's label cell: its name, word, sentence, switch and box. */
const labelOf = async (project: string) => (await screen.findByRole("link", { name: project })).parentElement!;
/** The line's whole row: the label and every station. */
const rowOf = async (project: string) => (await labelOf(project)).parentElement!;

beforeEach(() => {
  server.projects = [{ name: "acme", enabled: true }];
  server.projectsFail = false;
  server.jobs = [];
  server.inbox = [];
  server.perProject = {};
  server.floorFail = false;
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

describe("a line's sentence on the floor", () => {
  it("is said on a line with a card running, where it is not the card's own news", async () => {
    // Pickup switched off outranks the running card in the core's ladder: the card says nothing of it.
    server.jobs = [running("acme", "7")];
    server.perProject = { acme: verdict("Stopped", "err", "pickup_off", PICKUP_OFF) };
    open();
    const label = await labelOf("acme");
    expect(await within(label).findByText(PICKUP_OFF)).toBeTruthy();
    expect(within(label).getByText("stopped")).toBeTruthy();
  });

  it("is said on a held line, beside the ask", async () => {
    server.jobs = [running("acme", "7", { state: "awaiting_your_merge", need: "merge", action: { kind: "merge_wait", pr_url: "https://forge.example/acme/pull/7", auto: false } })];
    server.inbox = [{ project: "acme", issue: "7", title: "Add a login", kind: "merge", parked_at: new Date().toISOString(), options: [{ key: "merge", label: "Merge" }] }];
    server.perProject = { acme: verdict("Needs you", "warn", "needs_you", "acme #7 — its pull request waits for your review and merge") };
    open();
    const label = await labelOf("acme");
    expect(await within(label).findByText("acme #7 — its pull request waits for your review and merge")).toBeTruthy();
  });

  it("is said once on an idle line, across its stations, with its command drawn as code", async () => {
    server.projects = [{ name: "borea", enabled: true }];
    server.perProject = { borea: verdict("Stopped", "err", "box_gate", `borea will be refused — ${UNPROVEN}`) };
    open();
    const row = await rowOf("borea");
    const command = await within(row).findByText("beeverforge box prove borea");
    expect(command.tagName).toBe("CODE");
    expect(row.textContent).not.toContain("`");
    expect(row.textContent!.split("Borea will be refused").length - 1).toBe(1);
  });

  it("is not repeated from before once the newest read of the floor failed", async () => {
    server.jobs = [running("acme", "7")];
    server.perProject = { acme: verdict("Stopped", "err", "pickup_off", PICKUP_OFF) };
    open();
    const label = await labelOf("acme");
    await within(label).findByText(/pickup for acme is off/);
    server.floorFail = true;
    await act(async () => void (await client.refetchQueries({ queryKey: keys.floor() })));
    expect(await within(label).findByText("the floor could not be read just now")).toBeTruthy();
    expect(within(label).queryByText(/pickup for acme is off/)).toBeNull();
  });
});

describe("a line's box on the floor", () => {
  it("is said beside its pickup switch, proven, with when and on what", async () => {
    server.projects = [{ name: "acme", enabled: true, box: { state: "proven", gate: "", detail: "", image: "beeverforge-python:3.12", at: "2026-12-09T10:04:00Z" } }];
    open();
    const label = await labelOf("acme");
    const mark = await within(label).findByText("Box proven");
    expect(mark.getAttribute("title")).toMatch(/^proven .*2026.* on beeverforge-python:3\.12$/);
    expect(mark.textContent).toContain("beeverforge-python:3.12");
    // Beside the switch: in the same foot as Pickup on.
    expect(within(mark.parentElement!).getByText("Pickup on")).toBeTruthy();
  });

  it("tells a box with no proof from one whose proof could not be read, each with the server's reason", async () => {
    server.projects = [
      { name: "acme", enabled: true, box: { state: "unknown", gate: "", detail: UNREAD_PROOF, image: "", at: "" } },
      { name: "borea", enabled: true, box: { state: "unproven", gate: UNPROVEN, detail: UNPROVEN, image: "", at: "" } },
    ];
    open();
    const unknown = await within(await labelOf("acme")).findByText("Box unknown");
    const unproven = await within(await labelOf("borea")).findByText("Box unproven");
    expect(unknown.getAttribute("title")).toBe(UNREAD_PROOF);
    expect(unproven.getAttribute("title")).toBe(UNPROVEN);
    // Their tones differ, so their colours do: the one the poller refuses is the alarm's.
    expect(unproven.dataset.tone).toBe("alarm");
    expect(unknown.dataset.tone).toBe("unknown");
    expect(within(await labelOf("acme")).queryByText(/unproven/)).toBeNull();
  });

  it("is an expired box's own word, in the alarm's colour", async () => {
    server.projects = [{ name: "acme", enabled: true, box: { state: "expired", gate: "the box image moved since it was proven", detail: "the box image moved since it was proven", image: "", at: "" } }];
    open();
    const mark = await within(await labelOf("acme")).findByText("Box expired");
    expect(mark.dataset.tone).toBe("alarm");
    expect(mark.getAttribute("title")).toBe("the box image moved since it was proven");
  });

  it("is not drawn for a row that carries none", async () => {
    open();
    const label = await labelOf("acme");
    await within(label).findByText("Pickup on");
    expect(within(label).queryByText(/^Box /)).toBeNull();
  });

  it("is not made up by a failed read where the row carried none", async () => {
    open();
    const label = await labelOf("acme");
    await within(label).findByText("Pickup on");
    server.projectsFail = true;
    await act(async () => void (await client.refetchQueries({ queryKey: keys.projects })));
    await within(label).findByText("Pickup unknown");
    expect(within(label).queryByText(/^Box /)).toBeNull();
  });

  it("is unknown, not proven, once the newest read of the project list failed", async () => {
    server.projects = [{ name: "acme", enabled: true, box: { state: "proven", gate: "", detail: "", image: "", at: "2026-12-09T10:04:00Z" } }];
    open();
    const label = await labelOf("acme");
    await within(label).findByText("Box proven");
    server.projectsFail = true;
    await act(async () => void (await client.refetchQueries({ queryKey: keys.projects })));
    const mark = await within(label).findByText("Box unknown");
    expect(mark.getAttribute("title")).toMatch(/project list could not be read/);
    expect(within(label).queryByText("Box proven")).toBeNull();
  });
});
