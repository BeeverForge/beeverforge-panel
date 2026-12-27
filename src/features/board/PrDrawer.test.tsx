// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#72. A pull request's drawer reads each part as the core sends it
// (`app._pr_detail`): its reviews as `event`, `body` and `at` (`forge/local.py::review_pr`); a part
// that could not be read (`null`) said apart from one that is empty; the forge's own words for a
// refused merge on a pull request that reads fine, after a merge this drawer pressed too; and one
// part that failed never hiding the others. The drawer is the real one; the server is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PullRequest } from "../../api/types";
import { mayDoAll } from "../../testing/mayDoAll";
import { PrDrawer } from "./PrDrawer";

const server = vi.hoisted(() => ({
  pr: {} as unknown,
  /** The read fails with this sentence. */
  fails: null as string | null,
  /** What a merge leaves on the pull request when the forge refuses it. */
  refusal: null as string | null,
  merges: 0,
}));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      // A pull request is asked for only once the server has said who this is (#456).
      if (path === "/api/v1/whoami") return { id: "t", scopes: null };
      if (path !== "/api/v1/board/acme?pr=12") throw new Error(`no stand-in for ${path}`);
      if (server.fails) throw new http.Refusal(500, { detail: server.fails });
      return { board: true, pr: server.pr };
    },
  };
});
vi.mock("../../api/actions", async (original) => {
  const http = await import("../../api/http");
  return {
    ...(await original<typeof import("../../api/actions")>()),
    act: async (name: string) => {
      if (name !== "pr_merge") throw new Error(`no stand-in for ${name}`);
      server.merges += 1;
      if (server.refusal) {
        server.pr = { ...(server.pr as PullRequest), refused: server.refusal };
        throw new http.Refusal(409, { ok: false, detail: "the merge was refused" });
      }
      return { ok: true, message: "merged" };
    },
  };
});

const READ_FINE: PullRequest = {
  ref: "12",
  state: "open",
  readable: true,
  body: "Closes #7 — export the report\n\n**Review:** rejected (score 58).",
  diff: "diff --git a/app.py b/app.py\n--- a/app.py\n+++ b/app.py\n@@ -1 +1 @@\n-old\n+new\n",
  events: [{ event: "request-changes", body: "It misses the empty case.\nAdd a test for it.", at: "2026-12-04T10:05:00Z" }],
  refused: "",
  can_merge_here: true,
};

function open(pr: PullRequest) {
  server.pr = pr;
  render(
    <QueryClientProvider client={mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
      <PrDrawer project="acme" pr="12" onClose={() => {}} />
    </QueryClientProvider>,
  );
  return screen.findByRole("heading", { name: "Reviews" });
}
const section = (name: string) => screen.getByRole("heading", { name }).closest("section")!;

beforeEach(() => {
  server.fails = null;
  server.refusal = null;
  server.merges = 0;
});
afterEach(cleanup);

describe("its name", () => {
  // The core answers `ref` as it was asked, without a `#` (`app._pr_detail`).
  it("is the number with its #", async () => {
    await open(READ_FINE);
    expect(screen.getByRole("dialog", { name: "Pull request #12" })).toBeTruthy();
  });
});

describe("the reviews", () => {
  it("show each verdict, what it said with its lines, and exactly when", async () => {
    await open(READ_FINE);
    const review = within(section("Reviews")).getByRole("listitem");
    expect(review.querySelector("b")?.textContent).toBe("request changes");
    expect(review.querySelector("time")?.getAttribute("dateTime")).toBe("2026-12-04T10:05:00Z");
    expect(review.querySelector("time")?.textContent).toMatch(/2026/);
    expect(review.querySelector("p")?.innerHTML.replaceAll("\n", "")).toBe("It misses the empty case.<br>Add a test for it.");
  });

  it("say when none is recorded", async () => {
    await open({ ...READ_FINE, events: [] });
    expect(section("Reviews").textContent).toBe("ReviewsNo review recorded on this pull request.");
  });

  it("say when they could not be read, which is not none recorded", async () => {
    await open({ ...READ_FINE, events: null });
    expect(section("Reviews").textContent).toBe("ReviewsThe reviews on this pull request could not be read — not the same as none recorded.");
  });
});

describe("the description", () => {
  it("is drawn as Markdown", async () => {
    await open(READ_FINE);
    expect(within(section("Description")).getByText("Review:").tagName).toBe("STRONG");
  });

  it("says when nobody wrote one", async () => {
    await open({ ...READ_FINE, body: "" });
    expect(section("Description").textContent).toBe("DescriptionNothing written.");
  });

  it("says when it could not be read, which is not one nobody wrote", async () => {
    await open({ ...READ_FINE, body: null });
    expect(section("Description").textContent).toBe("DescriptionThe description could not be read — not the same as one nobody wrote.");
  });
});

describe("the change", () => {
  it("is drawn line by line", async () => {
    await open(READ_FINE);
    expect(within(section("The change")).getByLabelText("The change").querySelector('[data-line="add"]')?.textContent).toBe("+new\n");
  });

  it("says when the pull request changes nothing", async () => {
    await open({ ...READ_FINE, diff: "" });
    expect(section("The change").textContent).toBe("The changeRead fine — this pull request changes nothing.");
  });

  it("says when it could not be read, which is not a change of nothing", async () => {
    await open({ ...READ_FINE, diff: null });
    expect(section("The change").textContent).toBe("The changeThe change could not be read — not the same as a pull request that changes nothing.");
  });
});

describe("a refused merge", () => {
  const GIT = "error: Your local changes to the following files would be overwritten by merge:\n\tapp.py\nPlease commit your changes or stash them before you merge.";

  it("is said in the forge's own words on a pull request that reads fine", async () => {
    await open({ ...READ_FINE, refused: GIT });
    expect(within(section("The forge refused the merge")).getByText(/would be overwritten by merge/).textContent).toBe(GIT);
    expect(screen.getByRole("heading", { name: "Description" })).toBeTruthy();
  });

  it("is said as soon as a merge pressed here is refused", async () => {
    server.refusal = GIT;
    await open(READ_FINE);
    expect(screen.queryByRole("heading", { name: "The forge refused the merge" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect(await screen.findByRole("heading", { name: "The forge refused the merge" })).toBeTruthy();
    expect(server.merges).toBe(1);
    expect(within(section("The forge refused the merge")).getByText(/app\.py/).textContent).toBe(GIT);
  });
});

describe("one part that failed", () => {
  it("hides none of the others: a state the forge did not answer", async () => {
    await open({ ...READ_FINE, state: "", readable: false, can_merge_here: false });
    expect(screen.getByText("Its state could not be read.")).toBeTruthy();
    expect(within(section("Description")).getByText("Review:")).toBeTruthy();
    expect(within(section("Reviews")).getByRole("listitem")).toBeTruthy();
    expect(within(section("The change")).getByLabelText("The change")).toBeTruthy();
  });

  it("hides none of the others: every part on its own", async () => {
    await open({ ...READ_FINE, body: null, events: null, diff: null, refused: "the forge said no" });
    for (const name of ["The forge refused the merge", "Description", "Reviews", "The change"]) expect(screen.getByRole("heading", { name })).toBeTruthy();
  });

  it("a pull request that could not be read at all says so, with the server's sentence", async () => {
    server.fails = "the forge did not answer";
    server.pr = READ_FINE;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PrDrawer project="acme" pr="12" onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/^This pull request could not be read\. the forge did not answer$/)).toBeTruthy();
  });
});
