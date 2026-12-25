// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#510. The page reads what needs a person right after an answer, and
// again when the engine's stream says the job moved. The stream looks every 2 s and says only what
// changed, so a job that is back at its gate before the next look says nothing, and a read answered
// while the answer was carried out stood: "Nothing needs you", beside a card asking for its merge.
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { jobKey, usePending } from "./pending";
import { useAnswer } from "./useAnswer";

vi.mock("../../api/actions", () => ({
  answerGate: async () => ({ ok: true, message: "It is reviewed again." }),
}));

const card = { project: "acme", issue: "7" };
const key = jobKey(card.project, card.issue);
/** What the server says needs a person, when it is asked. */
let asks: { project: string; issue: string; kind: string }[];
let reads: number;

function page() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>{children}</WordsContext.Provider>
    </QueryClientProvider>
  );
  return renderHook(() => ({ answer: useAnswer(), inbox: useQuery({ queryKey: keys.inbox, queryFn: async () => (reads++, asks) }) }), { wrapper }).result;
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  asks = [{ ...card, kind: "merge" }];
  reads = 0;
});
afterEach(() => {
  cleanup();
  usePending.setState({ byJob: {} });
  vi.useRealTimers();
});

it("asks again what needs a person when no frame ever said the job moved", async () => {
  const shown = page();
  await pass(10);
  asks = []; // The server asks for nothing while the answer is carried out,
  act(() => shown.current.answer.gate.mutate({ ...card, answer: "review" }));
  await pass(10);
  expect(shown.current.inbox.data).toEqual([]);
  asks = [{ ...card, kind: "merge" }]; // and the card is back at its gate before the stream looked.
  await pass(20_000);
  expect(usePending.getState().byJob[key], "the answer is still shown as travelling").toBeUndefined();
  expect(shown.current.inbox.data).toEqual(asks);
});

it("asks nothing more once a frame said it, and leaves a later answer to the same card alone", async () => {
  const shown = page();
  await pass(10);
  act(() => shown.current.answer.gate.mutate({ ...card, answer: "review" }));
  await pass(10);
  usePending.getState().clear(key); // What a frame that moves the job does (live/engine.ts).
  const before = reads;
  await pass(10_000);
  usePending.getState().start(key, "Merging");
  await pass(10_000);
  expect(usePending.getState().byJob[key]?.label, "the first answer's backstop ended the second").toBe("Merging");
  expect(reads).toBe(before);
});
