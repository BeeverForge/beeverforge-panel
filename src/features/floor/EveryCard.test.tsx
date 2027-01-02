// @vitest-environment jsdom
// PANEL-21. A line builds as many cards at once as its lane holds (the project's own lane, else the
// deployment's jobs per project), and the floor draws every one of them under the line's name: each
// with its number, its stations and how long it has run, and what it asks on its own card. A line
// with one card looks as it did. The floor, its cabinet and its queries are the real ones; the server
// is a stand-in whose rows are shaped as the core's, and the clock is fixed.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { mayDoAll } from "../../testing/may";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

const NOW = Date.parse("2027-01-02T10:00:00Z");
/** So many minutes before the fixed clock. */
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
/** A run's `state` lines, each so many minutes before the fixed clock. */
const states = (...lines: [string, number][]) => lines.map(([message, minutes]) => ({ kind: "state", message, ts: ago(minutes) }));

const server = vi.hoisted(() => ({
  jobs: [] as unknown[],
  inbox: [] as unknown[],
  /** Each run's own log, by its card's number. */
  events: {} as Record<string, unknown[]>,
  perProject: {} as Record<string, unknown>,
}));

vi.mock("../../live/jobLog", () => ({ useJobLog: (_project: string, issue: string) => ({ events: server.events[issue] ?? [], link: "live" }) }));
vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/projects") return [{ name: "acme", enabled: true }];
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: server.jobs };
      if (path === "/api/v1/inbox") return server.inbox;
      if (path.startsWith("/api/factory/")) return { single_agent: true };
      if (path.startsWith("/api/v1/floor")) return { word: "Working", clause: "2 cards in production", level: "ok", per_project: server.perProject };
      return [];
    },
  };
});

const job = (issue: string, title: string, state: string, started: number, extra: Record<string, unknown> = {}) => ({
  project: "acme",
  issue,
  title,
  run_id: `run-${issue}`,
  status: "running",
  state,
  start_time: ago(started),
  ...extra,
});

/** #7 is at Code, twenty minutes into its run; #8 at Review, forty-five minutes into its own. */
const SEVEN = states(["spec_validation", 20], ["preparing", 19], ["implementing", 12]);
const EIGHT = states(["spec_validation", 45], ["preparing", 44], ["implementing", 30], ["validating", 10], ["reviewing", 3]);

const decision = (question: string) => ({ stage: "implementing", question, options: [{ key: "A", label: "Per line" }, { key: "B", label: "Total only" }], default: "A", advice: null });
/** A job parked on a decision, as the engine's row carries it, and the inbox's item for it. */
const parked = (issue: string, title: string, started: number, question: string, at: number) => ({
  job: job(issue, title, "on_hold", started, { need: "decision", attention: true, action: { kind: "decision", state: "on_hold", parked_at: ago(at), decision: decision(question) } }),
  ask: { project: "acme", issue, title, kind: "decision", parked_at: ago(at), decision: decision(question) },
});

let client: QueryClient;

function open() {
  const root = createRootRoute({ component: Outlet });
  const at = (path: string, component: () => React.ReactNode) => createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({ routeTree: root.addChildren([at("/", FloorPage), at("/p/$project", () => null)]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

const cabinet = () => screen.getByRole("region", { name: "Production lines" });
/** A card on the cabinet, by its number: "#7 Add a login, at Code" (an ask under it is named "#7 needs you…"). */
const cardOf = async (issue: string) => within(await screen.findByRole("region", { name: "Production lines" })).findByRole("article", { name: new RegExp(`^#${issue} [^:]*, (at|held) \\w+$`) });
/** The row a card sits on: its stations and, under them, what it asks. */
const trackOf = async (issue: string) => (await cardOf(issue)).parentElement!.parentElement!;
/** A track's stations in small, as a screen reader is read them. */
const pips = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  // Only the date is fixed: the reads and the page's own timers run as they do.
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  server.jobs = [];
  server.inbox = [];
  server.events = { "7": SEVEN, "8": EIGHT };
  server.perProject = { acme: { word: "Working", short: "Working", level: "ok", cause: "running", clause: "2 cards in production — acme #7, acme #8", cmd: "", lane: { lane: 2, running: 2, cards: ["7", "8"] } } };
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
  vi.useRealTimers();
});

describe("a line building two cards at once", () => {
  it("draws both under the line's name, each with its number, its stations and how long it has run", async () => {
    server.jobs = [job("7", "Add a login", "implementing", 20), job("8", "Export the ledger", "reviewing", 45)];
    open();
    const seven = await cardOf("7");
    const eight = await cardOf("8");
    expect(seven.getAttribute("aria-label")).toBe("#7 Add a login, at Code");
    expect(eight.getAttribute("aria-label")).toBe("#8 Export the ledger, at Review");
    // How long each has been at its station, and since its run started.
    expect(within(seven).getByTitle("time at this station").textContent).toBe("12m");
    expect(within(seven).getByTitle("time since the run started").textContent).toBe("/ 20m");
    expect(within(eight).getByTitle("time at this station").textContent).toBe("3m 00s");
    expect(within(eight).getByTitle("time since the run started").textContent).toBe("/ 45m");
    // Each its own stations: passed with their times, the one it is at, the ones ahead.
    expect(pips("Stations of acme #7")).toEqual(["Spec: passed1m 00s", "Prep: passed7m 00s", "Code: here", "Test: ahead", "Review: ahead", "PR: ahead", "Merge: ahead"]);
    expect(pips("Stations of acme #8")).toEqual(["Spec: passed1m 00s", "Prep: passed14m", "Code: passed20m", "Test: passed7m 00s", "Review: here", "PR: ahead", "Merge: ahead"]);
    expect(within(await trackOf("7")).getByRole("img", { name: "Prep passed" }).parentElement!.textContent).toBe("7m 00s");
    expect(within(await trackOf("8")).getByRole("img", { name: "Code passed" }).parentElement!.textContent).toBe("20m 00s");
    // One line: its name, switch and sentence are drawn once, whatever it is building.
    expect(within(cabinet()).getAllByRole("link", { name: "acme" })).toHaveLength(1);
    expect(within(cabinet()).getAllByRole("switch", { name: "Pickup for acme" })).toHaveLength(1);
    expect(within(cabinet()).getAllByText("2 cards in production — acme #7, acme #8")).toHaveLength(1);
    // Each track says which card it carries and where, for the narrow screen and a screen reader.
    expect(within(await trackOf("7")).getByText(/#7 at Code/)).toBeTruthy();
    expect(within(await trackOf("8")).getByText(/#8 at Review/)).toBeTruthy();
  });

  it("puts the card that started first on top, and keeps each on its track whatever order the engine lists them in", async () => {
    server.jobs = [job("7", "Add a login", "implementing", 20), job("8", "Export the ledger", "reviewing", 45)];
    open();
    await cardOf("7");
    const order = () => within(cabinet()).getAllByRole("article").map((a) => a.getAttribute("aria-label"));
    expect(order()).toEqual(["#8 Export the ledger, at Review", "#7 Add a login, at Code"]);
    server.jobs = [...server.jobs].reverse();
    await act(async () => void (await client.refetchQueries({ queryKey: keys.engine })));
    expect(order()).toEqual(["#8 Export the ledger, at Review", "#7 Add a login, at Code"]);
  });

  it("shows a question the card the engine lists first asks on that card, not only in Needs you", async () => {
    const seven = parked("7", "Add a login", 20, "Which rounding is right?", 2);
    server.jobs = [seven.job, job("8", "Export the ledger", "reviewing", 45)];
    server.inbox = [seven.ask];
    open();
    const track = await trackOf("7");
    expect(await within(track).findByText("Which rounding is right?")).toBeTruthy();
    expect(within(track).getByRole("article", { name: "#7 needs you first: Decision — Add a login" })).toBeTruthy();
    expect(within(track).getByRole("button", { name: /^A · Per line/ })).toBeTruthy();
    // The other card goes on, on its own track, asking nothing.
    expect(within(await trackOf("8")).queryByText("Which rounding is right?")).toBeNull();
  });

  it("shows what each card asks on its own card: the oldest ask on the plate, the other on its strip", async () => {
    const seven = parked("7", "Add a login", 20, "Which rounding is right?", 9);
    const eight = parked("8", "Export the ledger", 45, "Keep the old column names?", 2);
    server.jobs = [seven.job, eight.job];
    server.inbox = [seven.ask, eight.ask];
    open();
    const sevenTrack = await trackOf("7");
    const eightTrack = await trackOf("8");
    expect(await within(sevenTrack).findByRole("article", { name: "#7 needs you first: Decision — Add a login" })).toBeTruthy();
    expect(within(sevenTrack).getByText("Which rounding is right?")).toBeTruthy();
    expect(within(eightTrack).getByRole("article", { name: /^#8 needs you: Decision, held at Code — Export the ledger$/ })).toBeTruthy();
    expect(within(eightTrack).getAllByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").includes("Keep the old column names?")).length).toBeGreaterThan(0);
    // One red plate on the screen, however many cards ask.
    expect(within(cabinet()).getAllByRole("article", { name: /needs you first/ })).toHaveLength(1);
  });

  it("says the line is moving in gold while any of its cards moves, not only the one on its first row", async () => {
    const eight = parked("8", "Export the ledger", 45, "Keep the old column names?", 2);
    server.jobs = [job("7", "Add a login", "implementing", 20), eight.job];
    server.inbox = [eight.ask];
    open();
    // #8 started first, so its row carries the line's name; it is held, and #7 moves.
    const held = await cardOf("8");
    expect(held.getAttribute("aria-label")).toBe("#8 Export the ledger, held Code");
    expect(within(held.parentElement!.parentElement!).getByRole("link", { name: "acme" })).toBeTruthy();
    expect(within(cabinet()).getByText("working").dataset.running).toBe("true");
  });
});

describe("a line building one card", () => {
  it("is drawn as it was: one row, its stations named for the line, nothing said of a lane", async () => {
    server.jobs = [job("7", "Add a login", "implementing", 20)];
    server.perProject = { acme: { word: "Working", short: "Working", level: "ok", cause: "running", clause: "acme #7 · Add a login", cmd: "", lane: { lane: 2, running: 1, cards: ["7"] } } };
    open();
    const seven = await cardOf("7");
    expect(within(cabinet()).getAllByRole("article")).toEqual([seven]);
    expect(pips("Stations of acme")).toEqual(["Spec: passed1m 00s", "Prep: passed7m 00s", "Code: here", "Test: ahead", "Review: ahead", "PR: ahead", "Merge: ahead"]);
    expect(within(cabinet()).queryByRole("list", { name: /^Stations of acme #/ })).toBeNull();
    // The row is the line's label and its stations, as before: one line, one row.
    const row = await trackOf("7");
    expect(within(row).getByRole("link", { name: "acme" })).toBeTruthy();
    expect(within(cabinet()).getAllByText("#7 at Code")).toHaveLength(1);
    expect(within(cabinet()).queryByText(/\d running/)).toBeNull();
  });
});
