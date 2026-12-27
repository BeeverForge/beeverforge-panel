// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#338. Each control of the floor, a line and the board, pressed by somebody
// whose role was taken away since the page was drawn: the server's sentence is said where it was asked, the
// control goes once the page has asked again, AND THE SENTENCE DOES NOT GO WITH IT. A dialog stays open with
// what was typed, and sends nothing more. The pages, the gate, the hooks and the requests are the real ones;
// `fetch` is the server. The product's room is held by `features/product/refusedRoom.test.tsx`.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineJob } from "../api/types";
import { WordsContext } from "../api/words";
import { Answers } from "../features/answer/Answers";
import { GateFacts } from "../features/answer/GateFacts";
import { useGateRuns } from "../features/answer/gateRun";
import { usePending } from "../features/answer/pending";
import { BoardPage } from "../features/board/BoardPage";
import { Preview } from "../features/board/Preview";
import { FloorPage } from "../features/floor/FloorPage";
import { NEW_LINE } from "../features/floor/lineOffer";
import { LinePage } from "../features/line/LinePage";
import { TechLead } from "../features/line/TechLead";
import { WORDS } from "../testing/words";
import { Toaster, useToasts } from "../ui/toast";
import { AuthGate } from "./AuthGate";

const page = vi.hoisted(() => ({ search: {} as Record<string, unknown> }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => async (to: { search: Record<string, unknown> }) => void (page.search = to.search),
  useParams: () => ({ project: "acme" }),
  useSearch: () => page.search,
}));
vi.mock("../live/jobLog", () => ({ useJobLog: () => ({ events: [], link: "live" }) }));

const SENTENCE = "ana no longer holds the operator role that this requires";
const REASON = "not_role";
const ACTIONS = ["resume", "skip", "adjust", "merge", "stop", "approve_prod", "card_create", "card_move", "card_edit", "card_close", "card_remove", "card_reopen", "card_comment", "pr_merge", "preview_start", "preview_own_shape", "enable", "scan", "ask", "product_propose", "product_answer"];

/** The role is gone: every write is refused, and so says the next read of what the person may do. */
let gone: boolean;
let sent: string[];
let client: QueryClient;

const CARDS: Record<string, object> = { "7": { open: true, started: false }, "8": { state: "closed", open: false, started: false } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function answer(path: string, init?: RequestInit): Response {
  const url = new URL(path, "http://panel.invalid");
  if (init?.method === "POST" && !/project_board_columns|card_check/.test(url.pathname)) {
    sent.push(url.pathname);
    // The catalogue's route answers the whole outcome, the others the sentence alone.
    const whole = url.pathname.startsWith("/api/act/") ? { ok: false, message: SENTENCE, code: "denied", data: { reason: REASON } } : {};
    return gone ? json({ ...whole, detail: SENTENCE }, 403) : json({ ok: true, message: "done" });
  }
  const at = url.pathname;
  if (at === "/api/v1/whoami") return json({ id: "ana", known: true, scopes: null, roles: gone ? ["viewer"] : ["admin"], projects: null });
  if (at === "/api/v1/version") return json({ version: "1", reads: ["may"] });
  if (at === "/api/v1/may") return json({ actions: Object.fromEntries(ACTIONS.map((name) => [name, { allowed: !gone }])) });
  if (at === "/api/v1/actions") return json([{ name: "approve_prod", required: ["project", "issue", "version"], optional: ["comment", "proof"] }]);
  if (at.startsWith("/api/v1/promote/")) return json({ latest_tag: "v1.2.0", suggestions: { patch: "v1.2.1" } });
  if (at === "/api/v1/projects") return json([{ name: "acme", enabled: false }]);
  if (at === "/api/v1/temporal/jobs") return json({ connected: true, jobs: [] });
  if (at.startsWith("/api/v1/floor")) return json({ word: "Armed", clause: "nothing is running", level: "ok" });
  if (at.startsWith("/api/factory/")) return json({});
  if (at === "/api/v1/address") return json({ kind: "local", coordinates: false, refusal: "" });
  if (at === "/api/v1/board/acme") {
    const card = url.searchParams.get("card");
    if (card) return json({ board: true, card: { ref: card, readable: true, title: `Card ${card}`, state: "open", body: "as written", comments: [], words: {}, ...CARDS[card] } });
    if (url.searchParams.get("pr")) return json({ board: true, pr: { ref: "12", state: "open", readable: true, body: "why", diff: "", events: [], can_merge_here: true } });
    return json({ board: true, columns: ["BACKLOG", "TO-DO"], column_keys: ["backlog", "todo"], pickup_column: "TO-DO", backlog_column: "BACKLOG", cards: ["7", "9"].map((ref) => ({ ref, title: `Card ${ref}`, column: "BACKLOG", labels: [] })) });
  }
  if (at.startsWith("/api/v1/preview/")) return json({ unit: "7", live: false, can_start: true, own_shape: "3f2a", can_allow_shape: true, headline: "It can be started." });
  if (at === "/api/v1/messages/acme")
    return json({
      project: "acme",
      messages: [{ kind: "said", text: "Picked up #7.", ts: "2026-12-03T10:00:00Z" }],
      pending: [{ token: "notice:1", text: "Is the registry back?", ts: "2026-12-03T10:01:00Z", options: [{ key: "approve", label: "It is back" }] }],
      suggestion: { token: "tl:resume:7", action: "resume", issue: "7", params: {}, labels: {}, live: true, reason: "" },
    });
  return json([]);
}

beforeEach(() => {
  gone = false;
  sent = [];
  page.search = {};
  window.HTMLElement.prototype.scrollTo = () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // A write takes a moment, as a server's does: what the page draws meanwhile is drawn.
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") await new Promise((r) => setTimeout(r, 20));
    return answer(path, init);
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
  useToasts.setState({ toasts: [] });
  usePending.setState({ byJob: {} });
  useGateRuns.setState({ byJob: {} });
  vi.unstubAllGlobals();
});

const quiet = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });
const show = async (what: ReactNode) => {
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <AuthGate>
          <main id="main">{what}</main>
          <Toaster />
        </AuthGate>
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await quiet();
};
const button = (name: string | RegExp, within_: HTMLElement = document.body) => within(within_).queryByRole<HTMLButtonElement>("button", { name });
/** As a person presses: the control has the focus, which goes with it if it goes. */
const press = (name: string | RegExp, where?: HTMLElement) => {
  const el = button(name, where)!;
  el.focus();
  fireEvent.click(el);
};
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const dialog = () => screen.queryByRole("dialog");

const jobOf = (kind: string): EngineJob => ({
  project: "acme",
  issue: "7",
  status: "running",
  state: "blocked",
  need: kind,
  action: kind === "impediment" ? { hears_adjust: true, adjusts_left: 2 } : {},
  options: kind === "merge" ? [{ key: "merge", label: "Merge it" }] : null,
});
const answers = (kind: string) => (
  <>
    <GateFacts project="acme" issue="7" job={jobOf(kind)} need={undefined} atMerge={kind === "merge"} />
    <Answers project="acme" issue="7" kind={kind} job={jobOf(kind)} />
  </>
);
const drawer = (search: Record<string, unknown>) => ((page.search = search), (<BoardPage />));

interface Case {
  draw: () => ReactNode;
  /** What is done before the last press, with the control still the person's. */
  before?: () => unknown;
  press: string | RegExp;
  /** Where the sentence stays, if not in a `Refused`. */
  said?: string;
  /** The control that goes, where it is not the one pressed last. */
  control?: string | RegExp;
  /** The control stays, and is off: its dialog stays open, or its box in its place. */
  off?: true;
  /** What was typed in it stays as well. */
  keeps?: [label: string | RegExp, typed: string];
}

const CASES: [string, Case][] = [
  ["a decision to run a card again", { draw: () => answers("impediment"), press: "Retry from the top" }],
  ["a card set aside", { draw: () => answers("impediment"), before: () => press("Skip"), press: "Skip — free the floor", control: "Skip" }],
  ["an answer at the merge gate", { draw: () => answers("merge"), press: "Merge it", said: "[data-gate-run=refused]" }],
  ["one more pass", { draw: () => answers("impediment"), before: () => (press(/^Adjust|pass/i), type("What should change", "Keep the header row")), press: "Send back", off: true, keeps: ["What should change", "Keep the header row"] }],
  ["a stop", { draw: () => answers("wedged"), before: () => (press("Stop…"), type(/^Why/, "it is stuck")), press: "Stop the job", off: true, keeps: [/^Why/, "it is stuck"] }],
  ["a release", { draw: () => answers("approval"), before: async () => (press(/^Review and release/), await quiet(), type(/^Comment/, "first notes")), press: /^Release v/, off: true, keeps: [/^Comment/, "first notes"] }],
  ["a card sent to the queue", { draw: () => drawer({ card: "7" }), before: () => press("Add to TO-DO"), press: "Add to TO-DO" }],
  ["a card closed", { draw: () => drawer({ card: "7" }), before: () => (press("Close card"), type(/^Why/, "not needed")), press: "Confirm", off: true, keeps: [/^Why/, "not needed"] }],
  ["a card removed", { draw: () => drawer({ card: "7" }), before: () => (press("Remove from the board"), type(/^Why/, "a copy")), press: "Confirm", off: true, keeps: [/^Why/, "a copy"] }],
  ["a card reopened", { draw: () => drawer({ card: "8" }), press: "Reopen" }],
  ["a comment", { draw: () => drawer({ card: "7" }), before: () => type(/^Comment on/, "One more thing"), press: "Post comment", keeps: [/^Comment on/, "One more thing"] }],
  ["a card edited", { draw: () => drawer({ card: "7" }), before: async () => (press("Edit"), await quiet(), type("Title", "A better title")), press: "Save", off: true, keeps: ["Title", "A better title"] }],
  ["a new card", { draw: () => drawer({ create: true }), before: () => type("Title", "Export the week"), press: "Create card", off: true, keeps: ["Title", "Export the week"] }],
  ["a pull request merged", { draw: () => drawer({ pr: "12" }), press: "Merge" }],
  ["a preview started", { draw: () => <Preview project="acme" unit="7" />, press: "Start a preview" }],
  ["a change's own shape", { draw: () => <Preview project="acme" unit="7" />, before: async () => (press("Run this change's own shape"), await quiet()), press: "Run shape 3f2a", off: true }],
  ["a scan", { draw: () => <LinePage />, press: "Pick up the next card now" }],
  ["a question to the tech lead", { draw: () => <TechLead project="acme" />, before: () => type("Ask the tech lead", "Why did it stop?"), press: "Ask", off: true, keeps: ["Ask the tech lead", "Why did it stop?"] }],
  ["an answer to the tech lead", { draw: () => <TechLead project="acme" />, press: /It is back/ }],
  ["the tech lead's proposal", { draw: () => <TechLead project="acme" />, press: "Do it" }],
  [
    "a line registered",
    {
      draw: () => <FloorPage />,
      before: async () => {
        press(NEW_LINE);
        type("Name", "ledger");
        type(/^Where the code is/, "/code/ledger");
        await waitFor(() => expect(button("Register it")!.disabled).toBe(false));
      },
      press: "Register it",
      off: true,
      keeps: ["Name", "ledger"],
    },
  ],
];

describe.each(CASES)("%s", (_what, c) => {
  const place = c.said ?? "[data-refused]";
  const sentence = () => [...document.querySelectorAll(place)].filter((el) => el.textContent?.includes(SENTENCE));

  it("says the server's sentence where it was asked, and keeps it when the control goes", async () => {
    await show(c.draw());
    await c.before?.();
    await waitFor(() => expect(button(c.press)?.disabled).toBe(false));
    gone = true;
    press(c.press);
    await waitFor(() => expect(sentence()).toHaveLength(1));
    // The page has asked again, and it is a no.
    const control = () => button(c.control ?? c.press);
    await waitFor(() => (c.off ? expect(control()!.disabled).toBe(true) : expect(control()).toBeNull()));
    await quiet();
    expect(sentence()).toHaveLength(1);
    // Nothing is lost and nothing is sent again; the word a program branches on is not a person's to read.
    if (c.keeps) expect(screen.getByLabelText<HTMLInputElement>(c.keeps[0]).value).toBe(c.keeps[1]);
    expect(sent).toHaveLength(1);
    expect(document.body.textContent).not.toContain(REASON);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).not.toBeNull();
    expect(document.activeElement!.matches(":disabled")).toBe(false);
  });
});

describe("what has no place of its own", () => {
  it("a card moved on the board: the sentence stays until it is dismissed, once for a burst", async () => {
    await show(drawer({}));
    const card = () => document.querySelector<HTMLElement>('[data-card="7"]')!;
    gone = true;
    card().focus();
    fireEvent.keyDown(card(), { key: "ArrowRight" });
    await waitFor(() => expect(useToasts.getState().toasts).toHaveLength(1));
    fireEvent.keyDown(card(), { key: "ArrowRight" });
    await quiet();
    expect(useToasts.getState().toasts.map((t) => [t.body, t.leaves])).toEqual([[SENTENCE, undefined]]);
    // No longer theirs to move: the key does nothing more.
    const before = sent.length;
    fireEvent.keyDown(card(), { key: "ArrowRight" });
    await quiet();
    expect(sent).toHaveLength(before);
    expect(document.activeElement).toBe(card());
  });

  it("two cards moved together: one sentence for both, though each has a title of its own", async () => {
    await show(drawer({}));
    gone = true;
    for (const ref of ["7", "9"]) fireEvent.keyDown(document.querySelector(`[data-card="${ref}"]`)!, { key: "ArrowRight" });
    await waitFor(() => expect(sent).toHaveLength(2));
    await quiet();
    expect(useToasts.getState().toasts.map((t) => t.body)).toEqual([SENTENCE]);
  });

  it("a card put back takes no focus from what the person went on to", async () => {
    await show(drawer({}));
    gone = true;
    const card = document.querySelector<HTMLElement>('[data-card="7"]')!;
    card.focus();
    fireEvent.keyDown(card, { key: "ArrowRight" });
    await waitFor(() => expect(card.isConnected).toBe(false));
    button("Read again")!.focus();
    await waitFor(() => expect(useToasts.getState().toasts).toHaveLength(1));
    await quiet();
    expect(document.activeElement).toBe(button("Read again"));
  });

  it("pickup's switch stays in its place, says why it is off, and keeps the focus", async () => {
    await show(<LinePage />);
    const pickup = () => screen.getByRole("switch", { name: "Pickup for acme" });
    gone = true;
    pickup().focus();
    fireEvent.click(pickup());
    await waitFor(() => expect(pickup().getAttribute("aria-disabled")).toBe("true"));
    expect(useToasts.getState().toasts.map((t) => [t.body, t.leaves])).toEqual([[SENTENCE, undefined]]);
    expect(document.activeElement).toBe(pickup());
  });
});

it("says what the server gave no sentence for, with its status and in the server's name", async () => {
  await show(answers("impediment"));
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => (init?.method === "POST" ? new Response("", { status: 403 }) : answer(path, init)));
  gone = true;
  press("Retry from the top");
  await waitFor(() => expect(document.querySelector("[data-refused]")?.textContent).toBe("The server refused this (403)"));
});

it("goes once the card asks something else, which nobody was refused", async () => {
  let turnTo: (kind: string) => void = () => {};
  function Card() {
    const [kind, setKind] = useState("impediment");
    turnTo = setKind;
    return answers(kind);
  }
  await show(<Card />);
  gone = true;
  press("Retry from the top");
  await waitFor(() => expect(document.querySelector("[data-refused]")).toBeTruthy());
  await quiet();
  expect(document.querySelector("[data-refused]")).toBeTruthy();
  act(() => turnTo("merge"));
  await quiet();
  expect(document.querySelector("[data-refused]")).toBeNull();
});

it("closes the dialog for good, with its sentence, when the person closes it", async () => {
  await show(answers("wedged"));
  press("Stop…");
  gone = true;
  press("Stop the job");
  await waitFor(() => expect(document.querySelector("[data-refused]")).toBeTruthy());
  await quiet();
  press("Keep it running");
  await quiet();
  expect(dialog()).toBeNull();
  expect(sent).toHaveLength(1);
});
