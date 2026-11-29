// @vitest-environment jsdom
// Both streams listen for the event the server says it ends them with, under the server's name.
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { WORDS } from "../testing/words";
import { startEngineStream } from "./engine";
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
});
