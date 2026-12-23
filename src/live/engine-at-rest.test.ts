// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#464. A deployment's engine stream sends a frame every 10 s in which
// only the poller's clocks moved, and each one asked the floor, what needs you, the runs and the
// narration again: 25 requests a minute with nothing happening. The frames here have the shape the
// core sends (`view.intake`, `view._cadence`), clocks and all; the simulator's never move at rest.
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { q } from "../api/queries";
import { startEngineStream } from "./engine";

class Source {
  static CLOSED = 2;
  static opened: Source[] = [];
  readyState = 1;
  onopen?: () => void;
  onmessage?: (ev: { data: string }) => void;
  onerror?: () => void;
  constructor(readonly url: string) {
    Source.opened.push(this);
  }
  addEventListener() {}
  close() {}
}

const POLL_S = 180;
const FRAME_MS = 10_000;

const born = Date.now();
/** A schedule as the core describes it now: `fired` is when it last ticked, by default on time. */
function schedule(over: Record<string, unknown> = {}, fired?: number) {
  const now = Date.now();
  const ticks = Math.floor((now - born) / 1000 / POLL_S);
  const last = fired ?? born + ticks * POLL_S * 1000;
  return {
    known: true,
    on: true,
    note: "",
    every_s: POLL_S,
    fired_ago_s: (now - last) / 1000,
    next_in_s: (last - now) / 1000 + POLL_S,
    created_ago_s: (now - born) / 1000 + 9000,
    switched_ago_s: (now - born) / 1000 + 500,
    switched_at: "2026-12-22T20:00:00+00:00",
    fired_at: new Date(last).toISOString(),
    next_at: new Date(last + POLL_S * 1000).toISOString(),
    num_actions: 40 + ticks,
    running_now: 0,
    ...over,
  };
}

const held = { project: "p", issue: "1", run_id: "r1", status: "running", state: "awaiting_your_merge", attention: true, need: "merge" };
const frame = (over: Record<string, unknown> = {}) => ({
  connected: true,
  address: "engine:7233",
  jobs: [held],
  intake: { ...schedule(), watchers: { "beeverforge-watch-p": schedule() } },
  build: { role: "panel", agree: true, stamp: "abc", built_at: null, others: {} },
  ...over,
});

const NONE = { floor: 0, inbox: 0, journal: 0, coordinator: 0, budget: 0 };

/** The page's five derived reads, on screen, and the stream under them, past its first frame. The
 *  reads answer the same each time unless `says` is changed; no timer of the page's is here, they are
 *  `src/app/FloorAtRest.test.tsx`'s. */
async function atRest() {
  const says = { floor: "Needs you" };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 5_000 } } });
  let instead: (() => Promise<unknown>) | undefined;
  const asked = { ...NONE };
  const order: string[] = [];
  const reads = (Object.keys(NONE) as (keyof typeof NONE)[]).map((name) => {
    const queryFn = async () => {
      if (instead) return (await instead()) as never;
      asked[name]++;
      order.push(name);
      return { said: name === "floor" ? says.floor : "" } as never;
    };
    const { queryKey, staleTime } = { staleTime: undefined, ...(name === "floor" ? q.floor() : q[name]()) };
    return new QueryObserver(client, { queryKey: queryKey as readonly unknown[], queryFn, ...(staleTime === undefined ? {} : { staleTime: staleTime as number }) }).subscribe(() => {});
  });
  const stop = startEngineStream(client, "gone");
  const source = Source.opened[0]!;
  const send = async (f: unknown) => {
    source.onmessage!({ data: JSON.stringify(f) });
    await vi.advanceTimersByTimeAsync(500);
  };
  source.onopen!();
  await send(frame());
  const since = () => {
    const now = { ...asked };
    Object.assign(asked, NONE);
    order.length = 0;
    return now;
  };
  since();
  return {
    client,
    /** Every read answers as `read` does from here on. */
    replace: (read: () => Promise<unknown>) => void (instead = read),
    source,
    says,
    /** The reads asked since `since`, in turn. */
    order,
    send,
    since,
    /** `ms` of the stream, a frame every 10 s. */
    pass: async (ms: number, next: () => unknown = frame) => {
      for (let t = 0; t < ms; t += FRAME_MS) {
        await vi.advanceTimersByTimeAsync(FRAME_MS - 500);
        await send(next());
      }
    },
    end: () => {
      stop();
      for (const off of reads) off();
    },
  };
}

beforeEach(() => {
  Source.opened.length = 0;
  vi.stubGlobal("EventSource", Source);
  vi.useFakeTimers({ now: born });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a floor at rest under a live engine stream", () => {
  it("asks one read a minute and never two, though the poller's clocks move on every frame", async () => {
    const page = await atRest();
    for (let minute = 0; minute < 20; minute++) {
      await page.pass(60_000);
      expect(page.order.length, `minute ${minute}: ${page.order.join(", ")}`).toBeLessThanOrEqual(1);
      page.since();
    }
    page.end();
  });

  it("asks the floor, what needs you and the budget in turn, and nothing else", async () => {
    const page = await atRest();
    await page.pass(21 * 60_000);
    const turns = [...page.order];
    // each turn is the oldest answer's: no read comes back before the other two were asked
    for (let i = 0; i + 3 <= turns.length; i++) expect(new Set(turns.slice(i, i + 3)).size, turns.join(", ")).toBe(3);
    const { journal, coordinator, ...read } = page.since();
    expect({ journal, coordinator }).toEqual({ journal: 0, coordinator: 0 });
    // A frame comes every 10 s, so a turn is taken at most that late: 18 in 21 minutes, 6 each. A
    // stopped poller, an acceptance and a spent budget are each said within four minutes.
    for (const [name, count] of Object.entries(read)) expect(count, name).toBeGreaterThanOrEqual(5);
    page.end();
  });

  it("asks the budget with a floor that came to say something else, and not with one that did not", async () => {
    const page = await atRest();
    const untilTheFloor = async () => {
      page.since();
      for (let i = 0; i < 40 && !page.order.includes("floor"); i++) await page.pass(FRAME_MS);
      return page.order.slice(page.order.indexOf("floor"));
    };
    expect(await untilTheFloor()).toEqual(["floor"]);
    page.says.floor = "Waiting on a clock: the tracker's budget is spent";
    expect(await untilTheFloor()).toEqual(["floor", "budget"]);
    page.end();
  });

  it("asks nothing over a read still on its way, and counts one that failed from its failure", async () => {
    const page = await atRest();
    let answer: (() => void) | undefined;
    let reads = 0;
    page.replace(() => {
      reads++;
      return new Promise((_ok, fail) => (answer = () => fail(new Error("the gateway did not answer"))));
    });
    await page.pass(4 * 60_000);
    expect(page.client.isFetching()).toBe(1);
    expect(reads, "a read was asked over one on its way").toBe(1);
    answer!();
    await page.pass(50_000);
    expect(reads, "a read that failed was asked again on every frame").toBe(1);
    await page.pass(30_000);
    expect(reads).toBe(2);
    page.end();
  });
});

describe("a frame that says something new", () => {
  const changes: [string, () => unknown][] = [
    ["a job's state", () => frame({ jobs: [{ ...held, state: "merging" }] })],
    ["why a job needs a person", () => frame({ jobs: [{ ...held, need: "decision" }] })],
    ["a job that left the list", () => frame({ jobs: [] })],
    ["a paused poller", () => frame({ intake: { ...schedule({ on: false, note: "held" }), watchers: { "beeverforge-watch-p": schedule() } } })],
    ["a paused watcher", () => frame({ intake: { ...schedule(), watchers: { "beeverforge-watch-p": schedule({ on: false }) } } })],
    ["a poller with no next tick", () => frame({ intake: { ...schedule({ next_in_s: null, next_at: null }), watchers: { "beeverforge-watch-p": schedule() } } })],
    ["an engine that could not be read", () => ({ connected: false, jobs: null, error: "refused" })],
    ["two halves that run different code", () => frame({ build: { role: "panel", agree: false, stamp: "abc", built_at: null, others: {} } })],
  ];
  it.each(changes)("asks the reads again at once: %s", async (_what, next) => {
    const page = await atRest();
    await page.pass(FRAME_MS);
    expect(page.since()).toEqual(NONE);
    await page.send(next());
    expect(page.since()).toMatchObject({ floor: 1, inbox: 1, journal: 1, coordinator: 1 });
    page.end();
  });

  it("is the first of a connection the browser opened again, whatever it says", async () => {
    const page = await atRest();
    await page.pass(FRAME_MS);
    page.since();
    page.source.onopen!();
    await page.send(frame());
    expect(page.since()).toMatchObject({ floor: 1, inbox: 1, journal: 1, coordinator: 1 });
    page.end();
  });
});
