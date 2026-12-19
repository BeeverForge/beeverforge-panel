// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#259 (part of #82). "How this line runs" says what the line runs on:
// the tracker, the forge and the board from the project row; the auth route, which credential pays
// and the box image from the cockpit, "unknown" or "the deployment's default" when the server left
// them empty; and the region only where the deployment has one, never a default in its place (the
// core's tests/test_a_local_deployment_names_no_vendor.py). The page and its queries are the real
// ones; the server is a stand-in whose answers are shaped as the core's (`app.factory`, `ProjectRow`).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { LinePage } from "./LinePage";

const server = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  cockpit: {} as Record<string, unknown> | "fails",
  projectsFail: false,
}));

vi.mock("../../api/http", async (original) => {
  const http = await original<typeof import("../../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/projects") {
        if (server.projectsFail) throw new http.Refusal(500, { detail: "the registry is locked" });
        return [{ name: "acme", enabled: true, ...server.row }];
      }
      if (path === "/api/v1/floor/acme") return { word: "Armed", clause: "nothing is running", level: "ok" };
      if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
      if (path === "/api/factory/acme") {
        if (server.cockpit === "fails") throw new http.Refusal(500, { detail: "the registry is locked" });
        return server.cockpit;
      }
      return [];
    },
  };
});
vi.mock("./TechLead", () => ({ TechLead: () => null }));

let client: QueryClient;

function open() {
  const root = createRootRoute({ component: Outlet });
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: LinePage });
  const router = createRouter({ routeTree: root.addChildren([line]), history: createMemoryHistory({ initialEntries: ["/p/acme"] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

const panel = async () => screen.findByRole("region", { name: "How this line runs" });
/** What the panel says beside `label`, once it is drawn. */
const said = async (label: string) => (await within(await panel()).findByText(label, { selector: "dt" })).nextElementSibling!.textContent;

const COCKPIT = { harness: "Claude Code", single_agent: true, review_mode: "advisory", tokens: { count: 2, source: "env" } };

beforeEach(() => {
  server.row = { tracker: "github", forge: "github", board: 7 };
  server.cockpit = { ...COCKPIT, auth_format: "anthropic", auth_credential: "subscription", box_image: "ghcr.io/acme/box:1.2", region: "" };
  server.projectsFail = false;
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

describe("the tracker, the forge and the board", () => {
  it("are the project row's", async () => {
    open();
    expect(await said("Tracker")).toBe("github");
    expect(await said("Forge")).toBe("github");
    expect(await said("Board")).toBe("7");
  });

  it("say a board named rather than numbered, and a tracker with no board option as having none", async () => {
    server.row = { tracker: "jira", forge: "gitlab", board: "Roadmap" };
    open();
    expect(await said("Board")).toBe("Roadmap");
    cleanup();
    server.row = { tracker: "local", forge: "local", board: null };
    open();
    expect(await said("Board")).toBe("none named");
  });

  it("are unknown, not blank, when the row does not say", async () => {
    server.row = { tracker: null, forge: "" };
    open();
    expect(await said("Tracker")).toBe("unknown");
    expect(await said("Forge")).toBe("unknown");
  });

  it("are unknown, and the board is not 'none named', when the project list was never read", async () => {
    server.projectsFail = true;
    open();
    expect(await said("Tracker")).toBe("unknown");
    expect(await said("Forge")).toBe("unknown");
    expect(await said("Board")).toBe("unknown");
  });

  it("are said even when the line's settings could not be read", async () => {
    server.cockpit = "fails";
    open();
    expect(await screen.findByText(/The line's settings could not be read/)).toBeTruthy();
    expect(await said("Tracker")).toBe("github");
    expect(await said("Board")).toBe("7");
  });
});

describe("the auth route, the credential that pays and the box image", () => {
  it("are the cockpit's", async () => {
    open();
    expect(await said("Auth route")).toBe("anthropic");
    expect(await said("Paid with")).toBe("subscription");
    const image = await within(await panel()).findByText("ghcr.io/acme/box:1.2");
    expect(image.tagName).toBe("CODE");
  });

  it("are unknown, or the deployment's default image, when the server left them empty", async () => {
    server.cockpit = { ...COCKPIT, auth_format: "", auth_credential: "", box_image: "", region: "" };
    open();
    expect(await said("Auth route")).toBe("unknown");
    expect(await said("Paid with")).toBe("unknown");
    expect(await said("Box image")).toBe("the deployment's default");
  });

  it("are unknown when an older core sends none of them", async () => {
    server.cockpit = { ...COCKPIT };
    open();
    expect(await said("Auth route")).toBe("unknown");
    expect(await said("Paid with")).toBe("unknown");
    expect(await said("Box image")).toBe("the deployment's default");
  });
});

// BeeverForge/beeverforge-panel#238 (part of #14), the core's
// tests/test_a_refusal_is_not_an_answer.py::test_a_field_the_answer_did_not_carry_reads_UNKNOWN_and_never_blank.
// An answer thinner than the page expects (an older core) leaves the shape, the models and the
// credentials out; each is said as unknown, never as the value a missing field would read as.
describe("the shape, the models and the credentials", () => {
  it("are unknown when the answer carries none of them, never 'a planner, then the executor' or '0 in the pool'", async () => {
    server.cockpit = {};
    open();
    expect(await said("Shape")).toBe("unknown");
    expect(await said("Models")).toBe("unknown");
    expect(await said("Credentials")).toBe("unknown");
    const text = (await panel()).textContent;
    expect(text).not.toContain("a planner, then the executor");
    expect(text).not.toContain("one agent plans and codes");
    expect(text).not.toContain("in the pool");
  });

  it("are unknown when a credential pool came without its count", async () => {
    server.cockpit = { ...COCKPIT, tokens: { source: "env" } };
    open();
    expect(await said("Credentials")).toBe("unknown");
  });

  it("are drawn as the server sent them", async () => {
    server.cockpit = { ...COCKPIT, single_agent: false, models: { planner: "opus", executor: "sonnet" }, tokens: { count: 2, source: "env" } };
    open();
    expect(await said("Shape")).toBe("a planner, then the executor");
    expect(await said("planner")).toBe("opus");
    expect(await said("executor")).toBe("sonnet");
    expect(await said("Credentials")).toBe("2 in the pool · env");
    expect(within(await panel()).queryByText("Models", { selector: "dt" })).toBeNull();
  });

  it("say what the server sent even when it is nothing: one agent, no models named, a pool of none", async () => {
    server.cockpit = { ...COCKPIT, single_agent: true, models: {}, tokens: { count: 0 } };
    open();
    expect(await said("Shape")).toBe("one agent plans and codes");
    expect((await said("Credentials"))?.trim()).toBe("0 in the pool");
    // The server named no model: that is its answer, so no row is drawn for one, and none says unknown.
    expect(within(await panel()).queryByText("Models", { selector: "dt" })).toBeNull();
  });
});

describe("the region", () => {
  it("is said where the deployment has one", async () => {
    server.cockpit = { ...COCKPIT, region: "eu-west-2" };
    open();
    expect(await said("Region")).toBe("eu-west-2");
  });

  it("is left out where the deployment has none, never filled with a default", async () => {
    open();
    const box = await panel();
    await within(box).findByText("Box image", { selector: "dt" });
    expect(within(box).queryByText("Region", { selector: "dt" })).toBeNull();
    // No region of anybody's, under any label: a cloud's region names are `xx-word-n`.
    expect(box.textContent).not.toMatch(/\b[a-z]{2}-[a-z]+-\d\b/);
    cleanup();
    server.cockpit = { ...COCKPIT };
    open();
    await within(await panel()).findByText("Box image", { selector: "dt" });
    expect(within(await panel()).queryByText("Region", { selector: "dt" })).toBeNull();
  });
});

describe("how to change any of this", () => {
  it("names the command for the box image and the registry entry, for this project", async () => {
    open();
    const how = (await within(await panel()).findByText("How to change any of this")).parentElement!;
    expect(how.textContent).toContain("beeverforge project set-box-image acme <image>");
    expect(how.textContent).toContain("beeverforge project update acme …");
    expect(how.textContent).toContain(".env.compose");
  });
  // The how-to says the Board columns panel is "below": the page draws the settings first.
  it("is drawn before the Board columns panel, which its text calls below", async () => {
    open();
    const how = (await within(await panel()).findByText("How to change any of this")).closest("details")!;
    const columns = await screen.findByRole("region", { name: "Board columns" });
    expect(how.compareDocumentPosition(columns) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(how.textContent).toContain("Board columns panel below");
  });
});

// BeeverForge/beeverforge-panel#100 (part of #14, #15, #16): the consoles the server offers are links,
// and where it offers none the row says where the thing is on this machine, so a deployment with no
// cloud loses no capability (the core's tests/test_a_free_deployment_can_read_its_logs.py,
// test_the_panel_says_where_to_change_things.py).
describe("the board, the logs, the parameters and the tasks", () => {
  const CLOUD = {
    board: "https://tracker.example/acme/board",
    cloudwatch: "https://console.example/logs",
    ssm: "https://console.example/parameters",
    ecs: "https://console.example/tasks",
  };
  const hrefOf = async (label: string, name: string) =>
    within((await within(await panel()).findByText(label, { selector: "dt" })).nextElementSibling as HTMLElement)
      .getByRole("link", { name })
      .getAttribute("href");

  it("are links where the server sent them", async () => {
    server.cockpit = { ...COCKPIT, links: CLOUD };
    open();
    expect(await hrefOf("Tracker's board", "open")).toBe(CLOUD.board);
    expect(await hrefOf("Logs", "cloud log console")).toBe(CLOUD.cloudwatch);
    expect(await hrefOf("Parameters", "open")).toBe(CLOUD.ssm);
    expect(await hrefOf("Tasks", "open")).toBe(CLOUD.ecs);
  });

  it("say where they are on this machine where the server sent none, and the journals stay a page of the panel", async () => {
    server.cockpit = { ...COCKPIT, links: {} };
    open();
    expect(await said("Parameters")).toBe(".env.compose on this machine");
    expect(await said("Tasks")).toContain("docker ps");
    expect(await said("Tracker's board")).toContain("Board page");
    const logs = (await within(await panel()).findByText("Logs", { selector: "dt" })).nextElementSibling as HTMLElement;
    expect(within(logs).getByRole("link", { name: "every run's journal" }).getAttribute("href")).toBe("/p/acme/logs");
    expect(within(logs).queryByText("cloud log console")).toBeNull();
    expect(within(await panel()).queryByRole("link", { name: "open" })).toBeNull();
  });

  it("are said, never linked, at an address that is not a web one", async () => {
    server.cockpit = { ...COCKPIT, links: { ...CLOUD, ssm: "javascript:alert(1)", cloudwatch: "data:text/html,x" } };
    open();
    expect(await said("Parameters")).toContain("not a web one");
    expect(await said("Logs")).toContain("not a web one");
    expect([...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((href) => !/^(https?:|\/)/.test(href!))).toEqual([]);
  });
});