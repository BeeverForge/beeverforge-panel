// @vitest-environment jsdom
// @vitest-environment-options {"url": "http://panel.example.test/"}
// How each stream says who it is for. A browser sets no header on a socket or an event stream, so the
// credential goes in the cookie: an address is written in the log of every hop it passes, and a cookie is
// not. The floor's socket names it in the address only where the server has refused the cookie and takes
// the same credential in a header, so nobody loses the stream they had.
//
// THE SERVER HERE JUDGES AS THE CORE DOES (`api/app.py::_credential_of` and `_one_credential_cookie`): a
// Bearer header, else the credential cookie where there is exactly one, its value as it arrived, else
// `?token=`. Each row was asked of a real core as well, which gave the same answers.
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adoptStoredToken, setToken } from "../api/http";
import { WordsContext } from "../api/words";
import { WORDS } from "../testing/words";
import { startEngineStream } from "./engine";
import { startFloorSocket } from "./floorSocket";
import { useJobLog } from "./jobLog";
import { useProductConversation } from "./productSocket";
import { useLive } from "./status";

const PLAIN = "beeverforge_token";

/** What the server holds and where it looks. */
let core = { credential: "", cookie: PLAIN, up: true };
/** Every request and opening, by whether its address or a header named the credential. */
let asked: { path: string; header: boolean }[] = [];

function lets(address: URL, header = ""): boolean {
  const cookies = document.cookie
    .split(";")
    .map((c) => c.trim().split(/=(.*)/s))
    .filter(([name]) => name === core.cookie);
  const cookie = cookies.length === 1 ? cookies[0]![1]! : "";
  return (header.replace(/^Bearer /, "") || cookie || address.searchParams.get("token") || "") === core.credential;
}

class Stream {
  static OPEN = 1;
  static CLOSED = 2;
  static all: Stream[] = [];
  readyState = 0;
  readonly url: URL;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(url: string | URL) {
    this.url = new URL(url, location.href);
    Stream.all.push(this);
    queueMicrotask(() => {
      if (core.up && lets(this.url)) {
        this.readyState = 1;
        this.onopen?.();
      } else this.drop();
    });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
  addEventListener() {}
  send() {}
  close() {}
}

const floors = () => Stream.all.filter((s) => s.url.pathname === "/api/stream");
const named = () => floors().map((s) => s.url.searchParams.get("token"));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const forget = () => {
  localStorage.clear();
  document.cookie = `${PLAIN}=; path=/; max-age=0`;
  document.cookie = `${PLAIN}=; path=/; max-age=0; Domain=example.test`;
};

beforeEach(() => {
  forget();
  core = { credential: "s3cret", cookie: PLAIN, up: true };
  asked = [];
  Stream.all = [];
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Stream);
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const header = new Headers(init?.headers).get("authorization") ?? "";
      asked.push({ path, header: header !== "" });
      if (!core.up) throw new TypeError("Failed to fetch");
      if (!lets(new URL(path, location.href), header)) return new Response("{}", { status: 401 });
      return new Response("{}", { status: path.startsWith("/api/stream") ? 404 : 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  forget();
});

describe("the floor's socket opens by the cookie, with no credential in its address", () => {
  it.each<[string, string, () => void]>([
    ["signed in on the core's page, which set the cookie", "s3cret", () => void (document.cookie = `${PLAIN}=s3cret; path=/`)],
    ["a panel token pasted here", "s3cret", () => setToken("s3cret")],
    ["a panel token in base64", "ab+cd/ef==", () => setToken("ab+cd/ef==")],
    ["a panel token with other punctuation", "a:b@c!d&e", () => setToken("a:b@c!d&e")],
    ["a token stored by an older page, and no cookie", "s3cret", () => localStorage.setItem(PLAIN, "s3cret")],
    [
      "a base64 token whose cookie an older page wrote encoded",
      "ab+cd/ef==",
      () => {
        localStorage.setItem(PLAIN, "ab+cd/ef==");
        document.cookie = `${PLAIN}=${encodeURIComponent("ab+cd/ef==")}; path=/`;
      },
    ],
  ])("%s", async (_name, credential, before) => {
    core.credential = credential;
    before();
    adoptStoredToken();
    const floor = startFloorSocket(new QueryClient());
    await wait(60_000);
    expect(useLive.getState().floor).toBe("live");
    expect(named()).toEqual([null]);
    expect(asked).toEqual([]);
    floor.close();
  });

  it("a cookie that ran out while the page was open is made again before the socket reopens", async () => {
    setToken("s3cret");
    const floor = startFloorSocket(new QueryClient());
    await wait(100);
    document.cookie = `${PLAIN}=; path=/; max-age=0`;
    floors()[0]!.drop();
    await wait(5_000);
    expect(useLive.getState().floor).toBe("live");
    expect(named()).toEqual([null, null]);
    floor.close();
  });
});

describe("where the server cannot take the cookie, the floor's socket still opens", () => {
  const cases: [string, string, () => void][] = [
    [
      "a sibling host set a second cookie of the same name",
      "s3cret",
      () => {
        setToken("s3cret");
        document.cookie = `${PLAIN}=theirs; path=/; Domain=example.test`;
      },
    ],
    [
      "the page and the server do not agree on TLS, so the server looks for the cookie's other name",
      "s3cret",
      () => {
        setToken("s3cret");
        core.cookie = "__Host-beeverforge_token";
      },
    ],
  ];

  it.each(cases)("%s", async (_name, credential, before) => {
    core.credential = credential;
    before();
    adoptStoredToken();
    const floor = startFloorSocket(new QueryClient());
    await wait(5_000);
    expect(useLive.getState().floor).toBe("live");
    expect(named(), "the cookie is tried first").toEqual([null, credential]);
    expect(asked[0], "and the server asked what it takes").toEqual({ path: "/api/stream", header: false });
    floor.close();
  });

  it("and the cookie is tried first each time it opens again", async () => {
    setToken("s3cret");
    core.cookie = "__Host-beeverforge_token";
    const floor = startFloorSocket(new QueryClient());
    await wait(5_000);
    expect(named()).toEqual([null, "s3cret"]);
    core.cookie = PLAIN;
    floors().at(-1)!.drop();
    await wait(10_000);
    expect(useLive.getState().floor).toBe("live");
    expect(named()).toEqual([null, "s3cret", null]);
    floor.close();
  });
});

describe("the floor's socket never names the credential in its address", () => {
  const everyOpening = async () => {
    const floor = startFloorSocket(new QueryClient());
    await wait(10 * 60_000);
    floor.close();
    return named();
  };

  it("when the server is not there", async () => {
    setToken("s3cret");
    core.up = false;
    const openings = await everyOpening();
    expect(openings.length).toBeGreaterThan(2);
    expect(new Set(openings)).toEqual(new Set([null]));
  });

  it("when the server refuses the credential itself", async () => {
    setToken("an-old-one");
    const openings = await everyOpening();
    expect(openings.length).toBeGreaterThan(2);
    expect(new Set(openings)).toEqual(new Set([null]));
  });

  // The server reads that cookie before the address, so these opened no socket when the address named them.
  it.each(["semi;colon", "50%off", "sp ace"])("when no cookie can hold the token (%s)", async (credential) => {
    core.credential = credential;
    setToken(credential);
    const openings = await everyOpening();
    expect(openings.length).toBeGreaterThan(2);
    expect(new Set(openings)).toEqual(new Set([null]));
  });

  it("when the server takes the cookie and something on the way refuses sockets", async () => {
    setToken("s3cret");
    vi.stubGlobal(
      "WebSocket",
      class extends Stream {
        constructor(url: string) {
          super(url);
          core.up = false;
          queueMicrotask(() => (core.up = true));
        }
      },
    );
    const openings = await everyOpening();
    expect(openings.length).toBeGreaterThan(2);
    expect(new Set(openings)).toEqual(new Set([null]));
  });

  it("when a connection that was open drops", async () => {
    setToken("s3cret");
    const floor = startFloorSocket(new QueryClient());
    await wait(100);
    floors()[0]!.drop();
    await wait(5_000);
    expect(named()).toEqual([null, null]);
    expect(asked, "and nothing is asked").toEqual([]);
    floor.close();
  });
});

it("no stream of the page names the credential in its address", async () => {
  setToken("s3cret");
  const wrapper = ({ children }: { children: ReactNode }) => <WordsContext.Provider value={WORDS}>{children}</WordsContext.Provider>;
  const stop = startEngineStream(new QueryClient(), "ended");
  const floor = startFloorSocket(new QueryClient());
  renderHook(() => useJobLog("acme", "7"), { wrapper });
  renderHook(() => useProductConversation("acme", false, "s1"), { wrapper });
  await wait(100);
  expect(Stream.all.map((s) => s.url.pathname).sort()).toEqual(["/api/jobs/acme/7/stream", "/api/product/stream", "/api/stream", "/api/temporal/stream"]);
  expect(Stream.all.map((s) => s.url.href).filter((href) => href.includes("s3cret"))).toEqual([]);
  stop();
  floor.close();
});
