// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#84. Searching a run's log covers the whole log, by kind and by state
// as displayed; says "no line matches" on no hit; the header counts; a switch of run resets the
// search and "Show all"; a cut log says "last N of M".
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import type { EngineRead, JournalEvent } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { LogsPage } from "./LogsPage";

const server = vi.hoisted(() => ({ logs: {} as Record<string, unknown[]>, params: { project: "acme", issue: "7" }, running: false, fail: false, failEvents: "", pickup: "", hold: null as Promise<void> | null, journal: [] as unknown, engineJobs: [] as unknown[], engineHold: null as Promise<void> | null }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    const m = /\/api\/jobs\/acme\/(\d+)\/events/.exec(path);
    // A journal read that has not answered yet, until a test lets it go.
    if (m && server.hold) await server.hold;
    if (m && server.fail) throw new Error("boom");
    if (m && server.failEvents) throw new Error(server.failEvents);
    if (m) return server.logs[m[1]!] ?? [];
    if (path.startsWith("/api/v1/board/")) return { pickup_column: server.pickup || null };
    if (path === "/api/v1/temporal/jobs") {
      // The engine's answer, until a test lets it go.
      if (server.engineHold) await server.engineHold;
      return { connected: true, jobs: [...(server.running ? [{ project: "acme", issue: server.params.issue, status: "running" }] : []), ...server.engineJobs] };
    }
    if (path === "/api/v1/jobs") return server.journal;
    return [];
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useParams: () => server.params,
}));
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 24,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ key: index, index, start: index * 24 })),
    measureElement: () => {},
    scrollToIndex: () => {},
  }),
}));

const lines = (n: number): JournalEvent[] => Array.from({ length: n }, (_, i) => ({ kind: "note", message: `line ${i}` }));
function page() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The shell reads the engine before any page mounts, so a running run counts as running from the
  // page's first render. Without this the first render is never live, and a read that only starts
  // for a running log would be indistinguishable from the one every log starts with.
  if (server.running) client.setQueryData<EngineRead>(keys.engine, { connected: true, jobs: [{ project: "acme", issue: server.params.issue, status: "running" }] });
  const ui = (
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <LogsPage />
      </WordsContext.Provider>
    </QueryClientProvider>
  );
  const r = render(ui);
  return { rerender: () => r.rerender(ui) };
}
afterEach(() => {
  cleanup();
  server.params = { project: "acme", issue: "7" };
  server.running = false;
  server.fail = false;
  server.failEvents = "";
  server.pickup = "";
  server.hold = null;
  server.journal = [];
  server.engineJobs = [];
  server.engineHold = null;
  vi.unstubAllGlobals();
});

describe("searching a run's log", () => {
  it("finds a term only before the last 400 lines, and counts the lines", async () => {
    server.logs["7"] = [{ kind: "note", message: "needle" }, ...lines(500)];
    page();
    await screen.findAllByText(/501 lines/);
    fireEvent.change(screen.getByLabelText("Find in this log"), { target: { value: "needle" } });
    expect(await screen.findByText(/1 of 501 lines match/)).toBeTruthy();
  });

  it("matches a kind and a state as displayed", async () => {
    server.logs["7"] = [{ kind: "state", message: "in_review" }, { kind: "warning", message: "x" }, { kind: "note", message: "y" }];
    page();
    await screen.findByText(/3 lines/);
    const box = screen.getByLabelText("Find in this log");
    fireEvent.change(box, { target: { value: "in review" } });
    expect(await screen.findByText(/1 of 3 lines match/)).toBeTruthy();
    fireEvent.change(box, { target: { value: "warning" } });
    expect(await screen.findByText(/1 of 3 lines match/)).toBeTruthy();
  });

  it("says no line matches, not that there is no journal", async () => {
    server.logs["7"] = lines(3);
    page();
    await screen.findByText(/3 lines/);
    fireEvent.change(screen.getByLabelText("Find in this log"), { target: { value: "zzz" } });
    expect(await screen.findByText("No line matches.")).toBeTruthy();
    expect(screen.queryByText(/No journal/)).toBeNull();
  });

  it("says how a cut log is cut, and Show all shows all; a switch of run resets both", async () => {
    server.logs["7"] = lines(500);
    server.logs["8"] = lines(5);
    const { rerender } = page();
    await screen.findByText(/Showing the last 400 of 500 lines/);
    fireEvent.change(screen.getByLabelText("Find in this log"), { target: { value: "line" } });
    fireEvent.click(await screen.findByText("Show all"));
    expect(screen.queryByText(/Showing the last 400/)).toBeNull();
    server.params = { project: "acme", issue: "8" };
    rerender();
    await screen.findByText(/5 lines/);
    expect((screen.getByLabelText("Find in this log") as HTMLInputElement).value).toBe("");
  });
});

describe("a log with no count yet", () => {
  it("shows no count while it loads, and none when the read failed", async () => {
    server.logs["7"] = lines(3);
    page();
    expect(screen.queryByText(/ lines/)).toBeNull();
    await screen.findByText(/3 lines/);
    cleanup();
    server.fail = true;
    page();
    await screen.findByText(/could not be read/);
    expect(screen.queryByText(/\b0 lines/)).toBeNull();
  });
});

describe("a running log that dropped lines", () => {
  it("says so while searching, and words the header as matches among the lines held", async () => {
    class Source {
      static last: Source;
      onopen?: () => void;
      onmessage?: (ev: { data: string }) => void;
      onerror?: () => void;
      readyState = 1;
      constructor() {
        Source.last = this;
      }
      addEventListener() {}
      close() {}
    }
    vi.stubGlobal("EventSource", Object.assign(Source, { CLOSED: 2 }));
    server.running = true;
    page();
    await vi.waitFor(() => expect(Source.last).toBeTruthy());
    act(() => {
      for (let i = 0; i < 3005; i++) Source.last.onmessage!({ data: JSON.stringify({ kind: "note", message: i === 4000 ? "x" : `line ${i}` }) });
    });
    fireEvent.change(screen.getByLabelText("Find in this log"), { target: { value: "line 3004" } });
    expect(await screen.findByText(/1 of the last 3000 lines match; 5 earlier lines were dropped/)).toBeTruthy();
    expect(screen.getByText(/The first 5 lines of this running log were dropped/)).toBeTruthy();
  });
});

// BeeverForge/beeverforge-panel#207. The list counts what the filters leave, each row says when the
// run last wrote to the minute, states are named as they are drawn, and the engine's workflow id is on
// the row and searchable: the engine holds it and the journal does not, so a run only the journal
// knows says it has none to show, and says nothing of it until the engine has answered.
describe("the runs list (#207)", () => {
  const journal = [
    { project: "acme", issue: "7", state: "needs_refinement", updated: "2026-03-04T10:15:00Z", events: 3, cost_usd: 1 },
    { project: "acme", issue: "8", state: "merged", updated: "2026-03-05T16:40:00Z", events: 3, cost_usd: 1 },
    { project: "acme", issue: "9", state: "merged", updated: "2026-02-01T08:05:00Z", events: 3, cost_usd: 1 },
  ];
  // The engine still lists 7 and 8; 9 is only in the journal on disk.
  const engineJobs = [
    { project: "acme", issue: "7", status: "completed", workflow_id: "wf-acme-7-abc" },
    { project: "acme", issue: "8", status: "completed", workflow_id: "wf-acme-8-def" },
  ];
  // What a reader sees of a moment, written here and not by the page: the date with its year, and the hour and minute.
  const exact = (iso: string) => new Date(iso).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  const list = () => within(screen.getByRole("complementary", { name: "Runs" }));
  const row = (issue: string) => list().getByText(`acme #${issue}`).closest("li")!;
  const find = (text: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Find a run" }), { target: { value: text } });
  const stateFilter = () => screen.getByLabelText("Only runs in this state") as HTMLSelectElement;
  const onTheLine = () => {
    server.params = { project: "acme", issue: "" };
    server.journal = journal;
    server.engineJobs = engineJobs;
  };
  function holdTheEngine() {
    let release!: () => void;
    server.engineHold = new Promise<void>((resolve) => (release = resolve));
    return release;
  }

  it("counts the runs the filters leave, and says so again as they change", async () => {
    onTheLine();
    page();
    expect(await screen.findByText("3 runs")).toBeTruthy();
    fireEvent.change(stateFilter(), { target: { value: "merged" } });
    expect(screen.getByText("2 runs")).toBeTruthy();
    find("acme-8");
    expect(screen.getByText("1 run")).toBeTruthy();
    find("zzz");
    expect(screen.getByText("0 runs")).toBeTruthy();
    expect(screen.getByText("No run matches.")).toBeTruthy();
  });

  it("shows each run's own exact time", async () => {
    onTheLine();
    page();
    await screen.findByText("3 runs");
    for (const r of journal) expect(row(r.issue).textContent).toContain(exact(r.updated));
    // Another run's time is not drawn on this row.
    expect(row("7").textContent).not.toContain(exact(journal[1]!.updated));
  });

  it("names the states as they are drawn, in the filter and in the search", async () => {
    onTheLine();
    page();
    await screen.findByText("3 runs");
    expect(within(stateFilter()).getAllByRole("option").map((o) => o.textContent)).toEqual(["Every state", "merged", "needs refinement"]);
    fireEvent.change(stateFilter(), { target: { value: "needs_refinement" } });
    expect(screen.getByText("1 run")).toBeTruthy();
    expect(row("7")).toBeTruthy();
    expect(list().queryByText("acme #8")).toBeNull();
    fireEvent.change(stateFilter(), { target: { value: "" } });
    find("needs refinement");
    expect(screen.getByText("1 run")).toBeTruthy();
    expect(row("7")).toBeTruthy();
  });

  it("shows the workflow id on each row the engine lists, finds a run by it, and says when there is none", async () => {
    onTheLine();
    page();
    await screen.findByText("3 runs");
    await waitFor(() => expect(row("7").textContent).toContain("workflow wf-acme-7-abc"));
    expect(row("8").textContent).toContain("workflow wf-acme-8-def");
    expect(row("9").textContent).toContain("workflow id not known");
    find("wf-acme-8");
    expect(screen.getByText("1 run")).toBeTruthy();
    expect(row("8")).toBeTruthy();
    expect(list().queryByText("acme #7")).toBeNull();
  });

  it("does not say a workflow id is not known before the engine has answered", async () => {
    onTheLine();
    const release = holdTheEngine();
    page();
    await screen.findByText("3 runs");
    expect(row("9").textContent).toContain("reading the workflow id");
    expect(list().queryByText(/workflow id not known/)).toBeNull();
    release();
    await waitFor(() => expect(row("9").textContent).toContain("workflow id not known"));
    expect(row("7").textContent).toContain("workflow wf-acme-7-abc");
  });
});

// A run's feed outlives its view by a few seconds (jobLog.ts keeps it, so moving between two views
// of one run keeps one connection), so a link state one test left behind would be the next test's
// starting point. Each test below reads a run number no other test has used.
const ISSUE = { n: 100, next() { return String(this.n++); } };
describe("a running log that is not streaming", () => {
  const source: { last?: { onerror?: () => void } } = {};
  function stubSource(readyState: number) {
    class Source {
      readyState = readyState;
      onerror?: () => void;
      constructor() {
        source.last = this;
      }
      addEventListener() {}
      close() {}
    }
    vi.stubGlobal("EventSource", Object.assign(Source, { CLOSED: 2 }));
  }
  /** The stream fails with the readyState it was stubbed with: 0 is the browser retrying, 2 is it giving up. */
  async function failTheStream() {
    await vi.waitFor(() => expect(source.last).toBeTruthy());
    act(() => source.last!.onerror!());
  }
  function holdTheRead() {
    let release!: () => void;
    server.hold = new Promise<void>((resolve) => (release = resolve));
    return release;
  }
  function aRunningLog() {
    server.running = true;
    server.params = { project: "acme", issue: ISSUE.next() };
  }

  it("says it is connecting, not that there is no journal", async () => {
    stubSource(0);
    aRunningLog();
    page();
    expect(await screen.findByText(/Running — connecting to its log/)).toBeTruthy();
    expect(await screen.findByText(/Waiting for this run's first line/)).toBeTruthy();
    expect(screen.queryByText(/No journal for this run/)).toBeNull();
  });
  it("says it is reading the journal while the fallback read is pending, and is done once it answers", async () => {
    stubSource(0);
    aRunningLog();
    const release = holdTheRead();
    page();
    // The run is running from the first render, so this read is the running log's own.
    expect(await screen.findByText(/Running — connecting to its log/)).toBeTruthy();
    expect(screen.getByText("Reading the journal…")).toBeTruthy();
    expect(screen.queryByText(/No journal for this run/)).toBeNull();
    release();
    // Answering is what ends "Reading": a read that never started would leave it there for good.
    expect(await screen.findByText(/Waiting for this run's first line/)).toBeTruthy();
    expect(screen.queryByText("Reading the journal…")).toBeNull();
  });
  it.each([
    ["reconnecting", 0],
    ["ended", 2],
  ])("keeps reading the journal, and never says there is none, when the link is %s", async (_name, readyState) => {
    stubSource(readyState);
    aRunningLog();
    const release = holdTheRead();
    page();
    expect(await screen.findByText(/Running — connecting to its log/)).toBeTruthy();
    // The header counts lines only once the link has left "connecting", so the count is the proof
    // that the stream's failure took effect before the box is read.
    expect(screen.queryByText(/ 0 lines/)).toBeNull();
    await failTheStream();
    expect(await screen.findByText(/ 0 lines/)).toBeTruthy();
    expect(screen.getByText("Reading the journal…")).toBeTruthy();
    expect(screen.queryByText(/No journal for this run/)).toBeNull();
    release();
    expect(await screen.findByText(/Waiting for this run's first line/)).toBeTruthy();
    expect(screen.queryByText(/No journal for this run/)).toBeNull();
  });
  it("shows the server's sentence when the log cannot be read", async () => {
    stubSource(0);
    aRunningLog();
    server.failEvents = "The journal is locked.";
    const release = holdTheRead();
    page();
    expect(await screen.findByText(/Running — connecting to its log/)).toBeTruthy();
    expect(screen.queryByText(/could not be read/)).toBeNull();
    release();
    expect(await screen.findByText(/could not be read — The journal is locked\./)).toBeTruthy();
  });
});

describe("an empty log and the Logs page", () => {
  it("names the worker's output as code inside the log's empty box", async () => {
    server.logs["7"] = [];
    page();
    const box = (await screen.findByText(/No journal for this run on this machine/)).closest("div")!;
    const code = within(box).getByText("docker compose logs -f worker");
    expect(code.tagName).toBe("CODE");
    expect(box.textContent).not.toContain("`");
  });
  it("names the Logs page's own pointer to the worker's output", async () => {
    server.logs["7"] = [];
    page();
    expect(await screen.findByText(/one journal per job/i)).toBeTruthy();
  });
  it("says an empty line has no runs and how a run starts, in the board's own column name", async () => {
    server.params = { project: "acme", issue: "" };
    server.pickup = "Ready for Work";
    page();
    expect(await screen.findByText(/No run of acme has written a journal yet/)).toBeTruthy();
    expect(await screen.findByText(/Move a card to “Ready for Work”/)).toBeTruthy();
    expect(screen.queryByText(/TO-DO/)).toBeNull();
    expect(screen.queryByText(/no account/i)).toBeNull();
  });
});

// BeeverForge/beeverforge-panel#252. A 2xx whose body is not a list is a read that failed: the list of
// runs is said as one that could not be read, as a refused read is, and the page does not throw.
describe("a journal list the API answered with something that is not a list", () => {
  it.each([
    ["an object", {}],
    ["a string", "<html>Bad gateway</html>"],
    ["nothing", null],
  ])("says the journals could not be read when it is %s, and the run's own log still draws", async (_what, body) => {
    server.journal = body;
    server.logs["7"] = lines(3);
    page();
    expect(await screen.findByText(/The journals could not be read — the API answered something that is not a list of runs/)).toBeTruthy();
    // No list, no count and no "no run has written a journal": an unread list is not an empty one.
    expect(screen.queryByText(/^\d+ runs?$/)).toBeNull();
    expect(screen.queryByText(/has written a journal/)).toBeNull();
    expect(await screen.findByText(/3 lines/)).toBeTruthy();
  });
});
