// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#365. Two panels open side by side are told apart by the name the server gives this
// deployment, the way back goes to the page the server says it was opened from, and signing out says what it
// ends. The router and the shell are the real ones; the server is a stand-in that says each, or does not.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../api/words";
import { WORDS } from "../testing/words";
import { routeTree } from "./router";

const server = vi.hoisted(() => ({ whoami: {} as Record<string, unknown>, floorRefused: false }));

vi.mock("../live/engine", () => ({ startEngineStream: () => () => {} }));
vi.mock("../live/floorSocket", () => ({ startFloorSocket: () => ({ follow: () => {}, close: () => {} }) }));
vi.mock("../features/floor/FloorPage", () => ({ FloorPage: () => <p data-testid="page">floor</p> }));
vi.mock("../features/board/BoardPage", () => ({ BoardPage: () => <p data-testid="page">board</p> }));
vi.mock("../api/http", async (original) => {
  const http = await original<typeof import("../api/http")>();
  return {
    ...http,
    get: async (path: string) => {
      if (path === "/api/v1/whoami") return { id: "ana", display: "Ana", known: true, scopes: null, logout: null, ...server.whoami };
      if (path === "/api/v1/version") return { version: "1" };
      if (path === "/api/v1/projects") return [{ name: "acme" }, { name: "borea" }];
      if (path === "/api/v1/floor") {
        if (server.floorRefused) throw new http.Refusal(403, { detail: "not yours" });
        return { word: "Armed", clause: "nothing is running", level: "ok", per_project: {} };
      }
      return [];
    },
  };
});

async function open(address: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [address] }) });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByTestId("page", {}, { timeout: 5000 });
  return client;
}
const bar = () => screen.getByRole("banner");
async function more() {
  fireEvent.click(within(bar()).getByRole("button", { name: "More" }));
  return screen.findByRole("dialog", { name: "More" });
}

beforeEach(() => {
  localStorage.clear();
  document.title = "Factory floor";
  window.scrollTo = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  server.whoami = {};
  server.floorRefused = false;
});
afterEach(cleanup);

describe("the deployment's name", () => {
  it.each([
    ["/", "Acme staging · Acme Factory"],
    ["/p/borea/board", "Board · borea · Acme staging · Acme Factory"],
  ])("is in the bar and in the title of %s, before the panel's own", async (address, title) => {
    server.whoami = { deployment_name: "Acme staging" };
    await open(address);
    expect(within(bar()).getByTestId("deployment").textContent).toBe("Acme staging");
    expect(document.title).toBe(title);
    // The way to the floor is named by what is written on it too.
    expect(within(bar()).getByRole("link", { name: "Acme Factory Acme staging — the floor" }).getAttribute("href")).toBe("/");
    // Where the bar has no room for it, More says it.
    expect((await more()).textContent).toContain("On Acme staging");
  });

  it.each([
    ["nobody gave it one", {}],
    ["it is the panel's own", { deployment_name: "Acme Factory" }],
    ["it is blank", { deployment_name: "  " }],
    ["it is no text", { deployment_name: 7 }],
  ])("is not drawn where %s", async (_, said) => {
    server.whoami = said;
    await open("/p/borea/board");
    expect(within(bar()).queryByTestId("deployment")).toBeNull();
    expect(within(bar()).getByRole("link", { name: "Acme Factory — the floor" }).textContent).toBe("Floor");
    expect(document.title).toBe("Board · borea · Acme Factory");
    expect((await more()).textContent).not.toContain("On ");
  });
});

describe("the way back", () => {
  it("goes to the page the server says the panel was opened from, in this tab", async () => {
    server.whoami = { return_to: "https://portal.example/factories?of=acme" };
    await open("/");
    const all = [within(bar()).getByRole("link", { name: "Back" }), within(await more()).getByRole("link", { name: "Back" })];
    for (const back of all) {
      expect(back.getAttribute("href")).toBe("https://portal.example/factories?of=acme");
      expect(back.getAttribute("target")).toBeNull();
      expect(back.getAttribute("title")).toBe("Back to portal.example");
    }
  });

  it.each([undefined, null, "", "javascript:alert(1)", "data:text/html,x", "//evil.example/x", "/auth/logout", "portal.example", 7])("at %j is not drawn", async (address) => {
    server.whoami = { return_to: address, logout: "/auth/logout" };
    await open("/");
    expect(within(bar()).queryByRole("link", { name: "Back" })).toBeNull();
    expect(within(await more()).queryByRole("link", { name: "Back" })).toBeNull();
  });

  it("is under More for somebody the server has no name for", async () => {
    server.whoami = { id: "", display: "", known: false, return_to: "https://portal.example/" };
    await open("/");
    expect(within(await more()).getByRole("link", { name: "Back" })).toBeTruthy();
  });
});

describe("signing out", () => {
  const LOGOUT = "/auth/logout";
  it.each([
    ["this_session", "Close this session"],
    ["everywhere", "Sign out"],
    [undefined, "Sign out"],
    ["next_week", "Sign out"],
  ])("where it ends %s reads %s, in the bar and under More", async (ends, label) => {
    server.whoami = { logout: LOGOUT, logout_ends: ends };
    await open("/");
    const other = label === "Sign out" ? "Close this session" : "Sign out";
    // The bar first: More, once open, puts everything behind it out of reach.
    const banner = bar();
    for (const where of [banner, await more()]) {
      expect(within(where).getByRole("link", { name: label, hidden: true }).getAttribute("href")).toBe(`${window.location.origin}${LOGOUT}`);
      expect(within(where).queryByRole("link", { name: other, hidden: true })).toBeNull();
    }
  });

  it("is not offered for what it would end alone", async () => {
    server.whoami = { logout_ends: "this_session" };
    await open("/");
    expect(screen.queryByText("Close this session")).toBeNull();
  });

  it("is called the same where the page says to do it", async () => {
    server.whoami = { logout: LOGOUT, logout_ends: "this_session" };
    server.floorRefused = true;
    await open("/");
    await waitFor(() => expect(screen.getByRole("region", { name: "The floor" }).textContent).toContain("close this session (top right) to use another identity"));
  });

  it("is called the same where the session changed under the page", async () => {
    server.whoami = { logout: LOGOUT, logout_ends: "this_session" };
    const client = await open("/p/borea/board");
    server.whoami = { ...server.whoami, id: "bia", display: "Bia", scopes: ["product"] };
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    const box = (await screen.findByText(/This browser's session changed/)).closest("[role=alert]") as HTMLElement;
    expect(within(box).getByRole("link", { name: "Close this session" })).toBeTruthy();
  });
});
