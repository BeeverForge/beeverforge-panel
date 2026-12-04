// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#63. The New production line form asks the server how it reads the
// address and sends what was typed as `repo_path`, a URL included; it offers a repository and a
// board where they apply, and sends none it hid; a refusal is said before Register can be pressed;
// and a project registered but not set up is never toned as done. The form is the real one; the
// server is a stand-in whose readings are the core's own (`tests/test_the_form_asks_what_the_
// address_needs.py`, `doors.kind_for` and `doors.foreign_refusal` at contract/core-ref).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "../../ui/toast";
import { RegisterProject } from "./RegisterProject";

const PATH = "/home/me/work/thing";
const GITHUB = "https://github.com/o/thing.git";
const AZURE = "https://dev.azure.com/org/proj/_git/thing";
const GITLAB = "https://gitlab.com/o/n.git";
const FOREIGN =
  "gitlab.com is not a forge this build implements — known: azure_devops, github, local. Registering it as one of those is how a credential for one system reaches another.";

/** `GET /api/v1/address`, by `repo_path` and `repo`, as the core answers them. */
const READINGS: Record<string, { kind: string; coordinates: boolean; refusal: string }> = {
  [`${PATH}|`]: { kind: "local", coordinates: false, refusal: "" },
  [`${PATH}|o/thing`]: { kind: "github", coordinates: true, refusal: "" },
  [`${GITHUB}|`]: { kind: "github", coordinates: true, refusal: "" },
  [`${GITHUB}|o/thing`]: { kind: "github", coordinates: true, refusal: "" },
  [`${AZURE}|`]: { kind: "azure_devops", coordinates: true, refusal: "" },
  [`${GITLAB}|`]: { kind: "", coordinates: false, refusal: FOREIGN },
};

const server = vi.hoisted(() => ({
  reads: [] as { repo_path: string | null; repo: string | null; params: string[] }[],
  posts: [] as unknown[],
  /** The reading never comes back. */
  holdReading: false,
  /** The reading fails with this sentence. */
  failReading: null as string | null,
  /** Addresses whose reading waits until `waiting.get(address)()` lets it answer. */
  slow: new Set<string>(),
  waiting: new Map<string, () => void>(),
  answer: {} as Record<string, unknown>,
  /** The registration never comes back. */
  holdPost: false,
}));

vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    const url = new URL(path, "http://panel.invalid");
    if (url.pathname !== "/api/v1/address") throw new Error(`no stand-in for GET ${path}`);
    const read = { repo_path: url.searchParams.get("repo_path"), repo: url.searchParams.get("repo"), params: [...url.searchParams.keys()] };
    server.reads.push(read);
    if (server.holdReading) return new Promise(() => {});
    if (server.slow.has(read.repo_path ?? "")) await new Promise<void>((answer) => server.waiting.set(read.repo_path ?? "", answer));
    if (server.failReading) throw new Error(server.failReading);
    const out = READINGS[`${read.repo_path}|${read.repo ?? ""}`];
    if (!out) throw new Error(`the stand-in has no reading for ${read.repo_path} / ${read.repo}`);
    return out;
  },
  post: async (path: string, body: unknown) => {
    if (path !== "/api/projects") throw new Error(`no stand-in for POST ${path}`);
    server.posts.push(body);
    if (server.holdPost) return new Promise(() => {});
    return server.answer;
  },
}));

const DONE = { ok: true, changed: true, failed: [], left: [], steps: [], message: "registered project 'thing'" };

let onClose: () => void;
beforeEach(() => {
  server.reads.length = 0;
  server.posts.length = 0;
  server.holdReading = false;
  server.holdPost = false;
  server.failReading = null;
  server.slow = new Set();
  server.waiting = new Map();
  server.answer = DONE;
  useToasts.setState({ toasts: [] });
  onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RegisterProject onClose={onClose} />
    </QueryClientProvider>,
  );
});
afterEach(cleanup);

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const register = () => screen.getByRole("button", { name: "Register it" }) as HTMLButtonElement;
const status = () => screen.getByRole("status").textContent ?? "";
const fillIn = async (address: string) => {
  type("Name", "thing");
  type(/^Where the code is/, address);
  await waitFor(() => expect(status()).not.toMatch(/Reading the address/));
};
const submit = async () => {
  await waitFor(() => expect(register().disabled).toBe(false));
  fireEvent.click(register());
  await waitFor(() => expect(server.posts).toHaveLength(1));
  return server.posts[0];
};
const coordinateFields = () => ["Repository (owner/name)", "Board owner (optional)", "Board number (optional)"].map((l) => screen.queryByLabelText(l));

describe("the address is read by the server, whatever it looks like", () => {
  it.each([PATH, GITHUB, AZURE, GITLAB])("asks for %s as repo_path, and nothing else", async (address) => {
    await fillIn(address);
    expect(server.reads.at(-1)).toEqual({ repo_path: address, repo: null, params: ["repo_path"] });
  });

  it("says a hosted address's kind in words, not as a list of its coordinates", async () => {
    await fillIn(GITHUB);
    expect(status()).toMatch(/^Read as github: on a host/);
    expect(status()).not.toMatch(/ — \.|true/);
  });

  it("says what a local path is, and offers to mark it as a checkout of a hosted repository", async () => {
    await fillIn(PATH);
    expect(status()).toMatch(/^Read as local: a checkout on the machine the factory runs on/);
    expect(coordinateFields()).toEqual([null, null, null]);
    fireEvent.click(screen.getByRole("button", { name: "This checkout is of a hosted repository" }));
    // The repository first: the board's fields wait until the server reads the path as hosted.
    expect(coordinateFields().map(Boolean)).toEqual([true, false, false]);
    type("Repository (owner/name)", "o/thing");
    await waitFor(() => expect(coordinateFields().every(Boolean)).toBe(true));
  });

  it("reads a path again with the repository named for it", async () => {
    await fillIn(PATH);
    fireEvent.click(screen.getByRole("button", { name: "This checkout is of a hosted repository" }));
    type("Repository (owner/name)", "o/thing");
    await waitFor(() => expect(status()).toMatch(/^Read as github/));
    expect(server.reads.at(-1)).toEqual({ repo_path: PATH, repo: "o/thing", params: ["repo_path", "repo"] });
  });
});

describe("a refusal is said before Register can be pressed", () => {
  it("shows the server's refusal of a host this build does not implement, and Register stays off", async () => {
    await fillIn(GITLAB);
    expect(status()).toBe(`It would be refused: ${FOREIGN}`);
    expect(register().disabled).toBe(true);
    expect(coordinateFields()).toEqual([null, null, null]);
  });

  it("keeps Register off until the reading of what is typed has come back", async () => {
    server.holdReading = true;
    type("Name", "thing");
    type(/^Where the code is/, GITLAB);
    await waitFor(() => expect(server.reads).toHaveLength(1));
    expect(status()).toBe("Reading the address…");
    expect(register().disabled).toBe(true);
    // Enter in a field submits the form whether or not the button is enabled.
    fireEvent.submit(register().form!);
    // A registration is sent a task or two after it is asked for: give it the time to be sent.
    await new Promise((settled) => setTimeout(settled, 50));
    expect(server.posts).toHaveLength(0);
  });

  it("drops the reading of an address no longer typed, even when it answers last", async () => {
    server.slow.add(PATH);
    type("Name", "thing");
    type(/^Where the code is/, PATH);
    await waitFor(() => expect(server.waiting.has(PATH)).toBe(true));
    type(/^Where the code is/, GITHUB);
    await waitFor(() => expect(status()).toMatch(/^Read as github/));
    server.waiting.get(PATH)!();
    await new Promise((settled) => setTimeout(settled, 50));
    expect(status()).toMatch(/^Read as github/);
    expect(register().disabled).toBe(false);
  });

  it("lets a person register when the reading itself failed, and says it could not be read", async () => {
    server.failReading = "the panel could not reach its API — check that the deployment is running";
    await fillIn(PATH);
    expect(status()).toBe("It could not be read — the panel could not reach its API — check that the deployment is running");
    expect(register().disabled).toBe(false);
  });
});

describe("what is sent for each kind of address", () => {
  it("a local path: its name and the path, nothing more", async () => {
    await fillIn(PATH);
    expect(await submit()).toStrictEqual({ name: "thing", repo_path: PATH });
  });

  it("a GitHub URL: the URL as repo_path", async () => {
    await fillIn(GITHUB);
    expect(await submit()).toStrictEqual({ name: "thing", repo_path: GITHUB });
  });

  it("an Azure DevOps URL: the URL as repo_path", async () => {
    await fillIn(AZURE);
    expect(await submit()).toStrictEqual({ name: "thing", repo_path: AZURE });
  });

  it("a hosted URL with its repository and board", async () => {
    await fillIn(GITHUB);
    type("Repository (owner/name)", " o/thing ");
    type("Board owner (optional)", "o");
    type("Board number (optional)", "3");
    expect(await submit()).toStrictEqual({ name: "thing", repo_path: GITHUB, repo: "o/thing", board_owner: "o", board_number: "3" });
  });

  it("a path marked as a hosted checkout, with its repository and board", async () => {
    await fillIn(PATH);
    fireEvent.click(screen.getByRole("button", { name: "This checkout is of a hosted repository" }));
    type("Repository (owner/name)", "o/thing");
    await waitFor(() => expect(status()).toMatch(/^Read as github/));
    type("Board owner (optional)", "o");
    type("Board number (optional)", "3");
    expect(await submit()).toStrictEqual({ name: "thing", repo_path: PATH, repo: "o/thing", board_owner: "o", board_number: "3" });
  });

  // The review of #121: a board on a row the server reads as local is a question nobody asked.
  it("a path marked as a hosted checkout with no repository named: no board is offered or sent", async () => {
    // A board typed while the address was a URL, then the address made a path and marked hosted.
    await fillIn(GITHUB);
    type("Board owner (optional)", "o");
    type("Board number (optional)", "3");
    type(/^Where the code is/, PATH);
    await waitFor(() => expect(status()).toMatch(/^Read as local/));
    fireEvent.click(screen.getByRole("button", { name: "This checkout is of a hosted repository" }));
    expect(screen.queryByLabelText("Board owner (optional)")).toBeNull();
    expect(await submit()).toStrictEqual({ name: "thing", repo_path: PATH });
  });

  it("Enter pressed again while a registration is on its way sends no second one", async () => {
    server.holdPost = true;
    await fillIn(PATH);
    await submit();
    fireEvent.submit(register().form!);
    await new Promise((settled) => setTimeout(settled, 50));
    expect(server.posts).toHaveLength(1);
  });

  it("fields hidden after they were filled are not sent", async () => {
    await fillIn(GITHUB);
    type("Repository (owner/name)", "o/thing");
    type("Board owner (optional)", "o");
    type("Board number (optional)", "3");
    type(/^Where the code is/, PATH);
    await waitFor(() => expect(status()).toMatch(/^Read as local/));
    expect(coordinateFields()).toEqual([null, null, null]);
    expect(await submit()).toStrictEqual({ name: "thing", repo_path: PATH });
    expect(server.reads.every((r) => r.repo_path !== PATH || r.repo === null)).toBe(true);
  });
});

describe("what registering came to", () => {
  const toasts = () => useToasts.getState().toasts;

  it("registered and set up is done", async () => {
    await fillIn(PATH);
    await submit();
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toMatchObject({ tone: "ok", title: "thing registered", body: DONE.message });
    expect(onClose).toHaveBeenCalled();
  });

  it("a setup step that failed is registered, not set up, in the server's words", async () => {
    const message =
      "registered project 'thing'; schedules: the engine said connection refused. `beeverforge project init thing` completes what is left.";
    server.answer = { ok: false, changed: true, failed: ["schedules"], left: ["schedules"], message };
    await fillIn(PATH);
    await submit();
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toMatchObject({ tone: "alarm", title: "thing is registered, not set up", body: message });
  });

  it("a step left to the person is registered, not set up, though nothing failed", async () => {
    const message =
      "registered project 'thing'; manifest: /home/me/work/thing is not reachable from here, so none was scaffolded — `beeverforge project init thing` run where the checkout is completes it. `beeverforge project init thing` completes what is left.";
    server.answer = { ok: true, changed: true, failed: [], left: ["manifest"], message };
    await fillIn(PATH);
    await submit();
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toMatchObject({ tone: "alarm", title: "thing is registered, not set up", body: message });
  });
});
