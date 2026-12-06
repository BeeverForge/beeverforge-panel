// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#132. The Cards tab says "being built" only for a card a job is
// running on; a card in In progress with nothing running says so, and a floor nobody could read
// claims neither.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobsRead } from "../../live/jobsRead";
import { ProductPage } from "./ProductPage";

const floor = vi.hoisted(() => ({ read: null as unknown }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) =>
    name === "product_board"
      ? {
          ok: true,
          message: "the board",
          data: {
            cards: [
              { ref: "9", title: "Nine", column: "In progress", started: true },
              { ref: "10", title: "Ten", column: "In progress", started: true },
              { ref: "11", title: "Eleven", column: "Backlog", started: false },
            ],
          },
        }
      : { ok: true, message: "", data: {} },
}));
vi.mock("../../live/jobsRead", async (original) => ({ ...(await original<typeof import("../../live/jobsRead")>()), useJobsRead: () => floor.read }));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ turns: [], presence: { state: "idle" }, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

const read = (state: JobsRead["state"], jobs: JobsRead["jobs"]): JobsRead => ({ state, jobs, at: 1, why: "", refused: false });
const card = async (ref: string) => (await screen.findByRole("button", { name: new RegExp(`#${ref} `) })).textContent ?? "";
function open() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProductPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  localStorage.setItem("bf.prod.tab", "board");
  Element.prototype.scrollTo = () => {};
});
afterEach(cleanup);

describe("a card in In progress", () => {
  it("is being built only where a job runs on it", async () => {
    floor.read = read("current", [{ project: "borea", issue: "10", status: "running" }]);
    open();
    expect(await card("10")).toContain("being built");
    expect(await card("9")).not.toContain("being built");
  });

  it("with nothing running says so, apart from a card being built", async () => {
    floor.read = read("current", [{ project: "borea", issue: "10", status: "running" }]);
    open();
    expect(await card("9")).toContain("no work running");
    expect(await card("10")).not.toContain("no work running");
    expect(await card("11")).not.toContain("no work running");
  });

  it("claims neither when the floor could not be read", async () => {
    floor.read = read("never", []);
    open();
    const text = await card("9");
    expect(text).not.toContain("being built");
    expect(text).not.toContain("no work running");
  });

  it("is not built by a job of another product", async () => {
    floor.read = read("current", [{ project: "ceres", issue: "9", status: "running" }]);
    open();
    expect(await card("9")).not.toContain("being built");
  });
});
