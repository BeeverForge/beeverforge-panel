// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#263. The tech lead's narration is announced once each, as it
// happens. The core numbers each project's narration on its own, so two projects use the same ids;
// a failure is announced as one. The feed is shaped as the core's `coordinator_messages` lists it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../api/queries";
import type { CoordinatorMessage } from "../api/types";
import { useToasts } from "../ui/toast";
import { Narration } from "./Narration";
import { newsOf, toneOf } from "./news";

const server = vi.hoisted(() => ({ feed: [] as unknown[], reads: 0 }));
vi.mock("../api/http", async (original) => ({
  ...(await original<typeof import("../api/http")>()),
  get: async (path: string) => {
    if (path !== "/api/v1/coordinator/messages") throw new Error(`unexpected read ${path}`);
    server.reads += 1;
    return server.feed;
  },
}));

const said = (project: string, id: number, text: string, kind = "pickup"): CoordinatorMessage => ({ project, id, text, kind });
let client: QueryClient;
const open = async (feed: CoordinatorMessage[]) => {
  server.feed = feed;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Narration />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(server.reads).toBe(1));
  // The page has the first list, and has taken it as the baseline, before anything is read again:
  // the cache tells its readers on the next tick.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
};
/** The feed read again, as a change on the engine or the slow timer asks for it. */
const readAgain = async (feed: CoordinatorMessage[]) => {
  const before = server.reads;
  server.feed = feed;
  await act(() => client.refetchQueries({ queryKey: keys.coordinator }));
  await waitFor(() => expect(server.reads).toBe(before + 1));
};
const announced = () => useToasts.getState().toasts.map((t) => [t.title, t.body, t.tone]);

beforeEach(() => {
  server.reads = 0;
  useToasts.setState({ toasts: [] });
});
afterEach(cleanup);

describe("what is announced", () => {
  const baseline = [said("atlas-docs", 1, "▶ Picking up #3"), said("atlas-docs", 2, "✅ #3 merged to main", "merge"), said("harbour-ledger", 1, "▶ Picking up #9")];

  it("is nothing that was said before the page opened", async () => {
    await open(baseline);
    await readAgain(baseline);
    expect(announced()).toEqual([]);
  });

  it("is each project's new narration, though another project used its id first", async () => {
    await open(baseline);
    await readAgain([...baseline, said("atlas-docs", 3, "▶ Picking up #4"), said("harbour-ledger", 2, "✅ #9 merged to main", "merge")]);
    await waitFor(() =>
      expect(announced()).toEqual([
        ["atlas-docs", "▶ Picking up #4", "info"],
        ["harbour-ledger", "✅ #9 merged to main", "info"],
      ]),
    );
  });

  it("is said once, however often the feed is read and whatever comes after it", async () => {
    await open(baseline);
    const next = [...baseline, said("harbour-ledger", 2, "✅ #9 merged to main", "merge")];
    await readAgain(next);
    await readAgain(next);
    await readAgain([...next, said("atlas-docs", 3, "▶ Picking up #4")]);
    await waitFor(() =>
      expect(announced()).toEqual([
        ["harbour-ledger", "✅ #9 merged to main", "info"],
        ["atlas-docs", "▶ Picking up #4", "info"],
      ]),
    );
  });

  it("is everything a project says once it is first heard of after the page opened", async () => {
    await open(baseline);
    await readAgain([...baseline, said("tidepool-mobile", 1, "▶ Picking up #1")]);
    await waitFor(() => expect(announced()).toEqual([["tidepool-mobile", "▶ Picking up #1", "info"]]));
  });

  it("is a failed deploy as an error, which stays until dismissed", async () => {
    await open(baseline);
    await readAgain([...baseline, said("harbour-ledger", 2, "✗ #9 production deploy failure", "deploy")]);
    await waitFor(() => expect(announced()).toEqual([["harbour-ledger", "✗ #9 production deploy failure", "alarm"]]));
  });
});

describe("the marks", () => {
  it("are the newest id of each project, and the first list is only the baseline", () => {
    const { marks, fresh } = newsOf([said("a", 4, "x"), said("a", 7, "y"), said("b", 2, "z")], null);
    expect(fresh).toEqual([]);
    expect([...marks]).toEqual([
      ["a", 7],
      ["b", 2],
    ]);
  });

  it("pass over a narration with no id, which cannot be told from the next", () => {
    const { marks } = newsOf([said("a", 1, "x")], null);
    expect(newsOf([said("a", 1, "x"), { project: "a", id: null, text: "no id", kind: "pickup" }], marks).fresh).toEqual([]);
  });
});

describe("how a narration is announced", () => {
  // In the core's words at the pinned core: `runtime/temporal/workflow.py` and `techlead/voice.py`.
  it.each([
    ["a deploy that failed", "alarm", said("p", 1, "✗ #12 production deploy failure", "deploy")],
    ["a deploy that timed out", "alarm", said("p", 1, "· #12 staging deploy timeout", "deploy")],
    ["a deploy that landed", "info", said("p", 1, "✓ #12 production deploy success", "deploy")],
    ["a job that stopped for a person", "alarm", said("p", 1, "⏸ #12 stopped and needs you", "needs_action")],
    ["a production release that did not complete", "alarm", said("p", 1, "❌ #12: the production release did not complete (timeout)", "needs_action")],
    ["a merge the review flagged", "warn", said("p", 1, "⚠️ #12 merged, but the review flagged it (score 61).", "review_finding")],
    ["a pickup", "info", said("p", 1, "▶ Picking up #12", "pickup")],
    ["a merge", "info", said("p", 1, "✅ #12 merged to main", "merge")],
    ["a pickup whose card's title says failure", "info", said("p", 1, "▶ Picking up #12 · Retry the failure email", "pickup")],
  ] as const)("tones %s as %s", (_what, tone, m) => {
    expect(toneOf(m)).toBe(tone);
  });
});
