// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#264. The tech lead from a line's board and costs: a button that
// says how many of its questions wait on a person, and opens the conversation beside the page, to
// be asked and answered there as on the line's own page. The line page's conversation says the
// same count.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refusal } from "../../api/http";
import { keys } from "../../api/queries";
import type { MessagesRead, PendingQuestion } from "../../api/types";
import { TechLead } from "./TechLead";
import { TechLeadDoor } from "./TechLeadDoor";

const server = vi.hoisted(() => ({
  messages: null as unknown,
  failing: null as Error | null,
  scopes: ["floor"] as string[],
  /** The registered lines; `null` is a project list that never answers, an `Error` one that fails. */
  lines: ["acme"] as string[] | null | Error,
  reads: [] as string[],
  answered: [] as unknown[],
}));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    server.reads.push(path);
    if (path === "/api/v1/whoami") return { id: "ana", scopes: server.scopes };
    // A core from before it answered what a person may do: every question is theirs (TechLeadMay.test.tsx holds the rest).
    if (path === "/api/v1/version") return { version: "1" };
    if (path === "/api/v1/projects") {
      if (server.lines === null) return new Promise(() => {});
      if (server.lines instanceof Error) throw server.lines;
      return server.lines.map((name) => ({ name }));
    }
    if (path !== "/api/v1/messages/acme") throw new Error(`unexpected read ${path}`);
    if (server.failing) throw server.failing;
    return server.messages;
  },
  post: async (path: string, body: unknown) => {
    server.answered.push([path, body]);
    return { ok: true, answer: "approve" };
  },
}));

const question = (token: string, text: string): PendingQuestion => ({ token, text, ts: "2026-12-03T10:01:00Z", options: [{ key: "approve", label: "Merge" }, { key: "reject", label: "Not yet" }] });
const serve = (pending: PendingQuestion[], more: Partial<MessagesRead> = {}) => {
  server.messages = { project: "acme", messages: [{ kind: "said", text: "Picked up #7.", ts: "2026-12-03T10:00:00Z" }], pending, suggestion: null, ...more };
};
let client: QueryClient;
const draw = (node: React.ReactNode) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
};
/** The conversation read again, as the page reads it after a change or from its timer. */
const readAgain = () => act(() => client.refetchQueries({ queryKey: keys.messages("acme") }));

beforeEach(() => {
  server.failing = null;
  server.scopes = ["floor"];
  server.lines = ["acme"];
  server.reads = [];
  server.answered = [];
  window.HTMLElement.prototype.scrollTo = () => {};
});
afterEach(cleanup);

describe("the button that opens the tech lead", () => {
  it("says how many of its questions wait on a person", async () => {
    serve([question("t1", "Merge #7?"), question("t2", "Merge #8?")]);
    draw(<TechLeadDoor project="acme" />);
    const door = await screen.findByRole("button", { name: "Tech lead 2 questions wait on you" });
    // On screen, the number; in words to a screen reader and on hover.
    expect(door.querySelector("[aria-hidden='true']")?.textContent).toBe("2");
    expect(door.querySelector("[title]")?.getAttribute("title")).toBe("2 questions wait on you");
  });

  it("says one question in the singular", async () => {
    serve([question("t1", "Merge #7?")]);
    draw(<TechLeadDoor project="acme" />);
    expect(await screen.findByRole("button", { name: "Tech lead 1 question waits on you" })).toBeTruthy();
  });

  it("says no number when nothing waits", async () => {
    serve([]);
    draw(<TechLeadDoor project="acme" />);
    // Read, not still being read: the page holds the conversation, and it says nothing waits.
    await waitFor(() => expect(client.getQueryData(keys.messages("acme"))).toBeDefined());
    await waitFor(() => expect(screen.getByRole("button", { name: "Tech lead" }).textContent).toBe("Tech lead "));
  });

  it("says the count is the one last read when the conversation could not be read again", async () => {
    serve([question("t1", "Merge #7?"), question("t2", "Merge #8?")]);
    draw(<TechLeadDoor project="acme" />);
    await screen.findByRole("button", { name: "Tech lead 2 questions wait on you" });
    server.failing = new Refusal(500, { detail: "the message store did not answer" });
    await readAgain();
    const door = await screen.findByRole("button", { name: "Tech lead 2 questions waited on you when last read; the conversation could not be read again" });
    expect(door.querySelector("[data-stale]")).not.toBeNull();
  });

  it("says it could not read again, rather than that nothing waits, when nothing waited when last read", async () => {
    serve([]);
    draw(<TechLeadDoor project="acme" />);
    await waitFor(() => expect(client.getQueryData(keys.messages("acme"))).toBeDefined());
    server.failing = new Refusal(500, { detail: "the message store did not answer" });
    await readAgain();
    expect(await screen.findByRole("button", { name: "Tech lead not read again" })).toBeTruthy();
  });

  it("says the conversation was not read, rather than that nothing waits, when it could not be", async () => {
    server.failing = new Refusal(500, { detail: "the message store did not answer" });
    serve([]);
    draw(<TechLeadDoor project="acme" />);
    expect(await screen.findByRole("button", { name: "Tech lead not read" })).toBeTruthy();
  });

  it("opens the conversation beside the page, where a question is answered as on the line page", async () => {
    serve([question("t1", "Merge #7?")]);
    draw(<TechLeadDoor project="acme" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Tech lead/ }));
    const drawer = await screen.findByRole("dialog", { name: "Tech lead · acme 1 question waits on you" });
    const thread = await within(drawer).findByRole("list", { name: "The tech lead's conversation" });
    expect(within(thread).getByText("Picked up #7.")).toBeTruthy();
    expect(within(thread).getByText("Merge #7?")).toBeTruthy();
    expect(within(drawer).getByRole("textbox", { name: "Ask the tech lead" })).toBeTruthy();
    // The drawer's title names the conversation; the conversation does not name itself again.
    expect(within(drawer).getAllByRole("heading", { name: /Tech lead/ })).toHaveLength(1);
    fireEvent.click(within(thread).getByRole("button", { name: /Merge/ }));
    await waitFor(() => expect(server.answered).toEqual([["/api/messages/acme/answer", { token: "t1", answer: "approve" }]]));
  });

  it("is not offered to a credential for the product area alone, and reads nothing for it", async () => {
    server.scopes = ["product"];
    serve([question("t1", "Merge #7?")]);
    draw(<TechLeadDoor project="acme" />);
    await waitFor(() => expect(server.reads).toContain("/api/v1/whoami"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button", { name: /Tech lead/ })).toBeNull();
    expect(server.reads).not.toContain("/api/v1/messages/acme");
  });

  it("is not offered, and reads nothing, before the project list says the line is registered", async () => {
    server.lines = null;
    serve([question("t1", "Merge #7?")]);
    draw(<TechLeadDoor project="acme" />);
    await waitFor(() => expect(server.reads).toEqual(expect.arrayContaining(["/api/v1/whoami", "/api/v1/projects"])));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button", { name: /Tech lead/ })).toBeNull();
    expect(server.reads).not.toContain("/api/v1/messages/acme");
  });

  it("is offered when the project list could not be read, which says nothing of the line", async () => {
    server.lines = new Refusal(500, { detail: "the registry did not answer" });
    serve([question("t1", "Merge #7?")]);
    draw(<TechLeadDoor project="acme" />);
    expect(await screen.findByRole("button", { name: "Tech lead 1 question waits on you" })).toBeTruthy();
  });

  it("is not offered for a line no longer registered, whose spend is still shown", async () => {
    server.lines = ["borea"];
    serve([question("t1", "Merge #7?")]);
    draw(<TechLeadDoor project="acme" />);
    await waitFor(() => expect(server.reads).toContain("/api/v1/projects"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button", { name: /Tech lead/ })).toBeNull();
  });
});

describe("the line page's tech lead", () => {
  it("says the same number in its heading", async () => {
    serve([question("t1", "Merge #7?"), question("t2", "Merge #8?")]);
    draw(<TechLead project="acme" />);
    expect(await screen.findByRole("heading", { name: "Tech lead 2 questions wait on you" })).toBeTruthy();
  });
});
