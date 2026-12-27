// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#372, held for #14. The core's tests/test_the_button_without_a_gate.py:
// "the page offers the button only where the row would accept it". A pull request no job is waiting
// on, on a forge this platform does not hold itself, has no Merge: the server says which with
// `can_merge_here`, and the panel offers the button on nothing else.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PullRequest } from "../../api/types";
import { PrDrawer } from "./PrDrawer";

const server = vi.hoisted(() => ({ pr: {} as unknown, merges: true }));

vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) =>
    path === "/api/v1/whoami"
      ? { id: "t", scopes: null }
      : path === "/api/v1/version"
        ? { version: "1", reads: ["may"] }
        : path.startsWith("/api/v1/may?")
          ? { project: "acme", actions: { pr_merge: { allowed: server.merges } } }
          : { board: true, pr: server.pr },
}));

const PR: PullRequest = { ref: "#12", state: "open", readable: true, body: "why", diff: "", events: [], refused: "", can_merge_here: true };

async function open(pr: PullRequest, merges = true) {
  Object.assign(server, { pr, merges });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PrDrawer project="acme" pr="12" onClose={() => {}} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Reviews" });
  // No Merge is also what is drawn until the server has said who may: wait until it has.
  await waitFor(() => expect(client.getQueriesData({ queryKey: ["may", "acme"] }).some(([, said]) => said)).toBe(true));
}
const merge = () => screen.queryByRole("button", { name: "Merge" });

afterEach(cleanup);

describe("the Merge on a pull request", () => {
  it("is offered where the server says it can be merged here", async () => {
    await open(PR);
    await waitFor(() => expect(merge()).not.toBeNull());
  });

  it("is not offered where the server says it cannot", async () => {
    await open({ ...PR, can_merge_here: false });
    expect(merge()).toBeNull();
  });

  it("is not offered when the server did not say, which is not a yes", async () => {
    await open({ ...PR, can_merge_here: undefined });
    expect(merge()).toBeNull();
  });

  it("is not offered to a person the server does not let merge", async () => {
    await open(PR, false);
    expect(merge()).toBeNull();
  });
});
