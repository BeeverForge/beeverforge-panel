// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PreviewRead } from "../../api/types";
import { Preview } from "./Preview";

const fixture = vi.hoisted(() => ({
  data: {} as PreviewRead,
  now: Date.UTC(2026, 0, 2, 12),
}));

vi.mock("../../api/queries", () => ({
  keys: { preview: (project: string, unit: string) => ["preview", project, unit] },
  q: {
    preview: (project: string, unit: string) => ({
      queryKey: ["preview", project, unit],
      queryFn: async () => fixture.data,
      staleTime: Infinity,
    }),
  },
}));
vi.mock("../../live/clock", async (original) => ({
  ...await original<typeof import("../../live/clock")>(),
  useNow: () => fixture.now,
}));

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
});

it("does not treat the starting sentence as a starting state", async () => {
  fixture.data = {
    state: "ended", live: false, starting: "Building the change", headline: "The preview ended",
    can_start: true,
  };
  render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByText("The preview ended")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Start it again" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Take it down" })).toBeNull();
});

it("shows a live preview's Unix-second timestamps as current times", async () => {
  fixture.data = {
    state: "live", live: true, starting: "Building the change", headline: "The change is running",
    started_at: fixture.now / 1000 - 120, expires_at: fixture.now / 1000 + 3600,
    services: [{ name: "web", url: "https://preview.example/", from_change: true }],
  };
  render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByRole("link", { name: "Try it" })).toBeTruthy();
  expect(screen.getByText(/started 2 minutes ago/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Take it down" })).toBeTruthy();
});

it.each([["PROJ-12", "12"], ["owner/repo#3", "3"]])("posts the verbs of %s to unit %s", async (ref, unit) => {
  const { previewUnit } = await import("./previewUnit");
  const { vi: v } = await import("vitest");
  const http = await import("../../api/http");
  const post = v.spyOn(http, "post").mockResolvedValue({ state: "starting", message: "" } as never);
  const { previewVerb } = await import("../../api/actions");
  for (const verb of ["start", "stop", "rebuild"] as const) await previewVerb("p", previewUnit(ref), verb);
  expect(post.mock.calls.map((c) => c[0])).toEqual(["start", "stop", "rebuild"].map((x) => `/api/preview/p/${unit}/${x}`));
  post.mockRestore();
});

it("shows no stray 0 when a live preview has no expiry time", async () => {
  fixture.data = {
    state: "live", live: true, starting: "", headline: "The change is running",
    started_at: 0, expires_at: 0,
    services: [{ name: "web", url: "https://preview.example/", from_change: true }],
  };
  const { container } = render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByRole("link", { name: "Try it" })).toBeTruthy();
  expect(container.textContent).not.toMatch(/0$/);
  expect(screen.queryByText(/up until/)).toBeNull();
});

// BeeverForge/beeverforge-panel#228. A service opens only at a web address; any other is said.
it.each(["javascript:alert(1)", "data:text/html,x", "//evil.example/"])("links no service at %s, says why, and offers no Try it", async (url) => {
  fixture.data = {
    state: "live", live: true, starting: "", headline: "The change is running",
    services: [{ name: "web", url, from_change: true }],
  };
  const { container } = render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByText("its address could not be read, so it cannot be opened from here")).toBeTruthy();
  expect(container.querySelectorAll("a")).toHaveLength(0);
});

it("tries the first service of the change that has a web address", async () => {
  fixture.data = {
    state: "live", live: true, starting: "", headline: "The change is running",
    services: [
      { name: "db", url: "https://db.preview.example/", from_change: false },
      { name: "bad", url: "javascript:alert(1)", from_change: true },
      { name: "web", url: "https://web.preview.example/", from_change: true },
    ],
  };
  render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect((await screen.findByRole("link", { name: "Try it" })).getAttribute("href")).toBe("https://web.preview.example/");
  expect(screen.getByRole("link", { name: "web.preview.example/" })).toBeTruthy();
});

it("shows no up-until line when a preview is not live", async () => {
  fixture.data = {
    state: "ended", live: false, starting: "", headline: "The preview ended",
    expires_at: fixture.now / 1000 + 3600, can_start: true,
  };
  render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByText("The preview ended")).toBeTruthy();
  expect(screen.queryByText(/up until/)).toBeNull();
});
