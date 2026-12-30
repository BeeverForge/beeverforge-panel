// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#64. A line's page never says more than it read: pickup that is not
// known is not "on", a verdict whose newest read failed is not repeated, a job list the engine did
// not give is marked and not drawn as a floor with nothing on it, and a scan is offered only where
// it could start something. The page and its queries are the real ones; the server is a stand-in
// whose answers a test changes between reads.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineJob } from "../../api/types";
import { WordsContext } from "../../api/words";
import { keys } from "../../api/queries";
import { mayDoAll } from "../../testing/may";
import { WORDS } from "../../testing/words";
import { ENGINE_LINK_UNREAD, ENGINE_LINK_UNREADABLE } from "../../ui/EngineLink";
import { useGateRuns } from "../answer/gateRun";
import { LinePage } from "./LinePage";

const DEADLINE = "the engine did not answer the job list within 3s (BEEVERFORGE_ENGINE_DEADLINE)";

const server = vi.hoisted(() => ({
  /** `pending` never answers; `fails` is a refusal of 500; `row` is what the list holds for the line. */
  projects: "row" as "row" | "pending" | "fails",
  enabled: true,
  floor: "ok" as "ok" | "fails" | "refused",
  /** The line's verdict as the server words it, where a test needs more than the sentence. */
  verdict: null as Record<string, unknown> | null,
  /** The jobs the engine reads, `null` for a read it could not make, "refused" for a declined session. */
  jobs: [] as unknown[] | null | "refused",
  /** What the inbox holds, the run's own log, and what each card's preview answers. */
  inbox: [] as unknown[],
  /** The journals on disk (`/api/v1/jobs`): where a run the engine no longer lists is still read. */
  journal: [] as unknown[],
  events: [] as unknown[],
  preview: {} as Record<string, unknown>,
  /** What the details of run 7 say. */
  detail: {} as Record<string, unknown>,
  /** How the line runs (`/api/factory/<project>`). */
  cockpit: {} as Record<string, unknown> | "pending" | "fails",
}));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/whoami") return { id: "tester", logout: null };
      // A core that does not say what a person may do: every control is offered, as before (LineMay.test.tsx).
      if (path === "/api/v1/version") return { version: "1" };
      if (path === "/api/v1/projects") {
        if (server.projects === "pending") return new Promise(() => {});
        if (server.projects === "fails") throw new http.Refusal(500, { detail: "the registry is locked" });
        return [{ name: "acme", enabled: server.enabled }];
      }
      if (path === "/api/v1/floor/acme") {
        if (server.floor === "fails") throw new http.Refusal(500, { detail: "the floor store is locked" });
        if (server.floor === "refused") throw new http.Refusal(403, { detail: "this credential may not read the floor" });
        return server.verdict ?? { word: "Armed", clause: "nothing is running — the next card will be picked up", level: "ok" };
      }
      if (path === "/api/v1/temporal/jobs") {
        if (server.jobs === "refused") throw new http.Refusal(403, { detail: "this credential may not read the floor" });
        return server.jobs === null ? { connected: false, jobs: null, error: DEADLINE } : { connected: true, jobs: server.jobs };
      }
      if (path === "/api/v1/inbox") return server.inbox;
      if (path === "/api/v1/jobs") return server.journal;
      if (path === "/api/v1/jobs/acme/7/detail") return server.detail;
      if (path.startsWith("/api/v1/preview/")) {
        const card = path.split("/").pop()!;
        if (!(card in server.preview)) throw new Error("the preview could not be read");
        return server.preview[card];
      }
      if (path.startsWith("/api/factory/")) {
        if (server.cockpit === "pending") return new Promise(() => {});
        if (server.cockpit === "fails") throw new http.Refusal(500, { detail: "the registry is locked" });
        return server.cockpit;
      }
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
  const log = createRoute({ getParentRoute: () => root, path: "/p/$project/logs/$issue", component: () => <p>the log of the run</p> });
  const router = createRouter({ routeTree: root.addChildren([line, log]), history: createMemoryHistory({ initialEntries: ["/p/acme"] }) });
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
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
  server.verdict = null;
  server.jobs = [];
  server.inbox = [];
  server.journal = [];
  server.events = [];
  server.preview = {};
  server.cockpit = {};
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

// BeeverForge/beeverforge-panel#81. Beside its sentence a line's verdict says how to fix what it
// names, what the poller last did and what else is true, and says it whether a job is on the line or
// not. A command is written once on the page.
describe("what a line's verdict says beside its sentence", () => {
  const SPLIT = "docker compose --env-file .env.compose pull && docker compose --env-file .env.compose up -d";
  const PROVE = "beeverforge box prove acme";
  /** How many times the page writes `text`, wherever it is. */
  const written = (text: string) => document.body.textContent!.split(text).length - 1;
  const others = () => screen.getByRole("list", { name: "Also true" });

  it.each([
    ["while a job runs on the line", [running]],
    ["while the line is idle", []],
  ])("gives the command that fixes it, why, and the poller's facts %s", async (_when, jobs) => {
    server.jobs = jobs;
    server.verdict = {
      word: "Unknown",
      level: "unknown",
      clause: "this page was served by build abc123; the worker is running a different one, so nothing here can be trusted",
      cmd: SPLIT,
      detail: "from a checkout, rebuild from its own source instead: docker compose --env-file .env.compose --profile build up -d --build",
      meta: "the poller last fired 3s ago · it ticks every 20s",
    };
    open();
    await waitFor(() => expect(verdict()).toContain("Unknown — this page was served by build abc123"));
    if (jobs.length) expect(screen.getByRole("heading", { name: "Add a login" })).toBeTruthy();
    expect(written(SPLIT)).toBe(1);
    expect(screen.getByText(SPLIT).tagName).toBe("CODE");
    expect(screen.getByText(/^from a checkout, rebuild from its own source instead/)).toBeTruthy();
    expect(screen.getByText("the poller last fired 3s ago · it ticks every 20s")).toBeTruthy();
  });

  it.each([
    ["while a job runs on the line", [running]],
    ["while the line is idle", []],
  ])("lists the causes its headline demoted, each with its command, and how many more %s", async (_when, jobs) => {
    server.jobs = jobs;
    server.verdict = {
      word: "Working",
      level: "ok",
      clause: "acme #7 · Add a login",
      also: [
        { level: "err", word: "Stopped", clause: "acme will be refused — the box was never proven", cause: "box_gate", project: "acme", cmd: PROVE, pinned: true },
        { level: "clock", word: "Waiting on a clock", clause: "the tracker's budget is spent — pickups wait until 14:20", cause: "budget_low", project: "", cmd: "", pinned: false },
      ],
      also_more: 2,
    };
    open();
    await waitFor(() => expect(within(others()).getAllByRole("listitem")).toHaveLength(3));
    const items = within(others()).getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual([`Also — acme will be refused — the box was never proven ${PROVE}`, "Also — the tracker's budget is spent — pickups wait until 14:20", "and 2 more"]);
    expect(within(others()).getByText(PROVE).tagName).toBe("CODE");
  });

  it("writes a stopped box's command once on an idle line, where its sentence carries it too", async () => {
    server.verdict = {
      word: "Stopped",
      level: "err",
      clause: `acme will be refused — the box was never proven: run \`${PROVE}\``,
      cause: "box_gate",
      cmd: PROVE,
      detail: "no proof recorded for this image",
    };
    open();
    await waitFor(() => expect(verdict()).toBe(`Stopped — acme will be refused — the box was never proven: run ${PROVE}`));
    expect(written(PROVE)).toBe(1);
    // The backticks mark the command: drawn as code, never as punctuation.
    expect(document.body.textContent).not.toContain("`");
    expect(screen.getByText(PROVE).tagName).toBe("CODE");
    // The idle card says no card is on the line, and repeats none of what the header says.
    expect(screen.getByText("No card is on this line.")).toBeTruthy();
    expect(written("the box was never proven")).toBe(1);
    expect(written("no proof recorded for this image")).toBe(1);
  });

  it("does not say no card is on a line whose job list was never read", async () => {
    server.jobs = null;
    open();
    await screen.findByText(/The job list could not be read/);
    await waitFor(() => expect(verdict()).toContain("Armed"));
    expect(screen.queryByText("No card is on this line.")).toBeNull();
  });

  it("says none of the verdict it kept once the newest read failed", async () => {
    server.verdict = { word: "Stopped", level: "err", clause: "acme will be refused", cmd: PROVE, meta: "the poller last fired 3s ago", also: [{ level: "warn", word: "Needs you", clause: "acme #7 waits for you", cause: "needs_you", project: "acme", cmd: "", pinned: true }] };
    open();
    await waitFor(() => expect(written(PROVE)).toBe(1));
    server.floor = "fails";
    await askAgain(keys.floor("acme"));
    await waitFor(() => expect(verdict()).toContain("Unknown — this page could not reach its own API"));
    expect(written(PROVE)).toBe(0);
    expect(written("the poller last fired")).toBe(0);
    expect(screen.queryByRole("list", { name: "Also true" })).toBeNull();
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

// BeeverForge/beeverforge-panel#77. A decision on a line's page shows what the floor shows: the
// context, what each answer does, and the tech lead's take once it arrives. The take reaches the
// job's row on the engine's next read, before the inbox is read again.
// #465. The line's page has a control that opens the run's details, beside the title of the card: the reason names
// it, and no second one is drawn.
describe("a reason the server cut, on a line's page", () => {
  const note = "job errored after retries: RuntimeError: could not start the box: Unable to find image…";
  const failure = "RuntimeError: could not start the box: Unable to find image 'acme-python:latest' locally\npull access denied";
  const held = (said: string): EngineJob => ({ ...running, state: "on_hold", need: "impediment", action: { kind: "impediment", note: said } });

  it("is read whole through Run details, which opens on it", async () => {
    server.jobs = [held(note)];
    server.detail = { project: "acme", issue: "7", title: "Add a login", state: "on_hold", why: note, failure, failure_cut: false };
    open();
    const said = await screen.findByText(/^The server cut this reason where/);
    expect(said.textContent).toBe("The server cut this reason where it says “…”. Read the rest in Run details.");
    expect(within(said).queryByRole("button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Run details" }));
    const details = within(await screen.findByRole("dialog"));
    expect(await details.findByText((_, el) => el?.tagName === "PRE" && el.textContent === failure)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(details.getByRole("heading", { name: "Why it failed" })));
  });

  it("is not spoken of where the reason ends by itself", async () => {
    server.jobs = [held("The spec is unclear.")];
    open();
    expect(await screen.findByText(/The spec is unclear\./)).toBeTruthy();
    expect(screen.queryByText(/The server cut this reason/)).toBeNull();
  });
});

describe("a decision on a line's page", () => {
  const decision = {
    stage: "implementing",
    question: "Which rounding is right?",
    context: "The criteria can be met two ways.",
    default: "A",
    options: [
      { key: "A", label: "Per line", consequence: "matches the criteria as written" },
      { key: "B", label: "Total only", consequence: "keeps the old report's totals" },
    ],
    advice: null as null | Record<string, string>,
  };
  const take = { summary: "The rule reads two ways.", recommend: "B", rationale: "Finance signed the totals.", watch_outs: "" };
  const parked = (advice: typeof decision.advice) => ({
    ...running,
    state: "on_hold",
    need: "decision",
    attention: true,
    action: { kind: "decision", state: "on_hold", parked_at: "2026-12-03T09:00:00Z", decision: { ...decision, advice } },
  });
  const ask = { project: "acme", issue: "7", title: "Add a login", kind: "decision", parked_at: "2026-12-03T09:00:00Z", decision };

  it("shows the context and what each answer does, and the take once the job's row carries it", async () => {
    server.jobs = [parked(null)];
    server.inbox = [ask];
    open();
    expect(await screen.findByText("The criteria can be met two ways.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^A · Per line/, description: "matches the criteria as written" })).toBeTruthy();
    expect(screen.getByText(/The tech lead's take has not arrived/)).toBeTruthy();
    server.jobs = [parked(take)];
    await askAgain(keys.engine);
    const drawn = await screen.findByRole("group", { name: "The tech lead's take" });
    expect(drawn.textContent).toContain("Recommends B · Total only — Finance signed the totals.");
    expect(screen.queryByText(/The tech lead's take has not arrived/)).toBeNull();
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

  it("says a re-review this browser asked for is reading it, not rewriting it (#466)", async () => {
    useGateRuns.setState({ byJob: { "acme#7": { answer: "review", runId: null, phase: "running", said: "", tone: "ok", at: Date.now() } } });
    server.jobs = [watching({ auto: false, working: true, note: "ana asked for a fresh review" })];
    open();
    expect(await screen.findByText("A fresh review you asked for is reading this pull request. It will ask again when it ends.")).toBeTruthy();
    expect(screen.queryByText(/is rewriting this pull request/)).toBeNull();
    useGateRuns.setState({ byJob: {} });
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

  it("links only to a web address, and says it cannot open any other (#228)", async () => {
    server.jobs = [watching({ auto: true, pr_url: "javascript:alert(1)" })];
    open();
    await screen.findByText("Auto-merge is armed: nothing is asked of you.");
    expect(screen.queryByRole("link", { name: /View the pull request/ })).toBeNull();
    expect(screen.getByText("The pull request's link could not be read, so it cannot be opened from here.")).toBeTruthy();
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

// BeeverForge/beeverforge-panel#228. The line's way into the engine opens only at a web address.
describe("the line's engine link", () => {
  const cockpit = () => screen.findByRole("region", { name: "How this line runs" });

  it("opens at a web address, in the header and in how the line runs", async () => {
    const at = "https://temporal.example/namespaces/default/workflows";
    server.cockpit = { links: { temporal: at } };
    open();
    expect((await within(await cockpit()).findByRole("link", { name: "open" })).getAttribute("href")).toBe(at);
    expect(screen.getByRole("link", { name: /^Engine/ }).getAttribute("href")).toBe(at);
  });

  // The row has no address of its own to read: where the server gave none it says the server's own
  // sentence, in view, as the header's link says it behind a tooltip (#255).
  it("says the server's sentence where nobody gave an address, and draws no row where it gave neither", async () => {
    server.cockpit = { engine_ui_hint: "The engine UI is at `http://localhost:8233`." };
    open();
    const panel = await cockpit();
    const row = (await within(panel).findByText("Engine", { selector: "dt" })).nextElementSibling!;
    expect(row.textContent).toBe("The engine UI is at http://localhost:8233.");
    expect(within(row as HTMLElement).getByText("http://localhost:8233").tagName).toBe("CODE");
    expect(within(panel).queryByRole("link", { name: "open" })).toBeNull();
    cleanup();
    server.cockpit = {};
    open();
    await within(await cockpit()).findByText("Box image", { selector: "dt" });
    expect(within(await cockpit()).queryByText("Engine", { selector: "dt" })).toBeNull();
  });

  it("is said, never linked, at any other address", async () => {
    server.cockpit = { links: { temporal: "javascript:alert(1)" } };
    open();
    const panel = await cockpit();
    expect(await within(panel).findByText(ENGINE_LINK_UNREADABLE)).toBeTruthy();
    expect(within(panel).queryByRole("link", { name: "open" })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Engine/ })).toBeNull();
    expect(screen.getAllByTitle(ENGINE_LINK_UNREADABLE).length).toBeGreaterThan(0);
    expect([...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((href) => !/^(https?:|\/)/.test(href!))).toEqual([]);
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
// BeeverForge/beeverforge-panel#207. A run's row says when it ended to the minute, and the engine's
// workflow id. The engine holds the id and the journal on disk does not, so a run only the journal
// knows says it has none to show, in the same place.
describe("a line's runs list (#207)", () => {
  const ended = { five: "2026-03-04T10:15:00Z", six: "2026-03-05T16:40:00Z", three: "2026-02-01T08:05:00Z" };
  // What a reader sees of a moment, written here and not by the page: the date with its year, and the hour and minute.
  const exact = (iso: string) => new Date(iso).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const done = { project: "acme", issue: "5", workflow_id: "wf-acme-5-abc", status: "completed", state: "needs_refinement", title: "Old card", close_time: ended.five };
  const engineRuns = () => [done, { ...done, issue: "6", workflow_id: "wf-other-6", title: "Other card", state: "merged", close_time: ended.six }];
  const journalOnly = { project: "acme", issue: "3", state: "merged", updated: ended.three, events: 12, cost_usd: 0.4 };

  const runs = () => within(screen.getByRole("heading", { name: /^Runs/ }).closest("section")!);
  const row = (issue: string) => runs().getByText(`#${issue}`).closest("li")!;
  const find = (text: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Find a run" }), { target: { value: text } });
  const count = () => screen.getByRole("heading", { name: /^Runs/ }).textContent;
  // The section is drawn once its reads have answered.
  const loaded = async (issue: string) => {
    await screen.findByRole("heading", { name: /^Runs/ });
    await waitFor(() => expect(runs().getByText(`#${issue}`)).toBeTruthy());
  };

  it("shows each run's own exact time and workflow id, and a run the engine forgot says it has none", async () => {
    server.jobs = engineRuns();
    server.journal = [journalOnly];
    open();
    await loaded("3");
    expect(row("5").textContent).toContain(exact(ended.five));
    expect(row("5").textContent).toContain("workflow wf-acme-5-abc");
    expect(row("6").textContent).toContain(exact(ended.six));
    expect(row("6").textContent).toContain("workflow wf-other-6");
    // Another run's time or id is not drawn on this row.
    expect(row("5").textContent).not.toContain(exact(ended.six));
    expect(row("5").textContent).not.toContain("wf-other-6");
    expect(row("3").textContent).toContain(exact(ended.three));
    expect(row("3").textContent).toContain("workflow id not known");
  });

  // A grid with a column for each cell was broken by a row with one cell more: a run with an id had six
  // cells on five columns, and the duration and the time wrapped onto rows of their own. Every row, whatever
  // it knows, draws the same cells, so the stylesheet's grid is one grid for all of them.
  it("draws the same cells on every row, whatever the run has", async () => {
    server.jobs = [...engineRuns(), { ...done, issue: "8", workflow_id: undefined, title: "No id" }];
    server.journal = [journalOnly];
    open();
    await loaded("3");
    const cells = ["3", "5", "6", "8"].map((issue) => row(issue).querySelector("button")!.children.length);
    expect(cells).toEqual([6, 6, 6, 6]);
  });

  it("finds a run by its workflow id", async () => {
    server.jobs = engineRuns();
    open();
    await loaded("5");
    find("wf-acme-5");
    expect(runs().queryByText("#6")).toBeNull();
    expect(runs().getByText("#5")).toBeTruthy();
    expect(count()).toContain("1");
  });

  it("finds a run by its state as displayed, and the count follows", async () => {
    server.jobs = engineRuns();
    open();
    await loaded("5");
    expect(count()).toContain("2");
    find("needs refinement");
    expect(runs().queryByText("#6")).toBeNull();
    expect(runs().getByText("#5")).toBeTruthy();
    expect(count()).toContain("1");
  });
});

describe("a run the engine forgot", () => {
  const forgotten = { project: "acme", issue: "41", state: "done", updated: "2026-01-02T03:04:05Z", events: 12, cost_usd: 1.5 };

  it("says on its row that it is past retention", async () => {
    server.journal = [forgotten];
    open();
    const row = (await screen.findByRole("button", { name: /#41/ })).closest("li")!;
    expect(row.textContent).toMatch(/past retention/i);
  });

  it("says its cost and event count as the journal read them", async () => {
    server.journal = [forgotten];
    open();
    const row = (await screen.findByRole("button", { name: /#41/ })).closest("li")!;
    expect(row.textContent).toContain("$1.50");
    expect(row.textContent).toContain("12 events");
  });

  it("says plainly what the journal does not carry, and invents none", async () => {
    server.journal = [{ ...forgotten, cost_usd: null, events: null }];
    open();
    const row = (await screen.findByRole("button", { name: /#41/ })).closest("li")!;
    expect(row.textContent).toContain("cost not recorded");
    expect(row.textContent).toContain("event count not recorded");
    expect(row.textContent).not.toContain("$0.00");
    expect(row.textContent).not.toMatch(/\b0 events/);
  });

  it("says the cost alone when only the cost is recorded, and the count alone when only the count is", async () => {
    server.journal = [{ ...forgotten, events: null }];
    open();
    let row = (await screen.findByRole("button", { name: /#41/ })).closest("li")!;
    expect(row.textContent).toContain("$1.50");
    expect(row.textContent).toContain("event count not recorded");
    cleanup();
    server.journal = [{ ...forgotten, cost_usd: null }];
    open();
    row = (await screen.findByRole("button", { name: /#41/ })).closest("li")!;
    expect(row.textContent).toContain("cost not recorded");
    expect(row.textContent).toContain("12 events");
  });

  it("carries the whole line in the cell's title, so a cut cell can still be read", async () => {
    server.journal = [forgotten];
    open();
    const row = (await screen.findByRole("button", { name: /#41/ })).closest("li")!;
    const titles = [...row.querySelectorAll("[title]")].map((e) => e.getAttribute("title"));
    expect(titles.some((t) => t?.includes("$1.50") && t.includes("12 events"))).toBe(true);
  });

  it("opens its log, not the engine's briefing", async () => {
    server.journal = [forgotten];
    open();
    (await screen.findByRole("button", { name: /#41/ })).click();
    expect(await screen.findByText("the log of the run")).toBeTruthy();
    expect(screen.queryByText(/job not found/i)).toBeNull();
  });
});

// BeeverForge/beeverforge-panel#467. The header's link into the engine takes its address from the
// cockpit, a read of seconds: until it answers, nothing says the deployment has no engine UI.
describe("the header's link into the engine", () => {
  const header = () => screen.getByRole("heading", { level: 1 }).closest("header")!;

  it("says nothing of being unavailable while the cockpit is still being read", async () => {
    server.cockpit = "pending";
    open();
    await waitFor(() => expect(verdict()).toContain("Armed"));
    expect(within(header()).getByText("Engine")).toBeTruthy();
    expect(header().innerHTML).not.toMatch(/unavailable|Nobody said/);
  });

  it("says nobody said where once the cockpit answered without an address", async () => {
    open();
    expect(await screen.findByText(/unavailable: Nobody said where this deployment's engine UI is/)).toBeTruthy();
  });

  it("says the read failed, not that nobody said where", async () => {
    server.cockpit = "fails";
    open();
    await waitFor(() => expect(header().textContent).toContain(ENGINE_LINK_UNREAD));
    expect(header().innerHTML).not.toContain("Nobody said");
  });
});

// BeeverForge/beeverforge-panel#463: the strip here and the floor's read the same log the same way.
describe("the time each station took", () => {
  const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
  const states = (...at: [string, number][]) => at.map(([message, s]) => ({ kind: "state", message, ts: ago(s) }));
  const drawn = async () => within(await screen.findByRole("list", { name: "Stations" })).getAllByRole("listitem").map((li) => li.textContent);

  it("ends PR where the wait at Merge begins, so one clock runs and not two", async () => {
    server.jobs = [atGate()];
    server.events = states(["spec_validation", 700], ["preparing", 699], ["implementing", 689], ["validating", 682], ["reviewing", 673], ["pr_open", 662]);
    open();
    await screen.findByRole("button", { name: "Merge" });
    const [spec, prep, code, test, review, pr, merge] = await drawn();
    expect([spec, prep, code, test, review, pr]).toEqual(["Spec1s", "Prep10s", "Code7s", "Test9s", "Review11s", "PR0s"]);
    expect(merge).toBe("Merge11m");
  });

  it("is not made up from the clock while the log has not said when the next station was entered", async () => {
    server.jobs = [{ ...running, state: "validating" }];
    server.events = states(["spec_validation", 700], ["preparing", 699], ["implementing", 689]);
    open();
    expect((await drawn()).slice(0, 4)).toEqual(["Spec1s", "Prep10s", "Code\u2014", "Test\u2014"]);
  });
});
