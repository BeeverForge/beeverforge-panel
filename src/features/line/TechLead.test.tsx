// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#67. The tech lead's conversation draws a person's turns on the
// person's side and the factory's on its own, whole and in time order, with each line break kept,
// each waiting question once where it was asked, and a suggestion on the turn it was proposed in.
// The rows are shaped as the core writes them (`told` a person, `said` the factory).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChannelMessage, MessagesRead } from "../../api/types";
import { TechLead } from "./TechLead";

const server = vi.hoisted(() => ({ messages: null as unknown }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    if (path !== "/api/v1/messages/acme") return [];
    return server.messages;
  },
}));

const row = (kind: string, text: string, ts: string, over: Partial<ChannelMessage> = {}): ChannelMessage => ({ kind, text, ts, token: "", answer: "", by: "", ...over });
const serve = (messages: ChannelMessage[], more: Partial<MessagesRead> = {}) => {
  server.messages = { project: "acme", messages, pending: [], suggestion: null, ...more };
};
const draw = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TechLead project="acme" />
    </QueryClientProvider>,
  );
  return screen.findByRole("list", { name: "The tech lead's conversation" });
};
const turns = (thread: HTMLElement) => within(thread).getAllByRole("listitem");

beforeEach(() => {
  window.HTMLElement.prototype.scrollTo = () => {};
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
