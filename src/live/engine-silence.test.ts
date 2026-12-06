// @vitest-environment jsdom
// A stream that is open but silent past the limit is not left "live".
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENGINE_SILENCE_LIMIT_MS, startEngineStream } from "./engine";
import { useLive } from "./status";

class Source {
  static CLOSED = 2;
  static opened: Source[] = [];
  readyState = 1;
  closed = false;
  onopen?: () => void;
  onmessage?: (ev: { data: string }) => void;
  constructor(readonly url: string) {
    Source.opened.push(this);
  }
  addEventListener() {}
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

describe("a silent engine stream", () => {
  it("is marked stale and reopened once the limit passes with no event", () => {
    const stop = startEngineStream(new QueryClient(), "gone");
    Source.opened[0]!.onopen!();
    expect(useLive.getState().engine).toBe("live");
    vi.advanceTimersByTime(ENGINE_SILENCE_LIMIT_MS + 1);
    expect(useLive.getState().engine).not.toBe("live");
    expect(Source.opened[0]!.closed).toBe(true);
    expect(Source.opened).toHaveLength(2);
    stop();
  });

  it("is not stale while events keep arriving", () => {
    const stop = startEngineStream(new QueryClient(), "gone");
    const source = Source.opened[0]!;
    source.onopen!();
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(ENGINE_SILENCE_LIMIT_MS - 1000);
      source.onmessage!({ data: JSON.stringify({ jobs: [] }) });
    }
    expect(Source.opened).toHaveLength(1);
    expect(useLive.getState().engine).toBe("live");
    stop();
  });
});
