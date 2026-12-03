// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#64. A line on the floor keeps no verdict from before the floor's
// newest read failed: what a line says of itself is the server's latest answer, or that it is
// unknown, and never the last good one held over a read that failed.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { useLines } from "./model";

const server = { floor: "ok" as "ok" | "fails" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const ARMED = { word: "Armed", short: "armed", level: "ok", cause: "armed", clause: "nothing is running", cmd: "" };

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>
    <WordsContext.Provider value={WORDS}>{children}</WordsContext.Provider>
  </QueryClientProvider>
);

beforeEach(() => {
  server.floor = "ok";
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/v1/projects") return json([{ name: "acme", enabled: true }]);
    if (path === "/api/v1/floor") return server.floor === "fails" ? json({ detail: "the floor store is locked" }, 500) : json({ word: "Armed", clause: "nothing is running", level: "ok", per_project: { acme: ARMED } });
    if (path === "/api/v1/temporal/jobs") return json({ connected: true, jobs: [] });
    if (path.startsWith("/api/factory/")) return json({});
    return json([]);
  });
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

describe("a line's verdict on the floor", () => {
  it("is the one the server gave for it", async () => {
    const { result } = renderHook(() => useLines(), { wrapper });
    await waitFor(() => expect(result.current.lines[0]?.verdict?.short).toBe("armed"));
  });

  it("is unknown, and not the one it had, once the floor's newest read failed", async () => {
    const { result } = renderHook(() => useLines(), { wrapper });
    await waitFor(() => expect(result.current.lines[0]?.verdict?.short).toBe("armed"));
    server.floor = "fails";
    await act(() => client.invalidateQueries({ queryKey: ["floor"] }));
    await waitFor(() => expect(result.current.lines[0]?.verdict).toMatchObject({ level: "unknown", short: "Unknown", clause: "the floor could not be read just now" }));
  });

  it("is the server's again once the floor answers", async () => {
    const { result } = renderHook(() => useLines(), { wrapper });
    await waitFor(() => expect(result.current.lines[0]?.verdict?.short).toBe("armed"));
    server.floor = "fails";
    await act(() => client.invalidateQueries({ queryKey: ["floor"] }));
    await waitFor(() => expect(result.current.lines[0]?.verdict?.level).toBe("unknown"));
    server.floor = "ok";
    await act(() => client.invalidateQueries({ queryKey: ["floor"] }));
    await waitFor(() => expect(result.current.lines[0]?.verdict?.short).toBe("armed"));
  });
});
