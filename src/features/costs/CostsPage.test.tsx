// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#49. A line's costs offer no row of every project: the top bar
// chooses the line. Spend outlives a removed line, so only those are linked from the page.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CostsPage } from "./CostsPage";

const server = vi.hoisted(() => ({ lines: ["acme", "borea"], spent: ["acme", "borea"], runs: [] as Record<string, unknown>[], tasks: [] as Record<string, unknown>[], product: undefined as unknown }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) =>
    path === "/api/v1/projects" ? server.lines.map((name) => ({ name })) : { project: "acme", projects: server.spent, runs: server.runs, tasks: server.tasks, product: server.product },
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

// BeeverForge/beeverforge-panel#86 (core #605). A product-role call is a call, not a task: the
// server marks each run `board` or `product`, and the page counts, averages and filters by it.
describe("the product role's calls", () => {
  const run = (o: Record<string, unknown>) => ({ date: "2026-05-01", model: "m", harness: "h", cost_usd: 1, input_tokens: 0, output_tokens: 0, ...o });
  const said = { labels: { board: "board", product: "product owner — calls, not tasks", product_calls: "chamadas", product_kind: "tipo", product_cost: "custo", product_tokens: "tokens", product_avg: "custo médio / chamada" } };
  const seed = () => {
    server.tasks = [{ ticket: "7", date: "2026-05-01", cost_usd: 4, knowledge: "off" }];
    server.runs = [
      run({ ticket: "7", kind: "board", role: "executor", cost_usd: 3 }),
      run({ ticket: "7", kind: "board", role: "reviewer", cost_usd: 1 }),
      run({ ticket: "_product_answer_", kind: "product", role: "product_answer", cost_usd: 0.04, input_tokens: 1000, output_tokens: 500 }),
      run({ ticket: "_product_draft_", kind: "product", role: "product_draft", cost_usd: 0.02, input_tokens: 500, output_tokens: 0 }),
    ];
    server.product = { said };
  };
  const figure = (name: string) => screen.getByText(name, { selector: "dt" }).nextElementSibling?.textContent;

  it("counts one card and two calls as one task, averaging the board's cost over it", async () => {
    seed();
    await open();
    expect(figure("tasks")).toBe("1");
    expect(figure("per task")).toBe("$4.00");
    expect(figure("spent")).toBe("$4.06");
  });

  it("shows the total's two parts, in the server's words", async () => {
    seed();
    await open();
    expect(screen.getByText(/board \$4\.00 · product owner — calls, not tasks \$0\.06/)).toBeTruthy();
  });

  it("draws the product section: calls, cost, tokens, cost per call and a table by kind", async () => {
    seed();
    await open();
    const section = screen.getByRole("region", { name: said.labels.product });
    expect(within(section).getByText("chamadas", { selector: "dt" }).nextElementSibling?.textContent).toBe("2");
    expect(within(section).getByText("custo", { selector: "dt" }).nextElementSibling?.textContent).toBe("$0.06");
    expect(within(section).getByText("tokens", { selector: "dt" }).nextElementSibling?.textContent).toBe("2k");
    expect(within(section).getByText("custo médio / chamada", { selector: "dt" }).nextElementSibling?.textContent).toBe("$0.03");
    const rows = within(section).getAllByRole("row").map((r) => [...r.querySelectorAll("th,td")].map((c) => c.textContent));
    expect(rows).toEqual([
      ["tipo", "chamadas", "custo", "tokens"],
      ["product_answer", "1", "$0.04", "2k"],
      ["product_draft", "1", "$0.02", "500"],
    ]);
  });

  it("draws no section, and no split, for a project whose product role never ran", async () => {
    seed();
    server.runs = server.runs.filter((r) => r.kind === "board");
    await open();
    expect(screen.queryByRole("region", { name: said.labels.product })).toBeNull();
    expect(screen.queryByText(/board \$/)).toBeNull();
  });

  it("leaves the product spend in place when the map filter narrows the board", async () => {
    seed();
    await open();
    fireEvent.change(screen.getByLabelText("Map"), { target: { value: "with" } });
    expect(figure("tasks")).toBe("0");
    expect(figure("spent")).toBe("$0.06");
    expect(screen.getByRole("region", { name: said.labels.product })).toBeTruthy();
  });

  it("gives the section readable headings when the server sends no labels", async () => {
    seed();
    server.product = {};
    await open();
    const section = screen.getByRole("region", { name: "The product role" });
    for (const k of ["Calls", "Cost", "Tokens", "Cost per call"]) expect(within(section).getByText(k, { selector: "dt" })).toBeTruthy();
    expect(within(section).getAllByRole("row")[0]!.textContent).toBe("KindCallsCostTokens");
  });

  it("shows the server's own product totals when no filter is set, and the filtered sums when one is", async () => {
    seed();
    server.product = { said, calls: 9, cost_usd: 0.9, tokens: 5000, by_kind: { product_answer: { calls: 9, cost_usd: 0.9, tokens: 5000 } } };
    await open();
    const section = screen.getByRole("region", { name: said.labels.product });
    expect(within(section).getByText("chamadas", { selector: "dt" }).nextElementSibling?.textContent).toBe("9");
    expect(within(section).getByText("custo", { selector: "dt" }).nextElementSibling?.textContent).toBe("$0.90");
    expect(within(section).getByText("custo médio / chamada", { selector: "dt" }).nextElementSibling?.textContent).toBe("$0.10");
    expect(within(section).getAllByRole("row")[1]!.textContent).toBe("product_answer9$0.905k");
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-05-01" } });
    expect(within(screen.getByRole("region", { name: said.labels.product })).getByText("chamadas", { selector: "dt" }).nextElementSibling?.textContent).toBe("2");
  });
});

// The core's `test_the_panel_speaks_one_language.py` (#14): the map filter is one place a change of
// wording could break behaviour, since it compares the option's value, not its label. Each choice
// keeps the tasks of the arm the server writes (`injected`), or every other one.
describe("the map filter", () => {
  const run = (ticket: string) => ({ ticket, kind: "board", date: "2026-05-01", model: "m", harness: "h", role: "executor", cost_usd: 1 });
  const seed = () => {
    server.tasks = [
      { ticket: "7", date: "2026-05-01", cost_usd: 1, knowledge: "injected" },
      { ticket: "8", date: "2026-05-01", cost_usd: 1, knowledge: "off" },
      { ticket: "9", date: "2026-05-01", cost_usd: 1 },
    ];
    server.runs = ["7", "8", "9"].map(run);
    server.product = undefined;
  };
  const figure = (name: string) => screen.getByText(name, { selector: "dt" }).nextElementSibling?.textContent;
  const tickets = () =>
    within(screen.getByRole("heading", { name: /^Tasks — / }).closest("section")!)
      .getAllByRole("row")
      .slice(1)
      .map((r) => r.querySelector("td")?.textContent);

  it.each([
    ["with", "1", ["7"]],
    ["without", "2", ["8", "9"]],
  ])("keeps, for %s the map, the tasks of that arm", async (value, count, kept) => {
    seed();
    await open();
    expect(figure("tasks")).toBe("3");
    fireEvent.change(screen.getByLabelText("Map"), { target: { value } });
    expect(figure("tasks")).toBe(count);
    expect(tickets().map((t) => t?.replace(/^#/, "")).sort()).toEqual(kept);
  });
});