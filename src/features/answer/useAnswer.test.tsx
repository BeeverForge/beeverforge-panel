// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#510. The page reads what needs a person right after an answer, and
// again when the engine's stream says the job moved. The stream looks every 2 s and says only what
// changed, so a job that is back at its gate before the next look says nothing, and a read answered
// while the answer was carried out stood: "Nothing needs you", beside a card asking for its merge.
//
// #519. The same for a line's pickup: the sentence went on promising the next card beside a switch that
// was off, when the floor's answer was one from before the switch.
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { jobKey, usePending } from "./pending";
import { useAnswer, usePickup } from "./useAnswer";

/** The core's floor, as far as a switch goes: reads that arrive together share one read of the projects,
 *  which says what the registry held when it began (`_OneAtATime`, core `util/single_flight.py`). */
const core = vi.hoisted(() => ({
  enabled: true,
  reading: null as Promise<string> | null,
  floor() {
    const seen = core.enabled ? "Armed" : "Stopped";
    core.reading ??= new Promise<string>((answer) => setTimeout(() => answer(seen), 600)).finally(() => (core.reading = null));
    return core.reading;
  },
}));
vi.mock("../../api/actions", () => ({
  answerGate: async () => ({ ok: true, message: "It is reviewed again." }),
  setPickup: async (_project: string, enabled: boolean) => ((core.enabled = enabled), { ok: true, enabled }),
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

/** A line's page, as its switch and its sentence have it. `first` answers the page's first read. */
function line(first: () => Promise<string> = core.floor) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  let asked = 0;
  return renderHook(() => ({ pickup: usePickup(), floor: useQuery({ queryKey: keys.floor("acme"), queryFn: () => (asked++ ? core.floor() : first()) }) }), { wrapper }).result;
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  asks = [{ ...card, kind: "merge" }];
  reads = 0;
  core.enabled = true;
  core.reading = null;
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

it("says pickup is off when the first answer after the switch is from before it", async () => {
  const shown = line();
  await pass(1000);
  expect(shown.current.floor.data).toBe("Armed");
  void core.floor(); // Another page's read is on its way,
  await pass(200); // and the switch is pressed before it is answered.
  act(() => shown.current.pickup.mutate({ project: "acme", enabled: false }));
  await pass(700); // A read of its own would have been answered by now.
  expect(shown.current.floor.data, "the read after the switch did not join the one before it").toBe("Armed");
  await pass(600);
  expect(shown.current.floor.data).toBe("Stopped");
});

it("says pickup is off when the switch is pressed before the page has read the floor", async () => {
  // Read before the switch, and answered long after it.
  const shown = line(() => new Promise((answer) => setTimeout(() => answer("Armed"), 10_000)));
  await pass(200);
  act(() => shown.current.pickup.mutate({ project: "acme", enabled: false }));
  await pass(2000);
  expect(shown.current.floor.data).toBe("Stopped");
  await pass(10_000);
  expect(shown.current.floor.data, "the first read's answer was drawn over the newer one").toBe("Stopped");
});
