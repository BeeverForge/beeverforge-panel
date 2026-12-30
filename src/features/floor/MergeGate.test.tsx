// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#65. A person deciding at a merge gate is told, beside Merge, what
// this platform's own review found (the verdict, the server's sentence and every point it sent),
// whether the requester has tried the change and accepted it (a warning when what they accepted is
// not the head now), and whether a preview of it is up or out of date: on the red plate, on a
// strip, and in the Needs you column. The floor, its cabinet and the column are the real ones; the
// server is a stand-in whose words are the core's own.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { mayDoAll } from "../../testing/may";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

const server = vi.hoisted(() => ({
  /** What `/api/v1/preview/{project}/{issue}` answers, by card; a missing one is a read that failed. */
  preview: {} as Record<string, unknown>,
  /** What the job says beside its merge, on both cards. */
  note: undefined as string | undefined,
  /** The run's own log, as the card on the cabinet reads it. */
  events: [] as unknown[],
}));

const REJECTED = {
  level: "warn",
  word: "Review rejected it",
  clause: "this platform's own reviewer rejected the change (score 58)",
  points: ["high: the deliverable is not reachable [src/providers/openai.py]", "gates failed: test, lint"],
};
const APPROVED = {
  level: "ok",
  word: "Review approved it",
  clause: "this platform's own reviewer approved the change (score 91)",
  points: ["the diff adds gate-suppressions [noqa] — confirm they are legitimate"],
};
const gateJob = (project: string, issue: string, title: string) => ({
  project,
  issue,
  title,
  run_id: `run-${issue}`,
  status: "running",
  state: "awaiting_your_merge",
  need: "merge",
  start_time: new Date(Date.now() - 2 * 3600_000 - 30_000).toISOString(),
  action: { kind: "merge_wait", pr_url: `https://forge.example/${project}/pull/${issue}`, auto: false },
  options: [
    { key: "merge", label: "Merge" },
    { key: "discard", label: "Discard" },
  ],
});

vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: server.events, link: "live" }) }));
vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/projects")
        return [
          { name: "acme", enabled: true },
          { name: "borea", enabled: true },
        ];
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: [gateJob("acme", "7", "Add a login"), gateJob("borea", "9", "Print the guide")] };
      if (path === "/api/v1/inbox")
        return [
          // The older ask is the red plate; the other waits as a strip.
          { project: "acme", issue: "7", title: "Add a login", kind: "merge", note: server.note, parked_at: "2026-12-03T09:00:00Z", review: REJECTED, accepted: { said: "Ana tried it and accepted it — on an older head than the pull request's", current: false }, options: [{ key: "merge", label: "Merge" }] },
          { project: "borea", issue: "9", title: "Print the guide", kind: "merge", note: server.note, parked_at: "2026-12-03T09:30:00Z", review: APPROVED, accepted: { said: "Bia tried it and accepted it", current: true }, options: [{ key: "merge", label: "Merge" }] },
        ];
      if (path.startsWith("/api/v1/preview/")) {
        const card = path.split("/").pop()!;
        if (!(card in server.preview)) throw new Error("the preview could not be read");
        return server.preview[card];
      }
      if (path.startsWith("/api/factory/")) return {};
      if (path.startsWith("/api/v1/floor")) return { word: "Needs you", clause: "two pull requests wait", level: "warn", per_project: {} };
      return [];
    },
  };
});

let client: QueryClient;

function open() {
  const root = createRootRoute({ component: Outlet });
  const floor = createRoute({ getParentRoute: () => root, path: "/", component: FloorPage });
  const router = createRouter({ routeTree: root.addChildren([floor]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

const plate = () => screen.findByRole("article", { name: /#7 needs you first/ });
const strip = () => screen.findByRole("article", { name: /#9 needs you: / });
const column = () => screen.findByRole("complementary", { name: /Needs you/ });

beforeEach(() => {
  server.events = [];
  server.note = undefined;
  server.preview = {
    "7": { live: true, state: "live", stale: ["the pull request moved to a newer head after it was built"] },
    "9": { live: true, state: "live", stale: [] },
  };
  window.scrollTo = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  cleanup();
  client.clear();
});

describe("the red plate at a merge gate", () => {
  it("shows the verdict word, the server's sentence and every point the review sent", async () => {
    open();
    const p = await plate();
    expect(within(p).getByText("Review rejected it")).toBeTruthy();
    expect(within(p).getByText(/this platform's own reviewer rejected the change \(score 58\)/)).toBeTruthy();
    const points = within(within(p).getByRole("list", { name: "What the review found" })).getAllByRole("listitem");
    expect(points.map((li) => li.textContent)).toEqual(["high: the deliverable is not reachable [src/providers/openai.py]", "gates failed: test, lint"]);
  });

  it("shows the requester's acceptance, as a warning when it was for an older head", async () => {
    open();
    const p = await plate();
    const said = within(p).getByText("Ana tried it and accepted it — on an older head than the pull request's");
    expect(said.closest("[data-accepted]")?.getAttribute("data-tone")).toBe("warn");
  });

  it("says the preview is stale, with the server's reason", async () => {
    open();
    const p = await plate();
    const stale = await within(p).findByText("Preview stale — the pull request moved to a newer head after it was built");
    expect(stale.closest("[data-preview]")?.getAttribute("data-preview")).toBe("stale");
  });
});

describe("a strip at a merge gate", () => {
  it("shows the verdict of a review that approved, the acceptance and the preview that is up", async () => {
    open();
    const s = await strip();
    expect(within(s).getByText("Review approved it")).toBeTruthy();
    expect(within(s).getByText("Bia tried it and accepted it").closest("[data-accepted]")?.getAttribute("data-tone")).toBeNull();
    const up = await within(s).findByText(/Preview up/);
    expect(up.closest("[data-preview]")?.getAttribute("data-preview")).toBe("up");
    // The real router builds the address: the card and its preview, on this line's board.
    const link = within(s).getByRole("link", { name: "open it from the card" });
    expect(link.getAttribute("href")).toMatch(/^\/p\/borea\/board\?/);
    // The router writes a card number as a JSON string, which the board route reads back as the number.
    expect(JSON.parse(new URL(link.getAttribute("href")!, "http://panel.test").searchParams.get("card")!)).toBe("9");
    expect(link.getAttribute("href")).toMatch(/preview=true/);
  });

  it("shows every point the review sent, as the plate does: the findings are not for the plate alone", async () => {
    open();
    const s = await strip();
    const points = within(within(s).getByRole("list", { name: "What the review found" })).getAllByRole("listitem");
    expect(points.map((li) => li.textContent)).toEqual(["the diff adds gate-suppressions [noqa] — confirm they are legitimate"]);
  });
});

// BeeverForge/beeverforge-panel#469. A check with no step and no log, which GitHub never started: the core quotes the
// check run's annotation in the sentence about it (`checks.advisory_note`), and the panel says that sentence whole.
describe("a check that never started, at a merge gate", () => {
  const LOCKED = "The job was not started because your account is locked due to a billing issue.";

  it("is said in the forge's words and is not called failing, on the plate, on a strip and in Needs you", async () => {
    server.note = `'gates' did not start ("${LOCKED}") and cannot stop this merge — advisory, so nothing is repaired for it`;
    open();
    for (const place of [await plate(), await strip(), await column()]) {
      await waitFor(() => expect(place.textContent).toContain(`'gates' did not start ("${LOCKED}")`));
      expect(place.textContent).toContain("cannot stop this merge");
      expect(place.textContent).not.toMatch(/failing/i);
    }
  });
});

describe("the Needs you column", () => {
  it("shows each ask's review, acceptance and preview", async () => {
    open();
    const col = await column();
    expect(await within(col).findByText("Review rejected it")).toBeTruthy();
    expect(await within(col).findByText("Review approved it")).toBeTruthy();
    expect(within(col).getAllByRole("list", { name: "What the review found" })).toHaveLength(2);
    expect(within(col).getByText("Ana tried it and accepted it — on an older head than the pull request's").closest("[data-accepted]")?.getAttribute("data-tone")).toBe("warn");
    expect(within(col).getByText("Bia tried it and accepted it").closest("[data-accepted]")?.getAttribute("data-tone")).toBeNull();
    expect(await within(col).findByText(/Preview stale — the pull request moved/)).toBeTruthy();
    expect(await within(col).findByText(/Preview up/)).toBeTruthy();
  });

  it("says nothing of a preview it could not read, and nothing of one that is not up", async () => {
    server.preview = { "7": { live: false, state: "none", stale: [] } };
    open();
    const col = await column();
    await waitFor(() => expect(client.getQueryState(["preview", "acme", "7"])?.status).toBe("success"));
    await waitFor(() => expect(client.getQueryState(["preview", "borea", "9"])?.status).toBe("error"));
    expect(within(col).queryByText(/Preview/)).toBeNull();
    // What was read is still said.
    expect(await within(col).findByText("Review rejected it")).toBeTruthy();
  });
});

describe("how long the card on the cabinet has been at it", () => {
  const total = async () => {
    const card = await screen.findByRole("article", { name: /^#7 Add a login, held / });
    return card.querySelector('[title="time since the run started"]')!.textContent;
  };

  it("is the age of the job when its run never started over", async () => {
    open();
    expect(await total()).toMatch(/^\/ 2h /);
  });

  it("restarts at the latest spec check", async () => {
    server.events = [
      { kind: "state", message: "spec_validation", ts: new Date(Date.now() - 7_000_000).toISOString() },
      { kind: "state", message: "spec_validation", ts: new Date(Date.now() - 200_000).toISOString() },
      { kind: "state", message: "awaiting_your_merge", ts: new Date(Date.now() - 60_000).toISOString() },
    ];
    open();
    expect(await total()).toMatch(/^\/ 3m /);
  });
});
