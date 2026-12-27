// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#466. An answer given at a merge gate says that it began, and what it
// ended with: merged or not and why, a new verdict and whether it changed. A refusal is one toast, that
// goes by itself, and stays beside the buttons. The answers, the facts and the toasts are the real ones;
// the engine's frames are put in the cache as its stream puts them, shaped as the core's rows.
import { QueryClient, QueryClientProvider, skipToken, useQuery } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refusal, Unreachable } from "../../api/http";
import { keys } from "../../api/queries";
import type { EngineJob, EngineRead, InboxItem, ReviewVerdict } from "../../api/types";
import { WordsContext } from "../../api/words";
import { mergeEngineFrame } from "../../live/engineFrame";
import { WORDS } from "../../testing/words";
import { Toaster, useToasts } from "../../ui/toast";
import { Answers } from "./Answers";
import { GateFacts } from "./GateFacts";
import { useGateRuns } from "./gateRun";
import { jobKey, usePending } from "./pending";

const APPROVED: ReviewVerdict = { level: "ok", word: "Review approved it", clause: "score 97", points: [] };
const REJECTED: ReviewVerdict = { level: "warn", word: "Review rejected it", clause: "score 58", points: ["high: no test"] };
const NOTHING_STANDS = "#7: nothing people wrote on the pull request still stands, so there is nothing for a pass to address.";
const OPTIONS = [
  { key: "merge", label: "Merge" },
  { key: "review", label: "Re-review" },
  { key: "address", label: "Address comments" },
];

const server = vi.hoisted(() => ({ review: undefined as unknown, readings: 1, refuse: null as Error | null, asked: [] as string[] }));
vi.mock("../../api/actions", () => ({
  answerGate: async (_p: string, _i: string, answer: string) => {
    if (server.refuse) throw server.refuse;
    return { ok: true, message: `#7: the server took ${answer}` };
  },
}));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    server.asked.push(path);
    if (path === "/api/v1/inbox") return [{ project: "acme", issue: "7", kind: "merge", options: OPTIONS, review: server.review }];
    if (path.endsWith("/events")) return Array.from({ length: server.readings }, () => ({ kind: "review", message: "read" }));
    if (path.startsWith("/api/v1/preview/")) return { unit: "7", state: "", live: false };
    throw new Error("not asked here: " + path);
  },
}));

const GATE: EngineJob = { project: "acme", issue: "7", run_id: "r1", status: "running", state: "awaiting_your_merge", need: "merge", options: OPTIONS, action: { kind: "merge_wait", auto: false, can_review: true } };
const WORKING: EngineJob = { ...GATE, state: "repairing", need: null, options: null, action: { kind: "merge_wait", auto: false, working: true, note: "ana asked for a fresh review" } };

let client: QueryClient;
/** A frame of the engine's stream, heard as `live/engine.ts` hears it. */
const frame = async (job: EngineJob | null) => {
  usePending.getState().clear(jobKey("acme", "7"));
  client.setQueryData<EngineRead>(keys.engine, (had) => mergeEngineFrame(had, job ? { connected: true, jobs: [job] } : { connected: false, jobs: null, error: "no answer" }));
  await pass(50);
};
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function Gate() {
  const job = useQuery<EngineRead>({ queryKey: keys.engine, queryFn: skipToken }).data?.jobs?.[0];
  const need = useQuery<InboxItem[]>({ queryKey: keys.inbox, queryFn: skipToken }).data?.[0];
  const asks = job?.need === "merge";
  return (
    <>
      <GateFacts project="acme" issue="7" need={need} job={job} atMerge={false} />
      {asks && <Answers project="acme" issue="7" kind="merge" need={need} job={job} />}
      <Toaster />
    </>
  );
}

const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass(50);
};
const line = () => document.querySelector("[data-gate-run]");
const toasts = () => within(screen.getByRole("region", { name: "Notifications" })).queryAllByRole("listitem").map((li) => li.textContent);

beforeEach(async () => {
  vi.useFakeTimers();
  Object.assign(server, { review: APPROVED, readings: 1, refuse: null, asked: [] });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(keys.engine, { connected: true, jobs: [GATE] });
  client.setQueryData(keys.inbox, [{ project: "acme", issue: "7", kind: "merge", options: OPTIONS, review: APPROVED }]);
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <Gate />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
});
afterEach(() => {
  cleanup();
  client.clear();
  usePending.setState({ byJob: {} });
  useGateRuns.setState({ byJob: {} });
  useToasts.setState({ toasts: [] });
  vi.useRealTimers();
});

describe("a merge", () => {
  it("says it began, in the place of its button, and that it ended merged", async () => {
    await press("Merge");
    expect(screen.getByRole("status").textContent).toContain("Merging");
    expect(line()!.textContent).toMatch(/^Merging, asked at /);
    expect(toasts()).toEqual([expect.stringContaining("the server took merge")]);
    await frame({ ...GATE, state: "merging", need: null, action: { kind: "merge_wait", auto: true } });
    expect(line()!.getAttribute("data-gate-run")).toBe("running");
    await frame({ ...GATE, status: "completed", state: "merged", need: null, action: null });
    expect(line()!.textContent).toMatch(/^Merge ended at .*The pull request was merged\.$/);
    expect(toasts().at(-1)).toContain("acme #7: Merge endedThe pull request was merged.");
  });

  it("is merged when the job goes on to a release, not only when it closes", async () => {
    await press("Merge");
    await frame({ ...GATE, state: "awaiting_prod_approval", need: "approval", action: null });
    expect(line()!.textContent).toContain("The pull request was merged.");
  });

  it("says it was not merged, and why, when the gate asks again or the job stops", async () => {
    await press("Merge");
    await frame({ ...GATE, action: { ...GATE.action, refused: "the head moved", note: "your last answer was not acted on: the head moved" } });
    expect(line()!.textContent).toContain("It was not merged: your last answer was not acted on: the head moved");
    expect(line()!.getAttribute("data-tone")).toBe("warn");
    // The refusal of the answer before stands at the gate while this one is taken, and is not its end;
    // the same refusal still there later is.
    await press("Merge");
    expect(line()!.getAttribute("data-gate-run")).toBe("running");
    await pass(20_000);
    expect(line()!.textContent).toContain("It was not merged");
    await press("Merge");
    await frame({ ...GATE, state: "on_hold", need: "impediment", action: { note: "the forge refused the merge\nbranch protection" } });
    expect(line()!.textContent).toContain("It stopped and asks for you: the forge refused the merge");
  });

  it("ends on nothing the engine did not say: a frame with no list, a job that did not answer, another run", async () => {
    await press("Merge");
    await frame(null);
    await frame({ ...GATE, need: null, unread: true });
    await frame({ ...GATE });
    expect(line()!.getAttribute("data-gate-run")).toBe("running");
    await frame({ ...GATE, run_id: "r2" });
    expect(line()).toBeNull();
  });
});

describe("a re-review", () => {
  it("says it began, and that the verdict did not change", async () => {
    await press("Re-review");
    expect(screen.getByRole("status").textContent).toContain("Re-reviewing");
    await frame(WORKING);
    expect(line()!.textContent).toMatch(/^Re-reviewing, asked at /);
    server.readings = 2;
    await frame(GATE);
    expect(line()!.textContent).toMatch(/^Re-review ended at .*It was reviewed again\. The verdict did not change: Review approved it\.$/);
    expect(toasts().at(-1)).toContain("acme #7: Re-review ended");
  });

  it("says the verdict changed, from what to what", async () => {
    await press("Re-review");
    await frame(WORKING);
    server.readings = 2;
    server.review = REJECTED;
    await frame(GATE);
    expect(line()!.textContent).toContain("The verdict changed: Review approved it became Review rejected it.");
  });

  it("does not call an old verdict a new one when nothing was read", async () => {
    await press("Re-review");
    await frame(WORKING);
    await frame({ ...GATE, action: { ...GATE.action, can_review: false, note: "the re-review came back without a verdict" } });
    expect(line()!.textContent).toContain("It came back without a new verdict: the re-review came back without a verdict");
    expect(line()!.getAttribute("data-tone")).toBe("warn");
  });

  it("is seen to end when it was shorter than the stream's look, and asks nothing on a clock", async () => {
    await press("Re-review");
    server.readings = 2;
    await pass(20_000);
    expect(line()!.textContent).toContain("The verdict did not change");
    const asked = server.asked.length;
    await pass(120_000);
    expect(server.asked.length).toBe(asked);
  });

  it("is still under way when nothing says it ended", async () => {
    await press("Re-review");
    await pass(25_000);
    expect(line()!.getAttribute("data-gate-run")).toBe("running");
  });
});

describe("an answer the server refuses", () => {
  const toastOf = (said: string) => toasts().filter((t) => t!.includes(said));

  it("is one toast however often it is pressed, that goes by itself, and stays beside the buttons", async () => {
    server.refuse = new Refusal(409, { ok: false, code: "conflict", message: NOTHING_STANDS });
    await press("Address comments");
    await press("Address comments");
    await press("Address comments");
    expect(toastOf(NOTHING_STANDS)).toHaveLength(1);
    await pass(12_000);
    expect(toastOf(NOTHING_STANDS)).toHaveLength(0);
    expect(line()!.textContent).toMatch(/^Address comments was refused at /);
    expect(line()!.textContent).toContain(NOTHING_STANDS);
  });

  it.each([
    ["never reached the server", new Unreachable(new Error("down")), /could not reach its API/],
    ["could not be carried out", new Refusal(409, { ok: false, code: "unavailable", message: "the forge is down" }), /the forge is down/],
  ])("stays until dismissed when it %s", async (_, error, said) => {
    server.refuse = error;
    await press("Address comments");
    await pass(60_000);
    expect(toasts().filter((t) => said.test(t!))).toHaveLength(1);
  });
});
