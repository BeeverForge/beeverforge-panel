// @vitest-environment jsdom
// Both streams listen for the event the server says it ends them with, under the server's name.
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { WORDS } from "../testing/words";
import { startEngineStream } from "./engine";
import { HEALTHY_AFTER_MS, MAX_ATTEMPTS } from "./gate";
import { useJobLog } from "./jobLog";
import { useLive } from "./status";

class Source {
  static CLOSED = 2;
  static opened: Source[] = [];
  readyState = 1;
  closed = false;
  heard = new Map<string, (ev: { data: string }) => void>();
  constructor(readonly url: string) {
    Source.opened.push(this);
  }
  addEventListener(name: string, fn: (ev: { data: string }) => void) {
    this.heard.set(name, fn);
  }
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
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a stream the server ends", () => {
  it("is closed by the jobs stream, with the server's reason", () => {
    const stop = startEngineStream(new QueryClient(), "gone-for-now");
    const source = Source.opened[0]!;
    source.heard.get("gone-for-now")!({ data: JSON.stringify({ detail: "your session ran out" }) });
    expect(source.closed).toBe(true);
    expect(useLive.getState()).toMatchObject({ engine: "ended", endedWhy: "your session ran out" });
    stop();
  });

  it("is closed by a run's log", () => {
    const within = ({ children }: { children: ReactNode }) => <WordsContext.Provider value={{ ...WORDS, streamEnded: "gone-for-now" }}>{children}</WordsContext.Provider>;
    const { result } = renderHook(() => useJobLog("acme", "7"), { wrapper: within });
    const source = Source.opened[0]!;
    act(() => source.heard.get("gone-for-now")!({ data: "{}" }));
    expect(source.closed).toBe(true);
    expect(result.current.link).toBe("ended");
  });

  it("counts the lines it dropped past its cap, and resets the count on end and on unmount", async () => {
    const within = ({ children }: { children: ReactNode }) => <WordsContext.Provider value={{ ...WORDS, streamEnded: "gone-for-now" }}>{children}</WordsContext.Provider>;
    const { result, unmount } = renderHook(() => useJobLog("acme", "9"), { wrapper: within });
    const source = Source.opened[0]! as Source & { onmessage?: (ev: { data: string }) => void };
    act(() => {
      for (let i = 0; i < 3005; i++) source.onmessage!({ data: JSON.stringify({ kind: "note", message: `l${i}` }) });
    });
    expect(result.current.events).toHaveLength(3000);
    expect(result.current.dropped).toBe(5);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    act(() => source.heard.get("gone-for-now")!({ data: "{}" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    const second = Source.opened[1]! as Source & { onmessage?: (ev: { data: string }) => void };
    act(() => {
      for (let i = 0; i < 3002; i++) second.onmessage!({ data: JSON.stringify({ kind: "note", message: `l${i}` }) });
    });
    expect(result.current.dropped).toBe(2);
    unmount();
    act(() => void vi.advanceTimersByTime(5000));
    const again = renderHook(() => useJobLog("acme", "9"), { wrapper: within });
    expect(again.result.current.dropped).toBe(0);
  });
});

describe("a run log the server ended or refused", () => {
  const within = ({ children }: { children: ReactNode }) => <WordsContext.Provider value={{ ...WORDS, streamEnded: "gone-for-now" }}>{children}</WordsContext.Provider>;
  const answer = (status: number) => vi.fn(async () => new Response("{}", { status }));

  it("reopens after a refusal once the gate answers, and not before", async () => {
    const gate = answer(401);
    vi.stubGlobal("fetch", gate);
    const { result } = renderHook(() => useJobLog("acme", "21"), { wrapper: within });
    const first = Source.opened[0]! as Source & { onerror?: () => void };
    first.readyState = Source.CLOSED;
    act(() => first.onerror!());
    expect(result.current.link).toBe("ended");
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(gate).toHaveBeenCalled();
    expect(Source.opened).toHaveLength(1);
    gate.mockImplementation(async () => new Response("{}", { status: 200 }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(Source.opened.length).toBeGreaterThan(1);
  });

  it("stops asking after a bounded number of attempts", async () => {
    const gate = answer(401);
    vi.stubGlobal("fetch", gate);
    renderHook(() => useJobLog("acme", "22"), { wrapper: within });
    act(() => Source.opened[0]!.heard.get("gone-for-now")!({ data: "{}" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10 * 60_000)));
    expect(gate.mock.calls.length).toBeLessThanOrEqual(8);
    expect(Source.opened).toHaveLength(1);
  });

  // A line is not health. A fresh source replays the journal from its first line, so a source that
  // sends one and is then ended used to start the count over and reopened every couple of seconds
  // without limit, downloading the journal again each time.
  it("stops reopening after a bounded number of attempts when each source replays a line first", async () => {
    const gate = answer(200);
    vi.stubGlobal("fetch", gate);
    renderHook(() => useJobLog("acme", "23"), { wrapper: within });
    for (let i = 0; i < 40; i++) {
      const source = Source.opened.at(-1)! as Source & { onopen?: () => void; onmessage?: (ev: { data: string }) => void };
      act(() => {
        source.onopen?.();
        source.onmessage!({ data: JSON.stringify({ kind: "note", message: "the first line of the journal" }) });
        source.heard.get("gone-for-now")!({ data: "{}" });
      });
      await act(async () => void (await vi.advanceTimersByTimeAsync(31_000)));
    }
    // The first source and one more for each attempt.
    expect(Source.opened.length).toBeLessThanOrEqual(MAX_ATTEMPTS + 1);
    expect(gate.mock.calls.length).toBeLessThanOrEqual(MAX_ATTEMPTS);
  });

  it("starts the attempts over once a source has stayed up", async () => {
    vi.stubGlobal("fetch", answer(200));
    renderHook(() => useJobLog("acme", "24"), { wrapper: within });
    for (let i = 0; i < 15; i++) {
      const source = Source.opened.at(-1)! as Source & { onopen?: () => void };
      act(() => source.onopen?.());
      await act(async () => void (await vi.advanceTimersByTimeAsync(HEALTHY_AFTER_MS + 1000)));
      act(() => source.heard.get("gone-for-now")!({ data: "{}" }));
      await act(async () => void (await vi.advanceTimersByTimeAsync(31_000)));
    }
    expect(Source.opened.length).toBeGreaterThan(MAX_ATTEMPTS + 2);
  });

  it("asks the gate no more once the last view of the run is gone", async () => {
    const gate = answer(200);
    vi.stubGlobal("fetch", gate);
    const { unmount } = renderHook(() => useJobLog("acme", "25"), { wrapper: within });
    act(() => Source.opened[0]!.heard.get("gone-for-now")!({ data: "{}" }));
    unmount();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10 * 60_000)));
    expect(gate).not.toHaveBeenCalled();
    expect(Source.opened).toHaveLength(1);
  });
});

describe("the jobs stream's ending", () => {
  it("keeps why the server said it ended, apart from the sentence", () => {
    const stop = startEngineStream(new QueryClient(), "gone-for-now");
    const source = Source.opened[0]!;
    source.heard.get("gone-for-now")!({ data: JSON.stringify({ why: "signed_out", detail: "your session ran out" }) });
    expect(useLive.getState()).toMatchObject({ engine: "ended", endedWhy: "your session ran out", engineEnded: { why: "signed_out", detail: "your session ran out" } });
    stop();
  });

  it("keeps an ending the server gave no reason for, as one with none", () => {
    const stop = startEngineStream(new QueryClient(), "gone-for-now");
    Source.opened[0]!.heard.get("gone-for-now")!({ data: "{}" });
    expect(useLive.getState().engineEnded).toEqual({ why: "", detail: "" });
    stop();
  });
});
