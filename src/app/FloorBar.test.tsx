// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#81. The floor says why nothing moves and how to fix it: the command
// the server sent with its verdict (once), what the poller last did, the causes it demoted, the
// trackers' budget in each of its states, and, when the halves of the deployment run different
// builds, every half that differs with the commands that bring them together. The router, the shell
// and the queries are the real ones; each page is a stand-in, and the server one whose answers a
// test sets.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../api/queries";
import { WordsContext } from "../api/words";
import { LiveProvider } from "../live/LiveProvider";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

const ARMED = { word: "Armed", level: "ok", clause: "nothing is running", per_project: {} };

const server = vi.hoisted(() => ({
  floor: {} as Record<string, unknown>,
  /** The budget's answer, or the status of a refusal. */
  budget: {} as Record<string, unknown> | number,
  build: null as Record<string, unknown> | null,
  floorFails: false,
  scopes: null as string[] | null,
  /** What may be done on a line (`/api/v1/may`); a line it does not name could not be read. */
  may: {} as Record<string, Record<string, unknown>>,
  /** What was sent. */
  sent: [] as string[],
  /** What it refuses each of those with, if it does. */
  refuses: "",
  /** Every read asked, in order. */
  asked: [] as string[],
}));

vi.mock("../live/engine", () => ({ startEngineStream: () => () => {} }));
vi.mock("../live/floorSocket", () => ({ startFloorSocket: () => ({ follow: () => {}, close: () => {} }) }));
vi.mock("../api/http", async (original) => {
  const http = await original<typeof import("../api/http")>();
  return {
    ...http,
    post: async (path: string) => {
      server.sent.push(path);
      if (server.refuses) throw new http.Refusal(403, { detail: server.refuses });
      return { ok: true, message: "" };
    },
    get: async (path: string) => {
      server.asked.push(path);
      if (path === "/api/v1/version") return { version: "1", reads: ["may"] };
      if (path.startsWith("/api/v1/may?project=")) {
        const project = path.split("=")[1]!;
        if (!server.may[project]) throw new http.Refusal(500, { detail: "the grants could not be read" });
        return { project, card: null, roles: [], actions: server.may[project] };
      }
      if (path === "/api/v1/whoami") return { id: "tester", scopes: server.scopes, logout: null };
      // As the core's gate answers a product credential the floor's routes (`app._scope_of_path`).
      const productOnly = server.scopes?.includes("product") && !server.scopes.includes("floor");
      if (productOnly && (path === "/api/v1/temporal/jobs" || path === "/api/v1/floor")) throw new http.Refusal(403, { detail: "this credential may not read the floor" });
      if (path === "/api/v1/projects") return [{ name: "acme", enabled: true }];
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: [], build: server.build };
      if (path === "/api/v1/floor") {
        if (server.floorFails) throw new http.Refusal(500, { detail: "the floor store is locked" });
        return server.floor;
      }
      if (path === "/api/v1/budget") {
        if (typeof server.budget === "number") throw new http.Refusal(server.budget, { detail: server.budget === 403 ? "this credential may not read the budget" : "the budget store is locked" });
        return server.budget;
      }
      if (path.startsWith("/api/v1/board/")) return { board: true, columns: [], cards: [] };
      return [];
    },
  };
});

const page = vi.hoisted(() => (name: string) => () => <p data-testid="page">{name}</p>);
vi.mock("../features/floor/FloorPage", () => ({ FloorPage: page("floor") }));
vi.mock("../features/line/LinePage", () => ({ LinePage: page("line") }));
vi.mock("../features/board/BoardPage", () => ({ BoardPage: page("board") }));

let client: QueryClient;

function open(address: string) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [address] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <LiveProvider>
          <RouterProvider router={router} />
        </LiveProvider>
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

const frame = () => screen.getByRole("region", { name: "The floor" });
/** How many times the floor's frame writes `text`. */
const written = (text: string) => frame().textContent!.split(text).length - 1;
const askAgain = (key: readonly unknown[]) => act(async () => void (await client.refetchQueries({ queryKey: key })));

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
  server.asked = [];
  server.sent = [];
  server.refuses = "";
  server.may = {};
  server.floor = ARMED;
  server.budget = { summary: { state: "not_reported", kind: "local" }, rows: [] };
  server.build = { agree: true, stamp: "abc123", others: {} };
  server.floorFails = false;
  server.scopes = null;
});
afterEach(cleanup);

describe("the floor's verdict, beside its sentence", () => {
  const PROVE = "beeverforge box prove acme";

  it("gives the command that fixes what it names, and what the poller last did", async () => {
    server.floor = { ...ARMED, word: "Stopped", level: "err", clause: "the poller is paused, so nothing is picked up", cmd: "beeverforge schedule resume", meta: "the poller last fired 2 h ago" };
    open("/");
    await waitFor(() => expect(within(frame()).getByRole("heading").textContent).toBe("Stopped — the poller is paused, so nothing is picked up"));
    expect(within(frame()).getByText("beeverforge schedule resume").tagName).toBe("CODE");
    expect(within(frame()).getByText("the poller last fired 2 h ago")).toBeTruthy();
  });

  it("writes a command once where the sentence carries it, and draws its backticks as code", async () => {
    server.floor = { ...ARMED, word: "Stopped", level: "err", clause: `acme will be refused — run \`${PROVE}\``, cmd: PROVE };
    open("/");
    await waitFor(() => expect(within(frame()).getByRole("heading").textContent).toBe(`Stopped — acme will be refused — run ${PROVE}`));
    expect(written(PROVE)).toBe(1);
    expect(within(frame()).getByText(PROVE).tagName).toBe("CODE");
    expect(frame().textContent).not.toContain("`");
  });

  it("lists the factory's own causes it demoted, each with its command written once, and how many more", async () => {
    const PULL = "docker compose --env-file .env.compose pull";
    server.floor = {
      ...ARMED,
      also: [
        { level: "err", word: "Stopped", clause: "the poller is paused — no card in TO-DO will be picked up anywhere", cause: "poller_paused", project: "", cmd: "beeverforge schedule resume", pinned: false },
        { level: "unknown", word: "Unknown", clause: `this page was served by build a1b2c3d — run \`${PULL}\``, cause: "builds_disagree", project: "", cmd: PULL, pinned: false },
      ],
      also_more: 3,
    };
    open("/");
    const others = await screen.findByRole("list", { name: "Also true" });
    expect(frame().contains(others)).toBe(true);
    expect(within(others).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Also — the poller is paused — no card in TO-DO will be picked up anywhere beeverforge schedule resume",
      `Also — this page was served by build a1b2c3d — run ${PULL}`,
    ]);
    // The server's count is of causes of every kind, so it is said after all of them, not as more of these.
    const more = within(frame()).getByText("and 3 more");
    expect(others.contains(more)).toBe(false);
    expect(others.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(written(PULL)).toBe(1);
    expect(screen.queryByRole("list", { name: "Also on their lines" })).toBeNull();
  });

  // The user's floor of 2026-12-16: seven lines with pickup off and a held card, and the bar said
  // each line's sentence again above the rows that already say it. A line's cause is said on its
  // row; the bar names the line, under the server's word, and the link carries the sentence.
  it("names the lines its demoted causes belong to, under the server's word, without a sentence of their own", async () => {
    const off = (project: string) => `pickup for ${project} is off — a card in TO-DO will not be taken, whatever the engine is doing`;
    server.floor = {
      ...ARMED,
      word: "Stopped",
      level: "err",
      clause: off("acme"),
      also: [
        { level: "err", word: "Stopped", clause: "borea will be refused — the box was never proven", cause: "box_gate", project: "borea", cmd: "beeverforge box prove borea", pinned: true },
        { level: "err", word: "Stopped", clause: off("borea"), cause: "pickup_off", project: "borea", cmd: "", pinned: true },
        { level: "err", word: "Stopped", clause: off("cedar"), cause: "pickup_off", project: "cedar", cmd: "", pinned: true },
        { level: "warn", word: "Needs you", clause: "acme #7 — its pull request waits for your review and merge", cause: "needs_you", project: "acme", cmd: "", pinned: true },
        { level: "ok", word: "Working", clause: "dune #3 · Add a login", cause: "running", project: "dune", cmd: "", pinned: false },
      ],
      also_more: 2,
    };
    open("/");
    const lines = await screen.findByRole("list", { name: "Also on their lines" });
    expect(frame().contains(lines)).toBe(true);
    // Nothing of the factory's own was demoted, so there is no list of sentences at all.
    expect(screen.queryByRole("list", { name: "Also true" })).toBeNull();
    const stopped = within(lines).getByRole("list", { name: "Stopped" });
    expect(within(stopped).getAllByRole("link").map((a) => a.childNodes[0]!.textContent)).toEqual(["borea", "cedar"]);
    // A line two causes name is one link, carrying both of the server's sentences.
    expect(within(stopped).getByRole("link", { name: /^borea/ }).textContent).toBe(`borea — borea will be refused — the box was never proven — ${off("borea")}`);
    expect(within(stopped).getByRole("link", { name: /^cedar/ }).getAttribute("href")).toBe("/p/cedar");
    const needs = within(lines).getByRole("list", { name: "Needs you" });
    expect(within(needs).getByRole("link").getAttribute("href")).toBe("/p/acme");
    // Its command is the line's row's to give: the bar does not write it.
    expect(written("beeverforge box prove borea")).toBe(0);
    // A card that is moving is gold, as on the cabinet, told from the server's cause and not its word;
    // the others take the colour of their level.
    const tone = (word: string) => within(lines).getByText(word).closest("li")?.getAttribute("data-tone");
    expect([tone("Stopped"), tone("Needs you"), tone("Working")]).toEqual(["alarm", "alarm", "run"]);
    // The server's count of what it left out comes after the lines, and counts causes of every kind.
    expect(lines.compareDocumentPosition(within(frame()).getByText("and 2 more")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

// BeeverForge/beeverforge-panel#332. The server names the lines a press would turn on; who may press is its answer too.
describe("the buttons that turn a stopped line on", () => {
  const TURN_ON = { allowed: true };
  const turnOn = (name: string) => within(frame()).queryByRole("button", { name });

  beforeEach(() => {
    server.floor = {
      ...ARMED,
      word: "Stopped",
      level: "err",
      clause: "no line here takes a card",
      actions: ["acme", "borea", "cedar"].map((project) => ({ key: "enable", project, label: `Turn ${project} on` })),
    };
  });

  it("are drawn for the lines this person may turn on, and for no other", async () => {
    server.may = { acme: { enable: TURN_ON }, borea: { enable: { allowed: false, why: "not yours" } }, cedar: { scan: TURN_ON } };
    open("/");
    await waitFor(() => expect(turnOn("Turn acme on")).toBeTruthy());
    expect([turnOn("Turn borea on"), turnOn("Turn cedar on")]).toEqual([null, null]);
    act(() => turnOn("Turn acme on")!.click());
    await waitFor(() => expect(server.sent).toEqual(["/api/projects/acme/enabled"]));
  });

  // BeeverForge/beeverforge-panel#338.
  it("say what the server refused one with, also once the button has gone", async () => {
    server.may = { acme: { enable: TURN_ON }, borea: { enable: TURN_ON } };
    server.refuses = "ana no longer operates acme";
    open("/");
    await waitFor(() => expect(turnOn("Turn acme on")).toBeTruthy());
    act(() => turnOn("Turn acme on")!.click());
    await waitFor(() => expect(within(frame()).getByRole("alert").textContent).toBe(server.refuses));
    // Asked again, as `AuthGate` has it asked, the server says no.
    server.may.acme = { enable: { allowed: false, why: "not yours" } };
    await act(() => client.invalidateQueries({ queryKey: ["may", "acme"] }));
    await waitFor(() => expect(turnOn("Turn acme on")).toBeNull());
    expect(within(frame()).getByRole("alert").textContent).toBe(server.refuses);
    expect(turnOn("Turn borea on")).toBeTruthy();
  });

  it("are not drawn on a guess, which is said once above the page", async () => {
    open("/");
    expect(await screen.findByText(/^What you may do could not be read/)).toBeTruthy();
    expect(within(frame()).getByRole("heading").textContent).toContain("no line here takes a card");
    expect(within(frame()).queryByRole("button", { name: /^Turn/ })).toBeNull();
  });
});

describe("the floor's sentence, held to its first lines", () => {
  const NOTE =
    "the documents this card delivers are written, and nothing found that they meet every criterion: Review approved it, with flags — the reviewer approved the change (score 87), and left things a person should confirm";

  /** jsdom lays nothing out: a heading taller than it is shown is stated here. */
  function overflowing(on: boolean) {
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => (on ? 120 : 0) });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => (on ? 58 : 0) });
  }
  afterEach(() => {
    delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
    delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
  });

  it("holds a sentence longer than its lines, gives the rest a button away, and reads all of it", async () => {
    overflowing(true);
    server.floor = { ...ARMED, word: "Needs you", level: "warn", clause: `tar #263 — ${NOTE}` };
    open("/");
    await screen.findByRole("region", { name: "The floor" });
    const heading = await within(frame()).findByRole("heading", { level: 1 });
    await waitFor(() => expect(heading.textContent).toContain("tar #263"));
    // Held is a look, not a cut: the whole of the server's sentence is in the heading.
    expect(heading.textContent).toBe(`Needs you — tar #263 — ${NOTE}`);
    expect(heading.hasAttribute("data-held")).toBe(true);
    const whole = await within(frame()).findByRole("button", { name: "Show all" });
    expect(whole.getAttribute("aria-expanded")).toBe("false");
    expect(whole.getAttribute("aria-controls")).toBe(heading.id);
    await act(async () => whole.click());
    expect(heading.hasAttribute("data-held")).toBe(false);
    expect(within(frame()).getByRole("button", { name: "Show less" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("offers no button for a sentence that fits", async () => {
    overflowing(false);
    server.floor = { ...ARMED };
    open("/");
    await waitFor(() => expect(within(frame()).getByRole("heading").textContent).toBe("Armed — nothing is running"));
    expect(within(frame()).queryByRole("button", { name: "Show all" })).toBeNull();
  });
});

describe("the floor's lines by state", () => {
  const states = () => within(screen.getByRole("list", { name: "Lines by state" })).getAllByRole("listitem");

  it("counts the lines in each state in words, one tile for each line, and says none where none is an answer", async () => {
    server.floor = { ...ARMED, census: { working: 0, needs: 1, clock: 0, armed: 4, stopped: 7, unknown: 1, total: 13 } };
    open("/");
    await waitFor(() => expect(states().map((li) => li.textContent)).toEqual(["0 working", "1 need you", "4 armed", "7 stopped", "1 unknown"]));
    const tiles = (li: HTMLElement) => li.querySelectorAll("i:not([data-none])").length;
    expect(states().map(tiles)).toEqual([0, 1, 4, 7, 1]);
    // The tiles are a picture of the words beside them, not a second telling.
    for (const li of states()) expect(li.querySelector("[aria-hidden='true']")).toBeTruthy();
  });

  it("is not drawn when the server sent no census", async () => {
    server.floor = { ...ARMED, census: null };
    open("/");
    await waitFor(() => expect(within(frame()).getByRole("heading").textContent).toBe("Armed — nothing is running"));
    expect(screen.queryByRole("list", { name: "Lines by state" })).toBeNull();
  });
});

describe("the trackers' budget on the floor", () => {
  const budget = () => within(frame()).getByText(/^Tracker budget/);
  const at = (epoch: number) => new Date(epoch * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const RESET = 1_796_000_000;

  it.each([
    ["ok", { state: "ok", vendor: "github", resource: "core", remaining: 4812, limit: 5000 }, "Tracker budget: github core, 4812 of 5000 left"],
    ["low", { state: "low", vendor: "github", resource: "graphql", remaining: 12, limit: 5000, reset_epoch: RESET, reset_at: "14:20" }, `Tracker budget low: github graphql, 12 of 5000 left, refills at ${at(RESET)}`],
    ["unread", { state: "unread", kind: "github", error: "gh api rate_limit: exit 1" }, "Tracker budget could not be read on github — the poller scans without that safety net (gh api rate_limit: exit 1)"],
    ["not reported", { state: "not_reported", kind: "jira" }, "Tracker budget: not reported by jira"],
  ])("says a budget the server reports as %s", async (_state, summary, said) => {
    server.budget = { summary, rows: [summary] };
    open("/");
    await waitFor(() => expect(budget().textContent).toBe(said));
  });

  it.each([
    ["refused to this session", 403, "Tracker budget not shown — this session may not read it"],
    ["refused for want of a sign-in", 401, "Tracker budget not shown — this session may not read it"],
    ["not answered", 500, "Tracker budget not known — this page could not read it (the budget store is locked)"],
  ])("says a read %s as that, not as anything about the trackers", async (_how, status, said) => {
    server.budget = status;
    open("/");
    await waitFor(() => expect(budget().textContent).toBe(said));
  });

  it("does not repeat the numbers it had once the newest read failed", async () => {
    server.budget = { summary: { state: "ok", vendor: "github", resource: "core", remaining: 4812, limit: 5000 } };
    open("/");
    await waitFor(() => expect(budget().textContent).toContain("4812 of 5000 left"));
    server.budget = 500;
    await askAgain(keys.budget);
    await waitFor(() => expect(budget().textContent).toBe("Tracker budget not known — this page could not read it (the budget store is locked)"));
  });
});

describe("a deployment whose halves run different builds", () => {
  const PULL = "docker compose --env-file .env.compose pull && docker compose --env-file .env.compose up -d";
  const CHECKOUT = "from a checkout, rebuild from its own source instead: docker compose --env-file .env.compose --profile build up -d --build";
  const exact = (iso: string) => new Date(iso).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const split = {
    role: "panel",
    agree: false,
    stamp: "abc123",
    built_at: "2026-12-10T08:00:00Z",
    // The core lists every half that announced, by role, the matching ones too.
    others: { tracker: { stamp: "abc123", built_at: "2026-12-10T08:00:00Z" }, watcher: { stamp: "old777", built_at: "2026-12-01T09:30:00Z" }, worker: { stamp: "def456", built_at: "2026-12-09T17:45:00Z" } },
  };
  const verdict = { ...ARMED, word: "Unknown", level: "unknown", cause: "builds_disagree", clause: "this page was served by build abc123; the tracker is running a different one, so nothing here can be trusted", cmd: PULL, detail: CHECKOUT };
  const banner = () => screen.getByRole("alert");

  it("names every half that differs, with when each was built, and none that matches", async () => {
    server.build = split;
    server.floor = verdict;
    open("/");
    await waitFor(() => expect(banner().textContent).toContain("The API this page reads runs abc123"));
    const said = banner().textContent!;
    expect(said).toContain(`The API this page reads runs abc123, built ${exact(split.built_at)}`);
    expect(said).toContain(`the watcher runs old777, built ${exact("2026-12-01T09:30:00Z")}`);
    expect(said).toContain(`the worker runs def456, built ${exact("2026-12-09T17:45:00Z")}`);
    expect(said).not.toContain("tracker");
  });

  it("gives the commands that bring the halves together, in the server's words, and a way to reload", async () => {
    server.build = split;
    server.floor = verdict;
    open("/");
    await waitFor(() => expect(within(banner()).getByText(PULL).tagName).toBe("CODE"));
    expect(within(banner()).getByText(CHECKOUT)).toBeTruthy();
    expect(within(banner()).getByRole("button", { name: "Reload" })).toBeTruthy();
  });

  it("is said on a line's other pages too, with the commands", async () => {
    server.build = split;
    server.floor = verdict;
    open("/p/acme/board");
    await waitFor(() => expect(screen.getByTestId("page").textContent).toBe("board"));
    await waitFor(() => expect(within(banner()).getByText(PULL)).toBeTruthy());
    expect(banner().textContent).toContain("the worker runs def456");
  });

  // No bar reads the floor on a page outside a line: the banner asks for the verdict itself.
  it("is said with the commands on a page outside any line", async () => {
    server.build = split;
    server.floor = verdict;
    open("/no/such/page");
    await waitFor(() => expect(within(banner()).getByText(PULL)).toBeTruthy());
    expect(screen.queryByRole("region", { name: "The floor" })).toBeNull();
  });

  it("finds the commands among the causes the headline demoted", async () => {
    server.build = split;
    server.floor = { ...ARMED, also: [{ level: "unknown", word: "Unknown", clause: verdict.clause, cause: "builds_disagree", project: "", cmd: PULL, pinned: false }] };
    open("/");
    await waitFor(() => expect(within(banner()).getByText(PULL)).toBeTruthy());
  });

  it("says so when the floor named no commands for it, rather than giving another cause's", async () => {
    server.build = split;
    server.floor = { ...ARMED, word: "Stopped", level: "err", cause: "box_gate", clause: "acme will be refused", cmd: "beeverforge box prove acme" };
    open("/");
    await waitFor(() => expect(banner().textContent).toContain("The floor's verdict does not name the commands that bring the halves together yet."));
    expect(within(banner()).queryByText("beeverforge box prove acme")).toBeNull();
  });

  it("says so when the floor could not be read", async () => {
    server.build = split;
    server.floor = verdict;
    server.floorFails = true;
    open("/");
    await waitFor(() => expect(banner().textContent).toContain("The floor's verdict, which names the commands that bring the halves together, could not be read."));
    expect(within(banner()).queryByText(PULL)).toBeNull();
  });

  // The builds are known from the engine's read, which the core refuses a product credential as it
  // refuses the verdict; the core's page painted this banner from engine frames only, which its
  // product page never read. So a product credential is asked neither, and shown no banner (#247).
  it("is not drawn for a product credential, which is asked neither the engine nor the floor", async () => {
    server.scopes = ["product"];
    server.build = split;
    server.floor = verdict;
    open("/product");
    // The product room's module is the heaviest page to import (see router.test.tsx), so allow it time.
    await waitFor(() => expect(server.asked).toContain("/api/v1/product/projects"), { timeout: 8000 });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(server.asked.filter((p) => p === "/api/v1/temporal/jobs" || p === "/api/v1/floor")).toEqual([]);
    expect(screen.queryByText(/This deployment runs more than one build/)).toBeNull();
  }, 15_000);

  it.each([
    ["agree", true],
    ["cannot tell", null],
  ])("is not drawn when the halves %s", async (_how, agree) => {
    server.build = { ...split, agree };
    server.floor = verdict;
    open("/");
    await waitFor(() => expect(within(frame()).getByRole("heading").textContent).toContain("Unknown"));
    await waitFor(() => expect(client.getQueryData(keys.engine)).toBeDefined());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
