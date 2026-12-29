// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#49. A line's costs offer no row of every project: the top bar
// chooses the line. Spend outlives a removed line, so only those are linked from the page.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readWords, WordsContext, type Words } from "../../api/words";
import { READ, WORDS } from "../../testing/words";
import { CostsPage } from "./CostsPage";

const server = vi.hoisted(() => ({ lines: ["acme", "borea"], spent: ["acme", "borea"], runs: [] as Record<string, unknown>[], tasks: [] as Record<string, unknown>[], product: undefined as unknown, autonomy: undefined as unknown }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) =>
    path === "/api/v1/projects"
      ? server.lines.map((name) => ({ name }))
      : path === "/api/v1/whoami"
        ? { id: "ana", scopes: ["floor"] }
        : path === "/api/v1/messages/acme"
          ? { project: "acme", messages: [], pending: [{ token: "t1", text: "Merge #7?", ts: "2026-12-03T10:01:00Z", options: [] }], suggestion: null }
          : { project: "acme", projects: server.spent, runs: server.runs, tasks: server.tasks, product: server.product, autonomy: server.autonomy },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: ReactNode; params: { project: string } }) => <a href={`/p/${params.project}/costs`}>{children}</a>,
  useParams: () => ({ project: "acme" }),
}));

const open = async (words: Words = WORDS) => {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={words}>
        <CostsPage />
      </WordsContext.Provider>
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

  // BeeverForge/beeverforge-panel#264. The tech lead is a button away from a line's costs.
  it("offer the line's tech lead, with how many of its questions wait", async () => {
    await open();
    expect(await screen.findByRole("button", { name: "Tech lead 1 question waits on you" })).toBeTruthy();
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

// BeeverForge/beeverforge-panel#101. The knowledge-map A/B draws what the core's page drew: every
// figure per arm, the difference with both counts and which way it goes, the two measures as bars,
// and the notes on how to read it, on the page rather than behind a hover.
describe("the knowledge-map A/B", () => {
  const task = (ticket: string, knowledge: string | null, o: Record<string, unknown>): Record<string, unknown> => ({ ticket, title: `Card ${ticket}`, date: "2026-05-01", model: "m", harness: "h", knowledge, ...o });
  // Three tasks with the map, two without, one from before the A/B. The medians and means are
  // worked out by hand in the expectations below.
  const seed = (tasks = [
    task("1", "injected", { tokens: 100_000, input_tokens: 90_000, output_tokens: 10_000, cost_usd: 1, wall_s: 600, turns: 10 }),
    task("2", "injected", { tokens: 200_000, input_tokens: 170_000, output_tokens: 30_000, cost_usd: 2, wall_s: 1200, turns: 24 }),
    task("3", "injected", { tokens: 600_000, input_tokens: 500_000, output_tokens: 100_000, cost_usd: 6, wall_s: 1800, turns: 30 }),
    task("4", "off", { tokens: 250_000, input_tokens: 200_000, output_tokens: 50_000, cost_usd: 3.2, wall_s: 1000, turns: 15 }),
    task("5", "off", { tokens: 250_000, input_tokens: 220_000, output_tokens: 30_000, cost_usd: 3.2, wall_s: 1000, turns: 15 }),
    task("6", null, { tokens: 50_000, input_tokens: 40_000, output_tokens: 10_000, cost_usd: 0.4, wall_s: 300, turns: 8 }),
  ]) => {
    server.product = undefined;
    server.tasks = tasks;
    server.runs = tasks.map((t) => ({ ticket: t.ticket, date: t.date, model: "m", harness: "h", kind: "board", role: "executor", cost_usd: t.cost_usd }));
  };
  const section = () => screen.getByRole("region", { name: "Knowledge map — A/B" });
  const cells = (row: Element) => [...row.querySelectorAll("th,td")].map((c) => c.textContent);

  it("gives each arm its tasks, median and mean tokens, median input / output, cost, time and mean turns", async () => {
    seed();
    await open();
    expect(within(section()).getAllByRole("row").map(cells)).toEqual([
      ["Arm", "Tasks", "Median tokens", "Mean tokens", "Median input / output", "Median cost", "Median time", "Mean turns"],
      ["with map", "3", "200k", "300k", "170k / 30k", "$2.00", "20m 00s", "21.3"],
      ["without map", "2", "250k", "250k", "210k / 40k", "$3.20", "16m 40s", "15.0"],
    ]);
  });

  // On a narrow screen a table is wider than its box, and the arrow keys scroll only what has the focus.
  it("puts each table of the page in a named box the keyboard can reach and scroll", async () => {
    seed();
    server.runs.push({ ticket: "_product_answer_", date: "2026-05-01", model: "m", harness: "h", kind: "product", role: "product_answer", cost_usd: 0.04, input_tokens: 1000, output_tokens: 500 });
    await open();
    expect(screen.getAllByRole("table").map((table) => [table.parentElement!.getAttribute("role"), table.parentElement!.getAttribute("aria-label"), table.parentElement!.tabIndex]).sort()).toEqual([
      ["region", "Knowledge map table", 0],
      ["region", "Product spend table", 0],
      ["region", "Tasks table", 0],
    ]);
  });

  it("says the difference on medians for tokens, cost, time and turns, with both counts, lower or higher", async () => {
    seed();
    await open();
    const delta = within(section()).getByText(/^Medians with the map/).parentElement!;
    expect(delta.querySelector("p")!.textContent).toBe("Medians with the map (n = 3) against “without map” (n = 2):");
    expect([...delta.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["tokens 20.0% lower", "cost 37.5% lower", "time 20.0% higher", "turns 60.0% higher"]);
  });

  it("takes “map unavailable” as the control when no arm is off, and says a measure that did not move is the same", async () => {
    seed([
      task("1", "injected", { tokens: 100_000, cost_usd: 1, wall_s: 600, turns: 10 }),
      task("2", "unavailable", { tokens: 100_000, cost_usd: 2, wall_s: 600, turns: 20 }),
    ]);
    await open();
    const delta = within(section()).getByText(/^Medians with the map/).parentElement!;
    expect(delta.querySelector("p")!.textContent).toBe("Medians with the map (n = 1) against “map unavailable” (n = 1):");
    expect([...delta.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["tokens the same", "cost 50.0% lower", "time the same", "turns 50.0% lower"]);
  });

  it("says no difference with nothing to compare, and still says how to read the arm", async () => {
    seed([task("1", "injected", { tokens: 100_000, cost_usd: 1, turns: 10 })]);
    await open();
    expect(within(section()).queryByText(/^Medians with the map/)).toBeNull();
    expect(within(section()).getByText(/arithmetic, not a verdict/)).toBeTruthy();
  });

  it("draws median tokens and median cost per arm as bars, each on its own scale, with each arm's count", async () => {
    seed();
    await open();
    const bars = (title: string) =>
      [...within(section()).getByRole("heading", { name: title }).parentElement!.querySelectorAll("li")].map((li) => ({
        said: li.textContent,
        width: (li.querySelector("[aria-hidden] > span") as HTMLElement).style.width,
      }));
    expect(bars("Median tokens per task")).toEqual([
      { said: "with map200k n = 3", width: "80%" },
      { said: "without map250k n = 2", width: "100%" },
    ]);
    expect(bars("Median cost per task")).toEqual([
      { said: "with map$2.00 n = 3", width: "62.5%" },
      { said: "without map$3.20 n = 2", width: "100%" },
    ]);
  });

  it("says how to read it on the page: tokens first, what each arm means, one platform version, medians", async () => {
    seed();
    await open();
    const s = within(section());
    expect(s.getByText("Tokens are the primary measure").closest("p")!.textContent).toMatch(/tokens measure that directly/);
    // Each arm on screen is explained in the text, not only in a tooltip.
    const meanings = [...section().querySelectorAll("dt")].map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`);
    expect(meanings).toEqual(READ.knowledge_arms.slice(0, 2).map((a) => `${a.label}: ${a.what}`));
    expect(s.getByText(/the arm is chosen ticket by ticket, so the arms run on the same platform version/)).toBeTruthy();
    expect(s.getByText(/Compare medians, not only means/)).toBeTruthy();
  });

  it("says the tickets with no arm on their record apart, in the server's words, and why they are not comparable", async () => {
    seed();
    await open();
    const base = READ.knowledge_arms.find((a) => a.part === "baseline")!;
    expect(within(section()).getByText(base.label).closest("p")!.textContent).toBe(
      `${base.label}: 1 ticket · 50k median tokens · $0.40 median cost. ${base.what}. An order-of-magnitude reference, not comparable with the arms above: the oldest of these tickets were measured before review repairs began to be counted, so they look cheaper than they would have been.`,
    );
  });
});

// BeeverForge/beeverforge-panel#41. Which arms there are, what each is called, what it says and its part in the
// comparison are the server's (`knowledge_arms`). The names here are made up, so none can come from the page.
describe("the arms", () => {
  const arms = [
    { key: "half", label: "half a map", what: "Only the folders were listed", part: "control" },
    { key: "whole", label: "whole map", what: "Every file was listed", part: "treatment" },
    { key: "none", label: "no map", what: "Nothing was listed", part: "control" },
    { key: "lost", label: "nobody knows", what: "The record says nothing", part: "baseline" },
  ];
  const task = (ticket: string, knowledge: string) => ({ ticket, date: "2026-05-01", model: "m", harness: "h", knowledge, tokens: 1000 * Number(ticket), cost_usd: 1, wall_s: 60, turns: 1 });
  const seed = (...ran: string[]) => {
    server.product = undefined;
    server.tasks = ran.map((knowledge, i) => task(String(i + 1), knowledge));
    server.runs = server.tasks.map((t) => ({ ticket: t.ticket, date: t.date, model: "m", harness: "h", kind: "board", role: "executor", cost_usd: 1 }));
  };
  const section = () => within(screen.getByRole("region", { name: "Knowledge map — A/B" }));
  const column = (table: string, at: number) =>
    within(screen.getByRole("region", { name: table }))
      .getAllByRole("row")
      .slice(1)
      .map((r) => r.querySelectorAll("td")[at]!.textContent);
  const served = (knowledge_arms: typeof arms | undefined) => readWords({ ...READ, knowledge_arms });

  it("are named, explained and ordered by the server, in both tables", async () => {
    seed("none", "whole", "half", "");
    await open(served(arms));
    expect(column("Knowledge map table", 0)).toEqual(["half a map", "whole map", "no map"]);
    expect(column("Tasks table", 5).sort()).toEqual(["half a map", "no map", "nobody knows", "whole map"]);
    expect(within(screen.getByRole("region", { name: "Tasks table" })).getByText("no map").title).toBe("Nothing was listed");
    expect(section().getByText("Only the folders were listed")).toBeTruthy();
  });

  it("are compared by their parts: the treatment with the first control that has tickets", async () => {
    seed("whole", "none", "half");
    await open(served(arms));
    expect(section().getByText(/^Medians with the map/).textContent).toContain("against “half a map”");
    cleanup();
    seed("whole", "none");
    await open(served(arms));
    expect(section().getByText(/^Medians with the map/).textContent).toContain("against “no map”");
  });

  it("are filtered by the part that had the map", async () => {
    seed("whole", "none", "");
    await open(served(arms));
    fireEvent.change(screen.getByLabelText("Map"), { target: { value: "with" } });
    expect(column("Tasks table", 5)).toEqual(["whole map"]);
  });

  it("show one the server does not name as it is written, after those it names and in no comparison", async () => {
    seed("another", "whole");
    await open(served(arms));
    expect(column("Knowledge map table", 0)).toEqual(["whole map", "another"]);
    expect(section().queryByText(/^Medians with the map/)).toBeNull();
  });

  // A core up to 0.4.3 names no arm.
  it("are shown by their keys, and not compared, by a server that names none", async () => {
    seed("injected", "off", "");
    await open(served(undefined));
    expect(column("Knowledge map table", 0)).toEqual(["injected", "off"]);
    expect(column("Tasks table", 5).sort()).toEqual(["injected", "off", "—"].sort());
    expect(section().getByText(/The server does not say what these arms are/)).toBeTruthy();
    expect(section().queryByText(/^Medians with the map/)).toBeNull();
    expect(screen.queryByLabelText("Map")).toBeNull();
  });

  it("are an error by name when the server names one and leaves out its part", () => {
    expect(() => readWords({ ...READ, knowledge_arms: [{ ...arms[0]!, part: null }] })).toThrow("the part of arm half");
  });
});

// The core's tests/test_autonomy_is_read_from_the_record.py, row X2 of docs/PARITY.md (#101): the
// autonomy tiles are named in the server's words, and the page keeps no English of its own for them.
describe("the autonomy tiles", () => {
  afterEach(() => {
    server.autonomy = undefined;
  });
  const record = { readable: true, measured: 4, yield: 0.5, rework_rate: 1.25, before_the_record: ["3"], repair_depth: { "0": 2, "1": 2 }, park_reasons: {} };

  it("are named in the server's words", async () => {
    const labels = { yield: "integrados sem toque", rework: "passes de código por card", measured: "merges medidos", before: "antes do registro" };
    server.autonomy = { ...record, said: { labels: { title: "Autonomia", ...labels } } };
    await open();
    const block = screen.getByRole("heading", { name: "Autonomia" }).closest("section")!;
    expect([...block.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])).toEqual([
      [labels.yield, "50%"],
      [labels.rework, "1.25"],
      [labels.measured, "4"],
      [labels.before, "1"],
    ]);
  });

  it("say nothing of the page's own when the server names none", async () => {
    server.autonomy = { ...record, said: { labels: { title: "Autonomia" } } };
    await open();
    const block = screen.getByRole("heading", { name: "Autonomia" }).closest("section")!;
    // Everything the block says, its title aside, is a figure of the record.
    expect(block.textContent!.replace("Autonomia", "").match(/\p{L}+/gu) ?? []).toEqual([]);
  });
});
