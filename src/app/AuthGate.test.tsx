// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#228. A refused read that names a sign-in page the browser must not
// go to is said, once however many reads were refused together, and the page stays where it is.
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { request } from "../api/http";
import { q, WHO_AGAIN_MS } from "../api/queries";
import { useToasts } from "../ui/toast";
import { AuthGate } from "./AuthGate";

const left = vi.hoisted(() => [] as string[]);
vi.mock("./signIn", async (original) => ({
  ...(await original<typeof import("./signIn")>()),
  leaveFor: (address: string) => void left.push(address),
}));

const SAID = "Sign-in — not opened";

beforeEach(() => {
  useToasts.setState({ toasts: [] });
  left.length = 0;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function refuseWith(login: string) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "unauthorized", login }), { status: 401, headers: { "content-type": "application/json" } })));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthGate>
        <p>the floor</p>
      </AuthGate>
    </QueryClientProvider>,
  );
}

it.each(["javascript:alert(1)", "data:text/html,x", "//evil.example/login"])("says once, and goes nowhere, when every refused read names %s", async (login) => {
  refuseWith(login);
  await Promise.allSettled(["/api/v1/projects", "/api/v1/inbox", "/api/v1/floor"].map((path) => request(path)));
  expect(useToasts.getState().toasts.filter((t) => t.title === SAID).map((t) => t.tone)).toEqual(["alarm"]);
  expect(left).toEqual([]);
  expect(screen.getByText("the floor")).toBeTruthy();
});

it("sends the browser to a sign-in page on this deployment, told where to come back to, and says nothing", async () => {
  refuseWith("/auth/login");
  await Promise.allSettled([request("/api/v1/projects")]);
  expect(left).toEqual([`${window.location.origin}/auth/login?next=${encodeURIComponent(window.location.pathname)}`]);
  expect(useToasts.getState().toasts.filter((t) => t.title === SAID)).toEqual([]);
});

// BeeverForge/beeverforge-panel#243 (part of #14), the core's tests/test_a_refusal_is_not_an_answer.py:
// test_a_burst_of_refusals_asks_WHO_once and test_it_asks_AGAIN_once_the_moment_has_passed. A page of
// parallel reads refused together asks `whoami` once, and a refusal after the moment has passed asks
// again. The gate, `request` and the query client are the real ones; `fetch` is the stand-in.
describe("a refused read asks who this browser is", () => {
  const WHOAMI = "/api/v1/whoami";
  let asked: string[];
  const whoamiAsks = () => asked.filter((path) => path === WHOAMI).length;
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const pause = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
  const refuseFive = () => Promise.allSettled([1, 2, 3, 4, 5].map((n) => request(`/api/v1/read-${n}`)));

  /** Who the server says this is takes a moment to answer, as a real one does: it is what a second ask cancels. */
  function Who() {
    const me = useQuery(q.whoami());
    return <p>{me.data ? `signed in as ${me.data.id}` : "asking"}</p>;
  }
  async function open() {
    asked = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        asked.push(path);
        if (path !== WHOAMI) return answer(403, { detail: "this credential may not read that" });
        await new Promise((r) => setTimeout(r, 40));
        return answer(200, { id: "tester", scopes: null });
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthGate>
          <Who />
        </AuthGate>
      </QueryClientProvider>,
    );
    await screen.findByText("signed in as tester");
    expect(whoamiAsks()).toBe(1);
  }

  it("asks once for five refusals that land together, and not again for the next one", async () => {
    await open();
    await refuseFive();
    await waitFor(() => expect(whoamiAsks()).toBe(2));
    // Past the read it started, which a second ask would have cancelled and started over.
    await pause(150);
    expect(whoamiAsks()).toBe(2);
    await Promise.allSettled([request("/api/v1/read-later")]);
    await pause(150);
    expect(whoamiAsks()).toBe(2);
  });

  it("asks again once the moment has passed", async () => {
    // Only the clock is moved: the reads and the waits in them run as they do.
    vi.useFakeTimers({ toFake: ["Date"] });
    await open();
    await refuseFive();
    await waitFor(() => expect(whoamiAsks()).toBe(2));
    await pause(150);
    vi.setSystemTime(Date.now() + WHO_AGAIN_MS + 1);
    await Promise.allSettled([request("/api/v1/read-after-the-moment")]);
    await waitFor(() => expect(whoamiAsks()).toBe(3));
  });
});
