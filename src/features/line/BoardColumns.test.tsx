// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#260 (part of #82). A line's page asks the catalogued
// `project_board_columns` row for the project's board and draws every stage with its column, a
// stage no column is as "unmapped", and the pickup column, flagged when the board does not have it.
// The names it draws stay text. A refused read is said in the server's words and a failed one with
// its reason, never as an empty map; a project with no board says it has none. These are the last
// three cases of the core's tests/test_a_projects_board_columns_are_read_and_set_through_the_catalogue.py,
// which ran the old page's `paintBoardMap`. The page and its queries are the real ones; the server
// is a stand-in whose outcomes are shaped as the row's (`actions/catalog.py`).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refusal, Unreachable } from "../../api/http";
import { WordsContext } from "../../api/words";
import { mayDoAll } from "../../testing/may";
import { WORDS } from "../../testing/words";
import { LinePage } from "./LinePage";

const STAGES = ["backlog", "todo", "in_progress", "in_review", "needs_review", "needs_action", "done"];
const mapping = (columns: Record<string, string | null>) => Object.fromEntries(STAGES.map((k) => [k, columns[k] ?? null]));

const server = vi.hoisted(() => ({
  /** What each ask of the row answers, in turn; the last one repeats. A function throws. */
  answers: [] as (unknown | (() => never))[],
  asked: [] as unknown[],
}));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/projects") return [{ name: "acme", enabled: true }];
      if (path === "/api/v1/floor/acme") return { word: "Armed", clause: "nothing is running", level: "ok" };
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
      if (path.startsWith("/api/factory/")) return { harness: "Claude Code", single_agent: true };
      return [];
    },
    post: async (path: string, body: unknown) => {
      if (path !== "/api/act/project_board_columns") throw new Error(`unexpected ${path}`);
      server.asked.push(body);
      const answer = server.answers[Math.min(server.asked.length, server.answers.length) - 1];
      if (typeof answer === "function") return answer();
      return answer;
    },
  };
});
vi.mock("./TechLead", () => ({ TechLead: () => null }));

/** The row's outcome for a board it read. */
const read = (columns: Record<string, string | null>, pickup: string, onBoard: boolean) => ({
  ok: true,
  message: "acme: local board acme has 4 columns",
  data: { project: "acme", board: { kind: "local", address: "acme" }, columns: [], mapping: mapping(columns), pickup, pickup_on_board: onBoard, stages: STAGES },
});
/** The row's refusal, as `/api/act` sends it: the outcome, with `detail` mirroring `message`. */
const refusal = (status: number, code: string, message: string) => () => {
  throw new Refusal(status, { ok: false, code, message, detail: message, data: {} });
};

let client: QueryClient;

function open() {
  const root = createRootRoute({ component: Outlet });
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: LinePage });
  const router = createRouter({ routeTree: root.addChildren([line]), history: createMemoryHistory({ initialEntries: ["/p/acme"] }) });
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

const strip = () => screen.findByRole("region", { name: "Board columns" });
/** Each stage the strip draws, with what it says beside it. */
const rows = (region: HTMLElement) => [...region.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]);

beforeEach(() => {
  server.answers = [read({ backlog: "Backlog", todo: "TO-DO", in_progress: "Doing", done: "Done" }, "TO-DO", true)];
  server.asked = [];
  window.scrollTo = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  client.clear();
});

describe("a line's board columns", () => {
  it("are asked of the catalogue's row for this project, and every stage is drawn with its column or as unmapped", async () => {
    open();
    const region = await strip();
    await within(region).findByText("Doing");
    expect(server.asked).toEqual([{ params: { project: "acme" } }]);
    expect(rows(region)).toEqual([
      ["backlog", "Backlog"],
      ["todo", "TO-DO"],
      ["in progress", "Doing"],
      ["in review", "unmapped"],
      ["needs review", "unmapped"],
      ["needs action", "unmapped"],
      ["done", "Done"],
      ["pickup", "TO-DO"],
    ]);
    // What each stage is for is the server's sentence, on the stage.
    expect(within(region).getByText("todo").getAttribute("title")).toBe(WORDS.stages.get("todo"));
    expect(within(region).queryByText(/not a column of this board/)).toBeNull();
  });

  it("flag a pickup column the board does not have", async () => {
    server.answers = [read({ todo: "Ready" }, "TO-DO", false)];
    open();
    const region = await strip();
    const flag = await within(region).findByText("not a column of this board");
    expect(flag.parentElement!.textContent).toBe("TO-DOnot a column of this board");
    expect(rows(region).at(-1)).toEqual(["pickup", "TO-DOnot a column of this board"]);
  });

  it("draw the names a board gives as text", async () => {
    server.answers = [read({ todo: '<img src=x onerror="window.pwned=1">' }, "<b>Q</b>", true)];
    open();
    const region = await strip();
    expect(await within(region).findByText('<img src=x onerror="window.pwned=1">')).toBeTruthy();
    expect(within(region).getByText("<b>Q</b>")).toBeTruthy();
    expect(region.querySelector("img, b")).toBeNull();
  });

  it("say a refused read in the server's words, and draw no map", async () => {
    server.answers = [refusal(403, "denied", "reading a project's board is an administrator's — this credential is not one")];
    open();
    const region = await strip();
    expect(await within(region).findByText("reading a project's board is an administrator's — this credential is not one")).toBeTruthy();
    expect(region.querySelector("dt")).toBeNull();
    expect(within(region).queryByText("unmapped")).toBeNull();
  });

  it("say a board the row could not read in its words at once, with the command it names, and do not ask again", async () => {
    server.answers = [refusal(503, "unavailable", "acme's board could not be read, so its columns are not known. Run `beeverforge doctor acme` for what stopped the read.")];
    open();
    const region = await strip();
    const command = await within(region).findByText("beeverforge doctor acme");
    expect(command.tagName).toBe("CODE");
    expect(region.textContent).toContain("acme's board could not be read, so its columns are not known.");
    expect(region.querySelector("dt")).toBeNull();
    expect(server.asked).toHaveLength(1);
  });

  it("say a read that failed on its way, with why, and draw no map", async () => {
    server.answers = [
      () => {
        throw new Unreachable(new TypeError("Failed to fetch"));
      },
    ];
    open();
    const region = await strip();
    expect(await within(region).findByText(/^The board's columns could not be read — the panel could not reach its API/, {}, { timeout: 6000 })).toBeTruthy();
    expect(region.querySelector("dt")).toBeNull();
  }, 10_000);

  it("say a refusal no outcome carries as a read that failed, with what the API answered", async () => {
    // A proxy's own refusal, not the row's: no `ok: false`, and a status not asked again.
    server.answers = [
      () => {
        throw new Refusal(413, "Request Entity Too Large");
      },
    ];
    open();
    const region = await strip();
    expect(await within(region).findByText("The board's columns could not be read — the API answered 413")).toBeTruthy();
    expect(region.querySelector("dt")).toBeNull();
  });

  it("do not flag the pickup column when the row did not say whether the board has it", async () => {
    const answer = read({ todo: "TO-DO" }, "TO-DO", true);
    delete (answer.data as { pickup_on_board?: boolean }).pickup_on_board;
    server.answers = [answer];
    open();
    const region = await strip();
    await within(region).findByText("pickup");
    expect(within(region).queryByText("not a column of this board")).toBeNull();
  });

  it("are asked again when a gateway answered for the API, which sent no outcome", async () => {
    server.answers = [
      () => {
        throw new Refusal(502, "Bad Gateway");
      },
      read({ todo: "TO-DO" }, "TO-DO", true),
    ];
    open();
    const region = await strip();
    expect(await within(region).findByText("pickup", {}, { timeout: 4000 })).toBeTruthy();
    expect(server.asked).toHaveLength(2);
  });

  it("say a project with no board has none, in the server's words", async () => {
    server.answers = [{ ok: true, message: "acme has no board configured — its tickets are named directly", data: { project: "acme", board: null, columns: [], mapping: {}, pickup: null, pickup_on_board: false, stages: STAGES } }];
    open();
    const region = await strip();
    expect(await within(region).findByText("acme has no board configured — its tickets are named directly")).toBeTruthy();
    expect(region.querySelector("dt")).toBeNull();
  });

  it("name the command that maps them, for this project", async () => {
    open();
    const region = await strip();
    expect(region.textContent).toContain("beeverforge project set-board-columns acme todo=<column> …");
  });
});
