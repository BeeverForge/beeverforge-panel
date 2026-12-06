// @vitest-environment jsdom
// The floor's socket after the server ends it: it says so, asks the gate, reopens once it answers.
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startFloorSocket } from "./floorSocket";
import { HEALTHY_AFTER_MS, MAX_ATTEMPTS } from "./gate";
import { useLive } from "./status";

class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    Socket.all.push(this);
  }
  send() {}
  close() {}
}

beforeEach(() => {
  Socket.all = [];
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the floor socket after the server ends it", () => {
  it("says signed out state, and reopens only once the gate answers", async () => {
    const gate = vi.fn(async () => new Response("{}", { status: 401 }));
    vi.stubGlobal("fetch", gate);
    const floor = startFloorSocket(new QueryClient());
    const sock = Socket.all[0]!;
    sock.onmessage!({ data: JSON.stringify({ kind: "bye", reason: "ended", ended: { why: "signed_out", status: 401, detail: "x" } }) });
    sock.onclose!();
    expect(useLive.getState().floor).toBe("ended");
    await vi.advanceTimersByTimeAsync(2000);
    expect(Socket.all).toHaveLength(1);
    gate.mockImplementation(async () => new Response("{}", { status: 200 }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(Socket.all).toHaveLength(2);
    floor.close();
  });

  it("stops after a bounded number of attempts", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const floor = startFloorSocket(new QueryClient());
    for (let i = 0; i < 30; i++) {
      Socket.all.at(-1)!.onclose?.();
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(Socket.all.length).toBeLessThanOrEqual(10);
    expect(useLive.getState().floor).toBe("offline");
    floor.close();
  });

  it("stops and keeps 'not allowed' when the gate answers 403", async () => {
    const gate = vi.fn(async () => new Response("{}", { status: 403 }));
    vi.stubGlobal("fetch", gate);
    const floor = startFloorSocket(new QueryClient());
    const sock = Socket.all[0]!;
    sock.onmessage!({ data: JSON.stringify({ kind: "bye", ended: { why: "signed_out", status: 401, detail: "x" } }) });
    sock.onclose!();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(Socket.all).toHaveLength(1);
    expect(useLive.getState().floorEnded?.why).toBe("not_allowed");
    floor.close();
  });

  it("is still bounded when the server accepts and then says bye at once", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const floor = startFloorSocket(new QueryClient());
    for (let i = 0; i < 40; i++) {
      const sock = Socket.all.at(-1)!;
      sock.onopen!();
      sock.onmessage!({ data: JSON.stringify({ kind: "bye", ended: { why: "signed_out", status: 401, detail: "x" } }) });
      sock.onclose!();
      await vi.advanceTimersByTimeAsync(60_000 / 4);
    }
    expect(Socket.all.length).toBeLessThanOrEqual(10);
    expect(useLive.getState()).toMatchObject({ floor: "ended", floorEnded: { why: "signed_out" } });
    floor.close();
  });

  // A frame is not health. A server that sends the list and then ends the socket used to start the
  // count over with each `update`, and was reopened without limit.
  it("is still bounded when the server sends an update before it says bye", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const floor = startFloorSocket(new QueryClient());
    for (let i = 0; i < 40; i++) {
      const sock = Socket.all.at(-1)!;
      sock.onopen!();
      sock.onmessage!({ data: JSON.stringify({ kind: "update", projects: [] }) });
      sock.onmessage!({ data: JSON.stringify({ kind: "bye", ended: { why: "signed_out", status: 401, detail: "x" } }) });
      sock.onclose!();
      await vi.advanceTimersByTimeAsync(60_000 / 4);
    }
    expect(Socket.all.length).toBeLessThanOrEqual(10);
    expect(useLive.getState()).toMatchObject({ floor: "ended", floorEnded: { why: "signed_out" } });
    floor.close();
  });

  it("starts the attempts over once a connection has stayed up", async () => {
    const floor = startFloorSocket(new QueryClient());
    for (let i = 0; i < 15; i++) {
      const sock = Socket.all.at(-1)!;
      sock.onopen!();
      await vi.advanceTimersByTimeAsync(HEALTHY_AFTER_MS + 1000);
      sock.onclose!();
      await vi.advanceTimersByTimeAsync(40_000);
    }
    // More reopenings than the bound allows in a row, and never given up on.
    expect(Socket.all.length).toBeGreaterThan(MAX_ATTEMPTS + 2);
    expect(useLive.getState().floor).not.toBe("offline");
    floor.close();
  });
});
