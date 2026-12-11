// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#81. The trackers' budget beside the floor's verdict is asked again
// with the floor's other reads when the jobs stream says something changed, and only once its last
// answer is older than the minute the server keeps it: a busy floor does not ask it on every burst,
// and a quiet one, whose streams are up, asks nothing.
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

beforeEach(() => {
  Source.opened.length = 0;
  vi.stubGlobal("EventSource", Source);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const frame = (state: string) => ({ data: JSON.stringify({ jobs: [{ project: "p", issue: "1", run_id: "r1", state }] }) });

describe("the trackers' budget while the jobs stream is up", () => {
  it("is asked again with a burst only once its last answer is older than a minute", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const reads = vi.fn(async () => ({ summary: { state: "ok" } }));
    // The page's own read, as the floor's bar makes it while it is on screen.
    const unsubscribe = new QueryObserver(client, { ...q.budget(), queryFn: reads }).subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveBeenCalledTimes(1);

    const stop = startEngineStream(client, "gone");
    const source = Source.opened[0]!;
    source.onopen!();
    source.onmessage!(frame("implementing"));
    await vi.advanceTimersByTimeAsync(500);
    expect(reads, "a burst inside the minute asked the budget again").toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(reads, "nothing changed on the floor, and the budget was asked anyway").toHaveBeenCalledTimes(1);
    source.onmessage!(frame("reviewing"));
    await vi.advanceTimersByTimeAsync(500);
    expect(reads, "a burst past the minute did not ask the budget again").toHaveBeenCalledTimes(2);
    stop();
    unsubscribe();
  });
});
