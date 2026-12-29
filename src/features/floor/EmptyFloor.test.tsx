// @vitest-environment jsdom
// The floor says what it knows of its lines: a list with none on it is a deployment with no project
// (#487) or an identity the server shows none (#468), and a line's link into the engine is not
// "unavailable" while the read that carries it is in flight (#467). The floor and its queries are the
// real ones, the network's answers included, shaped as the core's `_list_answer` and `whoami`.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

const ADMIN = { id: "", display: "panel", known: false, scopes: null, roles: ["admin"], projects: null, logout: null };
const NO_ROLE = { id: "bench-oidc-user", display: "Bench OIDC", known: true, scopes: null, roles: [], projects: null, logout: "/auth/logout" };
const CONFINED = { ...NO_ROLE, projects: ["borea"] };
const NO_PROJECT = /No project is registered on this deployment yet/;
const NOT_THEIRS = /the server lists no production line for this identity/;

const WHY = "Bench OIDC holds no role here: ask somebody who holds the admin role";

/** `mayAdd`: what the core answers of `project_add` with no project named; undefined for one that leaves it out. */
const server = { whoami: ADMIN as unknown, projects: [] as unknown[] | "fails", cockpit: {} as unknown, mayAdd: undefined as { allowed: boolean; why?: string } | "pending" | "fails" | undefined };

/** A list as the core answers it: bare, or with what confines the credential beside it. */
const list = (items: unknown[]) => {
  const projects = (server.whoami as { projects?: string[] | null } | "fails" | "pending") as { projects?: string[] | null };
  return Array.isArray(projects.projects) ? { items, confined_to: projects.projects } : items;
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function answer(path: string): Promise<Response> {
  if (path === "/api/v1/whoami") {
    if (server.whoami === "pending") return new Promise(() => {});
    return server.whoami === "fails" ? json({ detail: "the people store is locked" }, 500) : json(server.whoami);
  }
  if (path === "/api/v1/version") return json({ version: "1", reads: ["may", "may_card"] });
  if (path === "/api/v1/may") {
    if (server.mayAdd === "pending") return new Promise(() => {});
    return server.mayAdd === "fails" ? json({ detail: "the grants could not be read" }, 503) : json({ project: null, card: null, roles: [], actions: { poller_pause: { allowed: true }, ...(server.mayAdd && { project_add: server.mayAdd }) } });
  }
  if (path === "/api/v1/projects") return server.projects === "fails" ? json({ detail: "the registry is locked" }, 500) : json(list(server.projects));
  if (path === "/api/v1/temporal/jobs") return json({ connected: true, jobs: [] });
  if (path.startsWith("/api/factory/")) return server.cockpit === "pending" ? new Promise(() => {}) : json(server.cockpit);
  if (path.startsWith("/api/v1/floor")) return json({ word: "Armed", clause: "nothing is running", level: "ok", per_project: {} });
  return json(list([]));
}

let client: QueryClient;

function open() {
  const root = createRootRoute({ component: Outlet });
  const floor = createRoute({ getParentRoute: () => root, path: "/", component: FloorPage });
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: () => null });
  const router = createRouter({ routeTree: root.addChildren([floor, line]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}

const cabinet = () => screen.findByRole("region", { name: "Production lines" });
const newLine = () => screen.queryByRole("button", { name: "New production line" });
const finished = () => screen.findByRole("heading", { name: "Recently finished" });

beforeEach(() => {
  server.whoami = ADMIN;
  server.projects = [];
  server.cockpit = {};
  server.mayAdd = { allowed: true };
  vi.stubGlobal("fetch", (path: string) => answer(new URL(path, "http://panel.example").pathname));
  window.scrollTo = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe("a deployment with no project", () => {
  it("names the button that is there, by the words it has, to who may press it", async () => {
    open();
    const said = (await screen.findByText(/^Register one with/)).closest("p")!;
    // The name is read off the sentence, so a button renamed without it is not found.
    const named = said.querySelector("strong")!.textContent!;
    expect(await screen.findByRole("button", { name: named })).toBeTruthy();
    expect(said.textContent).toContain("the button under this table");
    expect(within(await cabinet()).getByText(NO_PROJECT)).toBeTruthy();
    expect(screen.queryByText(/New project/)).toBeNull();
  });

  it("says why it may not be, in the server's words, to who the server refuses it", async () => {
    server.mayAdd = { allowed: false, why: WHY };
    open();
    expect(await screen.findByText(`This identity may not register one: ${WHY}`)).toBeTruthy();
    expect(screen.getByText(NO_PROJECT)).toBeTruthy();
    await finished();
    expect(newLine()).toBeNull();
    expect((await cabinet()).textContent).not.toMatch(/Register one|project init/);
  });

  it("says who to ask where the server gave no reason", async () => {
    server.mayAdd = { allowed: false };
    open();
    expect(await screen.findByText("This identity may not register one. Ask the deployment's administrator.")).toBeTruthy();
  });

  it.each(["pending", "fails"] as const)("offers nothing and refuses nothing on a guess: an answer that %s", async (mayAdd) => {
    server.mayAdd = mayAdd;
    open();
    expect(await screen.findByText(NO_PROJECT)).toBeTruthy();
    await finished();
    expect((await cabinet()).textContent).not.toMatch(/Register one|may not register/);
    expect(newLine()).toBeNull();
  });
});

// Whom the floor went by before it could ask, and still does there (`onAnOlderCore`).
describe("a deployment with no project, on a core that leaves a new line out of its answer", () => {
  beforeEach(() => void (server.mayAdd = undefined));

  it("offers it to who holds the role among others, and where the server says nothing of roles", async () => {
    server.whoami = { ...NO_ROLE, roles: ["admin", "approver"] };
    open();
    expect(await screen.findByText(/^Register one with/)).toBeTruthy();
    expect(newLine()).toBeTruthy();
    cleanup();
    server.whoami = { ...ADMIN, roles: undefined };
    open();
    expect(await screen.findByText(/^Register one with/)).toBeTruthy();
    expect(newLine()).toBeTruthy();
  });

  it.each([
    ["holds no role here", NO_ROLE],
    ["operates the deployment", { ...NO_ROLE, roles: ["operator"] }],
    ["holds every role but the one it takes", { ...NO_ROLE, roles: ["approver", "operator", "product-owner", "requester", "viewer"] }],
    ["is scoped to the floor", { ...NO_ROLE, scopes: ["floor"], roles: ["operator"] }],
  ])("offers nobody who %s a line to register, and says who to ask", async (_, me) => {
    server.whoami = me;
    open();
    expect(await screen.findByText(/This identity may not register one. Ask the deployment's administrator/)).toBeTruthy();
    expect(screen.getByText(NO_PROJECT)).toBeTruthy();
    expect(screen.queryByText(NOT_THEIRS)).toBeNull();
    await finished();
    expect(newLine()).toBeNull();
    expect((await cabinet()).textContent).not.toMatch(/Register one|project init/);
  });
});

describe("an identity the server lists no line for", () => {
  // The core refuses every act on the installation to a credential confined to some projects.
  beforeEach(() => void (server.mayAdd = { allowed: false, why: "Bench OIDC is confined to its projects" }));

  it.each([
    [["borea"], /It reaches only borea, and no line of that name is registered here/],
    [[], /It reaches no project/],
  ])("reaching %j is told who it is, that no line is listed for it and who to ask", async (projects, reach) => {
    server.whoami = { ...CONFINED, projects };
    open();
    const said = await screen.findByText(NOT_THEIRS);
    expect(said.textContent).toContain("Bench OIDC");
    expect(screen.getByText(reach).textContent).toContain("Ask the deployment's administrator");
    // The server never told this person whether the deployment has projects, so the page does not.
    expect(screen.queryByText(NO_PROJECT)).toBeNull();
    await finished();
    expect(newLine()).toBeNull();
  });

  it("is not said to one that sees its line, who is offered no other: the core would refuse it one", async () => {
    server.whoami = CONFINED;
    server.projects = [{ name: "borea", enabled: true }];
    open();
    expect(await screen.findByRole("link", { name: "borea" })).toBeTruthy();
    expect(screen.queryByText(NOT_THEIRS)).toBeNull();
    await finished();
    expect(newLine()).toBeNull();
  });
});

describe("an empty list nobody can explain", () => {
  it("is not said to be anybody's while who is signed in is not read, or could not be", async () => {
    server.whoami = "fails";
    open();
    expect((await screen.findByText(/Who is signed in could not be read/)).textContent).toContain("the people store is locked");
    expect(screen.queryByText(NOT_THEIRS)).toBeNull();
    expect(screen.queryByText(NO_PROJECT)).toBeNull();
    cleanup();
    server.whoami = "pending";
    open();
    expect(await screen.findByText(/Reading who is signed in/)).toBeTruthy();
    expect(screen.queryByText(NOT_THEIRS)).toBeNull();
    expect(screen.queryByText(NO_PROJECT)).toBeNull();
  });

  it("is not drawn at all for a project list that could not be read", async () => {
    server.whoami = CONFINED;
    server.projects = "fails";
    open();
    expect(await screen.findByText(/The project list could not be read/)).toBeTruthy();
    expect(screen.queryByText(NOT_THEIRS)).toBeNull();
    expect(screen.queryByText(NO_PROJECT)).toBeNull();
  });
});

describe("a row's link into the engine", () => {
  beforeEach(() => void (server.projects = [{ name: "acme", enabled: true }]));

  it("says nothing of being unavailable while the cockpit is still being read", async () => {
    server.cockpit = "pending";
    open();
    const row = (await screen.findByRole("link", { name: "acme" })).parentElement!;
    expect(within(row).getByText("Engine")).toBeTruthy();
    expect(row.innerHTML).not.toMatch(/unavailable|Nobody said/);
  });

  it("says nobody said where once the cockpit answered without an address", async () => {
    open();
    const row = (await screen.findByRole("link", { name: "acme" })).parentElement!;
    await waitFor(() => expect(row.textContent).toContain("unavailable: Nobody said where this deployment's engine UI is."));
  });
});
