// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#247. The page opens only once the server has said who this is, and
// the browser would wait minutes on a request lost on its way: on Windows CI a `whoami` was never
// answered and the page sat on its skeleton. The read is given up and asked again, and a `whoami`
// that never answers ends as one that failed, which the page says (#456). These run the
// panel's own request and retry rules over a `fetch` that does not answer.
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "../app/queryClient";
import { WAITED_FOR_MS } from "./queries";
import { useScope } from "./scope";

type Answer = (signal: AbortSignal) => Promise<Response>;

const sent: string[] = [];
/** A request that is never answered: only whoever sent it can end it. */
const lost: Answer = (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
const product: Answer = async () => new Response(JSON.stringify({ id: "ana", scopes: ["product"] }));

/** `whoami`'s answers in the order its requests arrive; the last one answers every later request. */
function serve(...answers: Answer[]) {
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    sent.push(path);
    return (answers[sent.length - 1] ?? answers.at(-1)!)(init.signal!);
  });
}

function Probe() {
  const scope = useScope();
  return <p data-testid="scope">{scope.unread ? `unread, floor ${scope.floor}` : scope.known ? (scope.productOnly ? "product" : "unscoped") : "unknown"}</p>;
}

const open = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>,
  );
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const shown = () => screen.getByTestId("scope").textContent;

beforeEach(() => {
  sent.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a whoami that gets no answer", () => {
  it("is given up and asked again, and the second answer says who this is", async () => {
    serve(lost, product);
    open();
    await pass(WAITED_FOR_MS - 1);
    expect(sent).toEqual(["/api/v1/whoami"]);
    expect(shown()).toBe("unknown");
    // given up, then asked again after the panel's first retry delay
    await pass(1 + 800);
    expect(sent).toEqual(["/api/v1/whoami", "/api/v1/whoami"]);
    // the answer is read and drawn
    await pass(20);
    expect(shown()).toBe("product");
  });

  it("ends as a read that failed, which is no credential, after its last try, and stays so while it is asked again", async () => {
    serve(lost);
    open();
    // three tries of the limit each, with the panel's two retry delays between them
    await pass(3 * WAITED_FOR_MS + 800 + 1600 - 1);
    expect(shown()).toBe("unknown");
    await pass(20);
    expect(sent).toHaveLength(3);
    expect(shown()).toBe("unread, floor false");
    // Asked again, the query is pending with no error: that it failed is remembered, until an answer.
    act(() => void queryClient.refetchQueries({ queryKey: ["whoami"] }));
    await pass(WAITED_FOR_MS - 1);
    expect(sent).toHaveLength(4);
    expect(queryClient.getQueryState(["whoami"])?.status).toBe("pending");
    expect(shown()).toBe("unread, floor false");
  });

  it("follows the answer that comes after the failure", async () => {
    serve(lost, lost, lost, product);
    open();
    await pass(3 * WAITED_FOR_MS + 800 + 1600 + 20);
    expect(shown()).toBe("unread, floor false");
    act(() => void queryClient.refetchQueries({ queryKey: ["whoami"] }));
    await pass(20);
    expect(shown()).toBe("product");
  });
});
