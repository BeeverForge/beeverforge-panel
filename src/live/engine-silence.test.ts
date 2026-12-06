// @vitest-environment jsdom
// A stream that is open but silent past the limit is not left "live".
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryObserver } from "@tanstack/react-query";
import { keys } from "../api/queries";
import { ENGINE_SILENCE_LIMIT_MS, startEngineStream } from "./engine";
import { useLive } from "./status";

class Source {
  static CLOSED = 2;
  static opened: Source[] = [];
  readyState = 1;
  closed = false;
  onopen?: () => void;
  onmessage?: (ev: { data: string }) => void;
  onerror?: () => void;
  constructor(readonly url: string) {
    Source.opened.push(this);
  }
  addEventListener(_name: string, _fn: () => void) {}
  close() {
    this.closed = true;
  }
}

beforeEach(() => {
  Source.opened.length = 0;
  vi.stubGlobal("EventSource", Source);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const job = (state: string) => ({ project: "p", issue: 1, run_id: "r1", state });
const frame = (state: string) => JSON.stringify({ jobs: [job(state)] });

// A client whose engine read answers with the given state, as the page's observed query would.
function clientReading(answer: () => string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const reads = vi.fn(async () => ({ jobs: [job(answer())] }));
  client.getQueryCache().build(client, { queryKey: keys.engine, queryFn: reads });
  const observer = new QueryObserver(client, { queryKey: keys.engine, queryFn: reads, staleTime: Infinity });
  const unsubscribe = observer.subscribe(() => {});
  return { client, reads, unsubscribe };
}

describe("a silent engine stream", () => {
  it("stays live, asks one re-read and does not reopen when the re-read matches the last frame", async () => {
    const { client, reads, unsubscribe } = clientReading(() => "running");
    const stop = startEngineStream(client, "gone");
    const source = Source.opened[0]!;
    source.onopen!();
    source.onmessage!({ data: frame("running") });
    reads.mockClear();
    await vi.advanceTimersByTimeAsync(ENGINE_SILENCE_LIMIT_MS + 1);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(Source.opened).toHaveLength(1);
    expect(source.closed).toBe(false);
    expect(useLive.getState().engine).toBe("live");
    stop();
    unsubscribe();
  });

  it("says reconnecting and reopens when the re-read differs from the last frame", async () => {
    let state = "running";
    const { client, unsubscribe } = clientReading(() => state);
    const stop = startEngineStream(client, "gone");
    const source = Source.opened[0]!;
    source.onopen!();
    source.onmessage!({ data: frame("running") });
    state = "done";
    await vi.advanceTimersByTimeAsync(ENGINE_SILENCE_LIMIT_MS + 1);
    expect(useLive.getState().engine).toBe("reconnecting");
    expect(source.closed).toBe(true);
    expect(Source.opened).toHaveLength(2);
    stop();
    unsubscribe();
  });

  it("invalidates the engine query when the limit runs out", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const stop = startEngineStream(client, "gone");
    Source.opened[0]!.onopen!();
    await vi.advanceTimersByTimeAsync(ENGINE_SILENCE_LIMIT_MS + 1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.engine });
    stop();
  });

  it("is not silent while messages keep arriving", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const stop = startEngineStream(client, "gone");
    const source = Source.opened[0]!;
    source.onopen!();
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(ENGINE_SILENCE_LIMIT_MS - 1000);
      source.onmessage!({ data: JSON.stringify({ jobs: [] }) });
    }
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: keys.engine });
    expect(Source.opened).toHaveLength(1);
    stop();
  });

  it("stops the timer when the server ends the stream", async () => {
    const handlers: Record<string, () => void> = {};
    class Ending extends Source {
      override addEventListener(name: string, fn: () => void) {
        handlers[name] = fn;
      }
    }
    vi.stubGlobal("EventSource", Ending);
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const stop = startEngineStream(client, "gone");
    handlers.gone!();
    invalidate.mockClear();
    await vi.advanceTimersByTimeAsync(ENGINE_SILENCE_LIMIT_MS + 1);
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: keys.engine });
    expect(useLive.getState().engine).toBe("ended");
    stop();
  });

  it("stops the timer when the source is CLOSED", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const stop = startEngineStream(client, "gone");
    const source = Source.opened[0]! as Source;
    source.readyState = Source.CLOSED;
    source.onerror!();
    expect(useLive.getState().engine).toBe("offline");
    // Past the limit, but before the reopened stream's own limit (the retry opens at 5 s).
    await vi.advanceTimersByTimeAsync(ENGINE_SILENCE_LIMIT_MS + 1000);
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: keys.engine });
    stop();
  });
});
