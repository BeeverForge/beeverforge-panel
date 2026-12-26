// @vitest-environment jsdom
// #19: the tasks that went badly, from `/api/v1/tasks/`. What the server answers as `null` is said
// as not recorded, never as 0 or as fine; a store that would not answer, a deployment with no store,
// an older core and an empty list each say their own words.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Refusal } from "../../api/http";
import { TaskPage } from "./TaskPage";
import { tasksSearch } from "./search";
import { TasksDoor } from "./TasksDoor";
import { TasksPage } from "./TasksPage";

const server = vi.hoisted(() => ({ asked: [] as string[], answer: (_path: string): unknown => ({}) }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    server.asked.push(path);
    const answer = server.answer(path);
    if (answer instanceof Error) throw answer;
    return answer;
  },
}));

const ROW = {
  ref: "7", title: "Export the week", state: "on_hold", pr_url: null, repairs: 0, interventions: null, inconclusive_reviews: null,
  cost_usd: null, unpriced_passes: 2, last_recorded: "2026-05-01T10:00:00+00:00", why: [{ reason: "cost", said: "a sentence of the server's" }],
};
const LIST = {
  project: "acme", store: "read", since: "2026-04-01T00:00:00+00:00", until: "2026-05-01T00:00:00+00:00", tasks: [ROW], total: 1,
  in_window: 3, not_recorded: { repairs: 0, interventions: 2, inconclusive_reviews: 3, cost_usd: 1 }, next_cursor: "",
  said: { title: "acme, April", scope: "What the list covers.", not_recorded: "not recorded" },
};

async function open(path: string) {
  const root = createRootRoute({ component: Outlet });
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: Outlet });
  const costs = createRoute({ getParentRoute: () => line, path: "costs", component: () => <TasksDoor project="acme" /> });
  const list = createRoute({ getParentRoute: () => line, path: "costs/tasks", validateSearch: tasksSearch, component: TasksPage });
  const one = createRoute({ getParentRoute: () => line, path: "costs/tasks/$ref", validateSearch: tasksSearch, component: TaskPage });
  const board = createRoute({ getParentRoute: () => line, path: "board" });
  const logs = createRoute({ getParentRoute: () => line, path: "logs/$issue" });
  const router = createRouter({ routeTree: root.addChildren([line.addChildren([costs, list, one, board, logs])]), history: createMemoryHistory({ initialEntries: [path] }) });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(router.state.status).toBe("idle"));
  return router;
}

const figures = (within_: HTMLElement) => Object.fromEntries([...within_.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]));

afterEach(() => {
  cleanup();
  server.asked = [];
});

describe("the list", () => {
  it("says why in the server's words, and what nothing recorded as that, never as 0", async () => {
    server.answer = () => LIST;
    await open("/p/acme/costs/tasks");
    const task = (await screen.findByRole("link", { name: "#7 Export the week" })).closest("li")!;
    expect(task.textContent).toContain("a sentence of the server's");
    expect(figures(task)).toMatchObject({
      "Repair passes": "0",
      "A person stepped in": "not recorded",
      "Reviews that judged nothing": "not recorded",
      "Recorded cost": "not recorded (2 passes without a price, not in this figure)",
    });
    const covers = screen.getByRole("region", { name: "What this list covers" });
    expect(covers.textContent).toContain("1 shown of 1 listed; 3 with something recorded in the window.");
    expect(covers.textContent).toContain("whether a person stepped in: 2");
    expect(covers.textContent).toContain("reviews: 3");
    expect(covers.textContent).not.toContain("repair passes");
    expect(server.asked).toEqual(["/api/v1/tasks/acme"]);
  });

  it("asks the server for repeated repair and a window, and no cost read before a figure is named", async () => {
    server.answer = () => LIST;
    await open("/p/acme/costs/tasks");
    await screen.findByRole("list", { name: "Tasks" });
    fireEvent.change(screen.getByLabelText("Why it is listed", { selector: "select" }), { target: { value: "repeated" } });
    await waitFor(() => expect(server.asked.at(-1)).toBe("/api/v1/tasks/acme?reason=repair&min_repairs=2"));
    fireEvent.change(screen.getByLabelText("From (UTC)"), { target: { value: "2026-04-02" } });
    await waitFor(() => expect(server.asked.at(-1)).toBe("/api/v1/tasks/acme?since=2026-04-02T00%3A00%3A00Z&reason=repair&min_repairs=2"));
    const before = server.asked.length;
    fireEvent.change(screen.getByLabelText("Why it is listed", { selector: "select" }), { target: { value: "cost" } });
    await screen.findByText("Name the cost in US$ a task is listed from.");
    expect(server.asked.length).toBe(before);
    fireEvent.change(screen.getByLabelText("At least, in US$"), { target: { value: "5" } });
    await waitFor(() => expect(server.asked.at(-1)).toContain("reason=cost&min_cost=5"));
  });

  it("pages by the server's cursor, in the window the first page was read in", async () => {
    server.answer = (path) => (path.includes("cursor=1") ? { ...LIST, tasks: [{ ...ROW, ref: "8", title: "Another" }], total: 2 } : { ...LIST, total: 2, next_cursor: "1" });
    await open("/p/acme/costs/tasks");
    fireEvent.click(await screen.findByRole("button", { name: "Show more tasks" }));
    await screen.findByRole("link", { name: "#8 Another" });
    expect(screen.getByRole("link", { name: "#7 Export the week" })).toBeTruthy();
    const second = new URL(server.asked.at(-1)!, "http://panel").searchParams;
    expect(Object.fromEntries(second)).toEqual({ cursor: "1", since: LIST.since, until: LIST.until });
    expect(screen.queryByRole("button", { name: "Show more tasks" })).toBeNull();
  });

  it("says the next page could not be read, and keeps the tasks already listed", async () => {
    server.answer = (path) => (path.includes("cursor=1") ? new Refusal(503, { detail: "the store is busy" }) : { ...LIST, total: 2, next_cursor: "1" });
    await open("/p/acme/costs/tasks");
    fireEvent.click(await screen.findByRole("button", { name: "Show more tasks" }));
    await waitFor(() => expect(document.body.textContent).toContain("The next tasks could not be read — the store is busy"));
    expect(screen.getByRole("link", { name: "#7 Export the week" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show more tasks" })).toBeTruthy();
  });

  it.each([
    ["a store that would not answer", new Refusal(503, { detail: "could not read the metrics store" }), "The store could not be read, so tasks are unknown. could not read the metrics store"],
    ["an older core", new Refusal(404, { detail: "Not Found" }), "This server is older than the panel: it does not list tasks."],
    ["a project the server does not have", new Refusal(404, { detail: "no project named acme" }), "Tasks could not be read — no project named acme"],
  ])("says %s as that, not as an empty list", async (_what, error, said) => {
    server.answer = () => error;
    await open("/p/acme/costs/tasks");
    await waitFor(() => expect(document.body.textContent).toContain(said));
    expect(screen.queryByRole("list", { name: "Tasks" })).toBeNull();
  });

  it("says an empty window and a deployment with no store each in their own words", async () => {
    server.answer = () => ({ ...LIST, store: "none", tasks: [], total: 0, in_window: 0, said: { ...LIST.said, store: "No store is kept here." } });
    await open("/p/acme/costs/tasks");
    await screen.findByText("Nothing was recorded about any task in this window.");
    expect(screen.getByText("No store is kept here.")).toBeTruthy();
  });
});

describe("the way in from the costs", () => {
  it("is offered once the server answers the read", async () => {
    server.answer = () => LIST;
    await open("/p/acme/costs");
    expect((await screen.findByRole("link", { name: "Tasks that went badly" })).getAttribute("href")).toBe("/p/acme/costs/tasks");
  });

  it("stays when the store would not answer, so the page can say so", async () => {
    server.answer = () => new Refusal(503, { detail: "could not read the metrics store" });
    await open("/p/acme/costs");
    expect(await screen.findByRole("link", { name: "Tasks that went badly" })).toBeTruthy();
  });

  it("is not offered by a core without it", async () => {
    server.answer = () => new Refusal(404, { detail: "Not Found" });
    await open("/p/acme/costs");
    await waitFor(() => expect(server.asked.length).toBe(1));
    expect(screen.queryByRole("link", { name: "Tasks that went badly" })).toBeNull();
  });
});

const NO_CRITERIA = { recorded: false, id: null, version: null, hash: null, source: null, said: "No criteria were recorded." };
const TASK = {
  ...ROW, project: "acme", store: "read", why: [], journal: "read", acceptance: null, pr_url: "https://forge.example/pr/7",
  reviews: [
    { ts: null, verdict: "changes requested", inconclusive: false, findings_count: 1, cost_usd: null, criteria: { recorded: true, id: "review", version: "3", hash: "abc", source: "https://forge.example/rubric", said: "Recorded." },
      findings: [{ severity: "high", description: "A line is left out.", file: "a.py", line: 4 }] },
    { ts: null, verdict: "the review did not complete", inconclusive: true, findings_count: null, cost_usd: 0.1, criteria: NO_CRITERIA, findings: null },
  ],
  reviews_total: 2,
  gates: [{ ts: null, result: "tests: FAIL", command: null, exit_code: null }],
  gates_total: 51,
  parks: [], parks_total: null, attempts: [], attempts_total: 0,
  said: { not_recorded: "not recorded", acceptance: "No result per criterion.", criteria: "No criteria were recorded." },
};

describe("one task", () => {
  it.each([
    ["a card nothing is recorded about", new Refusal(404, { detail: "nothing is recorded about card 7" }), "Task records could not be read — nothing is recorded about card 7"],
    ["a store that would not answer", new Refusal(503, { detail: "could not read the metrics store" }), "The store could not be read, so task records are unknown. could not read the metrics store"],
  ])("says %s in its own words", async (_what, error, said) => {
    server.answer = () => error;
    await open("/p/acme/costs/tasks/7");
    await waitFor(() => expect(document.body.textContent).toContain(said));
    expect(screen.queryByRole("region", { name: "Attempts" })).toBeNull();
  });

  it("puts its table in a named box the keyboard can reach and scroll", async () => {
    const attempt = { ts: null, state: "merged", repair_passes: 1, review_rounds: 2, recoveries: 0, wall_s: 60, total_cost_usd: 1 };
    server.answer = () => ({ ...TASK, attempts: [attempt], attempts_total: 1 });
    await open("/p/acme/costs/tasks/7");
    const table = await screen.findByRole("table");
    expect(screen.getAllByRole("table")).toEqual([table]);
    expect(screen.getByRole("region", { name: "Attempts table" }).contains(table)).toBe(true);
    expect(screen.getByRole("region", { name: "Attempts table" }).tabIndex).toBe(0);
  });

  it("draws each review with its findings and the criteria that attempt recorded, and the links", async () => {
    server.answer = () => TASK;
    await open("/p/acme/costs/tasks/7");
    const reviews = await screen.findByRole("region", { name: "Reviews" });
    const [first, second] = [...reviews.querySelectorAll("ol > li")] as HTMLElement[];
    expect(first!.textContent).toContain("A line is left out.");
    expect(first!.textContent).toContain("a.py:4");
    expect(figures(first!)).toEqual({ Id: "review", Version: "3", Hash: "abc", Source: "https://forge.example/rubric" });
    expect(second!.textContent).toContain("judged nothing");
    expect(second!.textContent).toContain("findings: not recorded");
    expect(second!.textContent).toContain("Review criteria: No criteria were recorded.");
    expect(within(second!).queryByRole("definition")).toBeNull();
    expect(screen.getByRole("link", { name: "Pull request" }).getAttribute("href")).toBe("https://forge.example/pr/7");
    expect(screen.getByRole("link", { name: "Open the card" }).getAttribute("href")).toContain("/p/acme/board?card=");
    expect(screen.getByRole("link", { name: "Run log and journal" }).getAttribute("href")).toBe("/p/acme/logs/7");
    expect(screen.getByRole("region", { name: "Gates" }).textContent).toContain("The newest 1 of 51.");
    expect(screen.getByRole("region", { name: "Gates" }).textContent).toContain("command: not recorded · exit code: not recorded");
    expect(screen.getByRole("region", { name: "Parks" }).textContent).toContain("Parks: not recorded.");
    expect(screen.getByRole("region", { name: "Attempts" }).textContent).toContain("Attempts: not recorded.");
  });

  it("says a journal that could not be read in the server's words, not as no review and no failed gate", async () => {
    server.answer = () => ({ ...TASK, journal: "unreadable", reviews: [], reviews_total: null, gates: [], gates_total: null, said: { ...TASK.said, journal: "The journal could not be read." } });
    await open("/p/acme/costs/tasks/7");
    for (const name of ["Reviews", "Gates"]) expect((await screen.findByRole("region", { name })).textContent).toContain("The journal could not be read.");
    expect(screen.queryByText(/holds no/)).toBeNull();
  });
});
