// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#344. A request nobody answers is given up, and what the server holds open on
// purpose is not one: the two streams and the two sockets are left alone however long they say nothing.
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { limitOf } from "../api/limits";
import { WordsContext } from "../api/words";
import { WORDS } from "../testing/words";
import { startEngineStream } from "./engine";
import { startFloorSocket } from "./floorSocket";
import { useJobLog } from "./jobLog";
import { useProductConversation } from "./productSocket";

/** Each connection the page opened, and whether the page closed it. */
const held: { path: string; closed: boolean }[] = [];
class Held {
  static OPEN = 1;
  static CLOSED = 2;
  readyState = 1;
  onopen?: () => void;
  private readonly at: { path: string; closed: boolean };
  constructor(url: string) {
    this.at = { path: new URL(url, "http://panel.test").pathname, closed: false };
    held.push(this.at);
    queueMicrotask(() => this.onopen?.());
  }
  addEventListener() {}
  send() {}
  close() {
    this.at.closed = true;
  }
}

beforeEach(() => {
  held.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", Held);
  vi.stubGlobal("WebSocket", Held);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("a stream or a socket that says nothing for longer than any limit is neither closed nor opened again", async () => {
  const longest = limitOf("/api/act/ask", "POST").ms;
  const wrapper = ({ children }: { children: ReactNode }) => <WordsContext.Provider value={WORDS}>{children}</WordsContext.Provider>;
  const stopStream = startEngineStream(new QueryClient(), "ended");
  const floor = startFloorSocket(new QueryClient());
  renderHook(() => useJobLog("acme", "7"), { wrapper });
  renderHook(() => useProductConversation("acme", false, "s1"), { wrapper });
  const opened = ["/api/jobs/acme/7/stream", "/api/product/stream", "/api/stream", "/api/temporal/stream"];
  expect(held.map((it) => it.path).sort()).toEqual(opened);
  await act(() => vi.advanceTimersByTimeAsync(4 * longest));
  expect(held.map((it) => it.path).sort()).toEqual(opened);
  expect(held.filter((it) => it.closed)).toEqual([]);
  stopStream();
  floor.close();
});
