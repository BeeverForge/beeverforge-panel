// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#64. A job list the page could not read is never drawn as a floor
// with nothing on it: a read that fails keeps the list the engine last gave, marked with when it was
// read and why the newest read failed, and a scan is offered only over a list the engine answered.
// The merge and the read are the panel's own, over a `fetch` that answers in the order a test gives.
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys, q } from "../api/queries";
import type { EngineJob, EngineRead } from "../api/types";
import { mergeEngineFrame } from "./engineFrame";
import { jobsReadOf, scanOffered, workflowNote, type JobsRead } from "./jobsRead";

const job = (over: Partial<EngineJob> = {}): EngineJob => ({ project: "acme", issue: "2", status: "running", state: "implementing", run_id: "r2", ...over });
const DEADLINE = "the engine did not answer the job list within 3s (BEEVERFORGE_ENGINE_DEADLINE)";
const BLIP: EngineRead = { connected: false, jobs: null, error: DEADLINE };

describe("an engine frame that could not read the jobs", () => {
  it("keeps the list the engine last gave, dated by the read that produced it, and says why", () => {
    const first = mergeEngineFrame(undefined, { connected: true, jobs: [job()] }, 1_000);
    const second = mergeEngineFrame(first, BLIP, 9_000);
    expect(second.jobs).toEqual([job()]);
    expect(second.jobs_read_at).toBe(1_000);
    expect(second.jobs_unread).toBe(DEADLINE);
  });

  it("is a list nobody read when none ever was", () => {
    const only = mergeEngineFrame(undefined, BLIP, 9_000);
    expect(only.jobs).toBeNull();
    expect(only.jobs_read_at).toBeNull();
    expect(only.jobs_unread).toBe(DEADLINE);
  });

  it("gives a reason even when the frame said none", () => {
    expect(mergeEngineFrame(undefined, { connected: true }, 1).jobs_unread).toBe("the engine sent no job list");
  });

  it("is replaced, and the mark cleared, by a list a frame did read, an empty one included", () => {
    const kept = mergeEngineFrame(mergeEngineFrame(undefined, { jobs: [job()] }, 1_000), BLIP, 5_000);
    const idle = mergeEngineFrame(kept, { connected: true, jobs: [] }, 9_000);
    expect(idle.jobs).toEqual([]);
    expect(idle.jobs_read_at).toBe(9_000);
    expect(idle.jobs_unread).toBeNull();
  });
});

describe("the engine read the query client makes", () => {
  let client: QueryClient;
  const answers: Array<() => Response> = [];
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    answers.length = 0;
    vi.stubGlobal("fetch", async () => answers.shift()!());
  });
  afterEach(() => {
    client.clear();
    vi.unstubAllGlobals();
  });
  const ok = (body: EngineRead) => () => new Response(JSON.stringify(body));
  const refused = (status: number, detail: string) => () => new Response(JSON.stringify({ detail }), { status });
  const ask = () => client.fetchQuery({ ...q.engine(), staleTime: 0 }).catch(() => undefined);
  const read = () => {
    const state = client.getQueryState<EngineRead>(keys.engine)!;
    return jobsReadOf({ data: state.data, error: state.error, isPending: state.status === "pending", dataUpdatedAt: state.dataUpdatedAt });
  };

  it("keeps the last list when a read answers `jobs: null`, as a stream frame does", async () => {
    answers.push(ok({ connected: true, jobs: [job()] }), ok(BLIP));
    await ask();
    await ask();
    expect(client.getQueryData<EngineRead>(keys.engine)?.jobs).toEqual([job()]);
    const got = read();
    expect(got.state).toBe("kept");
    expect(got.jobs).toEqual([job()]);
    expect(got.why).toBe(DEADLINE);
    expect(got.at).not.toBeNull();
  });

  it("keeps the last list when the request itself is refused, and says what the server said", async () => {
    answers.push(ok({ connected: true, jobs: [job()] }), refused(503, "the engine is restarting"));
    await ask();
    await ask();
    const got = read();
    expect(got.state).toBe("kept");
    expect(got.jobs).toEqual([job()]);
    expect(got.why).toBe("the engine is restarting");
  });

  // The core's tests/test_a_frame_does_not_erase_what_it_omits.py (#14): a 200 that is not a frame
  // (`null`, a string, a number, a list) cannot blank the floor. It is read as a frame that said
  // nothing: the list stays, marked as not read now, with the reason any such frame gets.
  it.each([null, "unauthorized", 7, [job()]])("keeps the last list when a read answers %j, which is no frame", async (junk) => {
    answers.push(ok({ connected: true, jobs: [job()] }), () => new Response(JSON.stringify(junk)));
    await ask();
    await ask();
    expect(read()).toMatchObject({ state: "kept", jobs: [job()], why: "the engine sent no job list" });
    expect(Object.keys(client.getQueryData<EngineRead>(keys.engine)!)).not.toContain("0");
  });

  // Found by e2e/stage/reads.spec.ts in CI (#245): the read took what it keeps when it was asked, so a
  // stream frame that landed while it travelled was overwritten by "no list was ever read".
  it("keeps a list a stream frame brought while the read that could not read one was on its way", async () => {
    let answer!: (r: Response) => void;
    answers.push(() => new Promise<Response>((resolve) => (answer = resolve)) as unknown as Response);
    const asked = ask();
    await vi.waitFor(() => expect(answer).toBeDefined());
    client.setQueryData<EngineRead>(keys.engine, (prev) => mergeEngineFrame(prev, { connected: true, jobs: [job()] }, 1_000));
    answer(new Response(JSON.stringify(BLIP)));
    await asked;
    expect(read()).toMatchObject({ state: "kept", jobs: [job()], why: DEADLINE, at: 1_000 });
  });

  it("is current again once a read answers, and the mark goes", async () => {
    answers.push(ok(BLIP), ok({ connected: true, jobs: [] }));
    await ask();
    expect(read().state).toBe("never");
    await ask();
    expect(read()).toMatchObject({ state: "current", jobs: [], why: "" });
  });

  it("is declined when the session may not read the floor", async () => {
    answers.push(refused(403, "this credential may not read the floor"));
    await ask();
    expect(read()).toMatchObject({ state: "never", refused: true, why: "this credential may not read the floor" });
  });

  it("is only reading before the first answer", () => {
    expect(jobsReadOf({ data: undefined, error: null, isPending: true, dataUpdatedAt: 0 }).state).toBe("reading");
  });
});

describe("a scan", () => {
  const read = (over: Partial<JobsRead> = {}): JobsRead => ({ state: "current", jobs: [], at: 1, why: "", refused: false, ...over });

  it("is offered over a list the engine answered, on a line no job holds", () => {
    expect(scanOffered(read(), "acme")).toBe(true);
    expect(scanOffered(read({ jobs: [job({ project: "borea" })] }), "acme")).toBe(true);
  });

  it.each([
    ["is held by a running job", read({ jobs: [job()] }), false],
    ["is held by a job that waits on a person", read({ jobs: [job({ status: "completed", need: "decision" })] }), false],
    ["has a job list the newest read could not read", read({ state: "kept", why: DEADLINE }), false],
    ["has a job list nobody read", read({ state: "never", at: null, why: DEADLINE }), false],
    ["has a job list that is still being read", read({ state: "reading", at: null }), false],
    ["is asked by a session the server declined", read({ refused: true }), false],
  ])("is not offered when the line %s", (_name, state, expected) => {
    expect(scanOffered(state, "acme")).toBe(expected);
  });

  it("is not offered when the floor read of the page was declined either", () => {
    expect(scanOffered(read(), "acme", true)).toBe(false);
  });

  it("is offered for a list that was read and is empty: an idle floor is the engine's own answer", () => {
    expect(scanOffered(read({ jobs: [] }), "acme")).toBe(true);
  });

  // PANEL-21. A line builds as many cards at once as its lane holds, in the server's number: a scan is
  // offered where fewer jobs than that hold the line, and where the server says none, only on a line no
  // job holds, since a lane is never smaller than one.
  describe("on a line whose lane the server says", () => {
    const two = [job({ issue: "2", run_id: "r2" }), job({ issue: "3", run_id: "r3" })];

    it("is offered on a lane of two with one job running: the lane has room", () => {
      expect(scanOffered(read({ jobs: [job()] }), "acme", false, 2)).toBe(true);
    });

    it("is not offered on a lane of two that two jobs hold, whichever way they hold it", () => {
      expect(scanOffered(read({ jobs: two }), "acme", false, 2)).toBe(false);
      expect(scanOffered(read({ jobs: [job(), job({ issue: "3", status: "completed", need: "decision" })] }), "acme", false, 2)).toBe(false);
    });

    it("counts only the line's own jobs against its lane", () => {
      expect(scanOffered(read({ jobs: [job(), job({ project: "borea", issue: "4" })] }), "acme", false, 2)).toBe(true);
    });

    it("keeps every other reason not to offer one", () => {
      expect(scanOffered(read({ jobs: [job()], state: "kept", why: DEADLINE }), "acme", false, 2)).toBe(false);
      expect(scanOffered(read({ jobs: [job()], refused: true }), "acme", false, 2)).toBe(false);
      expect(scanOffered(read({ jobs: [job()] }), "acme", true, 2)).toBe(false);
    });

    it.each([undefined, null, 0, -1, 1.5, Number.NaN])("reads a size of %s as no size said: only a line no job holds", (size) => {
      expect(scanOffered(read({ jobs: [job()] }), "acme", false, size)).toBe(false);
      expect(scanOffered(read(), "acme", false, size)).toBe(true);
    });
  });
});

// BeeverForge/beeverforge-panel#207. The id is the engine's: a run it no longer lists has none to
// show, and one asked about before the engine has answered is not yet known, which is not the same.
describe("what a run's row says of its workflow id", () => {
  it("is the id when there is one, whatever the read", () => {
    for (const state of ["reading", "current", "kept", "never"] as const) expect(workflowNote("wf-acme-7", state)).toBe("workflow wf-acme-7");
  });

  it("says it is not known once the engine has answered, or could not be read", () => {
    for (const state of ["current", "kept", "never"] as const) {
      expect(workflowNote("", state)).toBe("workflow id not known");
      expect(workflowNote(null, state)).toBe("workflow id not known");
      expect(workflowNote(undefined, state)).toBe("workflow id not known");
    }
  });

  it("says it is being read, not that it is unknown, while the engine has not answered", () => {
    expect(workflowNote("", "reading")).toBe("reading the workflow id…");
  });
});