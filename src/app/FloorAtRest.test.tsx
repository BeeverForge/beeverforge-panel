// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#464. The floor's own page, with one card held at the merge gate and
// nothing running, asks about two requests a minute: no read's timer runs while its stream is up,
// but the narration's, once a minute. The router, the shell, the live provider, the page and every
// hook and timer in them are the real ones; the engine's stream sends the frames a core sends at
// rest, and what the page asks is recorded at the browser's own door (fetch).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { useLive } from "../live/status";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

beforeAll(async () => {
  await import("../features/floor/FloorPage");
}, 120_000);
vi.setConfig({ testTimeout: 60_000 });

const NARRATION = "/api/v1/coordinator/messages";
/** The three a frame at rest asks in turn (`live/engine.ts`). */
const IN_TURN = ["/api/v1/floor", "/api/v1/inbox", "/api/v1/budget"];
const MINUTES = 10;

const asked: string[] = [];

class Source {
  static CLOSED = 2;
  static engine: Source | undefined;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string | URL) {
    if (String(url).includes("/api/temporal/stream")) Source.engine = this;
  }
  addEventListener() {}
  close() {}
}
class Socket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static floor: Socket | undefined;
  constructor(url: string | URL) {
    if (String(url).includes("/api/stream")) Socket.floor = this;
  }
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage = null;
  onclose: (() => void) | null = null;
  onerror = null;
  send() {}
  close() {}
}

const HELD = { project: "borea", issue: "7", title: "Add a login", run_id: "r7", workflow_id: "w7", status: "running", state: "awaiting_your_merge", attention: true, need: "merge", options: [], start_time: "2026-12-23T10:00:00Z" };
let frames = 0;
/** The core's frame at rest: the poller's clocks moved, and nothing else. */
const frame = () => {
  frames += 1;
  const clocks = { fired_ago_s: (frames * 10) % 180, next_in_s: 180 - ((frames * 10) % 180), num_actions: Math.floor(frames / 18) };
  return { connected: true, address: "engine:7233", jobs: [HELD], intake: { known: true, on: true, every_s: 180, ...clocks, watchers: {} }, build: { agree: true, others: {} } };
};

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
async function answer(address: string): Promise<Response> {
  const path = new URL(address, "http://panel.invalid").pathname;
  if (path === "/api/v1/whoami") return json({ id: "ana", display: "Ana", scopes: ["floor", "product"], logout: null });
  if (path === "/api/v1/projects") return json([{ name: "borea", enabled: true }]);
  if (path === "/api/v1/product/projects") return json([{ name: "borea" }]);
  if (path === "/api/v1/temporal/jobs") return json(frame());
  if (path === "/api/v1/floor") return json({ word: "Needs you", clause: "one card waits at its merge gate", level: "warn", per_project: {} });
  if (path === "/api/v1/budget") return json({ summary: { state: "ok" } });
  if (path === "/api/v1/inbox") return json([{ project: "borea", issue: "7", title: "Add a login", kind: "merge", state: "awaiting_your_merge", options: [] }]);
  if ([NARRATION, "/api/v1/jobs"].includes(path) || path.endsWith("/events")) return json([]);
  return json({});
}

let client: QueryClient;
async function open() {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/"] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 5_000 } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <LiveProvider>
          <RouterProvider router={router} />
        </LiveProvider>
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(Source.engine && Socket.floor).toBeTruthy(), { timeout: 15_000 });
  await screen.findByRole("region", { name: "Production lines" }, { timeout: 15_000 });
}
const paths = () => asked.map((a) => new URL(a, "http://panel.invalid").pathname);
/** `minutes` of the page's own time, with a frame every 10 s when the stream is up. */
const pass = async (minutes: number, streaming: boolean) => {
  for (let t = 0; t < minutes * 6; t++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
      if (streaming) Source.engine!.onmessage!({ data: JSON.stringify(frame()) });
    });
  }
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  asked.length = 0;
  frames = 0;
  Source.engine = undefined;
  Socket.floor = undefined;
  useLive.getState().set({ engine: "connecting", floor: "connecting", engineAt: null });
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn((address: string) => (asked.push(address), answer(address))));
  vi.stubGlobal("EventSource", Source);
  vi.stubGlobal("WebSocket", Socket);
  window.scrollTo = () => {};
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the floor's page with one card held and nothing running", () => {
  it("asks about two requests a minute while both streams are live, and none on a timer but the narration", async () => {
    await open();
    await act(async () => {
      Socket.floor!.onopen!();
      Source.engine!.onopen!();
      Source.engine!.onmessage!({ data: JSON.stringify(frame()) });
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(useLive.getState()).toMatchObject({ engine: "live", floor: "live" });
    asked.length = 0;
    await pass(MINUTES, true);

    const said = paths();
    const narration = said.filter((p) => p === NARRATION).length;
    const inTurn = said.filter((p) => IN_TURN.includes(p)).length;
    expect(said.filter((p) => p !== NARRATION && !IN_TURN.includes(p)), "a read on a timer of its own").toEqual([]);
    expect(narration).toBeLessThanOrEqual(MINUTES);
    expect(inTurn).toBeLessThanOrEqual(MINUTES);
    // and it is not a page that stopped reading: each of the four is still asked
    for (const path of [NARRATION, ...IN_TURN]) expect(said, path).toContain(path);
  });

  it("asks nothing on a timer between two frames of a live stream, but the narration", async () => {
    await open();
    await act(async () => {
      Socket.floor!.onopen!();
      Source.engine!.onopen!();
      Source.engine!.onmessage!({ data: JSON.stringify(frame()) });
      await vi.advanceTimersByTimeAsync(1_000);
    });
    asked.length = 0;
    // Within the silence the stream is allowed: no frame asks for anything, so what is asked is a timer's.
    await act(() => vi.advanceTimersByTimeAsync(55_000));
    expect(paths().filter((p) => p !== NARRATION)).toEqual([]);
  });

  it("asks on its timers while the streams are down, which is what they are for", async () => {
    await open();
    asked.length = 0;
    await pass(MINUTES, false);
    const said = paths();
    for (const path of ["/api/v1/temporal/jobs", "/api/v1/projects", NARRATION, ...IN_TURN]) {
      expect(said.filter((p) => p === path).length, path).toBeGreaterThanOrEqual(MINUTES - 1);
    }
  });
});
