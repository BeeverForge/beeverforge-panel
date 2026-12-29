// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#334. The tech lead is asked, answered and its proposal approved by who
// may, each by the server's own answer to the action it runs (`/api/v1/may`). The conversation, the door,
// the hook and the requests are the real ones; the server is a stand-in that answers as the core at
// `contract/core-ref`, where a person who may only read may ask.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import type { PendingQuestion, StagedSuggestion } from "../../api/types";
import { fakeSpeech } from "../../testing/speech";
import { useToasts } from "../../ui/toast";
import { TechLead } from "./TechLead";
import { TechLeadDoor } from "./TechLeadDoor";

interface Row {
  allowed: boolean;
  why?: string;
  per_card?: boolean;
}
type Answer = { status: number; body: unknown };
const ok = (body: unknown): Answer => ({ status: 200, body });
const FAILS: Answer = { status: 500, body: { detail: "the grants could not be read" } };
const no = (action: string): Row => ({ allowed: false, why: `ana does not hold the role that ${action} requires` });
const YES: Row = { allowed: true };

let rows: Record<string, Row>;
/** What the server answers for one card, where that differs. */
let onCard: Record<string, Row>;
/** What it answers about a card, in place of that. */
let ofCard: Record<string, Answer>;
let reads: string[] | undefined;
let lines: string[];
let pending: PendingQuestion[];
let suggestion: StagedSuggestion | null;
/** `null` is a read that is not answered until the test lets it go. */
let server: Record<"whoami" | "may", Answer | null>;
let asked: string[];
let sent: [string, unknown][];
let held: ((answer: Answer) => void)[];
let client: QueryClient;

/** As the core sends one: with the row its answer runs, and the card that row's answer depends on. */
const question = (token: string, text: string, action = "ask", issue = ""): PendingQuestion => ({ token, text, ts: "2026-12-03T10:01:00Z", action, issue, options: [{ key: "approve", label: "Merge" }, { key: "reject", label: "Not yet" }] });
/** As a core up to 0.4.2 sends it: it names neither. */
const unnamed = ({ action: _action, issue: _issue, ...rest }: PendingQuestion): PendingQuestion => rest;
const PLAIN = question("notice:1", "Is the registry back?");
/** A proposal of the product role, whose token the core makes of its conversation and its content. */
const STAGED = question("panel:ana|9f2c", "Record this requirement?", "product_propose");
/** One whose row's answer depends on the card it is on. */
const ON_CARD = question("panel:ana|77aa", "Accept the change to #12?", "product_accept_change", "12");
const RESUME: StagedSuggestion = { token: "tl:resume:7", action: "resume", issue: "7", params: { choice: "A" }, labels: {}, live: true, reason: "" };

beforeEach(() => {
  rows = { ask: YES, product_propose: YES, product_answer: YES, resume: YES, skip: YES };
  onCard = {};
  ofCard = {};
  reads = ["may", "may_card"];
  lines = ["acme"];
  pending = [];
  suggestion = null;
  server = { whoami: ok({ id: "ana", display: "Ana", known: true, scopes: null, roles: [], logout: "/auth/logout" }), may: ok({}) };
  asked = [];
  sent = [];
  held = [];
  window.HTMLElement.prototype.scrollTo = () => {};
  useToasts.setState({ toasts: [] });
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    let answer: Answer | null = ok([]);
    if (init?.method === "POST") {
      sent.push([path, JSON.parse(String(init.body))]);
      answer = ok({ ok: true, message: "", answer: "approve" });
    } else {
      asked.push(path);
      const { pathname, searchParams } = new URL(path, "http://panel.invalid");
      if (pathname === "/api/v1/whoami") answer = server.whoami;
      else if (pathname === "/api/v1/version") answer = ok({ version: "1", ...(reads ? { reads } : {}) });
      else if (pathname === "/api/v1/projects") answer = ok(lines.map((name) => ({ name })));
      else if (pathname === "/api/v1/messages/acme") answer = ok({ project: "acme", messages: [{ kind: "said", text: "Picked up #7.", ts: "2026-12-03T10:00:00Z" }], pending, suggestion });
      else if (pathname === "/api/v1/may") {
        const card = searchParams.get("card");
        answer = ofCard[card ?? ""] ?? (server.may && (server.may.status === 200 ? ok({ project: "acme", card, roles: [], actions: card ? { ...rows, ...onCard } : rows }) : server.may));
      }
    }
    answer ??= await new Promise<Answer>((let_go) => held.push(let_go));
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wrap = (what: React.ReactNode) => render(<QueryClientProvider client={client}>{what}</QueryClientProvider>);
/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock. */
const quiet = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });
/** The line's own conversation, once everything it asked has been answered. */
const conversation = async () => {
  wrap(<TechLead project="acme" />);
  const thread = await screen.findByRole("list", { name: "The tech lead's conversation" });
  await quiet();
  return within(thread);
};
/** The server now says this, and the page has read it. */
const nowSays = async (action: string, row: Row) => {
  rows = { ...rows, [action]: row };
  await act(() => client.invalidateQueries({ queryKey: ["may"] }));
};
const mayReads = () => asked.filter((path) => path.startsWith("/api/v1/may"));

const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Ask the tech lead" });
const send = () => screen.getByRole<HTMLButtonElement>("button", { name: "Ask" });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
/** Enter in the box, which sends the form whatever its button says. */
const enter = () => fireEvent.submit(box().form!);
const described = () => {
  const id = box().getAttribute("aria-describedby");
  return id === null ? null : document.getElementById(id)?.textContent;
};
/** In the tab order, and taking no key. */
const inert = () => {
  expect([box().readOnly, box().getAttribute("aria-disabled"), box().disabled]).toEqual([true, "true", false]);
  box().focus();
  expect(document.activeElement).toBe(box());
};

const UNANSWERED = [
  ["who this is, not answered yet", "whoami", null],
  ["what they may do, not answered yet", "may", null],
  ["who this is, not read", "whoami", FAILS],
  ["what they may do, not read", "may", FAILS],
] as const;

describe("asking", () => {
  it("is offered to who may ask, who may do nothing else", async () => {
    for (const action of Object.keys(rows)) rows[action] = no(action);
    rows.ask = YES;
    await conversation();
    expect([box().readOnly, box().getAttribute("aria-disabled"), described()]).toEqual([false, null, null]);
    type("How is #7 doing?");
    expect(send().disabled).toBe(false);
    enter();
    await waitFor(() => expect(sent).toEqual([["/api/act/ask", { params: { project: "acme", question: "How is #7 doing?" } }]]));
  });

  it("keeps the thread and the box for who may not, says why in the server's words, and sends nothing", async () => {
    rows.ask = no("ask");
    const thread = await conversation();
    expect(thread.getByText("Picked up #7.")).toBeTruthy();
    inert();
    expect(described()).toBe(no("ask").why);
    expect(screen.getByText(no("ask").why!)).toBeTruthy();
    expect(send().disabled).toBe(true);
    type("How is #7 doing?");
    expect(send().disabled).toBe(true);
    enter();
    await quiet();
    expect(sent).toEqual([]);
  });

  // #226. What the control does is `src/ui/Dictate.test.tsx`'s.
  it("can be dictated by who may ask: the words fill the box, and go when the person asks", async () => {
    vi.stubGlobal("SpeechRecognition", undefined);
    const speech = fakeSpeech({ langs: { [navigator.language]: "available" } });
    await conversation();
    fireEvent.click(screen.getByRole("button", { name: "Dictate" }));
    await quiet();
    act(() => speech.hears("How is number 7 doing?", true));
    expect([box().value, send().disabled, sent]).toEqual(["How is number 7 doing?", false, []]);
    enter();
    act(() => speech.hears("And 8?", true));
    await waitFor(() => expect(sent).toEqual([["/api/act/ask", { params: { project: "acme", question: "How is number 7 doing?" } }]]));
    expect([box().value, speech.started.map(({ state }) => state)]).toEqual(["", ["over"]]);
    await nowSays("ask", no("ask"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Dictate" })).toBeNull());
  });

  it("says that the server gave no reason, where it gave none", async () => {
    rows.ask = { allowed: false };
    await conversation();
    expect(described()).toBe("The server does not let you ask the tech lead, and gave no reason.");
  });

  it("keeps what was typed and not sent while it is not theirs, and sends it only once they ask again", async () => {
    await conversation();
    type("How is #7 doing?");
    await nowSays("ask", no("ask"));
    await waitFor(() => expect(described()).toBe(no("ask").why));
    expect(box().value).toBe("How is #7 doing?");
    enter();
    await quiet();
    expect(sent).toEqual([]);
    await nowSays("ask", YES);
    await waitFor(() => expect(box().readOnly).toBe(false));
    expect([box().value, described()]).toEqual(["How is #7 doing?", null]);
    expect(sent).toEqual([]);
    enter();
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it.each(UNANSWERED)("is not offered on a guess, nor said to be refused: %s", async (_why, read, answer) => {
    server[read] = answer;
    const thread = await conversation();
    expect(thread.getByText("Picked up #7.")).toBeTruthy();
    inert();
    expect(described()).toBeNull();
    expect(screen.queryByText(/does not let you ask/)).toBeNull();
    // Being read is not faded as a no is, or every page would open dim.
    expect(box().getAttribute("aria-busy")).toBe(answer === null ? "true" : null);
    type("How is #7 doing?");
    expect(send().disabled).toBe(true);
    enter();
    await quiet();
    expect(sent).toEqual([]);
  });
});

describe("a question that waits", () => {
  const options = (text: string) => {
    const item = screen.getByText(text).closest("li")!;
    return within(item)
      .queryAllByRole("button")
      .map((b) => b.textContent);
  };
  const BOTH = ["approve · Merge", "reject · Not yet"];
  beforeEach(() => void (pending = [PLAIN, STAGED]));

  it("is answered by who may answer it", async () => {
    await conversation();
    expect([options(PLAIN.text!), options(STAGED.text!)]).toEqual([BOTH, BOTH]);
    fireEvent.click(within(screen.getByText(PLAIN.text!).closest("li")!).getByRole("button", { name: "approve · Merge" }));
    await waitFor(() => expect(sent).toEqual([["/api/messages/acme/answer", { token: "notice:1", answer: "approve" }]]));
  });

  it("that stages nothing is answered as a question is asked, whatever they may do with a proposal", async () => {
    for (const action of ["product_propose", "product_answer", "resume"]) rows[action] = no(action);
    await conversation();
    expect([options(PLAIN.text!), options(STAGED.text!)]).toEqual([BOTH, []]);
  });

  // An administrator may answer proposals, and one that records a requirement is a product owner's alone.
  it("that stages a proposal is read, and not answered, by who may not do what it stages, whatever else they may answer", async () => {
    rows.product_propose = no("product_propose");
    await conversation();
    expect([options(PLAIN.text!), options(STAGED.text!)]).toEqual([BOTH, []]);
  });

  it("that stages a proposal is answered by who may do what it stages, though they may answer no other", async () => {
    rows.product_answer = no("product_answer");
    await conversation();
    expect(options(STAGED.text!)).toEqual(BOTH);
    fireEvent.click(within(screen.getByText(STAGED.text!).closest("li")!).getByRole("button", { name: "reject · Not yet" }));
    await waitFor(() => expect(sent).toEqual([["/api/messages/acme/answer", { token: STAGED.token, answer: "reject" }]]));
  });

  it("is not offered where the server says nothing of the row it names", async () => {
    pending = [question("notice:1", PLAIN.text!, "an_act_of_tomorrow")];
    await conversation();
    expect(options(PLAIN.text!)).toEqual([]);
  });

  it("follows the answer once it is another, with no other press", async () => {
    await conversation();
    await nowSays("product_propose", no("product_propose"));
    await waitFor(() => expect([options(PLAIN.text!), options(STAGED.text!)]).toEqual([BOTH, []]));
  });

  it("that stages a proposal is answered by who may, though they may not ask", async () => {
    rows.ask = no("ask");
    await conversation();
    expect([options(PLAIN.text!), options(STAGED.text!)]).toEqual([[], BOTH]);
  });

  it.each(UNANSWERED)("is read, and offers no answer on a guess: %s", async (_why, read, answer) => {
    server[read] = answer;
    await conversation();
    expect([options(PLAIN.text!), options(STAGED.text!)]).toEqual([[], []]);
  });
});

describe("a question whose row's answer depends on its card", () => {
  const offered = () => within(screen.getByText(ON_CARD.text!).closest("li")!).queryAllByRole("button").length > 0;
  const perCard = (row: Row): Row => ({ ...row, per_card: true });
  beforeEach(() => {
    pending = [ON_CARD];
    rows.product_accept_change = perCard(YES);
  });

  it.each([
    ["no, where the project says yes", YES, no("product_accept_change"), false],
    ["yes, where the project says no", no("product_accept_change"), YES, true],
  ])("follows what the server says of that card: %s", async (_what, byRole, byCard, shown) => {
    rows.product_accept_change = perCard(byRole);
    onCard.product_accept_change = perCard(byCard);
    await conversation();
    expect(mayReads()).toEqual(["/api/v1/may?project=acme", "/api/v1/may?project=acme&card=12"]);
    expect(offered()).toBe(shown);
  });

  it("over several cards, which the core names none of, follows the row's own answer", async () => {
    pending = [{ ...ON_CARD, issue: "" }];
    await conversation();
    expect(mayReads()).toEqual(["/api/v1/may?project=acme"]);
    expect(offered()).toBe(true);
  });

  // Asked again, either would be answered the same: the server has no answer of that card, and says so.
  it.each([
    ["gone from the board", 404, "no_such_card"],
    ["no number, where the core takes only those", 400, "bad_ref"],
  ])("follows the row's own answer where the card is %s, and nothing is said to have failed", async (_what, status, code) => {
    ofCard["12"] = { status, body: { detail: "there is no card '12' on this board", code } };
    wrap(<TechLeadDoor project="acme" />);
    fireEvent.click(await screen.findByRole("button", { name: "Tech lead 1 question waits on you" }));
    const drawer = within(await screen.findByRole("dialog"));
    expect(await drawer.findByRole("button", { name: "approve · Merge" })).toBeTruthy();
    expect(screen.queryByText(/^What you may do could not be read/)).toBeNull();
    cleanup();
    rows.product_accept_change = perCard(no("product_accept_change"));
    client.clear();
    await conversation();
    expect(offered()).toBe(false);
  });

  it.each([
    ["is being read", () => (server.may = null)],
    ["could not be read", () => (ofCard["12"] = FAILS)],
    ["was refused for some other reason", () => (ofCard["12"] = { status: 404, body: { detail: "there is no project 'acme'" } })],
    ["is one the core cannot give", () => (reads = ["may"])],
  ])("is not offered on a guess where the answer of that card %s", async (_what, make) => {
    make();
    await conversation();
    expect(offered()).toBe(false);
  });

  it("is said to be one whose answer could not be read, and is offered once it is read again", async () => {
    ofCard["12"] = FAILS;
    wrap(<TechLeadDoor project="acme" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Tech lead/ }));
    const drawer = within(await screen.findByRole("dialog"));
    expect(await drawer.findByText(/^What you may do could not be read \(the grants could not be read\)/)).toBeTruthy();
    ofCard = {};
    fireEvent.click(drawer.getByRole("button", { name: "Read what you may do again" }));
    expect(await drawer.findByRole("button", { name: "approve · Merge" })).toBeTruthy();
  });
});

describe("what it proposes", () => {
  const doIt = () => screen.queryByRole("button", { name: "Do it" });
  beforeEach(() => void (suggestion = RESUME));

  it("is approved by who may run the action it names, though they may do nothing else", async () => {
    for (const action of Object.keys(rows)) if (action !== "resume") rows[action] = no(action);
    await conversation();
    fireEvent.click(doIt()!);
    await waitFor(() => expect(sent).toEqual([["/api/messages/acme/suggestion", { token: "tl:resume:7" }]]));
  });

  it("is read whole and not approved by who may not run that action, whatever else they may do", async () => {
    rows.resume = no("resume");
    const thread = await conversation();
    expect(thread.getByText(/It proposes:/).textContent).toBe("It proposes: resume #7");
    expect(within(screen.getByLabelText("What it will do")).getByText("A")).toBeTruthy();
    expect(doIt()).toBeNull();
  });

  it("is not offered where the server says nothing of the action", async () => {
    suggestion = { ...RESUME, action: "an_act_of_tomorrow" };
    await conversation();
    expect(doIt()).toBeNull();
  });

  it.each([
    [YES, no("resume"), false],
    [no("resume"), YES, true],
  ])("follows the answer for its own card where the action depends on the card", async (byRole, byCard, offered) => {
    rows.resume = { ...byRole, per_card: true };
    onCard.resume = { ...byCard, per_card: true };
    await conversation();
    expect(mayReads()).toEqual(["/api/v1/may?project=acme", "/api/v1/may?project=acme&card=7"]);
    expect(doIt() !== null).toBe(offered);
  });

  it("is not offered where the action depends on the card and the core cannot say so of one", async () => {
    rows.resume = { ...YES, per_card: true };
    reads = ["may"];
    await conversation();
    expect(mayReads()).toEqual(["/api/v1/may?project=acme"]);
    expect(doIt()).toBeNull();
  });

  it.each(UNANSWERED)("is not offered on a guess: %s", async (_why, read, answer) => {
    server[read] = answer;
    const thread = await conversation();
    expect(thread.getByText(/It proposes:/)).toBeTruthy();
    expect(doIt()).toBeNull();
  });

  it("says why one that is retired can no longer be pressed, to who could not have pressed it too", async () => {
    rows.resume = no("resume");
    suggestion = { ...RESUME, live: false, reason: "answered" };
    await conversation();
    expect(screen.getByText("Already carried out.")).toBeTruthy();
  });
});

describe("the number of questions that wait", () => {
  const door = async () => {
    wrap(<TechLeadDoor project="acme" />);
    await screen.findByRole("button", { name: /^Tech lead/ });
    await waitFor(() => expect(client.getQueryData(keys.messages("acme"))).toBeDefined());
    await quiet();
    return screen.getByRole("button", { name: /^Tech lead/ });
  };
  /** The number in words, as a screen reader hears it, or the name alone where there is none. */
  const name = (named: HTMLElement) => named.querySelector(".sr-only")?.textContent ?? named.textContent!.trim();

  it.each([
    ["everything", YES, YES, "3 questions wait on you"],
    ["what is asked, and no proposal", YES, no("product_propose"), "2 questions wait on you"],
    ["a proposal, and nothing that is asked", no("ask"), YES, "1 question waits on you"],
    ["nothing", no("ask"), no("product_propose"), "Tech lead"],
  ])("is of those this person may answer: %s", async (_who, ask, staged, said) => {
    pending = [PLAIN, question("notice:2", "Is the runner back?"), STAGED];
    Object.assign(rows, { ask, product_propose: staged });
    expect(name(await door())).toBe(said);
    cleanup();
    await conversation();
    expect(name(screen.getByRole("heading", { name: /^Tech lead/ }))).toBe(said);
  });

  it.each(UNANSWERED.filter(([, read]) => read === "may"))("is not made up: %s", async (_why, read, answer) => {
    pending = [PLAIN];
    server[read] = answer;
    expect(name(await door())).toBe("Tech lead");
  });

  it("costs one question to the server for the line, however many wait", async () => {
    pending = Array.from({ length: 30 }, (_, i) => (i % 2 ? question(`notice:${i}`, `question ${i}`) : question(`panel:p${i}|${i}`, `proposal ${i}`, "product_propose")));
    expect(name(await door())).toBe("30 questions wait on you");
    expect(mayReads()).toEqual(["/api/v1/may?project=acme"]);
  });

  // Each card is a call to the tracker, for a number on a page about something else.
  it("costs one more for each card a row depends on, however many questions are on it, and for no more than twenty", async () => {
    rows.product_accept_change = { ...YES, per_card: true };
    pending = Array.from({ length: 25 }, (_, i) => i + 1).flatMap((card) => ["a", "b"].map((which) => question(`panel:${which}|${card}`, `change ${which} to ${card}`, "product_accept_change", String(card))));
    expect(name(await door())).toBe("40 questions wait on you");
    expect(mayReads()).toEqual(["/api/v1/may?project=acme", ...Array.from({ length: 20 }, (_, i) => `/api/v1/may?project=acme&card=${i + 1}`)]);
    // The conversation loses nobody an answer they may give: it asks about all it draws.
    cleanup();
    await conversation();
    expect(screen.getAllByRole("button", { name: "approve · Merge" })).toHaveLength(50);
  });

  it("asks the server nothing for a line that is no longer registered", async () => {
    lines = ["borea"];
    wrap(<TechLeadDoor project="acme" />);
    await waitFor(() => expect(asked).toContain("/api/v1/projects"));
    await quiet();
    expect(screen.queryByRole("button")).toBeNull();
    expect(mayReads()).toEqual([]);
  });
});

describe("the drawer the conversation opens in", () => {
  it("says itself that what they may do could not be read, and asks again: the page under it cannot be pressed", async () => {
    pending = [PLAIN];
    server.may = FAILS;
    wrap(<TechLeadDoor project="acme" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Tech lead/ }));
    const drawer = within(await screen.findByRole("dialog"));
    expect(await drawer.findByText(/^What you may do could not be read \(the grants could not be read\)/)).toBeTruthy();
    await drawer.findByText(PLAIN.text!);
    expect(drawer.queryByRole("button", { name: "approve · Merge" })).toBeNull();
    server.may = ok({});
    fireEvent.click(drawer.getByRole("button", { name: "Read what you may do again" }));
    expect(await drawer.findByRole("button", { name: "approve · Merge" })).toBeTruthy();
    expect(box().readOnly).toBe(false);
    expect(drawer.queryByText(/^What you may do could not be read/)).toBeNull();
  });
});

// The core names no row on a question up to 0.4.2, and `useMayAnswer` says what is asked in its place.
describe("a question of an older core, which does not say what its answer runs", () => {
  const drawn = () => [PLAIN, STAGED].map(({ text }) => within(screen.getByText(text!).closest("li")!).queryAllByRole("button").length > 0);
  beforeEach(() => void (pending = [unnamed(PLAIN), unnamed(STAGED)]));

  it.each([
    ["who may do both", {}, [true, true], "2 questions wait on you"],
    ["who may ask and answer no proposal", { product_answer: no("product_answer") }, [true, false], "1 question waits on you"],
    ["who may answer proposals and not ask", { ask: no("ask") }, [false, true], "1 question waits on you"],
    ["who may answer some proposals, and not record a requirement: the core decides on the press", { product_propose: no("product_propose") }, [true, true], "2 questions wait on you"],
  ])("is offered as it was: to %s", async (_who, said, shown, count) => {
    Object.assign(rows, said);
    await conversation();
    expect(drawn()).toEqual(shown);
    expect(screen.getByRole("heading", { name: `Tech lead ${count}` })).toBeTruthy();
    expect(mayReads()).toEqual(["/api/v1/may?project=acme"]);
  });
});

describe("a core that does not serve the answer", () => {
  it("has everything offered, as before the panel could ask, and is not asked", async () => {
    reads = undefined;
    pending = [unnamed(PLAIN), unnamed(STAGED)];
    suggestion = RESUME;
    rows = {};
    await conversation();
    expect(screen.getAllByRole("button", { name: "approve · Merge" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Do it" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Tech lead 2 questions wait on you" })).toBeTruthy();
    expect(box().readOnly).toBe(false);
    expect(mayReads()).toEqual([]);
  });
});
