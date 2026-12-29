// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#335. The product's room offers each control to who the server says may use it:
// the message box and all that only starts a sentence in it, the answers to a proposal, a conversation's name
// and its end, what a requirement's status allows, the two reads of the board, and a file's two ends. The page,
// the dock's drawer, the conversation's hook and the requests are the real ones; the server is a stand-in at
// the browser's own doors, `fetch` and the socket, shaped as the core at `contract/core-ref` answers.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { useLive } from "../../live/status";
import { WORDS } from "../../testing/words";
import { useAnswers } from "./answers";
import DockDrawer from "./DockDrawer";
import { ProductPage } from "./ProductPage";

/** The product open: a draft and a message not sent outlive the page, so each test has one of its own. */
const at = vi.hoisted(() => ({ project: "", n: 0 }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: at.project }),
}));

const ACTIONS = ["product_say", "product_answer", "product_session_rename", "product_session_delete", "product_break_down", "product_accept", "product_drop", "product_triage", "product_pending", "product_file_attachment", "product_discard_attachment"];
const why = (action: string) => `vera may not run ${action} here: ask somebody who holds the role`;
const VERA = { id: "vera", display: "Vera", known: true, scopes: null as string[] | null, roles: ["viewer"], projects: null, logout: null };
const LABELS = { approve: "Confirm and record", reject: "Do not record" };
const STAGED = { token: "t1", ...LABELS, proposal: { title: "Export the trail list" } };
const said = { chip: "awaited", since: "2026-12-04T10:00:00Z", when: "since 2026-12-04", direction: "awaited", opens: "conversation", at: "own", session: "" };
const proposal = (token: string, title: string) => ({ ...said, kind: "proposal", subject: token, token, said: "your answer to a proposal", text: `Title: ${title}`, ...LABELS, proposal: { title } });
const PROPOSAL = proposal("t2", "Close the books");
const PROPOSAL_ON_NONE = proposal("t5", "Rename the export");
const QUESTION = { ...said, kind: "decision", subject: "x", said: "a decision from you", what: "Which week first?" };
const PARKED = { ...said, kind: "parked", subject: "9", said: "#9 needs you", what: "Its work stopped.", card: "9", opens: "card", at: "room" };
const REQUIREMENT = { ...said, kind: "requirement", subject: "REQ-0002", said: "your yes or no on requirement 2", what: "Export the list", at: "room", number: 2 };

let server: {
  me: typeof VERA;
  /** What the server refuses this person; it allows the rest. */
  refused: string[];
  /** The cards whose proposals it does not let them answer. With one, it says that the answer is by card. */
  kept: string[];
  fails: boolean;
  /** A core that keeps the version read from a credential for the product area alone, as each did up to 0.4.2. */
  older: boolean;
  held: Promise<void> | null;
  items: unknown[];
  /** Each time it was asked what this person may do, and each thing it was asked to do. */
  asks: string[];
  sent: string[];
};
let client: QueryClient;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function answer(address: string, init?: RequestInit): Promise<Response> {
  const url = new URL(address, "http://panel.invalid");
  const path = url.pathname;
  if (path === "/api/v1/whoami") return json(server.me);
  if (path === "/api/v1/version") return server.older && server.me.scopes ? json({ detail: "this credential is for the product area" }, 403) : json({ version: "1", reads: ["may", "may_card"] });
  if (path === "/api/v1/may") {
    server.asks.push(url.search);
    await server.held;
    if (server.fails) return json({ detail: "the grants could not be read" }, 500);
    const byCard = (name: string) => name === "product_answer" && server.kept.length > 0;
    const no = (name: string) => server.refused.includes(name) || (byCard(name) && server.kept.includes(url.searchParams.get("card") ?? ""));
    return json({ project: at.project, card: url.searchParams.get("card"), roles: ["viewer"], actions: Object.fromEntries(ACTIONS.map((name) => [name, no(name) ? { allowed: false, reason: "not_role", why: why(name) } : { allowed: true, per_card: byCard(name) }])) });
  }
  if (path.startsWith("/api/act/")) {
    const name = path.slice("/api/act/".length);
    const reads: Record<string, unknown> = {
      product_sessions: { agent: "Nina", keyed: true, sessions: [{ session: "k3f9a2", title: "Month-end", last: "Which week?", last_ts: "2026-12-04T10:00:00Z" }] },
      product_agenda: { items: server.items },
      product_requirements: { requirements: [{ number: 1, title: "Print the list", status: "accepted" }, { number: 2, title: "Export the list", status: "proposed" }] },
      product_board: { cards: [] },
      product_status: {},
    };
    if (name in reads) return json({ ok: true, message: "", data: reads[name] });
    server.sent.push(name);
    return json({ ok: true, message: "It was done.", data: {} });
  }
  if (path === `/api/product/${at.project}/attachments`) {
    if (init?.method !== "POST") return json({ files: [{ id: "f1", name: "plan.md", size: 12, filed: "" }] });
    server.sent.push("upload");
    return json({ ok: true, id: "a".repeat(64), name: "notes.txt" });
  }
  if (path.endsWith("/documents")) return json({ checked_at: "2026-12-04T10:00:00Z", documents: [{ path: "policies/leave.md", title: "Leave", type: "policy" }] });
  return json({});
}

class Socket {
  static all: Socket[] = [];
  static OPEN = 1;
  readyState = Socket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    Socket.all.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  send(frame: string) {
    if (JSON.parse(frame).kind === "say") server.sent.push("say");
  }
  close() {}
}
const hear = (...frames: Record<string, unknown>[]) => act(() => frames.forEach((f) => Socket.all.at(-1)!.onmessage?.({ data: JSON.stringify(f) })));
/** What the core opens: the person's own conversation, or the project's room in its place. */
const opens = (reads: "own" | "project", more: Record<string, unknown> = {}) => hear({ kind: "subscribed", private: reads === "own" }, { kind: "history", turns: [], staged: null, ...more });

/** The ask's place in the thread, which jsdom has none of. */
let onScreen: ((e: Partial<IntersectionObserverEntry>) => void) | null = null;
class Observer {
  constructor(seen: IntersectionObserverCallback) {
    onScreen = (e) => act(() => seen([e as IntersectionObserverEntry], this as unknown as IntersectionObserver));
  }
  observe() {}
  disconnect() {
    onScreen = null;
  }
}

/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock: the
 *  stand-in answers in a few, so a slow machine passes no later request by. */
const settled = () =>
  act(async () => {
    for (let turn = 0; turn < 8; turn++) await new Promise((r) => setTimeout(r, 0));
  });
const mount = async (what: ReactNode) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>{what}</WordsContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByLabelText("Message Nina");
  await settled();
};
/** The page on the person's own conversation, where nothing was said yet and one proposal waits. */
const openPage = async () => {
  await mount(<ProductPage />);
  opens("own", { staged: STAGED });
};
const openDock = async () => {
  await mount(<DockDrawer project={at.project} onClose={() => {}} />);
  opens("own", { staged: STAGED });
};
/** The server refuses these from now on, and is asked again. */
const refuse = async (...actions: string[]) => {
  server.refused.push(...actions);
  void client.invalidateQueries({ queryKey: ["may"] });
  await settled();
};
const allowAgain = async () => {
  server.refused = [];
  void client.invalidateQueries({ queryKey: ["may"] });
  await settled();
};

const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message Nina");
const talk = () => box().closest<HTMLElement>("[class*=chat]")!;
const panel = () => document.getElementById("product-panel")!;
/** By its name, read off the button itself: every role of the page is worked out anew at each query by role, and
 *  these are asked for a hundred times over. */
const buttons = (name: string, where: HTMLElement = document.body) => [...where.querySelectorAll("button")].filter((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const button = (name: string, where?: HTMLElement) => buttons(name, where)[0] ?? null;
const view = async (id: string) => {
  if (!document.querySelector(`[data-panel="${id}"][aria-pressed="true"]`)) fireEvent.click(document.querySelector(`[data-panel="${id}"]`)!);
  await settled();
};
const describedBy = () => (box().getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean).map((id) => document.getElementById(id)!.textContent).join(" ");
const type = (value: string) => fireEvent.input(box(), { target: { value } });
const file = () => new File(["x"], "notes.txt", { type: "text/plain" });
const dropFile = () => fireEvent.drop(talk(), { dataTransfer: { files: [file()], types: ["Files"] } });

/** Every control of the room that does something, by the view it is in and the action it does. */
const CONTROLS: [name: string, action: string, view: string, there: () => unknown][] = [
  ["the message box", "product_say", "", () => !box().readOnly],
  ["Send", "product_say", "", () => !button("Send")!.disabled],
  ["Attach files", "product_say", "", () => button("Attach files")],
  ["Dictate", "product_say", "", () => button("Dictate")],
  ["New conversation", "product_say", "", () => button("New conversation")],
  ["a question to begin with", "product_say", "", () => button("What is being built right now?")],
  ["the yes under the thread", "product_answer", "", () => button(LABELS.approve, talk())],
  ["the no under the thread", "product_answer", "", () => button(LABELS.reject, talk())],
  ["Rename", "product_session_rename", "", () => button("Rename")],
  ["Delete", "product_session_delete", "", () => button("Delete")],
  ["the yes in For you", "product_answer", "you", () => button(LABELS.approve, panel())],
  ["the no in For you", "product_answer", "you", () => button(LABELS.reject, panel())],
  ["Ask, on a requirement", "product_say", "reqs", () => buttons("Ask", panel()).length === 2],
  ["Break down", "product_break_down", "reqs", () => button("Break down…", panel())],
  ["Accept", "product_accept", "reqs", () => button("Accept", panel())],
  ["Drop", "product_drop", "reqs", () => button("Drop", panel())],
  ["Triage the board", "product_triage", "cards", () => button("Triage the board", panel())],
  ["What is waiting on me", "product_pending", "cards", () => button("What is waiting on me", panel())],
  ["File into the product", "product_file_attachment", "docs", () => button("File into the product", panel())],
  ["Discard", "product_discard_attachment", "docs", () => button("Discard", panel())],
  ["Ask, on a document", "product_say", "docs", () => button("Ask", panel())],
];
async function offered() {
  const found: string[] = [];
  for (const id of ["", "you", "reqs", "cards", "docs"]) {
    if (id) await view(id);
    for (const [name, , where, there] of CONTROLS) if (where === id && there()) found.push(name);
  }
  return found;
}
const allBut = (...refused: string[]) => CONTROLS.filter(([, action]) => !refused.includes(action)).map(([name]) => name);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  at.project = `borea${++at.n}`;
  server = { me: VERA, refused: [], kept: [], fails: false, older: false, held: null, items: [PROPOSAL], asks: [], sent: [] };
  Socket.all = [];
  useAnswers.setState({ given: {} });
  vi.stubGlobal("fetch", answer);
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("IntersectionObserver", Observer);
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  window.matchMedia = ((query: string) => ({ matches: /min-width/.test(query), media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1600 });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  useLive.getState().set({ product: "connecting", productEnded: null });
});

describe("each control of the room follows its own action", () => {
  it("and all are offered to who may do everything, from one answer of the server's", async () => {
    server.items = [PROPOSAL, proposal("t3", "Print the list"), proposal("t4", "Colour the export")];
    await openPage();
    await view("you");
    expect(within(panel()).getAllByRole("button", { name: LABELS.approve })).toHaveLength(3);
    server.items = [PROPOSAL];
    void client.invalidateQueries({ queryKey: ["product-act", "product_agenda"] });
    await settled();
    expect(await offered()).toEqual(allBut());
    expect(server.asks).toEqual([`?project=${at.project}`]);
  });

  it.each(ACTIONS)("with %s refused, what does it goes and the rest stays", async (action) => {
    server.refused = [action];
    await openPage();
    expect(await offered()).toEqual(allBut(action));
    expect(server.sent).toEqual([]);
  });
});

describe("the message box, for a person who may not write", () => {
  it("stays in its place and in the tab order, with what was typed in it and the server's sentence as its description, and sends nothing", async () => {
    await openPage();
    type("half a thought");
    await refuse("product_say");
    expect(box().value).toBe("half a thought");
    expect(box().readOnly).toBe(true);
    expect(box().disabled).toBe(false);
    expect(box().tabIndex).toBe(0);
    expect(box().getAttribute("aria-disabled")).toBe("true");
    expect(box().getAttribute("aria-busy")).toBeNull();
    expect(describedBy()).toBe(why("product_say"));
    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.click(button("Send")!);
    fireEvent.submit(box().form!);
    await settled();
    expect(server.sent).toEqual([]);
    expect(box().value).toBe("half a thought");
    // Nothing on the page asks for what is refused.
    expect(talk().textContent).not.toMatch(/Enter sends|drop files here|in your own words/);
    expect(document.getElementById("product-rail")!.textContent).not.toContain("say something to start it");
  });

  it("is told by who reads the conversation and by why it takes nothing, where both are so", async () => {
    server.refused = ["product_say"];
    await openPage();
    opens("project");
    expect(describedBy()).toMatch(new RegExp(`^The project reads what is written here .* ${why("product_say")}$`));
  });

  it("says that the server gave no reason where it gave none", async () => {
    server.refused = ["product_say"];
    vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
      const res = await answer(address, init);
      if (!address.startsWith("/api/v1/may")) return res;
      const read = (await res.json()) as { actions: Record<string, { why?: string }> };
      delete read.actions.product_say!.why;
      return json(read);
    });
    await openPage();
    expect(describedBy()).toBe("The server does not let you write here, and gave no reason.");
  });

  it("takes nothing while the server is asked, and is not said to be refused", async () => {
    let go = () => {};
    server.held = new Promise((done) => (go = done));
    await openPage();
    expect(box().readOnly).toBe(true);
    expect(box().getAttribute("aria-busy")).toBe("true");
    expect(describedBy()).toBe("");
    fireEvent.submit(box().form!);
    expect(server.sent).toEqual([]);
    go();
    await settled();
    expect(box().readOnly).toBe(false);
    expect(box().getAttribute("aria-disabled")).toBeNull();
    expect(box().getAttribute("aria-busy")).toBeNull();
  });

  it("takes nothing where it could not be read, and is not said to be refused either", async () => {
    server.fails = true;
    await openPage();
    expect(box().readOnly).toBe(true);
    expect(box().getAttribute("aria-busy")).toBeNull();
    expect(describedBy()).toBe("");
    expect(await offered()).toEqual([]);
    fireEvent.submit(box().form!);
    expect(server.sent).toEqual([]);
  });

  it("never stops a person who may write for the connection: what they send waits, though nobody can be asked again", async () => {
    await openPage();
    server.fails = true;
    void client.invalidateQueries({ queryKey: ["may"] });
    Socket.all.at(-1)!.readyState = 3;
    act(() => Socket.all.at(-1)!.onclose?.());
    await settled();
    type("Is it built?");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(box().value).toBe("");
    expect(within(talk()).getByText("Is it built?").closest("[data-who]")!.textContent).toContain("Waits to send");
  });

  it("does not ask who may not send anything to keep the page open for what they send", async () => {
    server.refused = ["product_say"];
    await openPage();
    Socket.all.at(-1)!.readyState = 3;
    act(() => Socket.all.at(-1)!.onclose?.());
    const row = screen.getByRole("group", { name: "The connection" });
    expect(row.textContent).toContain("Reconnecting");
    expect(row.textContent).not.toContain("What you send waits here");
  });
});

describe("a file", () => {
  it.each([
    ["dropped", () => dropFile()],
    ["pasted", () => fireEvent.paste(box(), { clipboardData: { files: [file()] } })],
  ])("%s where the person may not write is refused in place, in the server's words, and is not sent", async (_how, give) => {
    server.refused = ["product_say"];
    await openPage();
    fireEvent.dragOver(talk(), { dataTransfer: { types: ["Files"] } });
    expect(talk().getAttribute("data-dropping")).toBeNull();
    give();
    await settled();
    const chip = within(screen.getByRole("list", { name: "Files for this message" })).getByRole("listitem");
    expect(chip.textContent).toContain("notes.txt");
    expect(chip.textContent).toContain(`not sent: ${why("product_say")}`);
    expect(server.sent).toEqual([]);
  });

  it.each<[string, string[], string[], string]>([
    ["goes up once the server says yes", [], ["upload"], "notes.txt1 B"],
    ["is refused in its words once it says no", ["product_say"], [], `not sent: ${why("product_say")}`],
  ])("dropped before the server has said waits, and %s", async (_what, refused, sent, says) => {
    let go = () => {};
    server.held = new Promise((done) => (go = done));
    server.refused = refused;
    await openPage();
    dropFile();
    await settled();
    const chips = screen.getByRole("list", { name: "Files for this message" });
    expect(server.sent).toEqual([]);
    expect(chips.textContent).toContain("sending");
    go();
    await settled();
    expect(server.sent).toEqual(sent);
    expect(chips.textContent).toContain(says);
  });

  it.each([
    ["dropped once it could not be read what the person may do", false],
    ["dropped while it was being read, and then it could not be", true],
  ])("%s is not sent, and does not say that it is on its way", async (_when, early) => {
    let go = () => {};
    if (early) server.held = new Promise((done) => (go = done));
    server.fails = true;
    await openPage();
    fireEvent.dragOver(talk(), { dataTransfer: { types: ["Files"] } });
    expect(talk().hasAttribute("data-dropping")).toBe(early);
    dropFile();
    go();
    await settled();
    const chips = screen.getByRole("list", { name: "Files for this message" });
    expect(chips.textContent).toContain("not sent: what you may do here could not be read");
    // Read again, the next one goes.
    server.fails = false;
    void client.invalidateQueries({ queryKey: ["may"] });
    await settled();
    expect(server.sent).toEqual([]);
    dropFile();
    await settled();
    expect(server.sent).toEqual(["upload"]);
  });

  // In the room the core asks for a product owner, which its answer has no way to say: `ConversationFiles`.
  it.each<[string, string[], boolean]>([
    ["as before to who may discard one of their own", [], true],
    ["to nobody who may not", ["product_discard_attachment"], false],
  ])("of the project room is offered to be discarded %s", async (_who, refused, there) => {
    localStorage.setItem("bf.prod.room", "1");
    server.refused = refused;
    await mount(<ProductPage />);
    await view("docs");
    expect(button("File into the product", panel())).toBeTruthy();
    expect(Boolean(button("Discard", panel()))).toBe(there);
  });
});

describe("a message held for the person to say what becomes of it", () => {
  it("can be taken back by who may no longer write, and not sent to the room", async () => {
    await openPage();
    opens("project");
    type("For the role alone");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(button("Send it to the project room")).toBeTruthy();
    await refuse("product_say");
    expect(button("Send it to the project room")).toBeNull();
    const line = within(talk()).getByText("For the role alone").closest<HTMLElement>("[data-who]")!;
    expect(line.textContent).not.toContain("its files were attached");
    fireEvent.click(button("Take it back", line)!);
    expect(box().value).toBe("For the role alone");
    expect(server.sent).toEqual([]);
  });
});

describe("a proposal, to a person who may not answer it", () => {
  it("is there to be read, waits for an answer and not for theirs, and no pill leads back to it", async () => {
    await openPage();
    onScreen!({ isIntersecting: false, boundingClientRect: { top: 900 } as DOMRect, rootBounds: { top: 0 } as DOMRect });
    expect(button("Nina waits for your answer")).toBeTruthy();
    await refuse("product_answer");
    const strip = within(talk()).getByRole("group", { name: "Waiting for an answer" });
    expect(strip.textContent).toContain("Export the trail list");
    expect(within(strip).queryAllByRole("button")).toEqual([]);
    expect(button("Nina waits for your answer")).toBeNull();
    expect(document.body.textContent).not.toContain("Waiting for your answer");
  });
});

// No core says so of `product_answer` yet, nor names a proposal's card (`contract/events.schema.json`).
describe("where whether a proposal may be answered depends on its card", () => {
  const on = (card: string, token: string, title: string) => ({ ...proposal(token, title), card });
  const answers = (where: HTMLElement) => within(where).queryAllByRole("button", { name: LABELS.approve }).length;

  it.each([
    ["is not offered on a card they may not answer on", "7", 0],
    ["is offered on one they may", "9", 1],
  ])("the reply's %s", async (_what, card, there) => {
    server.kept = ["7"];
    await openPage();
    opens("own", { staged: { ...STAGED, card } });
    await settled();
    expect(answers(talk())).toBe(there);
    expect(server.asks).toContain(`?project=${at.project}&card=${card}`);
  });

  it("For you offers and counts those on a card they may answer on, and asks of each card once", async () => {
    server.kept = ["7"];
    server.items = [on("7", "t2", "Close the books"), on("9", "t3", "Print the list"), on("9", "t4", "Colour the export"), PROPOSAL_ON_NONE];
    await openPage();
    await view("you");
    expect(answers(panel())).toBe(3);
    expect(within(panel()).getAllByRole("group", { name: "Waiting for an answer" })).toHaveLength(1);
    expect(document.querySelector('[data-panel="you"]')!.textContent).toContain("3");
    expect([...server.asks].sort()).toEqual(["", "&card=7", "&card=9"].map((card) => `?project=${at.project}${card}`));
  });

  it("no card is asked about where it does not", async () => {
    server.items = [on("7", "t2", "Close the books"), on("9", "t3", "Print the list")];
    await openPage();
    await view("you");
    expect(answers(panel())).toBe(2);
    expect(server.asks).toEqual([`?project=${at.project}`]);
  });
});

describe("the number on For you", () => {
  const forYou = () => document.querySelector('[data-panel="you"]')!.textContent!.replace(/\s+/g, " ").trim();
  it.each([
    ["everything, for who may answer all of it", [], "For you 5 waiting"],
    ["no proposal, for who may not answer one", ["product_answer"], "For you 3 waiting"],
    ["no question, for who may not write its answer", ["product_say"], "For you 4 waiting"],
    // The server lists a parked card and a requirement to settle only to who may act on them.
    ["what the server lists to them alone, for who may do neither", ["product_say", "product_answer"], "For you 2 waiting"],
  ])("counts %s", async (_what, refused, name) => {
    server.items = [PROPOSAL, proposal("t3", "Print the list"), QUESTION, PARKED, REQUIREMENT];
    server.refused = refused;
    await openPage();
    expect(forYou()).toBe(name);
    // What is not counted is still listed, to be read.
    await view("you");
    expect(within(panel()).getAllByRole("listitem")).toHaveLength(5);
  });

  it("is not made up while the server is asked, nor where it could not be", async () => {
    let go = () => {};
    server.held = new Promise((done) => (go = done));
    await openPage();
    expect(forYou()).toBe("For you: reading what waits");
    server.fails = true;
    go();
    await settled();
    expect(forYou()).toBe("For you: what waits could not be read");
  });

  it("is none where nothing waits, whatever the person may do", async () => {
    server.items = [];
    server.fails = true;
    await openPage();
    expect(forYou()).toBe("For you 0 waiting");
  });
});

describe("a question already open", () => {
  const requirement = (n: number) => document.getElementById(`requirement-${n}`)!;
  it.each<[string, string, string, () => HTMLElement, () => HTMLElement]>([
    ["Accept", "product_accept", "reqs", () => button("Accept", requirement(2))!, () => requirement(2)],
    ["Drop", "product_drop", "reqs", () => button("Drop", requirement(2))!, () => requirement(2)],
    ["Break down…", "product_break_down", "reqs", () => button("Break down…", requirement(1))!, () => requirement(1)],
    ["Delete", "product_session_delete", "", () => button("Delete")!, () => screen.getByRole("button", { name: /^Month-end/ })],
    ["File into the product", "product_file_attachment", "docs", () => button("File into the product")!, () => document.getElementById("product-panel-title")!],
    ["Discard", "product_discard_attachment", "docs", () => button("Discard")!, () => document.getElementById("product-panel-title")!],
  ])("of %s closes once %s is refused, asks for nothing, and leaves the focus where it was asked", async (_name, action, where, control, home) => {
    await openPage();
    if (where) await view(where);
    const asks = () => document.querySelectorAll("form[role=group]").length;
    fireEvent.click(control());
    expect(asks()).toBe(1);
    await refuse(action);
    expect(asks()).toBe(0);
    expect(document.activeElement).toBe(home());
    // It was dropped and not hidden: allowed again, its button is back and the question is not, until it is pressed.
    await allowAgain();
    expect(asks()).toBe(0);
    fireEvent.click(control());
    expect(asks()).toBe(1);
    expect(server.sent).toEqual([]);
  });

  it("of a requirement leaves the focus on its row where there is no Ask to give it to", async () => {
    server.refused = ["product_say"];
    await openPage();
    await view("reqs");
    fireEvent.click(button("Accept", requirement(2))!);
    fireEvent.click(button("Accept requirement 2")!);
    await settled();
    expect(server.sent).toEqual(["product_accept"]);
    expect(document.activeElement).toBe(requirement(2));
  });

  it("and a name being written is given up, not saved, and not there again once it may be given", async () => {
    await openPage();
    fireEvent.click(button("Rename")!);
    const name = screen.getByLabelText("Conversation name");
    fireEvent.change(name, { target: { value: "Year-end" } });
    await refuse("product_session_rename");
    expect(screen.queryByLabelText("Conversation name")).toBeNull();
    expect(screen.getByRole("button", { name: /^Month-end/ })).toBeTruthy();
    await allowAgain();
    expect(screen.queryByLabelText("Conversation name")).toBeNull();
    fireEvent.click(button("Rename")!);
    expect(screen.getByLabelText<HTMLInputElement>("Conversation name").value).toBe("Month-end");
    expect(server.sent).toEqual([]);
  });
});

describe("a credential for the product area alone, whose room this is", () => {
  beforeEach(() => void (server.me = { ...VERA, scopes: ["product"], roles: ["requester"] }));

  it("is offered what the server says it may, as anybody is", async () => {
    server.refused = ["product_drop", "product_file_attachment"];
    await openPage();
    expect(await offered()).toEqual(allBut("product_drop", "product_file_attachment"));
    expect(server.asks).not.toEqual([]);
  });

  it("is told in the server's words why it may not write, and sends nothing", async () => {
    server.refused = [...ACTIONS];
    await openPage();
    expect(describedBy()).toContain(why("product_say"));
    expect(await offered()).toEqual(allBut(...ACTIONS));
    fireEvent.submit(box().form!);
    dropFile();
    await settled();
    expect(server.sent).toEqual([]);
  });

  it("is offered nothing on a guess while the answer is on its way, nor when it could not be read", async () => {
    let release = () => {};
    server.held = new Promise((r) => (release = r));
    await openPage();
    expect([box().readOnly, button("Attach files"), button(LABELS.approve)]).toEqual([true, null, null]);
    server.fails = true;
    release();
    await settled();
    expect([box().readOnly, button("Attach files"), button(LABELS.approve)]).toEqual([true, null, null]);
  });
});

// It cannot learn there that the answer exists, and the room is not taken from it (`useRoomMayOfCards`).
describe("a credential for the product area alone, on an older core", () => {
  beforeEach(() => {
    server.me = { ...VERA, scopes: ["product"], roles: ["requester"] };
    server.older = true;
    // Were it asked, the server would refuse it all.
    server.refused = [...ACTIONS];
  });

  it("is offered all of the room's page, as on a core that does not say what a person may do, and asks it nothing", async () => {
    await openPage();
    expect(await offered()).toEqual(allBut());
    type("Is it built?");
    fireEvent.keyDown(box(), { key: "Enter" });
    dropFile();
    await settled();
    expect(server.sent).toEqual(["say", "upload"]);
    expect(server.asks).toEqual([]);
  });

  it("is offered the conversation in the dock's drawer", async () => {
    await openDock();
    expect(box().readOnly).toBe(false);
    expect(button("Attach files")).toBeTruthy();
    expect(button("What is being built right now?")).toBeTruthy();
    fireEvent.click(button(LABELS.approve)!);
    type("Is it built?");
    fireEvent.keyDown(box(), { key: "Enter" });
    dropFile();
    await settled();
    expect(server.sent.sort()).toEqual(["product_answer", "say", "upload"]);
    expect(server.asks).toEqual([]);
  });
});

describe("the dock's drawer", () => {
  it("offers what the page's conversation offers, and says why it takes nothing", async () => {
    server.refused = ["product_say", "product_answer"];
    await openDock();
    expect(describedBy()).toBe(why("product_say"));
    expect(button("Attach files")).toBeNull();
    expect(button("What is being built right now?")).toBeNull();
    expect(button(LABELS.approve)).toBeNull();
    dropFile();
    fireEvent.submit(box().form!);
    await settled();
    expect(server.sent).toEqual([]);
  });

  it("says itself that what the person may do could not be read, with a way to ask again: the page under it cannot be pressed", async () => {
    server.fails = true;
    await openDock();
    const drawer = screen.getByRole("dialog", { name: `${at.project}'s product` });
    expect(within(drawer).getByText(/^What you may do could not be read \(the grants could not be read\)/)).toBeTruthy();
    server.fails = false;
    fireEvent.click(within(drawer).getByRole("button", { name: "Read what you may do again" }));
    await waitFor(() => expect(box().readOnly).toBe(false));
    expect(within(drawer).queryByText(/could not be read/)).toBeNull();
  });
});
