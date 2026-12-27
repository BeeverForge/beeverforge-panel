// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#43. The page waits for one read before it draws anything, and the
// browser itself would wait minutes on a request lost on its way. The read is given up, asked
// again and, while nothing answers, explained. These run the panel's own request and retry rules
// over a `fetch` that does not answer, with and without `AbortSignal.any`, which Chrome before 116
// and Safari before 17.4 do not have (#45).
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../api/queries";
import { useWords } from "../api/words";
import { READ } from "../testing/words";
import { queryClient } from "./queryClient";
import { WordsGate } from "./WordsGate";

type Answer = (signal: AbortSignal) => Promise<Response>;

const sent: AbortSignal[] = [];
/** A request that is never answered: only whoever sent it can end it. */
const lost: Answer = (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
const after =
  (ms: number): Answer =>
  () =>
    new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify(READ))), ms));

/** The answers in the order the requests arrive; the last one answers every later request. */
function serve(...answers: Answer[]) {
  vi.stubGlobal("fetch", (_path: string, init: RequestInit) => {
    sent.push(init.signal!);
    return (answers[sent.length - 1] ?? answers.at(-1)!)(init.signal!);
  });
}

function Page() {
  return <p>the floor of {useWords().brand}</p>;
}

const open = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <WordsGate>
        <Page />
      </WordsGate>
    </QueryClientProvider>,
  );
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const any = Object.getOwnPropertyDescriptor(AbortSignal, "any")!;

beforeEach(() => {
  sent.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(AbortSignal, "any", any);
});

describe("a read of the server's words that a gateway failed (#62)", () => {
  const gateway: Answer = async () => new Response(JSON.stringify({ detail: "the BeeverForge core did not answer in time: check its logs" }), { status: 504 });

  it("is explained at once with the gateway's sentence, asked again, and the page opens when the core answers", async () => {
    serve(gateway, gateway, after(0));
    open();
    await pass(100);
    // Asked again, not yet an error: the page still says why it has nothing.
    expect(sent).toHaveLength(1);
    expect(screen.getByRole("alert").textContent).toContain("the BeeverForge core did not answer in time: check its logs");
    expect(screen.queryByText(/the floor of/)).toBeNull();
    // 0.8 s, then 1.6 s: the third request is answered.
    await pass(2_700);
    expect(sent).toHaveLength(3);
    expect(screen.getByText("the floor of Acme Factory")).toBeTruthy();
  });

  it("keeps saying why through every try, not only after the last", async () => {
    serve(gateway);
    open();
    for (const asked of [1, 2, 3]) {
      await pass(asked === 1 ? 100 : asked === 2 ? 800 : 1_600);
      expect(sent).toHaveLength(asked);
      expect(screen.getByRole("alert").textContent).toContain("the BeeverForge core did not answer in time");
    }
  });
});

describe.each([
  { browser: "a current browser", older: false },
  { browser: "a browser without AbortSignal.any", older: true },
])("a read of the server's words that gets no answer, in $browser", ({ older }) => {
  beforeEach(() => {
    if (older) Reflect.deleteProperty(AbortSignal, "any");
    expect("any" in AbortSignal).toBe(!older);
  });

  it("is given up and asked again, and the page opens", async () => {
    serve(lost, after(0));
    open();
    await pass(7_900);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.aborted).toBe(false);
    await pass(1_100);
    expect(sent[0]!.aborted).toBe(true);
    expect(sent).toHaveLength(2);
    expect(screen.getByText("the floor of Acme Factory")).toBeTruthy();
  });

  it("is explained while the server stays silent, and asked for as long as it is", async () => {
    serve(lost);
    open();
    await pass(27_000);
    expect(sent).toHaveLength(3);
    expect(screen.getByRole("alert").textContent).toContain("the API did not answer in 8 seconds");
    await pass(5_000);
    expect(sent).toHaveLength(4);
    expect(screen.queryByText(/the floor of/)).toBeNull();
  });

  it("is not confused with a slow one: an answer in time is kept", async () => {
    serve(after(7_000));
    open();
    await pass(7_100);
    expect(screen.getByText("the floor of Acme Factory")).toBeTruthy();
    expect(sent).toHaveLength(1);
  });

  it("is dropped when the query that sent it is cancelled", async () => {
    serve(lost);
    open();
    await pass(100);
    expect(sent[0]!.aborted).toBe(false);
    await act(() => queryClient.cancelQueries({ queryKey: keys.vocabulary }));
    expect(sent[0]!.aborted).toBe(true);
  });
});
