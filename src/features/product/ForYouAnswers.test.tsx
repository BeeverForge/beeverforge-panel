// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#317. For you gathers what waits for the person (#225, decision 4): the
// proposals waiting in any of their conversations, with the buttons of the reply that asked, what the
// role waits for, and the requirements to settle. An answer given in For you is drawn on the reply too,
// and the other way round. The page and the conversation's hook are the real ones; the socket and the
// server's answers are stand-ins, in the core's shapes (`product/agenda.py`, `api/product_chat.py`).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { useLive } from "../../live/status";
import { WORDS } from "../../testing/words";
import { useAnswers } from "./answers";
import { ProductPage } from "./ProductPage";

const server = vi.hoisted(() => ({
  items: [] as Record<string, unknown>[],
  unread: "",
  reads: 0,
  /** A read of the list the test holds back. */
  hold: undefined as Promise<void> | undefined,
  clicks: [] as Record<string, string>[],
  answer: (async () => ({})) as (params: Record<string, string>) => Promise<unknown>,
}));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, string>) => {
    const ok = (data: unknown) => ({ ok: true, message: "", data });
    if (name === "product_sessions") return ok({ agent: "Nina", sessions: [{ session: "", title: "Exports", last: "", last_ts: "2026-12-04T10:00:00Z" }, { session: "k3f9a2", title: "Month-end", last: "", last_ts: "2026-12-04T10:00:00Z" }] });
    if (name === "product_agenda") return (server.reads++, await server.hold, ok({ items: server.items, about: "What Nina is waiting for from you.", empty: "Nothing is waiting on you here.", unread: server.unread }));
    if (name === "product_requirements") return ok({ requirements: [{ number: 1, title: "Print", status: "accepted" }, { number: 2, title: "Export the list", status: "proposed" }] });
    if (name !== "product_answer") return ok({});
    server.clicks.push(params);
    return server.answer(params);
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

class Socket {
  static all: Socket[] = [];
  static OPEN = 1;
  readyState = Socket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  constructor() {
    Socket.all.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  send() {}
  close() {}
}
const hear = (frame: Record<string, unknown>) => act(() => Socket.all.at(-1)!.onmessage?.({ data: JSON.stringify(frame) }));
const row = (role: string, text: string, id: string, in_reply_to = "", more = {}) => ({ role, text, id, in_reply_to, actor: "", ts: "2026-12-04T10:00:00Z", mine: role !== "agent", ...more });

const LABELS = { approve: "Confirm and record", reject: "Do not record" };
const said = { chip: "awaited from you", since: "2026-12-04T10:00:00Z", when: "since 2026-12-04", direction: "awaited", opens: "conversation" };
/** A proposal as the agenda carries it: its text, and what the `staged` frame of its conversation carries. */
const proposal = (token: string, title: string, more: Record<string, unknown> = {}) => ({ ...said, kind: "proposal", subject: token, token, said: "your answer to a proposal", what: `Title: ${title}`, text: `Title: ${title}\nContent: the whole of ${title}`, at: "own", session: "", ...LABELS, proposal: { title }, ...more });
const HERE = proposal("t1", "Export the trail list");
const THERE = proposal("t2", "Close the books", { session: "k3f9a2" });
const KEPT = proposal("", "Colour the export", { subject: "d9", said: "your yes to what was proposed to you: say so in its conversation", text: "Colour the export", approve: undefined, reject: undefined, proposal: undefined, session: "k3f9a2" });
const QUESTION = { ...said, kind: "decision", subject: "x", said: "a decision from you", what: "Which week first?", at: "own", session: "k3f9a2" };
const REQUIREMENT = { ...said, kind: "requirement", subject: "REQ-0002", said: "your yes or no on requirement 2", what: "Export the list", at: "room", number: 2, title: "Export the list", status: "proposed" };

/** The first conversation, whose reply asked about t1. */
const asks = (token = "t1", title = "Export the trail list") => {
  const staged = { token, ...LABELS, proposal: { title } };
  hear({ kind: "history", turns: [row("person", "I need it", "m1")], staged: null });
  hear({ kind: "reply", id: "12.0", text: "Shall I record it?", in_reply_to: "m1", options: { ...staged, typed: "Or say yes." } });
  hear({ kind: "staged", staged });
};
const open = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WordsContext.Provider value={WORDS}>
        <ProductPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByLabelText("Message Nina");
  await waitFor(() => expect(server.reads).toBe(1));
};
const forYou = async () => {
  fireEvent.click(screen.getByRole("button", { name: /^For you/ }));
  return within(await screen.findByRole("complementary", { name: "For you" }));
};
const item = (title: string) => within(screen.getByRole("complementary", { name: "For you" })).getByText(title).closest("li")!;
const reply = () => screen.getByText("Shall I record it?").closest<HTMLElement>("[data-who]")!;
const strip = (at: HTMLElement) => within(at).queryByRole("group");
const press = (at: HTMLElement, name: string) => {
  const button = within(at).getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
};
/** The server's answer to a click, held until the test lets it go; the list it gives after is `then`. */
const slowly = (then: Record<string, unknown>[]) => {
  let go = () => {};
  server.answer = () => new Promise((done) => (go = () => ((server.items = then), done({ ok: true, message: "Recorded: a proposed requirement.", data: {} }))));
  return () => act(async () => go());
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  useAnswers.setState({ given: {} });
  vi.stubGlobal("WebSocket", Socket);
  Element.prototype.scrollTo = () => {};
  Object.assign(server, { items: [HERE, THERE], unread: "", reads: 0, hold: undefined, clicks: [] });
  server.answer = async (p) => {
    server.items = server.items.filter((i) => i.token !== p.token);
    return { ok: true, message: p.answer === "approve" ? "Recorded: a proposed requirement." : "Not recorded. Nothing was written.", data: {} };
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useLive.getState().set({ product: "connecting", productEnded: null });
});

describe("what For you holds", () => {
  it("is the proposals, what the role waits for, and the requirements to settle, as the server lists them", async () => {
    server.items = [QUESTION, HERE, THERE, REQUIREMENT];
    await open();
    expect(screen.getByRole("button", { name: /^For you 4 ?waiting$/ })).toBeTruthy();
    const view = await forYou();
    const parts = ["Proposals to confirm", "Nina is waiting for", "Requirements to settle"].map((name) => within(view.getByRole("region", { name })));
    expect(parts.map((p) => p.getAllByRole("listitem").map((li) => li.querySelector("b")!.textContent))).toEqual([["Export the trail list", "Close the books"], ["Which week first?"], ["Export the list"]]);
  });

  it("has no heading over nothing, and says what the server could not read beside what it could", async () => {
    server.items = [THERE];
    server.unread = "I could not read the requirements still to settle just now.";
    await open();
    const view = await forYou();
    expect(view.getAllByRole("region")).toHaveLength(1);
    expect(view.getByText(server.unread)).toBeTruthy();
    expect(view.queryByText("Nothing is waiting on you here.")).toBeNull();
  });

  it("offers a proposal of another conversation with the server's two words, and answers the one it names", async () => {
    await open();
    await forYou();
    const there = item("Close the books");
    expect(there.textContent).toContain("the whole of Close the books");
    expect(within(strip(there)!).getAllByRole("button").map((b) => b.textContent)).toEqual(["Confirm and record", "Do not record"]);
    press(there, "Do not record");
    await within(there).findByText("Not recorded. Nothing was written.");
    expect(server.clicks).toEqual([{ project: "borea", token: "t2", answer: "reject", yes: true, message_id: expect.stringMatching(/^[a-z0-9]{8,}$/) }]);
  });

  it.each([
    ["agreed to by saying so", KEPT, "Colour the export"],
    ["listed without its two words", proposal("t3", "Print in colour", { approve: undefined, reject: undefined, session: "k3f9a2" }), "Print in colour"],
  ])("offers no button for a proposal %s, and opens the conversation it is answered in", async (_, one, title) => {
    server.items = [one];
    await open();
    await forYou();
    expect(strip(item(title))).toBeNull();
    press(item(title), "Open the conversation it was asked in");
    expect(await screen.findByRole("heading", { name: "Month-end" })).toBeTruthy();
  });

  it("opens a requirement on its own row, where it is accepted or dropped, with the focus there", async () => {
    server.items = [REQUIREMENT];
    await open();
    press(await forYou().then(() => item("Export the list")), "Open requirement 2");
    const view = await screen.findByRole("complementary", { name: "Requirements" });
    const its = (await within(view).findByText("Export the list")).closest("li")!;
    await waitFor(() => expect(document.activeElement).toBe(its));
  });
});

describe("a proposal answered in For you", () => {
  it("is on its way, and then answered, on the reply that asked as well", async () => {
    const land = slowly([THERE]);
    await open();
    asks();
    await forYou();
    press(item("Export the trail list"), "Confirm and record");
    await waitFor(() => expect(strip(reply())!.textContent).toBe("Your answer: Confirm and recordsending…"));
    // The server takes it off what waits before the work it asked for is done, and says so.
    server.items = [THERE];
    hear({ kind: "staged", staged: null });
    await screen.findByRole("button", { name: /^For you 1 ?waiting$/ });
    for (const at of [reply(), item("Export the trail list")]) expect(strip(at)!.textContent).toBe("Your answer: Confirm and recordsending…");
    await land();
    await waitFor(() => expect(strip(reply())!.getAttribute("data-state")).toBe("recorded"));
    expect(strip(reply())!.textContent).toContain("Recorded: a proposed requirement.");
    expect(server.clicks).toHaveLength(1);
  });

  it("stays in its place with the server's sentence once the server lists it no more, and keeps the focus", async () => {
    await open();
    await forYou();
    press(item("Export the trail list"), "Confirm and record");
    await screen.findByRole("button", { name: /^For you 1 ?waiting$/ });
    const titles = [...screen.getByRole("region", { name: "Proposals to confirm" }).querySelectorAll("li > b")].map((b) => b.textContent);
    expect(titles).toEqual(["Export the trail list", "Close the books"]);
    const answered = strip(item("Export the trail list"))!;
    expect(answered.getAttribute("data-state")).toBe("recorded");
    expect(within(answered).queryByRole("button")).toBeNull();
    expect(document.activeElement).toBe(answered);
    // Opened again, it holds what waits.
    fireEvent.click(screen.getByRole("button", { name: /^For you/ }));
    const again = await forYou();
    expect(again.queryByText("Export the trail list")).toBeNull();
  });

  it("says a refusal on both, in the server's words, and keeps the buttons while the server says it waits", async () => {
    const { Refusal } = await import("../../api/http");
    server.answer = async () => {
      throw new Refusal(403, { ok: false, detail: "only an approver of this product says yes" });
    };
    await open();
    asks();
    await forYou();
    press(item("Export the trail list"), "Confirm and record");
    await waitFor(() => expect(screen.getAllByText("only an approver of this product says yes")).toHaveLength(2));
    for (const at of [item("Export the trail list"), reply()]) {
      expect(strip(at)!.textContent).toMatch(/^Refused/);
      expect(within(strip(at)!).getByRole("button", { name: "Confirm and record" })).toBeTruthy();
    }
  });

  it("is not offered again by a list the server gave before the answer", async () => {
    await open();
    await forYou();
    let read = () => {};
    server.hold = new Promise((done) => (read = done));
    press(item("Export the trail list"), "Confirm and record");
    await screen.findByText("Recorded: a proposed requirement.");
    expect(screen.getByRole("button", { name: /^For you 2 ?waiting$/ })).toBeTruthy();
    expect(within(strip(item("Export the trail list"))!).queryByRole("button")).toBeNull();
    await act(async () => read());
    await screen.findByRole("button", { name: /^For you 1 ?waiting$/ });
  });

  it("keeps a refusal and takes the buttons away when the server, asked again, says it no longer waits", async () => {
    const { Refusal } = await import("../../api/http");
    server.answer = async () => {
      server.items = [THERE];
      throw new Refusal(409, { ok: false, detail: "that proposal was already answered" });
    };
    await open();
    await forYou();
    press(item("Export the trail list"), "Confirm and record");
    await screen.findByRole("button", { name: /^For you 1 ?waiting$/ });
    expect(strip(item("Export the trail list"))!.textContent).toMatch(/^Refusedthat proposal was already answered/);
    expect(within(strip(item("Export the trail list"))!).queryByRole("button")).toBeNull();
  });

  it("is offered again when the server, asked after the answer, still says it waits", async () => {
    const land = slowly([HERE]);
    await open();
    await forYou();
    press(item("Export the trail list"), "Confirm and record");
    await waitFor(() => expect(server.clicks).toHaveLength(1));
    // The list is read a while after the answer: a clock that stands still would say nothing of the order.
    let at = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => (at += 5));
    await land();
    await waitFor(() => expect(within(item("Export the trail list")).getByRole("button", { name: "Confirm and record" })).toBeTruthy());
    clock.mockRestore();
  });

  it("is not drawn in the conversation open beside it when another one asked, and is on its reply when that one is opened", async () => {
    await open();
    asks("t9", "Something else");
    await forYou();
    press(item("Close the books"), "Do not record");
    await screen.findByText("Not recorded. Nothing was written.");
    expect(within(screen.getByRole("log")).queryByText("Not recorded. Nothing was written.")).toBeNull();
    expect(strip(reply())!.getAttribute("data-state")).toBe("waiting");

    press(item("Close the books"), "Open the conversation it was asked in");
    await screen.findByRole("heading", { name: "Month-end" });
    // A no is recorded nowhere: the history holds only the reply that asked, with the proposal written in it.
    hear({ kind: "history", turns: [row("agent", "Shall I record it?", "r7", "m7", { folds: [{ title: "Close the books" }] }), row("agent", "Later.", "r8", "m8")], staged: null });
    await waitFor(() => expect(strip(reply())?.getAttribute("data-state")).toBe("declined"));
    expect(strip(reply())!.textContent).toContain("Not recorded. Nothing was written.");
  });
});

describe("a proposal answered on its reply", () => {
  it("is on its way, and then answered, in For you as well", async () => {
    const land = slowly([THERE]);
    await open();
    asks();
    await forYou();
    press(reply(), "Confirm and record");
    await waitFor(() => expect(strip(item("Export the trail list"))!.textContent).toBe("Your answer: Confirm and recordsending…"));
    await land();
    await screen.findByRole("button", { name: /^For you 1 ?waiting$/ });
    expect(strip(item("Export the trail list"))!.getAttribute("data-state")).toBe("recorded");
    expect(within(item("Export the trail list")).getByText("Recorded: a proposed requirement.")).toBeTruthy();
  });

  it("leaves For you when it was answered elsewhere, which the conversation is told with no reply", async () => {
    await open();
    asks();
    await forYou();
    const before = server.reads;
    server.items = [THERE];
    hear({ kind: "staged", staged: null });
    await screen.findByRole("button", { name: /^For you 1 ?waiting$/ });
    expect(server.reads).toBeGreaterThan(before);
    expect(screen.queryByText("Export the trail list")).toBeNull();
  });
});
