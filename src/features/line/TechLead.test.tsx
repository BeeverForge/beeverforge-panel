// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#67. The tech lead's conversation draws a person's turns on the
// person's side and the factory's on its own, whole and in time order, with each line break kept,
// each waiting question once where it was asked, and a suggestion on the turn it was proposed in.
// The rows are shaped as the core writes them (`told` a person, `said` the factory).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refusal, Unreachable } from "../../api/http";
import { keys } from "../../api/queries";
import type { ChannelMessage, MessagesRead } from "../../api/types";
import { mayDoAll } from "../../testing/may";
import { useToasts } from "../../ui/toast";
import { TechLead } from "./TechLead";

const server = vi.hoisted(() => ({
  messages: null as unknown,
  /** Set, the next reads of the conversation fail with it. */
  failing: null as Error | null,
  /** What `POST /api/act/ask` answers, and the questions it was sent. */
  ask: null as ((question: string) => Promise<unknown>) | null,
  asked: [] as string[],
}));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    if (path !== "/api/v1/messages/acme") return [];
    if (server.failing) throw server.failing;
    return server.messages;
  },
  post: async (path: string, body: { params?: { question?: string } }) => {
    if (path !== "/api/act/ask" || !server.ask) throw new Error(`unexpected POST ${path}`);
    server.asked.push(body.params?.question ?? "");
    return server.ask(body.params?.question ?? "");
  },
}));

const row = (kind: string, text: string, ts: string, over: Partial<ChannelMessage> = {}): ChannelMessage => ({ kind, text, ts, token: "", answer: "", by: "", ...over });
const serve = (messages: ChannelMessage[], more: Partial<MessagesRead> = {}) => {
  server.messages = { project: "acme", messages, pending: [], suggestion: null, ...more };
};
let client: QueryClient;
const draw = async () => {
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  render(
    <QueryClientProvider client={client}>
      <TechLead project="acme" />
    </QueryClientProvider>,
  );
  return screen.findByRole("list", { name: "The tech lead's conversation" });
};
const turns = (thread: HTMLElement) => within(thread).getAllByRole("listitem");
/** The conversation read again, as the page reads it after an answer or a change on the engine. */
const readAgain = () => act(() => client.refetchQueries({ queryKey: keys.messages("acme") }));
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Ask the tech lead" });
const send = () => screen.getByRole<HTMLButtonElement>("button", { name: "Ask" });
const askIt = (question: string) => {
  fireEvent.change(box(), { target: { value: question } });
  fireEvent.click(send());
};

beforeEach(() => {
  window.HTMLElement.prototype.scrollTo = () => {};
  server.failing = null;
  server.ask = null;
  server.asked = [];
  useToasts.setState({ toasts: [] });
});
afterEach(cleanup);

describe("whose side a turn is drawn on", () => {
  it("is the person's for `told` and the tech lead's for `said`", async () => {
    serve([row("told", "How is #7 doing?", "2026-12-03T10:00:00Z", { by: "ana" }), row("said", "#7 is at review.", "2026-12-03T10:00:09Z")]);
    const thread = await draw();
    const [asked, answered] = turns(thread);
    expect(asked!.textContent).toContain("How is #7 doing?");
    expect(asked!.getAttribute("data-who")).toBe("you");
    expect(answered!.textContent).toContain("#7 is at review.");
    expect(answered!.getAttribute("data-who")).toBe("tl");
  });

  it("is the factory's for what it narrates unasked, as the core writes it", async () => {
    serve([row("said", "Picked up #7 · Add a login.", "2026-12-03T10:00:00Z")]);
    expect(turns(await draw())[0]!.getAttribute("data-who")).toBe("tl");
  });
});

describe("what the conversation holds", () => {
  it("is every turn the server sent, not the last twelve", async () => {
    serve(Array.from({ length: 30 }, (_, i) => row(i % 2 ? "told" : "said", `turn ${i}`, `2026-12-03T10:${String(i).padStart(2, "0")}:00Z`)));
    const thread = await draw();
    expect(turns(thread)).toHaveLength(30);
    expect(within(thread).getByText("turn 0")).toBeTruthy();
    expect(within(thread).getByText("turn 29")).toBeTruthy();
  });

  it("keeps the line breaks of a turn", async () => {
    serve([row("said", "Three things:\n- the build\n- the review\n\nand the merge.", "2026-12-03T10:00:00Z")]);
    const thread = await draw();
    expect(thread.querySelectorAll("ul li")).toHaveLength(2);
    expect(within(thread).getByText("the review")).toBeTruthy();
    expect(within(thread).getByText("and the merge.")).toBeTruthy();
  });

  it("draws Slack-style *bold* as bold, with no asterisks left", async () => {
    serve([row("said", "⏸️ *beeverforge-panel* — tickets are not being picked up\n*What:* a\n*Why:* b", "2026-12-03T10:00:00Z")]);
    const thread = await draw();
    expect(within(thread).getByText("beeverforge-panel").tagName).toBe("STRONG");
    expect(within(thread).getByText("What:").tagName).toBe("STRONG");
    expect(thread.textContent).not.toContain("*");
  });

  it("draws markdown headings and quotes formatted", async () => {
    serve([row("said", "## In the words of who reported it\n> right under the header", "2026-12-03T10:00:00Z")]);
    const thread = await draw();
    expect(within(thread).getByRole("heading", { name: "In the words of who reported it" })).toBeTruthy();
    expect(thread.querySelector("blockquote")?.textContent).toContain("right under the header");
    expect(thread.textContent).not.toMatch(/##|>/);
  });

  it("draws a staged draft's parameter formatted", async () => {
    serve([], {
      suggestion: { token: "s9", action: "create_card", params: { body: "## Heading\n> quoted *bold*" }, labels: {}, live: true, reason: "" },
    });
    const thread = await draw();
    expect(within(thread).getByRole("heading", { name: "Heading" })).toBeTruthy();
    expect(thread.textContent).not.toMatch(/##|>|\*/);
  });

  it("reads a message with no markup as before", async () => {
    serve([row("said", "just words, 2 * 3 stays", "2026-12-03T10:00:00Z")]);
    expect(within(await draw()).getByText("just words, 2 * 3 stays")).toBeTruthy();
  });

  it("does not draw the rows that are not turns", async () => {
    serve([
      row("said", "Picked up #7.", "2026-12-03T10:00:00Z"),
      row("asked", "Merge #7?", "2026-12-03T10:01:00Z", { token: "t1" }),
      row("answered", "", "2026-12-03T10:02:00Z", { token: "t1", answer: "approve", by: "ana" }),
      row("held", "Which environment?", "2026-12-03T10:03:00Z", { token: "t2" }),
    ]);
    const thread = await draw();
    expect(turns(thread)).toHaveLength(1);
    expect(within(thread).queryByText("Which environment?")).toBeNull();
    expect(within(thread).queryByText("Merge #7?")).toBeNull();
  });
});

describe("a question that waits", () => {
  const waiting = { token: "t1", text: "Merge #7?", ts: "2026-12-03T10:01:00Z", options: [{ key: "approve", label: "Merge" }, { key: "reject", label: "Not yet" }] };

  it("is drawn once, with its answers, even though the store also holds the `asked` row it was written as", async () => {
    serve([row("said", "Picked up #7.", "2026-12-03T10:00:00Z"), row("asked", "Merge #7?", "2026-12-03T10:01:00Z", { token: "t1" })], { pending: [waiting] });
    const thread = await draw();
    expect(within(thread).getAllByText("Merge #7?")).toHaveLength(1);
    expect(within(thread).getByRole("button", { name: /Merge/ })).toBeTruthy();
    expect(within(thread).getByRole("button", { name: /Not yet/ })).toBeTruthy();
  });

  it("is drawn where it was asked in time, and not at the bottom", async () => {
    serve([row("said", "before", "2026-12-03T09:00:00Z"), row("said", "after", "2026-12-03T11:00:00Z")], { pending: [waiting] });
    const thread = await draw();
    const order = turns(thread).map((li) => li.textContent ?? "");
    expect(order).toHaveLength(3);
    expect(order[0]).toContain("before");
    expect(order[1]).toContain("Merge #7?");
    expect(order[2]).toContain("after");
  });
});

describe("a suggestion", () => {
  // As the core stages one: the verb and the card, what the proposal adds to them, and what each parameter of the verb is.
  const suggestion = {
    token: "s1",
    action: "resume",
    issue: "7",
    params: {},
    labels: { project: "the project's name in this deployment's registry", issue: "the ticket's number on the client's board, digits only", choice: "which of the options the parked job offered" },
    live: true,
    reason: "",
  };

  it("is on the turn it was proposed in, with its button there", async () => {
    serve([row("said", "#7 is on hold. Retrying is the usual answer.", "2026-12-03T10:00:00Z", { token: "s1" }), row("said", "A later word.", "2026-12-03T10:05:00Z")], { suggestion });
    const thread = await draw();
    const [proposed, later] = turns(thread);
    expect(within(proposed!).getByText(/It proposes:/).textContent).toBe("It proposes: resume #7");
    expect(within(proposed!).getByRole("button", { name: "Do it" })).toBeTruthy();
    expect(within(later!).queryByRole("button", { name: "Do it" })).toBeNull();
  });

  it("shows what an adjust will change, above its button, on the turn it was proposed in", async () => {
    const adjust = { token: "s2", action: "adjust", issue: "87", params: { instruction: "Keep the header row on an empty week." }, labels: { instruction: "WHAT TO CHANGE" }, live: true, reason: "" };
    serve([row("said", "I would send #87 back for one more pass.", "2026-12-03T10:00:00Z", { token: "s2" })], { suggestion: adjust });
    const thread = await draw();
    const proposed = turns(thread)[0]!;
    expect(within(proposed).getByText(/It proposes:/).textContent).toBe("It proposes: adjust #87");
    expect(within(proposed).getByText("Keep the header row on an empty week.")).toBeTruthy();
    expect(within(proposed).getByText("WHAT TO CHANGE")).toBeTruthy();
  });

  it("is still shown, at the end, when the turn it was proposed in is not in the conversation", async () => {
    serve([row("said", "something else", "2026-12-03T10:00:00Z", { token: "other" })], { suggestion });
    const thread = await draw();
    expect(within(thread).getAllByRole("button", { name: "Do it" })).toHaveLength(1);
    expect(turns(thread).at(-1)!.textContent).toContain("It proposes: resume #7");
  });

  it("says why one that is no longer offered is not, as a sentence and with the remedy", async () => {
    serve([row("said", "#7 is on hold.", "2026-12-03T10:00:00Z", { token: "s1" })], { suggestion: { ...suggestion, live: false, reason: "expired" } });
    const thread = await draw();
    expect(within(thread).queryByRole("button", { name: "Do it" })).toBeNull();
    expect(within(thread).getByText(/ask again so the tech lead looks at the floor as it is now/)).toBeTruthy();
  });
});

describe("a conversation with nothing in it", () => {
  it("says so, and draws no turn", async () => {
    serve([row("held", "Which environment?", "2026-12-03T10:00:00Z")]);
    const thread = await draw();
    expect(within(thread).getByText(/Nothing said yet/)).toBeTruthy();
  });
});

// BeeverForge/beeverforge-panel#262. An answer takes minutes of reading the repository, and the
// core writes the question down before that and the answer before it returns it.
describe("asking", () => {
  const before = [row("said", "Picked up #7.", "2026-12-03T10:00:00Z")];

  it("draws the question and that the tech lead is working on it at once, and empties the box", async () => {
    serve(before);
    server.ask = () => new Promise(() => {});
    const thread = await draw();
    askIt("How is #7 doing?");
    await waitFor(() => expect(turns(thread)).toHaveLength(3));
    const [, asked, working] = turns(thread);
    expect(asked!.getAttribute("data-who")).toBe("you");
    expect(asked!.textContent).toContain("How is #7 doing?");
    expect(working!.textContent).toMatch(/reading the repository to answer — an answer takes minutes/);
    expect(working!.textContent).toMatch(/\d+s so far/);
    expect(box().value).toBe("");
    expect(server.asked).toEqual(["How is #7 doing?"]);
  });

  it("draws the answer the server returned even when the read after it fails", async () => {
    serve(before);
    server.ask = async () => {
      server.failing = new Unreachable(new TypeError("Failed to fetch"));
      return { ok: true, message: "#7 is at review; nothing waits on you.", code: "", data: {} };
    };
    const thread = await draw();
    askIt("How is #7 doing?");
    await waitFor(() => expect(within(thread).getByText("#7 is at review; nothing waits on you.")).toBeTruthy());
    const [, asked, answered] = turns(thread);
    expect(asked!.textContent).toContain("How is #7 doing?");
    expect(answered!.getAttribute("data-who")).toBe("tl");
    expect(thread.textContent).not.toMatch(/reading the repository/);
    expect((await screen.findByRole("status")).textContent).toMatch(/could not be read again/);
  });

  it("draws each turn once when the read after the answer holds them", async () => {
    serve(before);
    server.ask = async (question) => {
      serve([...before, row("told", question, "2026-12-03T10:01:00Z", { by: "ana" }), row("said", "#7 is at review.", "2026-12-03T10:03:00Z")]);
      return { ok: true, message: "#7 is at review.", code: "", data: {} };
    };
    const thread = await draw();
    askIt("How is #7 doing?");
    // The server's rows, with the server's times, are the ones drawn once the read has them.
    await waitFor(() => expect(turns(thread)[1]!.querySelector("time")!.getAttribute("title")).toBe("2026-12-03T10:01:00Z"));
    expect(turns(thread)).toHaveLength(3);
    expect(within(thread).getAllByText("How is #7 doing?")).toHaveLength(1);
    expect(within(thread).getAllByText("#7 is at review.")).toHaveLength(1);
    expect(turns(thread)[2]!.querySelector("time")!.getAttribute("title")).toBe("2026-12-03T10:03:00Z");
  });

  it("does not draw a turn the server held again when a later read has dropped an older row of the same words", async () => {
    const old = row("told", "Status?", "2026-12-03T09:00:00Z");
    serve([old, ...before]);
    server.ask = async (question) => {
      serve([old, ...before, row("told", question, "2026-12-03T10:01:00Z"), row("said", "All quiet.", "2026-12-03T10:02:00Z")]);
      return { ok: true, message: "All quiet.", code: "", data: {} };
    };
    const thread = await draw();
    askIt("Status?");
    await waitFor(() => expect(within(thread).getByText("All quiet.").closest("li")!.querySelector("time")!.getAttribute("title")).toBe("2026-12-03T10:02:00Z"));
    // The server keeps its newest rows: the oldest falls out of the window.
    serve([...before, row("told", "Status?", "2026-12-03T10:01:00Z"), row("said", "All quiet.", "2026-12-03T10:02:00Z")]);
    await readAgain();
    await waitFor(() => expect(turns(thread)).toHaveLength(3));
    expect(within(thread).getAllByText("Status?")).toHaveLength(1);
    expect(within(thread).getAllByText("All quiet.")).toHaveLength(1);
  });

  it("draws a question asked again in the same words a second time", async () => {
    const once = [...before, row("told", "Status?", "2026-12-03T10:01:00Z"), row("said", "Quiet.", "2026-12-03T10:02:00Z")];
    serve(once);
    server.ask = () => new Promise(() => {});
    const thread = await draw();
    askIt("Status?");
    await waitFor(() => expect(within(thread).getAllByText("Status?")).toHaveLength(2));
  });

  it("puts the question back in the box, and says why, when the tech lead does not take it", async () => {
    serve(before);
    server.ask = async () => {
      throw new Refusal(409, { ok: false, message: "I could not work that out just now.", detail: "I could not work that out just now." });
    };
    const thread = await draw();
    askIt("How is #7 doing?");
    await waitFor(() => expect(box().value).toBe("How is #7 doing?"));
    expect(turns(thread)).toHaveLength(1);
    expect(useToasts.getState().toasts.at(-1)).toMatchObject({ tone: "alarm", body: "I could not work that out just now." });
  });
});

describe("a read that fails after the conversation was shown", () => {
  const shown = [row("said", "Picked up #7.", "2026-12-03T10:00:00Z")];

  it("keeps the conversation, says it could not be read again and may be old, and leaves Send on", async () => {
    serve(shown);
    const thread = await draw();
    server.failing = new Refusal(500, { detail: "the message store did not answer" });
    await readAgain();
    expect((await screen.findByRole("status")).textContent).toBe("This conversation could not be read again — the message store did not answer. What is above may be old.");
    expect(within(thread).getByText("Picked up #7.")).toBeTruthy();
    fireEvent.change(box(), { target: { value: "Still there?" } });
    expect(send().disabled).toBe(false);
  });

  it("says a refusal in the server's words and turns the box and Send off until a read answers", async () => {
    serve(shown);
    const thread = await draw();
    fireEvent.change(box(), { target: { value: "Still there?" } });
    // Its own full stop is not doubled by the sentence it is set in.
    server.failing = new Refusal(403, { detail: "this credential is scoped to product." });
    await readAgain();
    expect((await screen.findByRole("status")).textContent).toBe(
      "This session may not read this conversation — this credential is scoped to product. Send is off until it may; what is above is the last thing this page was shown.",
    );
    expect(within(thread).getByText("Picked up #7.")).toBeTruthy();
    expect(box().disabled).toBe(true);
    expect(send().disabled).toBe(true);

    server.failing = null;
    await readAgain();
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(box().disabled).toBe(false);
    expect(send().disabled).toBe(false);
  });

  it("withdraws a refusal, and turns Send back on, when the stream pushes the conversation", async () => {
    serve(shown);
    await draw();
    server.failing = new Refusal(403, { detail: "this credential is scoped to product" });
    await readAgain();
    await screen.findByRole("status");
    // A frame of the floor socket is an answer to a credential its gate still accepts (live/floorSocket.ts).
    act(() => void client.setQueryData(keys.messages("acme"), { project: "acme", messages: [...shown, row("said", "Merged #7.", "2026-12-03T10:05:00Z")], pending: [], suggestion: null }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.getByText("Merged #7.")).toBeTruthy();
    expect(box().disabled).toBe(false);
  });

  it("turns Send off for a first read that is refused too", async () => {
    server.failing = new Refusal(403, { detail: "this credential is scoped to product" });
    serve(shown);
    client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    render(
      <QueryClientProvider client={client}>
        <TechLead project="acme" />
      </QueryClientProvider>,
    );
    expect((await screen.findByRole("status")).textContent).toBe("This session may not read this conversation — this credential is scoped to product. Send is off until it may.");
    expect(screen.queryByRole("list", { name: "The tech lead's conversation" })).toBeNull();
    expect(box().disabled).toBe(true);
  });
});
