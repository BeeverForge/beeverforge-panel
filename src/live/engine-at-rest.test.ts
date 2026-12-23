// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#464. A deployment's engine stream sends a frame every 10 s in which
// only the poller's clocks moved, and each one asked the floor, what needs you, the runs and the
// narration again: 25 requests a minute with nothing happening. The frames here have the shape the
// core sends (`view.intake`, `view._cadence`), clocks and all; the simulator's never move at rest.
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { q } from "../api/queries";
import { AT_REST_READ_MS, startEngineStream } from "./engine";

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

/** The page's five derived reads, on screen, and the stream under them, past its first frame. */
async function atRest() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 5_000 } } });
  const asked = { ...NONE };
  const reads = (Object.keys(NONE) as (keyof typeof NONE)[]).map((name) => {
    const queryFn = async () => {
      asked[name]++;
      return {} as never;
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
    return now;
  };
  since();
  return {
    source,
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
  it("asks nothing in its first minute, though the poller's clocks move on every frame", async () => {
    const page = await atRest();
    await page.pass(60_000);
    expect(page.since()).toEqual(NONE);
    page.end();
  });

  it("asks the floor and what needs you at most once every two minutes, and nothing else", async () => {
    const page = await atRest();
    await page.pass(20 * 60_000);
    const { floor, inbox, ...others } = page.since();
    const most = (20 * 60_000) / AT_REST_READ_MS;
    for (const count of [floor, inbox]) {
      expect(count).toBeLessThanOrEqual(most);
      expect(count, "a poller that stopped, or an acceptance, would never be shown").toBeGreaterThanOrEqual(most - 2);
    }
    expect(others).toEqual({ journal: 0, coordinator: 0, budget: 0 });
    page.end();
  });

  it("still asks the floor when the poller stops ticking, which only its clocks say", async () => {
    const page = await atRest();
    const fired = Date.now();
    const stopped = () => frame({ intake: { ...schedule({}, fired), watchers: { "beeverforge-watch-p": schedule() } } });
    await page.pass(AT_REST_READ_MS + FRAME_MS, stopped);
    expect(page.since().floor).toBe(1);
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
