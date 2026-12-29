// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#69. A run's briefing states the review and the checks as the core
// sends them: the score on the core's 0–100 scale, every finding with its severity and its place
// (`file:line`), and each CI check's state in words, an advisory one never red, a cancelled or
// skipped one never drawn as running, and a process check named as a person's to settle. The
// briefing is the real one; the server is a stand-in with the core's shapes (`view.job_detail`,
// `contracts/checks.py::as_rows`, `contracts/review.py`).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CiCheck, JobDetail, JournalEvent } from "../../api/types";
import { WordsContext } from "../../api/words";
import { mayDoAll } from "../../testing/mayDoAll";
import { WORDS } from "../../testing/words";
import { ENGINE_LINK_UNREAD, ENGINE_LINK_UNREADABLE } from "../../ui/EngineLink";
import { Line } from "../logs/LogFeed";
import { WORKER_OUTPUT } from "../logs/workerOutput";
import { RunBriefing } from "./RunBriefing";
import { READ_AGAIN_FOR_MS, READ_AGAIN_MS } from "./whyItFailed";

const server = vi.hoisted(() => ({ detail: {} as unknown, reads: 0, holdDetail: null as Promise<void> | null, events: [] as unknown[] | Error, previews: [] as string[], hold: null as Promise<void> | null, jobs: "read" as "read" | "pending" | "fails" }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    if (path === "/api/v1/jobs/acme/7/detail") {
      server.reads++;
      if (server.holdDetail) await server.holdDetail;
      return server.detail;
    }
    if (path === "/api/jobs/acme/7/events") {
      if (server.hold) await server.hold;
      if (server.events instanceof Error) throw server.events;
      return server.events;
    }
    if (path.startsWith("/api/v1/preview/")) {
      server.previews.push(path);
      return { unit: "7", state: "", live: false, headline: "A preview of this change can be started — it takes minutes.", can_start: true };
    }
    if (path === "/api/v1/temporal/jobs") {
      if (server.jobs === "pending") return new Promise(() => {});
      if (server.jobs === "fails") throw new Error("the engine did not answer");
      return { connected: true, jobs: [] };
    }
    return [];
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
}));

const FINDINGS = [
  { severity: "critical", description: "The export writes every customer's rows into one shared file.", file: "src/export/writer.py", line: 88 },
  { severity: "high", description: "The new path has no test for the empty case.", file: "tests/test_export.py" },
  { severity: "medium", description: "An error from the store is swallowed." },
];

const DETAIL: JobDetail = {
  project: "acme",
  issue: "7",
  status: "completed",
  state: "pr_open",
  review: { score: 58, decision: "rejected", summary: "It misses a case the card names.", findings: FINDINGS },
  ci_provider: "github",
  ci_checks: [],
};

async function brief(detail: JobDetail, { atReason }: { atReason?: boolean } = {}) {
  server.detail = detail;
  render(
    <QueryClientProvider client={mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
      <WordsContext.Provider value={WORDS}>
        <RunBriefing project="acme" issue="7" atReason={atReason} onClose={() => {}} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  return screen.findByText(/^Review — /);
}

const check = (name: string, row: Omit<CiCheck, "name">): CiCheck => ({ name, blocking: true, advisory: false, kind: "code", state: "", url: "", remedy: "", ...row });
const toneOf = (li: HTMLElement) => li.querySelector("i")?.getAttribute("data-tone");

afterEach(cleanup);

describe("the review", () => {
  it("is scored out of 100, as the core scores it", async () => {
    const heading = await brief(DETAIL);
    expect(heading.textContent).toBe("Review — rejected · score 58/100");
  });

  it("names a decision in words", async () => {
    const heading = await brief({ ...DETAIL, review: { ...DETAIL.review, decision: "approved_with_findings", score: 85 } });
    expect(heading.textContent).toBe("Review — approved with findings · score 85/100");
  });

  it("gives every finding its severity and its place, with the line where there is one", async () => {
    await brief(DETAIL);
    const items = FINDINGS.map((f) => screen.getByText(f.description).closest("li")!);
    expect(items.map((li) => li.getAttribute("data-sev"))).toEqual(["critical", "high", "medium"]);
    expect(items.map((li) => li.querySelector("b")?.textContent)).toEqual(["critical", "high", "medium"]);
    expect(items.map((li) => li.querySelector("code")?.textContent ?? null)).toEqual(["src/export/writer.py:88", "tests/test_export.py", null]);
  });
});

describe("the log's review line", () => {
  it("gives every finding its severity and file:line", () => {
    const e: JournalEvent = { ts: "2026-12-04T10:00:00Z", kind: "review", message: "rejected (score 58)", data: { score: 58, decision: "rejected", detail: FINDINGS } };
    render(<Line e={e} />);
    const items = FINDINGS.map((f) => screen.getByText(f.description).closest("li")!);
    expect(items.map((li) => li.getAttribute("data-sev"))).toEqual(["critical", "high", "medium"]);
    expect(items.map((li) => li.querySelector("code")?.textContent?.trim() ?? null)).toEqual(["src/export/writer.py:88", "tests/test_export.py", null]);
  });
});

describe("the CI checks", () => {
  it("say each state in words, and draw nothing cancelled or skipped as running", async () => {
    await brief({
      ...DETAIL,
      ci_checks: [
        check("build", { bucket: "pass", state: "SUCCESS" }),
        check("unit", { bucket: "fail", state: "FAILURE" }),
        check("e2e", { bucket: "fail", state: "CANCELLED" }),
        check("lint", { bucket: "pending", state: "IN_PROGRESS" }),
        check("docs", { bucket: "skip", state: "SKIPPED" }),
        check("legacy-cancel", { bucket: "cancel" }),
        check("legacy-skip", { bucket: "skipping" }),
      ],
    });
    const section = screen.getByRole("heading", { name: "CI checks (github)" }).closest("section")!;
    const rows = within(section).getAllByRole("listitem");
    expect(rows.map((li) => li.textContent?.trim())).toEqual([
      "build passed",
      "unit failed",
      "e2e cancelled",
      "lint pending",
      "docs skipped",
      "legacy-cancel cancelled",
      "legacy-skip skipped",
    ]);
    expect(rows.map(toneOf)).toEqual(["ok", "alarm", "alarm", "idle", "idle", "alarm", "idle"]);
  });

  it("never draws an advisory check red, and says it does not block the merge", async () => {
    await brief({ ...DETAIL, ci_checks: [check("optional-policy", { bucket: "fail", advisory: true, blocking: false })] });
    const row = within(screen.getByRole("heading", { name: "CI checks (github)" }).closest("section")!).getByRole("listitem");
    expect(toneOf(row)).not.toBe("alarm");
    expect(row.textContent).toContain("optional-policy failed");
    expect(row.textContent).toContain("Advisory: it does not block the merge.");
  });

  it("says a process check is settled by a person on the forge, with its remedy", async () => {
    await brief({ ...DETAIL, ci_checks: [check("Required reviewers", { bucket: "pending", kind: "process", remedy: "A reviewer from the code owners approves the pull request." })] });
    const row = within(screen.getByRole("heading", { name: "CI checks (github)" }).closest("section")!).getByRole("listitem");
    expect(row.textContent).toContain("Settled by a person on the forge, not by a change to the code.");
    expect(row.textContent).toContain("A reviewer from the code owners approves the pull request.");
  });

  it("has no empty parentheses when the provider is not named", async () => {
    await brief({ ...DETAIL, ci_provider: "", ci_checks: [check("build", { bucket: "pass" })] });
    expect(screen.getByRole("heading", { name: "CI checks" })).toBeTruthy();
    expect(screen.queryByText(/\(\)/)).toBeNull();
  });

  it("names a state it does not know as the core sent it, and never in gold", async () => {
    await brief({ ...DETAIL, ci_checks: [check("odd", { bucket: "neutral" }), check("blank", { bucket: "" })] });
    const rows = within(screen.getByRole("heading", { name: "CI checks (github)" }).closest("section")!).getAllByRole("listitem");
    expect(rows.map((li) => li.textContent?.trim())).toEqual(["odd neutral", "blank no state given"]);
    expect(rows.map(toneOf)).toEqual(["idle", "idle"]);
  });
});

// BeeverForge/beeverforge-panel#228. The run's pull request and its engine open only at a web address.
describe("the run's links", () => {
  it("open the pull request and the engine at a web address", async () => {
    await brief({ ...DETAIL, pr_url: "https://forge.example/acme/pull/7", temporal_url: "https://temporal.example/w/7" });
    expect(screen.getByRole("link", { name: "Pull request" }).getAttribute("href")).toBe("https://forge.example/acme/pull/7");
    expect(screen.getByRole("link", { name: /^Open in the engine/ }).getAttribute("href")).toBe("https://temporal.example/w/7");
  });

  it("are said, never linked, at any other address", async () => {
    await brief({ ...DETAIL, pr_url: "javascript:alert(1)", temporal_url: "data:text/html,x" });
    expect(screen.queryByRole("link", { name: "Pull request" })).toBeNull();
    expect(screen.getByText("The pull request's link could not be read, so it cannot be opened from here.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Open in the engine/ })).toBeNull();
    expect(screen.getByTitle(ENGINE_LINK_UNREADABLE)).toBeTruthy();
  });

  // BeeverForge/beeverforge-panel#467.
  it("say nobody said where the engine is only once the read that would say it answered", async () => {
    const engine = () => screen.getByText(/^Open in the engine/);
    try {
      server.jobs = "pending";
      await brief(DETAIL);
      expect(engine().getAttribute("aria-busy")).toBe("true");
      expect(engine().textContent).not.toMatch(/unavailable|Nobody said/);
      cleanup();
      server.jobs = "fails";
      await brief(DETAIL);
      await waitFor(() => expect(engine().textContent).toContain(ENGINE_LINK_UNREAD));
      cleanup();
      server.jobs = "read";
      await brief(DETAIL);
      await waitFor(() => expect(engine().textContent).toContain("Nobody said where this deployment's engine UI is."));
    } finally {
      server.jobs = "read";
    }
  });

  it("in the log, a pull request's line at a web address links to it", () => {
    const { container } = render(<Line e={{ ts: "2026-12-04T10:00:00Z", kind: "pr", message: "opened pull request #7", data: { url: "https://forge.example/acme/pull/7" } }} />);
    expect(screen.getByRole("link", { name: "opened pull request #7" }).getAttribute("href")).toBe("https://forge.example/acme/pull/7");
    expect(container.textContent).not.toContain("could not be read");
  });

  it.each(["javascript:alert(1)", "vbscript:msgbox(1)", "//evil.example/pull/7"])("in the log, a pull request's line at %s is no link, and says why", (url) => {
    const { container } = render(<Line e={{ ts: "2026-12-04T10:00:00Z", kind: "pr", message: "opened pull request #7", data: { url } }} />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("opened pull request #7 — the pull request's link could not be read, so it cannot be opened from here");
  });
});

// BeeverForge/beeverforge-panel#92. A run with a pull request has a change to try, so its briefing
// offers the preview as its card does; a run without one has nothing to preview and asks nothing.
describe("the preview", () => {
  it("is offered for a run with a pull request", async () => {
    server.previews = [];
    await brief({ ...DETAIL, pr_url: "https://forge.example/acme/web/pull/3" });
    const heading = await screen.findByRole("heading", { name: "Preview" });
    const section = heading.closest("section")!;
    expect(within(section).getByText("A preview of this change can be started — it takes minutes.")).toBeTruthy();
    expect(within(section).getByRole("button", { name: "Start a preview" })).toBeTruthy();
    expect(server.previews).toContain("/api/v1/preview/acme/7");
  });

  it("is neither drawn nor asked for a run without one", async () => {
    server.previews = [];
    await brief({ ...DETAIL, pr_url: null });
    expect(screen.queryByRole("heading", { name: "Preview" })).toBeNull();
    expect(server.previews).toEqual([]);
  });
});

describe("the log's cut", () => {
  it("says it shows the last 400 of M lines", async () => {
    server.events = Array.from({ length: 450 }, (_, i) => ({ kind: "note", message: `line ${i}` }));
    await brief(DETAIL);
    expect(await screen.findByText(/Showing the last 400 of 450 lines/)).toBeTruthy();
    server.events = [];
  });
});

// #433: an empty log says where the worker's own output is, as the Logs page does, from one source.
describe("an empty log", () => {
  it("says there is no journal and names where the worker's output is", async () => {
    server.events = [];
    await brief(DETAIL);
    const box = (await screen.findByText(/No journal for this run on this machine/)).closest("div")!;
    expect(within(box).getByText("docker compose logs -f worker").tagName).toBe("CODE");
    expect(box.textContent).toContain(WORKER_OUTPUT.replaceAll("`", ""));
  });
  it("does not name it while the log is still being read", async () => {
    let release = () => {};
    server.hold = new Promise<void>((r) => (release = r));
    server.events = [];
    await brief(DETAIL);
    expect(await screen.findByText(/Reading the log/)).toBeTruthy();
    expect(screen.queryByText("docker compose logs -f worker")).toBeNull();
    expect(screen.queryByText(/No journal/)).toBeNull();
    release();
    server.hold = null;
    expect(await screen.findByText("docker compose logs -f worker")).toBeTruthy();
  });
});

// The core's tests/test_a_read_that_failed_is_not_an_empty_floor.py (#14): a log the briefing could
// not read says so, with why, and is not a run that wrote no journal.
describe("a log that could not be read", () => {
  it("says so in the server's words, and never that the run wrote none", async () => {
    server.events = new Error("503 the box is away");
    await brief(DETAIL);
    expect(await screen.findByText("This run's log could not be read — 503 the box is away")).toBeTruthy();
    expect(screen.queryByText(/No journal/i)).toBeNull();
    server.events = [];
  });
});

// BeeverForge/beeverforge-panel#469. The way to a check on its forge: only at a web address, as every
// link a server sends.
describe("a check's page on its forge", () => {
  it("is linked where the core gave its address, and never at one that is not a web one", async () => {
    await brief({ ...DETAIL, ci_checks: [check("gates", { bucket: "fail", advisory: true, blocking: false, url: "https://forge.example/runs/9" }), check("odd", { bucket: "fail", url: "javascript:alert(1)" }), check("bare", { bucket: "fail" })] });
    // Its name begins with the words on it, so that it can be asked for by voice, and says which check it is.
    expect(screen.getByRole("link", { name: "Open it on the forge: gates (in a new tab)" }).getAttribute("href")).toBe("https://forge.example/runs/9");
    expect(screen.queryAllByRole("link", { name: /on the forge/ })).toHaveLength(1);
  });
});

/** The rows of the list of checks, once the briefing is drawn with them. */
async function checks(...rows: CiCheck[]) {
  await brief({ ...DETAIL, ci_checks: rows });
  return within(screen.getByRole("heading", { name: "CI checks (github)" }).closest("section")!).getAllByRole("listitem");
}

// BeeverForge/beeverforge-panel#469. Why a check failed, as the core reads it from the forge.
describe("why a check failed", () => {
  // As GitHub annotates a job it did not start: no step, no log, and this.
  const LOCKED = "The job was not started because your account is locked due to a billing issue.";
  const NEVER = { bucket: "fail", state: "FAILURE", reason: LOCKED, no_reason: "", never_started: true };

  it("is the annotation of one that never started, which is not called failing or failed, nor drawn as an alarm", async () => {
    const [row] = await checks(check("gates", NEVER));
    expect(row!.textContent).toContain(LOCKED);
    expect(row!.textContent).toContain("gates did not start");
    expect(row!.textContent).not.toMatch(/fail/i);
    expect(toneOf(row!)).toBe("idle");
  });

  it("says that a required one still holds the merge, and that an advisory one does not", async () => {
    const [required, advisory] = await checks(check("gates", NEVER), check("policy", { ...NEVER, blocking: false, advisory: true }));
    expect(required!.textContent).toContain("Required: the merge needs it to run and pass.");
    expect(advisory!.textContent).not.toContain("Required");
    expect(advisory!.textContent).toContain("Advisory: it does not block the merge.");
  });

  it("goes before the forge's word for it: one a newer run replaced did not start, and was not cancelled at work", async () => {
    const [row] = await checks(check("gates", { ...NEVER, state: "CANCELLED", reason: "Canceling since a higher priority waiting request exists" }));
    expect(row!.textContent).toContain("gates did not start");
  });

  it("is quoted beside one that ran and failed, which stays an alarm", async () => {
    const [row] = await checks(check("unit", { bucket: "fail", state: "FAILURE", reason: "3 tests failed", never_started: false }));
    expect(row!.textContent).toContain("unit failed");
    expect(row!.textContent).toContain("The forge says: “3 tests failed”");
    expect(row!.textContent).not.toContain("Required");
    expect(toneOf(row!)).toBe("alarm");
  });

  it("is somebody else's text: never markup, a link or an address to follow", async () => {
    const reason = '<img src=x onerror="alert(1)"> [sign in](https://evil.example) https://evil.example/a **now** `rm`';
    const [row] = await checks(check("unit", { bucket: "fail", reason }));
    expect(row!.textContent).toContain(`“${reason}”`);
    expect(row!.querySelectorAll("a, img, code, strong, b")).toHaveLength(0);
  });

  it.each([
    ["not-given", "The forge gives no reason."],
    ["not-supported", "The server cannot ask this forge why."],
    ["unread", "The forge was asked why, and its answer could not be read."],
    ["not-yet", "The forge has not said why yet."],
  ])("is said to be %s in words of its own", async (no_reason, said) => {
    const [row] = await checks(check("unit", { bucket: "fail", reason: "", no_reason, never_started: false }));
    expect(row!.textContent?.trim()).toBe(`unit failed${said}`);
  });

  it("is not spoken of on an older core, on a check that did not fail, or in a word this panel does not know", async () => {
    const rows = await checks(check("old", { bucket: "fail" }), check("green", { bucket: "pass", reason: "", no_reason: "", never_started: false }), check("newer", { bucket: "fail", reason: "", no_reason: "of-another-kind" }));
    expect(rows.map((li) => li.textContent?.trim())).toEqual(["old failed", "green passed", "newer failed"]);
  });
});

// `not-yet` is a reason the forge was slower with than the read that asked. The next read has it, and a job that
// stands still sends nothing that would ask for one.
describe("a reason that has not come yet", () => {
  const late: CiCheck = check("gates", { bucket: "fail", reason: "", no_reason: "not-yet", never_started: false });
  const reads = () => server.reads;
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => void vi.useRealTimers());

  it("is read again by itself, and drawn when it comes, after which nothing more is asked", async () => {
    server.reads = 0;
    await checks(late);
    expect(reads()).toBe(1);
    server.detail = { ...DETAIL, ci_checks: [{ ...late, no_reason: "", reason: "No runner took the job.", never_started: true }] };
    await pass(READ_AGAIN_MS);
    expect(await screen.findByText(/No runner took the job\./)).toBeTruthy();
    expect(reads()).toBe(2);
    await pass(READ_AGAIN_FOR_MS);
    expect(reads()).toBe(2);
  });

  it("is not asked for without end", async () => {
    server.reads = 0;
    await checks(late);
    await pass(READ_AGAIN_FOR_MS + READ_AGAIN_MS);
    const asked = reads();
    expect(asked).toBeGreaterThan(3);
    expect(asked).toBeLessThanOrEqual(1 + READ_AGAIN_FOR_MS / READ_AGAIN_MS);
    await pass(READ_AGAIN_FOR_MS * 4);
    expect(reads()).toBe(asked);
    expect(screen.getByText("The forge has not said why yet.")).toBeTruthy();
  });

  it("is the only thing that is: a check with any other answer asks nothing more", async () => {
    server.reads = 0;
    await checks(check("unit", { bucket: "fail", reason: "", no_reason: "unread" }));
    await pass(READ_AGAIN_FOR_MS);
    expect(reads()).toBe(1);
  });
});

// BeeverForge/beeverforge-panel#465. The core cuts the note of a job that failed past its retries, and since 0.4.4
// publishes the whole text beside it.
describe("why a job failed", () => {
  const FAILURE = [
    "ApplicationError: RuntimeError: could not start the box 'beeverforge-beeverforge-demo-13' (docker run exited 125):",
    "Unable to find image 'beeverforge-python:latest' locally",
    "docker: Error response from daemon: pull access denied for beeverforge-python, repository does not exist or may require 'docker login'",
    "",
    "Run 'docker run --help' for more information",
  ].join("\n");
  const WHY = "job errored after retries: ApplicationError: RuntimeError: could not start the box 'beeverforge-beeverforge-demo-13' (docker run exited 125): Unable to find image…";
  const HELD = { ...DETAIL, state: "on_hold", why: WHY };
  const section = () => screen.queryByRole("heading", { name: "Why it failed" })?.closest("section");

  it("is drawn whole, its lines kept, and its beginning is not said a second time", async () => {
    await brief({ ...HELD, failure: FAILURE, failure_cut: false });
    expect(section()!.querySelector("pre")!.textContent).toBe(FAILURE);
    expect(screen.getByRole("dialog").textContent!.split("could not start the box")).toHaveLength(2);
    expect(within(section()!).getByText("job errored after retries:")).toBeTruthy();
    expect(screen.queryByText(/longer than the server keeps/)).toBeNull();
  });

  it("says when what is kept is only the end of it, beside the note that has the beginning", async () => {
    await brief({ ...HELD, failure: `…${FAILURE.slice(200)}`, failure_cut: true });
    expect(within(section()!).getByText("The text was longer than the server keeps: this is its end.")).toBeTruthy();
    expect(within(section()!).getByText(WHY)).toBeTruthy();
  });

  it("is text, whatever a tool printed", async () => {
    await brief({ ...HELD, failure: '<b>no</b> [x](https://evil.example) https://evil.example', failure_cut: false });
    expect(section()!.querySelector("pre")!.children).toHaveLength(0);
  });

  it.each([["an older core", {}], ["a job that did not fail this way", { failure: null, failure_cut: false }]])("is not drawn for %s: its note is what there is", async (_, fields) => {
    await brief({ ...HELD, ...fields });
    expect(section()).toBeUndefined();
    expect(screen.getByText(WHY)).toBeTruthy();
    expect(screen.queryByText(/server cut/)).toBeNull();
  });

  it("takes the focus where the reason was asked for, also when the details take their time", async () => {
    let release = () => {};
    server.holdDetail = new Promise<void>((r) => (release = r));
    const drawn = brief({ ...HELD, failure: FAILURE }, { atReason: true });
    expect(await screen.findByRole("dialog")).toBeTruthy();
    release();
    server.holdDetail = null;
    await drawn;
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Why it failed" }));
    cleanup();
    await brief({ ...HELD, failure: FAILURE });
    expect(document.activeElement).not.toBe(screen.getByRole("heading", { name: "Why it failed" }));
  });

  it("asked for where the server has no more of it, says so and where to look", async () => {
    await brief(HELD, { atReason: true });
    expect(section()).toBeUndefined();
    expect(screen.getByText("The server cut this reason and gives no more of it. The log below may hold the rest.")).toBeTruthy();
    cleanup();
    await brief({ ...HELD, why: "A reason that ends." }, { atReason: true });
    expect(screen.queryByText(/The server cut this reason/)).toBeNull();
  });
});
