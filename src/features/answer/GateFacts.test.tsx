// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#65. What stands beside Merge is the server's: the review's verdict
// in every state it can be in (a missing review and one that could not be read are not an approved
// one), every point it sent, the requester's acceptance wherever the ask is carried, and a preview
// that is up or the reason it is not current. Nothing is drawn for what the server did not say.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineJob, InboxItem } from "../../api/types";
import { acceptedOf } from "./gate";
import { GateFacts } from "./GateFacts";

const server = vi.hoisted(() => ({ asked: [] as string[], preview: null as unknown }));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params, search }: { children: ReactNode; params: { project: string }; search: Record<string, unknown> }) => (
    <a href={`/p/${params.project}/board`} data-search={JSON.stringify(search)}>
      {children}
    </a>
  ),
}));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    server.asked.push(path);
    if (server.preview === null) throw new Error("the preview could not be read");
    return server.preview;
  },
}));

const draw = (props: { need?: InboxItem; job?: EngineJob; atMerge?: boolean }) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GateFacts project="acme" issue="7" atMerge ground="page" {...props} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  server.asked.length = 0;
  server.preview = { live: false, stale: [] };
});
afterEach(cleanup);

describe("the review's verdict", () => {
  it.each([
    [{ level: "unknown", word: "No review", clause: "nothing reviewed this change — the gates are all there is" }],
    [{ level: "unknown", word: "Review unreadable", clause: "the engine did not answer — this is not the same as unreviewed" }],
    [{ level: "unknown", word: "Review out of date", clause: "the head moved, and nothing re-ran the reviewer", points: ["was: high: the deliverable is not reachable"] }],
    [{ level: "ok", word: "Review approved it", clause: "this platform's own reviewer approved the change (score 91)" }],
  ])("is said, in every state it can be in: %j", (review) => {
    draw({ need: { review } });
    expect(screen.getByText(review.word)).toBeTruthy();
    expect(screen.getByText(new RegExp(review.clause.replace(/[()]/g, "\\$&")))).toBeTruthy();
    expect(document.querySelector("[data-level]")?.getAttribute("data-level")).toBe(review.level);
  });

  it("carries every point, in the order the server sent them, and no list when it sent none", () => {
    const { unmount } = draw({ need: { review: { level: "warn", word: "Review rejected it", clause: "rejected", points: ["2 of 3 acceptance criteria are not met", "high: a finding", "gates failed: test"] } } });
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["2 of 3 acceptance criteria are not met", "high: a finding", "gates failed: test"]);
    unmount();
    draw({ need: { review: { level: "ok", word: "Review approved it", clause: "approved", points: [] } } });
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("is not drawn when there is no review at all, and nothing else is drawn either", () => {
    const { container } = draw({ need: { kind: "merge" }, atMerge: false });
    expect(container.textContent).toBe("");
  });
});

describe("the requester's acceptance", () => {
  it("is read from the inbox's item, or from the job's own row when that is what is in hand", () => {
    expect(acceptedOf({ accepted: { said: "from the inbox" } }, { accepted: { said: "from the job" } })?.said).toBe("from the inbox");
    expect(acceptedOf(undefined, { accepted: { said: "from the job" } })?.said).toBe("from the job");
    expect(acceptedOf({ accepted: {} }, undefined)).toBeNull();
    expect(acceptedOf(undefined, undefined)).toBeNull();
  });

  it("is a warning only when what was accepted is not the head now", () => {
    const { unmount } = draw({ job: { accepted: { said: "Ana accepted it on an older head", current: false } }, atMerge: false });
    expect(screen.getByText("Ana accepted it on an older head").closest("[data-accepted]")?.getAttribute("data-tone")).toBe("warn");
    unmount();
    for (const current of [true, null]) {
      const again = draw({ job: { accepted: { said: "Ana accepted it", current } }, atMerge: false });
      expect(screen.getByText("Ana accepted it").closest("[data-accepted]")?.getAttribute("data-tone")).toBeNull();
      again.unmount();
    }
  });
});

describe("the preview at a gate", () => {
  it("is up, with the way to it", async () => {
    server.preview = { live: true, stale: [] };
    draw({});
    expect(await screen.findByText(/Preview up/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "open it from the card" }).getAttribute("data-search")).toBe(JSON.stringify({ card: "7", preview: true }));
  });

  it("is stale, for the first reason the server gives, with all of them on hover", async () => {
    server.preview = { live: true, stale: ["the head moved", "the base moved"] };
    draw({});
    const said = await screen.findByText("Preview stale — the head moved");
    expect(said.title).toBe("the head moved the base moved");
    expect(screen.queryByText(/Preview up/)).toBeNull();
  });

  it("gives the reason it is stale whether or not anything is running: the reason is about the head", async () => {
    server.preview = { live: false, stale: ["the head moved"] };
    draw({});
    expect(await screen.findByText("Preview stale — the head moved")).toBeTruthy();
    expect(screen.queryByText(/Preview up/)).toBeNull();
  });

  it("says nothing when it is neither up nor stale, when its read failed, and where Merge is not on offer", async () => {
    server.preview = { live: false, stale: [] };
    const first = draw({});
    await waitFor(() => expect(server.asked).toHaveLength(1));
    expect(first.container.textContent).toBe("");
    first.unmount();
    server.preview = null;
    const failed = draw({});
    await waitFor(() => expect(server.asked).toHaveLength(2));
    expect(failed.container.textContent).toBe("");
    failed.unmount();
    server.asked.length = 0;
    draw({ atMerge: false });
    await new Promise((r) => setTimeout(r, 30));
    expect(server.asked).toEqual([]);
  });
});
// BeeverForge/beeverforge-panel#29. A person deciding can inspect the pull request beside Merge.
describe("the pull request", () => {
  it("is a link to what the server sent, beside the verdict", () => {
    draw({ need: { pr_url: "https://forge.example/acme/pull/7", review: { level: "ok", word: "Review approved it" } } });
    const link = screen.getByRole("link", { name: /Open the pull request/ });
    expect(link.getAttribute("href")).toBe("https://forge.example/acme/pull/7");
    expect(screen.getByText("Review approved it")).toBeTruthy();
  });

  it("is read from the job's own wait when the ask carries none", () => {
    draw({ job: { action: { kind: "merge_wait", pr_url: "https://forge.example/acme/pull/8" } } });
    expect(screen.getByRole("link", { name: /Open the pull request/ }).getAttribute("href")).toBe("https://forge.example/acme/pull/8");
  });

  it.each(["javascript:alert(1)", "not a url", "//evil.example/x", "relative/pull/1"])("is not linked when the reference %s cannot be read, and says so", (pr_url) => {
    draw({ need: { pr_url } });
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(/could not be read, so it cannot be opened from here/)).toBeTruthy();
  });

  it("is linked on this origin when the server sent a path of its own", () => {
    draw({ need: { pr_url: "/p/acme/pr/7" } });
    expect(screen.getByRole("link", { name: /Open the pull request/ }).getAttribute("href")).toBe(`${window.location.origin}/p/acme/pr/7`);
  });

  it("is not invented when the server sent none, or where Merge is not on offer", () => {
    draw({ need: { review: { level: "ok", word: "Review approved it" } } });
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();
    draw({ need: { pr_url: "https://forge.example/acme/pull/7" }, atMerge: false });
    expect(screen.queryByRole("link")).toBeNull();
  });
});
