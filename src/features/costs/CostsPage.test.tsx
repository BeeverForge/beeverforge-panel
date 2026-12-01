// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#49. A line's costs offer no row of every project: the top bar
// chooses the line. Spend outlives a removed line, so only those are linked from the page.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CostsPage } from "./CostsPage";

const server = vi.hoisted(() => ({ lines: ["acme", "borea"], spent: ["acme", "borea"] }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) =>
    path === "/api/v1/projects" ? server.lines.map((name) => ({ name })) : { project: "acme", projects: server.spent, runs: [], tasks: [] },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: ReactNode; params: { project: string } }) => <a href={`/p/${params.project}/costs`}>{children}</a>,
  useParams: () => ({ project: "acme" }),
}));

const open = async () => {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <CostsPage />
    </QueryClientProvider>,
  );
  await screen.findByRole("group", { name: "Filters" });
  await waitFor(() => expect(client.getQueryData(["projects"])).toBeDefined());
};

afterEach(cleanup);

describe("a line's costs", () => {
  it("link no other registered line", async () => {
    server.spent = ["acme", "borea"];
    await open();
    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(screen.queryByText(/no longer registered/)).toBeNull();
  });

  it("link the spend kept for a line that was removed", async () => {
    server.spent = ["acme", "borea", "gone"];
    await open();
    expect(await screen.findByText(/no longer registered/)).toBeTruthy();
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/p/gone/costs"]);
  });
});
