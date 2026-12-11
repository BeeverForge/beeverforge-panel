// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#228. A refused read that names a sign-in page the browser must not
// go to is said, once however many reads were refused together, and the page stays where it is.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { request } from "../api/http";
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
