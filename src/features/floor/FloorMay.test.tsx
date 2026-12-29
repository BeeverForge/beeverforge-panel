// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#332. The floor offers a new line and each line's pickup to who may, and shows
// everybody whether pickup is on. The page, its queries, the hook and the requests are the real ones; the
// server is a stand-in at the browser's own door, shaped as the core at `contract/core-ref` answers.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

const WHY = "vera does not hold the operator role that enable requires: ask somebody who holds the operator role";
const ADMIN = { id: "ana", display: "Ana", known: true, scopes: null, roles: ["admin"], projects: null, logout: null };
const VIEWER = { ...ADMIN, id: "vera", display: "Vera", roles: ["viewer"] };
const NO_NEW = "vera does not hold the admin role that project_add requires: ask somebody who holds the admin role";
const YES = { enable: { allowed: true } };
const NO = { enable: { allowed: false, reason: "not_role", why: WHY } };

const server = {
  whoami: ADMIN as unknown,
  lines: ["acme"],
  /** The typed reads the core says it serves; undefined is a core older than the list. */
  reads: ["may"] as string[] | undefined,
  /** What may be done on each line, "fails" for a read that did not answer. */
  may: {} as Record<string, unknown>,
  /** What may be done with no line named; a core older than the answer for a new one leaves its row out. */
  onNone: {} as unknown,
  held: null as Promise<void> | null,
  /** Holds the answer with no line named alone. */
  onNoneHeld: null as Promise<void> | null,
};
let asked: string[];
let client: QueryClient;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function answer(address: string, init?: RequestInit): Promise<Response> {
  const url = new URL(address, "http://panel.invalid");
  const path = url.pathname;
  asked.push(`${init?.method ?? "GET"} ${path}${url.search}`);
  if (init?.method === "POST") return json({ ok: true, message: "" });
  if (path === "/api/v1/whoami") return server.whoami === "pending" ? new Promise(() => {}) : server.whoami === "fails" ? json({ detail: "the people store is locked" }, 500) : json(server.whoami);
  if (path === "/api/v1/version") return json({ version: "1", reads: server.reads });
  if (path === "/api/v1/may") {
    await server.held;
    const project = url.searchParams.get("project");
    if (project === null) await server.onNoneHeld;
    const actions = project === null ? server.onNone : (server.may[project] ?? YES);
    return actions === "fails" ? json({ detail: "the grants could not be read" }, 500) : json({ project, card: null, roles: [], actions });
  }
  if (path === "/api/v1/projects") return json(server.lines.map((name) => ({ name, enabled: true })));
  if (path === "/api/v1/temporal/jobs") return json({ connected: true, jobs: [] });
  if (path.startsWith("/api/v1/floor")) return json({ word: "Armed", clause: "nothing is running", level: "ok", per_project: {} });
  if (path.startsWith("/api/factory/")) return json({});
  return json([]);
}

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

const pickup = (line = "acme") => screen.findByRole<HTMLButtonElement>("switch", { name: `Pickup for ${line}` });
const refused = (line = "acme") => screen.findByRole<HTMLButtonElement>("switch", { name: `Pickup for ${line}`, description: WHY });
const sent = () => asked.filter((a) => a.startsWith("POST"));
const newLine = () => screen.queryByRole("button", { name: "New production line" });
/** Once the page is laid out, and long enough for whatever is on its way to arrive: by turns of the event loop
 *  and not by the clock, since the stand-in answers in a few, however slow the machine. */
async function settled() {
  await screen.findByRole("heading", { name: "Recently finished" });
  await act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  asked = [];
  Object.assign(server, { whoami: ADMIN, lines: ["acme"], reads: ["may"], may: {}, onNone: {}, held: null, onNoneHeld: null });
  vi.stubGlobal("fetch", answer);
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

describe("a line's pickup on the floor", () => {
  it("is turned by who may, on the line the server says so of", async () => {
    server.lines = ["acme", "borea"];
    server.may = { acme: NO, borea: YES };
    open();
    await refused("acme");
    fireEvent.click(await pickup("borea"));
    await waitFor(() => expect(sent()).toEqual(["POST /api/projects/borea/enabled"]));
  });

  it("still says whether it is on to who may not turn it, is reached by Tab, says why and stays as it is", async () => {
    server.may = { acme: NO };
    open();
    const at = await refused();
    expect([at.disabled, at.tabIndex, at.getAttribute("aria-disabled"), at.getAttribute("aria-checked")]).toEqual([false, 0, "true", "true"]);
    expect(screen.getByText("Pickup on")).toBeTruthy();
    act(() => at.focus());
    expect(document.activeElement).toBe(at);
    fireEvent.click(at);
    // The word beside it is its label, and presses it as well.
    fireEvent.click(screen.getByText("Pickup on"));
    await settled();
    expect(at.getAttribute("aria-checked")).toBe("true");
    expect(sent()).toEqual([]);
  });

  it("is read while the answer is on its way, turns nothing yet, and is the same switch once it may be turned", async () => {
    let release = () => {};
    server.held = new Promise((r) => (release = r));
    open();
    const at = await pickup();
    expect([at.getAttribute("aria-checked"), at.getAttribute("aria-disabled"), at.getAttribute("aria-busy")]).toEqual(["true", "true", "true"]);
    expect(screen.getByText("Pickup on")).toBeTruthy();
    act(() => at.focus());
    fireEvent.click(at);
    release();
    await waitFor(() => expect(at.hasAttribute("aria-disabled")).toBe(false));
    expect(document.activeElement).toBe(at);
    expect(sent()).toEqual([]);
    fireEvent.click(at);
    await waitFor(() => expect(sent()).toHaveLength(1));
  });

  it("turns nothing on a guess when the answer could not be read", async () => {
    server.may = { acme: "fails" };
    open();
    const at = await screen.findByRole("switch", { name: "Pickup for acme", description: /until what you may do is read again/ });
    expect(at.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(at);
    await settled();
    expect(sent()).toEqual([]);
  });

  it("is turned as before on a core that does not say what a person may do", async () => {
    server.reads = undefined;
    server.may = { acme: NO };
    open();
    await waitFor(async () => expect((await pickup()).hasAttribute("aria-disabled")).toBe(false));
    fireEvent.click(await pickup());
    await waitFor(() => expect(sent()).toHaveLength(1));
  });
});

// The hook reads once for a project, and each row's switch needs its own line's answer. The number is held here,
// so that a floor of many lines is not made to ask more without somebody seeing it.
it("a floor of twelve lines asks once what the server serves and once for each line", async () => {
  server.lines = Array.from({ length: 12 }, (_, i) => `line-${i + 1}`);
  open();
  await waitFor(() => expect(screen.getAllByRole("switch").filter((at) => !at.hasAttribute("aria-disabled"))).toHaveLength(12));
  await settled();
  // And once with no line named, for the new one.
  expect(asked.filter((a) => /\/api\/v1\/(version|may)\b/.test(a)).sort()).toEqual(["GET /api/v1/version", "GET /api/v1/may", ...server.lines.map((name) => `GET /api/v1/may?project=${name}`)].sort());
});

describe("a new production line, on a floor that has lines", () => {
  const LETS = { project_add: { allowed: true } };
  const REFUSES = { project_add: { allowed: false, reason: "not_role", why: NO_NEW } };

  // Each with a `whoami` that would have said the other, so that it is the answer that decides.
  it("is offered to who the server says may register one, asked once and of no line", async () => {
    server.whoami = VIEWER;
    server.onNone = LETS;
    open();
    await settled();
    expect(newLine()).toBeTruthy();
    expect(asked.filter((a) => a === "GET /api/v1/may")).toHaveLength(1);
  });

  it("is not offered to who the server refuses it", async () => {
    server.onNone = REFUSES;
    open();
    await pickup();
    await settled();
    expect(newLine()).toBeNull();
  });

  it("is not offered while the answer is being read, and is once it is in", async () => {
    let release = () => {};
    server.onNone = LETS;
    server.onNoneHeld = new Promise((r) => (release = r));
    open();
    await settled();
    expect(newLine()).toBeNull();
    release();
    await waitFor(() => expect(newLine()).toBeTruthy());
  });

  it.each([
    ["the answer could not be read", ADMIN, "fails"],
    ["who this is is not known yet", "pending", LETS],
    ["who this is could not be read", "fails", LETS],
  ])("is not offered on a guess where %s", async (_what, me, onNone) => {
    server.whoami = me;
    server.onNone = onNone;
    open();
    expect(await pickup()).toBeTruthy();
    await settled();
    expect(newLine()).toBeNull();
  });

  // As the floor did before it could ask, for each kind of person.
  describe.each([
    ["leaves the row out of its answer", ["may"], { poller_pause: { allowed: true } }],
    ["does not say what a person may do", undefined, LETS],
  ])("on an older core, which %s", (_core, reads, onNone) => {
    beforeEach(() => void Object.assign(server, { reads, onNone }));

    it.each([
      ["holds the role it takes", ADMIN],
      ["holds it among others", { ...ADMIN, roles: ["approver", "admin"] }],
      ["the core says no roles of", { ...ADMIN, roles: undefined }],
    ])("is offered to a person who %s", async (_who, me) => {
      server.whoami = me;
      open();
      await settled();
      await waitFor(() => expect(newLine()).toBeTruthy());
    });

    it.each([
      ["may only read", VIEWER],
      ["holds no role", { ...ADMIN, roles: [] }],
      ["operates the deployment", { ...ADMIN, roles: ["approver", "operator"] }],
      ["is confined to some projects", { ...ADMIN, projects: ["acme"] }],
      ["is for one area", { ...ADMIN, scopes: ["floor"] }],
    ])("is not offered to a person who %s", async (_who, me) => {
      server.whoami = me;
      open();
      await waitFor(() => expect(asked).toContain(reads ? "GET /api/v1/may" : "GET /api/v1/version"));
      await settled();
      expect(newLine()).toBeNull();
    });
  });

  const typeInto = async () => {
    await settled();
    fireEvent.click(newLine()!);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "half-typed" } });
  };
  const askedAgain = () => act(async () => void (await client.refetchQueries({ queryKey: keys.whoami })));

  it("closes an open form once the person may not register one, and sends nothing that was typed", async () => {
    server.onNone = LETS;
    open();
    await typeInto();
    server.whoami = VIEWER;
    server.onNone = REFUSES;
    await askedAgain();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(newLine()).toBeNull();
    // It does not come back by itself either.
    server.whoami = ADMIN;
    server.onNone = LETS;
    await askedAgain();
    await act(() => client.invalidateQueries({ queryKey: ["may"] }));
    await waitFor(() => expect(newLine()).toBeTruthy());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("keeps an open form while the server is asked again for a person whose roles changed, and sends nothing until it has answered", async () => {
    server.onNone = LETS;
    open();
    await typeInto();
    fireEvent.change(screen.getByLabelText(/^Where the code is/), { target: { value: "/srv/half-typed" } });
    const register = () => screen.getByRole<HTMLButtonElement>("button", { name: "Register it" });
    // The address is read, so that nothing but the answer holds the form back.
    await waitFor(() => expect(register().disabled).toBe(false));
    let release = () => {};
    server.onNoneHeld = new Promise((r) => (release = r));
    server.whoami = { ...ADMIN, roles: ["admin", "approver"] };
    await askedAgain();
    await waitFor(() => expect(register().disabled).toBe(true));
    // Enter in a field sends the form whatever its button says.
    const name = screen.getByLabelText<HTMLInputElement>("Name");
    fireEvent.submit(name.form!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent()).toEqual([]);
    release();
    await waitFor(() => expect(register().disabled).toBe(false));
    expect(name.value).toBe("half-typed");
    fireEvent.submit(name.form!);
    await waitFor(() => expect(sent()).toEqual(["POST /api/projects"]));
  });
});
