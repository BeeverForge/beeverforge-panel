// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#465. The core cuts the reason of a job that failed past its retries, and gives the
// whole of it in the run's details. What the panel holds: every word it was sent can be read where it is shown,
// without a hover; a cut the server made is said as one; and the rest is one control away, on the floor itself.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import { WordsContext } from "../../api/words";
import { mayDoAll } from "../../testing/mayDoAll";
import { WORDS } from "../../testing/words";
import { FloorPage } from "./FloorPage";

// As `_the_park_of_a_failed_run_job` writes it: at most 150 characters of the cause, then an ellipsis.
const CUT = "job errored after retries: ApplicationError: RuntimeError: could not start the box 'beeverforge-beeverforge-demo-13' (docker run exited 125): Unable to find image…";
/** What the job failed with, whole, as its details give it. */
const FAILURE = [
  "ApplicationError: RuntimeError: could not start the box 'beeverforge-beeverforge-demo-13' (docker run exited 125):",
  "Unable to find image 'beeverforge-python:latest' locally",
  "docker: Error response from daemon: pull access denied for beeverforge-python, repository does not exist or may require 'docker login'",
].join("\n");
const WHOLE = "the box could not be started: its image beeverforge-python:latest exists nowhere on this machine, so build it or name another in box.image";
const REST = /^Read the rest in the run's details/;

const server = vi.hoisted(() => ({ notes: {} as Record<string, string>, failure: null as string | null }));
vi.mock("../../live/jobLog", () => ({ useJobLog: () => ({ events: [], link: "live" }) }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    const names = Object.keys(server.notes);
    const detail = /^\/api\/v1\/jobs\/(\w+)\/5\/detail$/.exec(path)?.[1];
    if (detail) return { project: detail, issue: "5", title: "Add a login", state: "on_hold", why: server.notes[detail], failure: server.failure, failure_cut: false };
    if (path === "/api/v1/projects") return names.map((name) => ({ name, enabled: true }));
    if (path === "/api/v1/temporal/jobs") return { connected: true, jobs: names.map((project) => ({ project, issue: "5", title: "Add a login", run_id: project, status: "running", state: "on_hold", need: "impediment", action: { kind: "impediment", note: server.notes[project] } })) };
    if (path === "/api/v1/inbox") return names.map((project) => ({ project, issue: "5", kind: "impediment", note: server.notes[project] }));
    if (path.startsWith("/api/v1/floor")) return { word: "Needs you", clause: "", level: "warn", per_project: {} };
    return path.startsWith("/api/factory/") || path === "/api/v1/whoami" ? {} : [];
  },
}));

let client: QueryClient;
function open(notes: Record<string, string>) {
  server.notes = notes;
  const root = createRootRoute({ component: Outlet });
  const at = (path: string, component: () => React.ReactNode) => createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({ routeTree: root.addChildren([at("/", FloorPage), at("/p/$project", () => null), at("/p/$project/logs/$issue", () => <p>the run's log</p>)]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
}
const ask = (name: RegExp) => screen.findByRole("article", { name });
const needs = () => screen.findByRole("complementary", { name: /^Needs you/ });
/** The whole reason, in the details that are open. */
const whole = async () => within(await screen.findByRole("dialog", { name: /#5 — Add a login/ })).findByText((_, el) => el?.tagName === "PRE" && el.textContent === FAILURE);

beforeEach(() => {
  server.failure = FAILURE;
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
});

it("reads the whole of a reason the server cut from the plate, by one control that has the focus back", async () => {
  open({ acme: CUT });
  const plate = await ask(/needs you first/);
  expect(plate.textContent).toContain(CUT);
  expect(plate.textContent).toContain("The server cut this reason where it says “…”.");
  expect(FAILURE.length).toBeGreaterThan(CUT.length);
  const rest = within(plate).getByRole("button", { name: REST });
  // Named for its run: more than one ask may offer it.
  expect(rest.getAttribute("aria-label")).toContain("acme #5");
  rest.focus();
  fireEvent.click(rest);
  expect(await whole()).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Why it failed" })));
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(within(plate).getByRole("button", { name: REST }));
});

it("reads it from Needs you and from a strip too", async () => {
  open({ acme: "short", borea: CUT });
  for (const place of [await needs(), await ask(/needs you: /)]) {
    fireEvent.click(await within(place).findByRole("button", { name: REST }));
    expect(await whole()).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toContain("borea #5");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
});

// The core quotes the error inside a longer sentence too, and what to do comes after it.
it.each([
  "the worker running this job went away twice in a row, so it was not run a third time: WorkerShutdown: could not start the box…. Resume it when the worker stays up",
  "the change was not merged, because the factory could not put it in its repository's line to merge (RPCError: the engine did not…): check that the engine answers and the project is still registered, then resume",
])("offers the rest where the cut is in the middle of the note: %s", async (note) => {
  open({ acme: note });
  const plate = await ask(/needs you first/);
  expect(plate.textContent).toContain(note);
  fireEvent.click(within(plate).getByRole("button", { name: REST }));
  expect(await whole()).toBeTruthy();
});

it("offers none for what was cut before the server had it: a forge's words, a name written with dots", async () => {
  open({ acme: `'test' did not start ("the runner of this repository said…") and the forge has no log of it, so look at a…b` });
  expect(within(await ask(/needs you first/)).queryByRole("button", { name: REST })).toBeNull();
  expect(screen.queryByText(/The server cut this reason/)).toBeNull();
});

it("keeps what is being read when its ask gives its place to another, and then has the focus on what stands for it", async () => {
  open({ acme: "short", borea: CUT });
  const rest = within(await ask(/needs you: /)).getByRole("button", { name: REST });
  rest.focus();
  fireEvent.click(rest);
  await whole();
  // Answered elsewhere: the strip turns over to the plate, and its button is another one.
  server.notes = { borea: CUT };
  await act(async () => void (await Promise.all([keys.projects, keys.engine, keys.inbox].map((queryKey) => client.refetchQueries({ queryKey })))));
  await waitFor(() => expect(rest.isConnected).toBe(false));
  expect(await whole()).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement?.getAttribute("aria-label")).toMatch(REST);
});

it("opens the details of an older core too, which say that it gives no more", async () => {
  server.failure = null;
  open({ acme: CUT });
  fireEvent.click(within(await ask(/needs you first/)).getByRole("button", { name: REST }));
  const details = within(await screen.findByRole("dialog"));
  expect(await details.findByText(CUT)).toBeTruthy();
  expect(details.getByText(/^The server cut this reason and gives no more of it/)).toBeTruthy();
  expect(details.queryByRole("heading", { name: "Why it failed" })).toBeNull();
});

it("opens a long reason where it is on a strip, by a button, and says nothing of a cut that is not there", async () => {
  open({ acme: "short", borea: WHOLE });
  const strip = await ask(/needs you: /);
  const text = strip.querySelector("p[title]")!;
  expect(text.textContent).toContain(WHOLE);
  expect(text.hasAttribute("data-whole")).toBe(false);
  const more = within(strip).getByRole("button", { name: "Read all of it" });
  fireEvent.click(more);
  expect(text.hasAttribute("data-whole")).toBe(true);
  expect(within(strip).getByRole("button", { name: "Show one line" }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.queryByText(/The server cut this reason/)).toBeNull();
  expect(screen.queryByRole("button", { name: REST })).toBeNull();
  expect(within(await ask(/needs you first/)).queryByRole("button", { name: "Read all of it" })).toBeNull();
});
