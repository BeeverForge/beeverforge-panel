// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#64. A line's page never says more than it read: pickup that is not
// known is not "on", a verdict whose newest read failed is not repeated, a job list the engine did
// not give is marked and not drawn as a floor with nothing on it, and a scan is offered only where
// it could start something. The page and its queries are the real ones; the server is a stand-in
// whose answers a test changes between reads.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineJob } from "../../api/types";
import { WordsContext } from "../../api/words";
import { keys } from "../../api/queries";
import { WORDS } from "../../testing/words";
import { LinePage } from "./LinePage";

const DEADLINE = "the engine did not answer the job list within 3s (BEEVERFORGE_ENGINE_DEADLINE)";

const server = vi.hoisted(() => ({
  /** `pending` never answers; `fails` is a refusal of 500; `row` is what the list holds for the line. */
  projects: "row" as "row" | "pending" | "fails",
  enabled: true,
  floor: "ok" as "ok" | "fails" | "refused",
  /** The jobs the engine reads, `null` for a read it could not make, "refused" for a declined session. */
  jobs: [] as unknown[] | null | "refused",
  /** What the inbox holds, the run's own log, and what each card's preview answers. */
  inbox: [] as unknown[],
  events: [] as unknown[],
  preview: {} as Record<string, unknown>,
}));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/whoami") return { id: "tester", logout: null };
      if (path === "/api/v1/projects") {
        if (server.projects === "pending") return new Promise(() => {});
        if (server.projects === "fails") throw new http.Refusal(500, { detail: "the registry is locked" });
        return [{ name: "acme", enabled: server.enabled }];
      }
      if (path === "/api/v1/floor/acme") {
        if (server.floor === "fails") throw new http.Refusal(500, { detail: "the floor store is locked" });
        if (server.floor === "refused") throw new http.Refusal(403, { detail: "this credential may not read the floor" });
        return { word: "Armed", clause: "nothing is running — the next card will be picked up", level: "ok" };
      }
      if (path === "/api/v1/temporal/jobs") {
        if (server.jobs === "refused") throw new http.Refusal(403, { detail: "this credential may not read the floor" });
        return server.jobs === null ? { connected: false, jobs: null, error: DEADLINE } : { connected: true, jobs: server.jobs };
      }
      if (path === "/api/v1/inbox") return server.inbox;
      if (path.startsWith("/api/v1/preview/")) {
        const card = path.split("/").pop()!;
        if (!(card in server.preview)) throw new Error("the preview could not be read");
        return server.preview[card];
      }
      if (path.startsWith("/api/factory/")) return {};
      return [];
    },
  };
});
vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: server.events, link: "live" }) }));
vi.mock("./TechLead", () => ({ TechLead: () => null }));

const running: EngineJob = { project: "acme", issue: "7", run_id: "r7", status: "running", state: "implementing", title: "Add a login" };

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

/** Reads again what a stream frame or a refocus would. */
const askAgain = (...queries: (readonly unknown[])[]) => act(async () => void (await Promise.all(queries.map((queryKey) => client.refetchQueries({ queryKey })))));

const scan = () => screen.queryByRole("button", { name: /Pick up the next card now/ });
const pickup = () => screen.getByRole("switch");
const verdict = () => screen.getByRole("heading", { level: 1 }).nextElementSibling!.textContent;

beforeEach(() => {
  server.projects = "row";
  server.enabled = true;
  server.floor = "ok";
  server.jobs = [];
  server.inbox = [];
  server.events = [];
  server.preview = {};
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

describe("a line's pickup", () => {
  it.each([
    [true, "Pickup on"],
    [false, "Pickup off"],
  ])("is %s when the project list says so", async (enabled, said) => {
    server.enabled = enabled;
    open();
    expect(await screen.findByText(said)).toBeTruthy();
    expect(pickup().getAttribute("aria-checked")).toBe(String(enabled));
  });

  it("is unknown while the project list is not read, never on", async () => {
    server.projects = "pending";
    open();
    expect(await screen.findByText("Pickup unknown")).toBeTruthy();
    expect(screen.queryByText("Pickup on")).toBeNull();
    expect(pickup().getAttribute("aria-checked")).toBe("false");
    expect((pickup() as HTMLButtonElement).disabled).toBe(true);
  });

  it("is unknown once a read of the project list failed after a good one, and on again when it answers", async () => {
    open();
    expect(await screen.findByText("Pickup on")).toBeTruthy();
    server.projects = "fails";
    await askAgain(keys.projects);
    await screen.findByText("Pickup unknown");
    await waitFor(() => expect(screen.getByText("Pickup unknown").closest("label")!.title).toContain("could not be read — the registry is locked"));
    expect(screen.queryByText("Pickup on")).toBeNull();
    expect(pickup().getAttribute("aria-checked")).toBe("false");
    expect((pickup() as HTMLButtonElement).disabled).toBe(true);
    server.projects = "row";
    await askAgain(keys.projects);
    expect(await screen.findByText("Pickup on")).toBeTruthy();
  });

  it("is unknown when the project list could not be read, and says why", async () => {
    server.projects = "fails";
    open();
    const label = (await screen.findByText("Pickup unknown")).closest("label")!;
    await waitFor(() => expect(label.title).toContain("could not be read — the registry is locked"));
    expect(screen.queryByText("Pickup on")).toBeNull();
  });
});

describe("a line's verdict", () => {
  it("is the server's while the newest read answered", async () => {
    open();
    await waitFor(() => expect(verdict()).toContain("Armed — nothing is running"));
  });

  it("is not repeated once the newest read failed: it is unknown, quoting the server and the last answer", async () => {
    open();
    await waitFor(() => expect(verdict()).toContain("Armed"));
    server.floor = "fails";
    await askAgain(keys.floor("acme"));
    await waitFor(() => expect(verdict()).toBe("Unknown — this page could not reach its own API — nothing here is current"));
    expect(screen.getAllByText(/the floor store is locked/).length).toBeGreaterThan(0);
    expect(screen.getByText(/The last answer said: Armed — nothing is running/)).toBeTruthy();
    expect(screen.queryByText(/^Armed$/)).toBeNull();
  });

  it("is refused, in the server's words, once the session is declined", async () => {
    open();
    await waitFor(() => expect(verdict()).toContain("Armed"));
    server.floor = "refused";
    await askAgain(keys.floor("acme"));
    await waitFor(() => expect(verdict()).toContain("Refused — this browser is signed in as tester, which may not read the floor"));
    expect(screen.getAllByText("this credential may not read the floor").length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Armed$/)).toBeNull();
    // A refused session is not offered a scan either.
    expect(scan()).toBeNull();
  });
});

describe("a job list the engine could not give", () => {
  it("is marked as never read, and no scan is offered over it", async () => {
    server.jobs = null;
    open();
    expect(await screen.findByText(new RegExp(`could not be read — nothing here says what is running \\(${DEADLINE.replace(/[()]/g, "\\$&")}\\)`))).toBeTruthy();
    expect(scan()).toBeNull();
  });

  it("is kept, with when it was read and why not now, and the scan is withdrawn until it is read again", async () => {
    open();
    expect(await screen.findByRole("button", { name: /Pick up the next card now/ })).toBeTruthy();
    expect(screen.queryByText(/could not be read/)).toBeNull();

    server.jobs = null;
    await askAgain(keys.engine);
    const mark = await screen.findByText(/what is shown is what the engine said \d+s ago, and it may have changed/);
    expect(mark.textContent).toContain(DEADLINE);
    expect(scan()).toBeNull();

    // A list the engine answers again, empty or not, clears the mark and gives the scan back.
    server.jobs = [];
    await askAgain(keys.engine);
    await waitFor(() => expect(scan()).not.toBeNull());
    expect(screen.queryByText(/could not be read just now/)).toBeNull();
  });

  it("keeps the job that holds the line on screen instead of emptying the floor", async () => {
    server.jobs = [running];
    open();
    expect(await screen.findByRole("heading", { name: "Add a login" })).toBeTruthy();
    server.jobs = null;
    await askAgain(keys.engine);
    expect(await screen.findByText(/what is shown is what the engine said/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Add a login" })).toBeTruthy();
    expect(scan()).toBeNull();
  });

  it("is marked too when the request itself was refused, and a declined session gets no scan", async () => {
    server.jobs = "refused";
    open();
    expect(await screen.findByText(/nothing here says what is running \(this credential may not read the floor\)/)).toBeTruthy();
    expect(scan()).toBeNull();
  });
});

describe("a scan", () => {
  it("is not offered under a job that holds the line", async () => {
    server.jobs = [running];
    open();
    await screen.findByRole("heading", { name: "Add a login" });
    expect(scan()).toBeNull();
  });

  it("is offered on an idle line over a list the engine answered", async () => {
    open();
    expect(await screen.findByRole("button", { name: /Pick up the next card now/ })).toBeTruthy();
    expect(within(document.body).queryByText(/could not be read/)).toBeNull();
  });
});


const atGate = (over: Record<string, unknown> = {}) => ({
  project: "acme",
  issue: "7",
  title: "Add a login",
  run_id: "r7",
  status: "running",
  state: "awaiting_your_merge",
  need: "merge",
  action: { kind: "merge_wait", pr_url: "https://forge.example/acme/pull/7", auto: false },
  options: [
    { key: "merge", label: "Merge" },
    { key: "discard", label: "Discard" },
  ],
  ...over,
});

describe("a merge gate on a line's page", () => {
  const ask = {
    project: "acme",
    issue: "7",
    title: "Add a login",
    kind: "merge",
    parked_at: "2026-12-03T09:00:00Z",
    options: [{ key: "merge", label: "Merge" }],
    review: { level: "warn", word: "Review rejected it", clause: "this platform's own reviewer rejected the change (score 58)", points: ["high: the deliverable is not reachable", "gates failed: test"] },
    accepted: { said: "Ana tried it and accepted it — on an older head", current: false },
  };

  it("shows what the review found, the requester's acceptance and the preview, beside the answers", async () => {
    server.jobs = [atGate()];
    server.inbox = [ask];
    server.preview = { "7": { live: true, stale: ["the pull request moved after the preview was built"] } };
    open();
    expect(await screen.findByText("Review rejected it")).toBeTruthy();
    expect(screen.getByText(/this platform's own reviewer rejected the change \(score 58\)/)).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "What the review found" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["high: the deliverable is not reachable", "gates failed: test"]);
    expect(screen.getByText("Ana tried it and accepted it — on an older head").closest("[data-accepted]")?.getAttribute("data-tone")).toBe("warn");
    expect(await screen.findByText("Preview stale — the pull request moved after the preview was built")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Merge" })).toBeTruthy();
  });

  it("says the preview is up when it is", async () => {
    server.jobs = [atGate()];
    server.inbox = [ask];
    server.preview = { "7": { live: true, stale: [] } };
    open();
    expect(await screen.findByText(/Preview up/)).toBeTruthy();
  });
});

describe("a pull request the platform is landing, or an agent is rewriting", () => {
  const watching = (action: Record<string, unknown>) => atGate({ need: null, state: "merge_wait", options: null, action: { kind: "merge_wait", pr_url: "https://forge.example/acme/pull/12", ...action } });

  it("says what auto-merge waits on, with the note and a link to the pull request, and asks nothing", async () => {
    server.jobs = [watching({ auto: true, note: "CI is running again on the rebased branch" })];
    open();
    expect(await screen.findByText("Auto-merge is armed: nothing is asked of you.")).toBeTruthy();
    expect(screen.getByText("CI is running again on the rebased branch")).toBeTruthy();
    const link = screen.getByRole("link", { name: "View the pull request #12" });
    expect(link.getAttribute("href")).toBe("https://forge.example/acme/pull/12");
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
  });

  it("says a pass a person asked for is rewriting the pull request, with the note and the link", async () => {
    server.jobs = [watching({ auto: false, working: true, note: "adjust pass 2: the empty week" })];
    open();
    expect(await screen.findByText("A repair pass you asked for is rewriting this pull request — it will ask again when the pass ends.")).toBeTruthy();
    expect(screen.getByText("adjust pass 2: the empty week")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View the pull request #12" })).toBeTruthy();
    expect(screen.queryByText(/Auto-merge is armed/)).toBeNull();
  });

  it("says which pass it is when the job says how many it has and how many are left", async () => {
    server.jobs = [watching({ auto: false, working: true, note: "ana asked for a change", adjust_passes: 3, adjusts_left: 1 })];
    open();
    expect(await screen.findByText("A repair pass you asked for (pass 2 of 3) is rewriting this pull request — it will ask again when the pass ends.")).toBeTruthy();
  });

  it("does not make up a pass number the job did not give, or one that cannot be", async () => {
    server.jobs = [watching({ auto: false, working: true, adjust_passes: 3, adjusts_left: 3 })];
    open();
    expect(await screen.findByText("A repair pass you asked for is rewriting this pull request — it will ask again when the pass ends.")).toBeTruthy();
  });

  it("links only to a web address", async () => {
    server.jobs = [watching({ auto: true, pr_url: "javascript:alert(1)" })];
    open();
    await screen.findByText("Auto-merge is armed: nothing is asked of you.");
    expect(screen.queryByRole("link", { name: /View the pull request/ })).toBeNull();
  });

  it("says nothing of a merge wait while a person is the one it waits on", async () => {
    server.jobs = [atGate()];
    server.inbox = [{ project: "acme", issue: "7", kind: "merge", options: [{ key: "merge", label: "Merge" }] }];
    open();
    await screen.findByRole("button", { name: "Merge" });
    expect(screen.queryByText(/Auto-merge is armed/)).toBeNull();
    expect(screen.queryByText(/repair pass you asked for/)).toBeNull();
  });
});

describe("how long a run has been working", () => {
  const running2h = () => ({ project: "acme", issue: "7", title: "Add a login", run_id: "r7", status: "running", state: "implementing", start_time: new Date(Date.now() - 2 * 3600_000 - 30_000).toISOString() });
  const runningFor = async () => (await screen.findByText("Running for")).nextElementSibling!.textContent;

  it("is the age of the job when the run never started over", async () => {
    server.jobs = [running2h()];
    server.events = [{ kind: "state", message: "implementing", ts: new Date(Date.now() - 600_000).toISOString() }];
    open();
    expect(await runningFor()).toMatch(/^2h /);
  });

  it("restarts at the latest spec check: a run that started over is not as old as the job", async () => {
    server.jobs = [running2h()];
    server.events = [
      { kind: "state", message: "spec_validation", ts: new Date(Date.now() - 7_000_000).toISOString() },
      { kind: "state", message: "reviewing", ts: new Date(Date.now() - 4_000_000).toISOString() },
      { kind: "state", message: "spec_validation", ts: new Date(Date.now() - 200_000).toISOString() },
      { kind: "state", message: "implementing", ts: new Date(Date.now() - 60_000).toISOString() },
    ];
    open();
    expect(await runningFor()).toMatch(/^3m /);
  });
});
describe("a line's runs list (#207)", () => {
  const done = { project: "acme", issue: "5", workflow_id: "wf-acme-5-abc", status: "completed", state: "needs_refinement", title: "Old card", close_time: "2026-03-04T10:15:00Z" };

  it("shows each run's exact time and workflow id, and finds a run by its workflow id", async () => {
    server.jobs = [done, { ...done, issue: "6", workflow_id: "wf-other-6", title: "Other card" }];
    open();
    expect(await screen.findByText("wf-acme-5-abc")).toBeTruthy();
    expect(screen.getAllByText(/2026/).length).toBeGreaterThan(0);
    const box = screen.getByRole("searchbox", { name: "Find a run" });
    await act(async () => {
      box.focus();
    });
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(box, { target: { value: "wf-acme-5" } });
    expect(screen.queryByText("wf-other-6")).toBeNull();
    expect(screen.getByText("wf-acme-5-abc")).toBeTruthy();
  });

  it("finds a run by its state as displayed", async () => {
    server.jobs = [done, { ...done, issue: "6", workflow_id: "wf-other-6", state: "merged" }];
    open();
    await screen.findByText("wf-acme-5-abc");
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(screen.getByRole("searchbox", { name: "Find a run" }), { target: { value: "needs refinement" } });
    expect(screen.queryByText("wf-other-6")).toBeNull();
    expect(screen.getByText("wf-acme-5-abc")).toBeTruthy();
  });
});
