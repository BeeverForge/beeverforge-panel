// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#49. The floor's top bar links no page, so "Recently finished" is
// how a person reaches every run, however few there are.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { Shipped } from "./Shipped";

const server = vi.hoisted(() => ({ finished: 0 }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) =>
    path === "/api/v1/temporal/jobs"
      ? { jobs: Array.from({ length: server.finished }, (_, i) => ({ project: "acme", issue: String(i + 1), status: "completed" })) }
      : [],
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WordsContext.Provider value={WORDS}>
        <Shipped limit={2} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );

afterEach(cleanup);

describe("the floor's recently finished runs", () => {
  it.each([
    [0, "All runs"],
    [2, "All runs"],
    [3, "All 3 runs"],
  ])("with %i finished, link every run as “%s”", async (finished, name) => {
    server.finished = finished;
    open();
    const link = await screen.findByRole("link", { name });
    expect(link.getAttribute("href")).toBe("/logs");
  });
});
