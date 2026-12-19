// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#269. The core's tests/test_the_panel_is_a_chat.py:
// test_the_product_page_boots_as_the_product_page_for_an_operator_too. The product room polls
// nothing on the floor's behalf: the tech lead's narration, which has no stream of its own, is
// asked on a 30 s clock on the floor's pages and on none in the product room. What the engine
// stream moves still asks for it again (`engine.ts`), in either.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../api/queries";
import { Narration } from "./Narration";

const server = vi.hoisted(() => ({ reads: 0 }));
vi.mock("../api/http", async (original) => ({
  ...(await original<typeof import("../api/http")>()),
  get: async (path: string) => {
    if (path !== "/api/v1/coordinator/messages") throw new Error(`unexpected read ${path}`);
    server.reads += 1;
    return [];
  },
}));

let client: QueryClient;
const open = async (clock: boolean) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Narration clock={clock} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(server.reads).toBe(1));
};

beforeEach(() => {
  server.reads = 0;
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the tech lead's narration", () => {
  it("is read again every 30 seconds on the floor's pages", async () => {
    await open(true);
    await act(() => vi.advanceTimersByTimeAsync(95_000));
    expect(server.reads).toBeGreaterThanOrEqual(3);
  });

  it("is read on no clock in the product room, five minutes on", async () => {
    await open(false);
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(server.reads).toBe(1);
  });

  it("is still read again when the engine stream moves something, in the product room too", async () => {
    await open(false);
    await act(() => client.invalidateQueries({ queryKey: keys.coordinator }));
    await waitFor(() => expect(server.reads).toBe(2));
  });
});
