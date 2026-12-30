// @vitest-environment jsdom
// The floor's socket after the server ends it: it says so, asks the gate, reopens once it answers.
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../api/queries";
import { startFloorSocket } from "./floorSocket";
import { HEALTHY_AFTER_MS, MAX_ATTEMPTS } from "./gate";
import { useLive } from "./status";

class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  readyState = 1;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url = "") {
    Socket.all.push(this);
  }
  send(frame: string) {
    this.sent.push(frame);
  }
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

// The core's tests/test_the_panel_is_pushed_to.py and test_a_stream_ends_when_its_credential_does.py
// (#14): a handshake carries no header, so the cookie carries the credential every read carries
// (`streamCredential.test.tsx` has each case); and a socket that merely dropped is backed off and reopened
// without asking anyone.
describe("the floor socket", () => {
  afterEach(() => {
    localStorage.clear();
    document.cookie = "beeverforge_token=; path=/; max-age=0";
  });

  it("carries the credential the reads carry, in the cookie and not in its address", () => {
    localStorage.setItem("beeverforge_token", "s3cret");
    const floor = startFloorSocket(new QueryClient());
    expect(document.cookie).toContain("beeverforge_token=s3cret");
    expect(Socket.all[0]!.url).toBe("ws://localhost:3000/api/stream");
    floor.close();
  });

  it("that merely dropped is opened again after a wait, and asks no gate", async () => {
    const gate = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", gate);
    const floor = startFloorSocket(new QueryClient());
    Socket.all[0]!.onmessage!({ data: JSON.stringify({ kind: "bye", reason: "the server is restarting" }) });
    Socket.all[0]!.onclose!();
    expect(useLive.getState().floor).toBe("reconnecting");
    expect(Socket.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2500);
    expect(Socket.all).toHaveLength(2);
    expect(gate).not.toHaveBeenCalled();
    floor.close();
  });
});

// The page can ask to follow a project before the socket has opened: since #247 the socket opens
// once the server has said who this is, in the same moment as the page on screen. The address was
// already written then, so the project is said as soon as the socket opens, once.
describe("a project followed while the socket opens", () => {
  it("is told to the server once it opens, and not again", () => {
    const floor = startFloorSocket(new QueryClient());
    const sock = Socket.all[0]!;
    sock.readyState = 0;
    floor.follow("borea");
    expect(new URL(sock.url).searchParams.get("project")).toBeNull();
    expect(sock.sent).toEqual([]);
    sock.readyState = 1;
    sock.onopen!();
    expect(sock.sent).toEqual([JSON.stringify({ project: "borea" })]);
    floor.follow("borea");
    expect(sock.sent).toHaveLength(1);
    floor.close();
  });

  it("is not told again when the address already carried it", async () => {
    const floor = startFloorSocket(new QueryClient());
    floor.follow("borea");
    Socket.all[0]!.onclose!();
    await vi.advanceTimersByTimeAsync(60_000);
    const again = Socket.all[1]!;
    expect(new URL(again.url).searchParams.get("project")).toBe("borea");
    again.onopen!();
    expect(again.sent).toEqual([]);
    floor.close();
  });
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

// The core answers "this is the project on screen" with the last snapshot it had read, which can be
// from before the page's own read: a question asked just before a reload was drawn, then gone, then
// drawn again.
describe("a conversation the socket pushes", () => {
  const row = (ts: string, text: string) => ({ ts, kind: "said", text });
  const first = row("2026-12-27T12:47:50.927300+00:00", "#16 is ready for review");
  const asked = row("2026-12-27T12:47:55.100000+00:00", "Where does it stand?");
  const answered = row("2026-12-27T12:47:55.900000+00:00", "It waits for your merge");
  /** What the page holds after the socket pushes `pushed` over `held`, and whether it read again. */
  const after = (held: object | undefined, pushed: object | null) => {
    const client = new QueryClient();
    if (held) client.setQueryData(keys.messages("borea"), held);
    const floor = startFloorSocket(client);
    Socket.all[0]!.onmessage!({ data: JSON.stringify({ kind: "update", project: "borea", chat: pushed }) });
    floor.close();
    return { shown: client.getQueryData(keys.messages("borea")), readAgain: client.getQueryState(keys.messages("borea"))?.isInvalidated ?? false };
  };

  it("does not take away the turns of a newer read: the server is asked again", () => {
    const held = { messages: [first, asked, answered], pending: [] };
    expect(after(held, { messages: [first], pending: [] })).toEqual({ shown: held, readAgain: true });
  });

  it("is drawn when it holds a newer turn, though the oldest has left it", () => {
    const pushed = { messages: [asked, answered], pending: [] };
    expect(after({ messages: [first, asked], pending: [] }, pushed)).toEqual({ shown: pushed, readAgain: false });
  });

  it("is drawn when no turn is newer, for what waits in it can have changed", () => {
    const pushed = { messages: [first], pending: [] };
    expect(after({ messages: [first], pending: [{ token: "q1", text: "Go on?" }] }, pushed)).toEqual({ shown: pushed, readAgain: false });
  });

  it("is drawn when the page has read nothing yet", () => {
    const pushed = { messages: [first], pending: [] };
    expect(after(undefined, pushed)).toEqual({ shown: pushed, readAgain: false });
  });

  it("that is empty over one with turns is asked for, and not drawn on its own word", () => {
    const held = { messages: [first], pending: [] };
    expect(after(held, { messages: [], pending: [] })).toEqual({ shown: held, readAgain: true });
  });
});
