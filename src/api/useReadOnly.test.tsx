// @vitest-environment jsdom
// Whether a board is only read: until the server has said what this person may do on it, and when who they
// are or what they may do could not be read, it is read only on no guess (#302, #330); once it answers,
// the board follows the answer. `features/board/BoardPage.test.tsx` holds what the page says of it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReadOnly } from "./useReadOnly";

const server = vi.hoisted(() => ({
  scopes: null as string[] | null,
  move: true,
  create: true,
  /** The addresses that fail, and those never answered. */
  fails: [] as string[],
  never: [] as string[],
}));
vi.mock("./http", async (original) => ({
  ...(await original<typeof import("./http")>()),
  get: async (path: string) => {
    if (server.fails.includes(path)) throw new Error("the registry is locked");
    if (server.never.includes(path)) return new Promise(() => undefined);
    if (path === "/api/v1/whoami") return { id: "t", scopes: server.scopes };
    if (path === "/api/v1/version") return { version: "1", reads: ["may"] };
    if (path === "/api/v1/may?project=acme") return { project: "acme", actions: { card_move: { allowed: server.move }, card_create: { allowed: server.create } } };
    throw new Error(`nothing answers ${path}`);
  },
}));
afterEach(() => {
  cleanup();
  Object.assign(server, { scopes: null, move: true, create: true, fails: [], never: [] });
});

const READS = ["/api/v1/whoami", "/api/v1/version", "/api/v1/may?project=acme"];
function read() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...renderHook(() => useReadOnly("acme"), { wrapper }) };
}
/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock: the
 *  stand-in answers in a few, so a slow machine passes no later request by. */
const settled = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });

describe("useReadOnly", () => {
  it.each(READS)("is read only while %s is being asked", async (path) => {
    server.never = [path];
    const { result } = read();
    await settled();
    expect(result.current).toBe(true);
  });

  it.each(READS)("is read only when %s could not be read, not a guess that it may write, and follows the server once it answers", async (path) => {
    server.fails = [path];
    const { client, result } = read();
    await waitFor(() => expect(client.getQueryCache().getAll().some((query) => query.state.status === "error")).toBe(true));
    await settled();
    expect(result.current).toBe(true);
    server.fails = [];
    await act(() => client.refetchQueries({ type: "active" }));
    await waitFor(() => expect(result.current).toBe(false));
  });

  it.each([
    [true, true, false],
    [true, false, false],
    [false, true, false],
    [false, false, true],
  ])("with moving a card allowed %s and creating one %s, read only is %s", async (move, create, readOnly) => {
    Object.assign(server, { move, create });
    const { client, result } = read();
    await waitFor(() => expect(client.getQueriesData({ queryKey: ["may", "acme"] }).some(([, answer]) => answer)).toBe(true));
    expect(result.current).toBe(readOnly);
  });

  it("is read only for a credential for the product area alone", async () => {
    server.scopes = ["product"];
    const { client, result } = read();
    await waitFor(() => expect(client.getQueryState(["whoami"])?.status).toBe("success"));
    await settled();
    expect(result.current).toBe(true);
  });
});
