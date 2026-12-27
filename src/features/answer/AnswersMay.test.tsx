// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#333. Each answer to a held card is offered to who may give it, by the
// server's own answer to that one action (`/api/v1/may`). The answers, the dialogs, the hook and the
// requests are the real ones; the server is a stand-in that answers as the core at `contract/core-ref`.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineJob } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { useToasts } from "../../ui/toast";
import { BoardPage } from "../board/BoardPage";
import { Answers } from "./Answers";
import { isKept, keepRelease } from "./keptRelease";
import { usePending } from "./pending";

// The board's page, for the card's drawer it opens.
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({ card: "7" }),
}));

interface Row {
  allowed: boolean;
  why?: string;
  step_up?: boolean;
  per_card?: boolean;
}
type Answer = { status: number; body: unknown };
const ok = (body: unknown): Answer => ({ status: 200, body });
const FAILS: Answer = { status: 500, body: { detail: "the grants could not be read" } };
const no = (action: string): Row => ({ allowed: false, why: `ana does not hold the role that ${action} requires` });
const YES: Row = { allowed: true };
const ANA = { id: "ana", display: "Ana", known: true, scopes: null, roles: ["operator"], logout: "/auth/logout" };
const NOBODY = { id: "", known: false, scopes: null, roles: ["admin"], logout: null };
const TAKES_LOGIN = { name: "approve_prod", required: ["project", "issue", "version"], optional: ["comment", "approver", "password", "proof"] };

let rows: Record<string, Row>;
let server: Record<"whoami" | "may" | "actions", Answer | null>;
let asked: string[];
let held: ((answer: Answer) => void)[];
let client: QueryClient;

/** `null` in `server` is a read that is not answered until the test lets it go. */
beforeEach(() => {
  asked = [];
  held = [];
  rows = Object.fromEntries(["resume", "skip", "adjust", "stop", "approve_prod", ...GATE].map((action) => [action, YES]));
  server = { whoami: ok(ANA), may: ok({}), actions: ok([TAKES_LOGIN]) };
  sessionStorage.clear();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    asked.push(path);
    let answer: Answer | null = ok([]);
    if (path === "/api/v1/whoami") answer = server.whoami;
    else if (path === "/api/v1/actions") answer = server.actions;
    else if (path === "/api/v1/version") answer = ok({ version: "1", reads: ["may", "may_card"] });
    else if (path.startsWith("/api/v1/may?")) answer = server.may && (server.may.status === 200 ? ok({ project: "acme", card: null, roles: [], actions: rows }) : server.may);
    else if (path.startsWith("/api/v1/promote/")) answer = ok({ latest_tag: "v1.2.0", suggestions: { patch: "v1.2.1" } });
    else if (path === "/api/v1/inbox") answer = ok([{ project: "acme", issue: "7", kind: "decision", decision }]);
    else if (path === "/api/v1/board/acme") answer = ok({ board: true, columns: ["To Do"], column_keys: ["backlog"], cards: [] });
    else if (path.startsWith("/api/v1/board/acme?card=")) answer = ok({ board: true, card: { ref: "#7", readable: true, title: "Round the totals", body: "", state: "open", open: true, comments: [], words: {} } });
    else if (init?.method === "POST") answer = null;
    answer ??= await new Promise<Answer>((let_go) => held.push(let_go));
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  usePending.setState({ byJob: {} });
  useToasts.setState({ toasts: [] });
  vi.unstubAllGlobals();
});

/** The gate's answers, with one no version of the panel has heard of: what is asked is the server's name. */
const GATE = ["merge", "review", "address", "adjust", "discard", "an_answer_of_tomorrow"];
const decision = { question: "Which rounding is right?", options: [{ key: "A", label: "Half-even", consequence: "as written" }, { key: "B", label: "Only the total" }] };
const HEARS = { hears_adjust: true, adjusts_left: 2 };
const ADJUST = `${WORDS.gate.get("adjust")!.label}…`;
const RELEASE = "Review and release…";

const jobOf = (kind: string, project = "acme", issue = "7"): EngineJob => ({
  project,
  issue,
  status: "running",
  state: "blocked",
  need: kind,
  action: { ...(["decision", "impediment"].includes(kind) ? HEARS : {}), ...(kind === "decision" ? { decision } : {}) },
  options: kind === "merge" ? GATE.map((key) => ({ key, label: `gate: ${key}` })) : null,
});
const wrap = (what: React.ReactNode) =>
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>{what}</WordsContext.Provider>
    </QueryClientProvider>,
  );
const draw = (kind: string, compact = false) => wrap(<Answers project="acme" issue="7" kind={kind} compact={compact} job={jobOf(kind)} />);
const buttons = () => screen.queryAllByRole("button").map((b) => b.textContent);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** The answer has landed and is drawn. */
const answered = async () => {
  await waitFor(() => expect(client.getQueriesData({ queryKey: ["may", "acme"] }).some(([, answer]) => answer)).toBe(true));
  await waitFor(() => expect(client.isFetching()).toBe(0));
};
/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock. */
const quiet = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });
/** The server now says this, and the page has read it. */
const nowSays = async (action: string, row: Row) => {
  rows = { ...rows, [action]: row };
  await act(() => client.invalidateQueries({ queryKey: ["may"] }));
};

// Each kind of ask, and for each of its actions the buttons that are only there by it.
const KINDS: [string, string, boolean, Record<string, string[]>][] = [
  ["a decision", "decision", false, { resume: ["A · Half-even", "B · Only the total"], adjust: [ADJUST], skip: ["Skip"] }],
  ["a decision on a strip", "decision", true, { resume: ["A · Half-even", "B · Only the total"], adjust: [ADJUST], skip: ["Skip"] }],
  ["a merge gate", "merge", false, Object.fromEntries(GATE.map((key) => [key, [`gate: ${key}${key === "adjust" ? "…" : ""}`]]))],
  ["a usage limit", "rate_limit", false, { resume: ["Retry now"], skip: ["Skip"] }],
  ["a stop", "impediment", false, { resume: ["Retry from the top"], adjust: [ADJUST], skip: ["Skip"] }],
  ["a wedged job", "wedged", false, { stop: ["Stop…"] }],
];

describe.each(KINDS)("%s", (_what, kind, compact, offers) => {
  const all = Object.values(offers).flat();

  it("offers every answer to who may give them all", async () => {
    draw(kind, compact);
    await answered();
    expect(buttons()).toEqual(all);
  });

  it.each(Object.keys(offers))("is not offered `%s` by itself where the server refuses it, and keeps the others", async (action) => {
    rows[action] = no(action);
    draw(kind, compact);
    await answered();
    expect(buttons()).toEqual(all.filter((name) => !offers[action]!.includes(name)));
  });

  it("offers nothing to press, and leaves no trace of it, to who may give none", async () => {
    for (const action of Object.keys(offers)) rows[action] = no(action);
    const { container } = draw(kind, compact);
    await answered();
    expect(container.querySelector("button, input, ul, a")).toBeNull();
    expect(container.textContent).toBe("");
  });

  it.each([
    ["who this is, not answered yet", "whoami", null],
    ["what they may do, not answered yet", "may", null],
    ["who this is, not read", "whoami", FAILS],
    ["what they may do, not read", "may", FAILS],
  ] as const)("offers nothing on a guess: %s", async (_why, read, answer) => {
    server[read] = answer;
    const { container } = draw(kind, compact);
    await waitFor(() => expect(asked.some((path) => path.startsWith(`/api/v1/${read}`))).toBe(true));
    await quiet();
    expect(container.textContent).toBe("");
  });
});

describe("a production release", () => {
  it("is asked for by who may approve it", async () => {
    draw("approval");
    await answered();
    expect(buttons()).toEqual([RELEASE]);
    press(RELEASE);
    expect(await screen.findByText("Approving as Ana")).toBeTruthy();
  });

  it("says on its button that a proof may be asked for, where the server says it", async () => {
    rows.approve_prod = { allowed: true, step_up: true };
    draw("approval");
    await answered();
    expect(buttons()).toEqual([`${RELEASE} (may ask for proof it is you)`]);
  });

  it.each([
    ["in the server's words", no("approve_prod"), "ana does not hold the role that approve_prod requires"],
    ["that no reason was given, where none was", { allowed: false }, "The server does not let you approve this release, and gave no reason."],
  ])("is drawn off for who may not, and says why: %s", async (_how, row, why) => {
    rows.approve_prod = row;
    draw("approval");
    await answered();
    const button = screen.getByRole("button", { name: RELEASE, description: why });
    expect(screen.getByText(why)).toBeTruthy();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    // Reached by the keyboard, which `disabled` would take it from.
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.tabIndex).toBe(0);
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(asked).not.toContain("/api/v1/actions");
  });

  // The core refuses the action to a caller nobody signed in, and takes an approver's login and password
  // from one (its `_old_way_approval`): its own open panel, and one entered with the shared token.
  describe("where nobody is signed in, whom the server never calls an approver", () => {
    const WHY = "this credential is not an approver of this project";
    beforeEach(() => {
      server.whoami = ok(NOBODY);
      rows.approve_prod = { allowed: false, why: WHY };
    });

    it("is still asked for with an approver's login, while the server takes one", async () => {
      draw("approval");
      await answered();
      press(RELEASE);
      expect(await screen.findByLabelText("Approver login")).toBeTruthy();
    });

    it("leads to the sign-in, where there is one", async () => {
      server.whoami = ok({ ...NOBODY, logout: "/auth/logout" });
      draw("approval");
      await answered();
      press(RELEASE);
      expect(await screen.findByRole("link", { name: "Sign in" })).toBeTruthy();
    });

    it.each([
      ["takes no login", [{ ...TAKES_LOGIN, optional: ["comment", "proof"] }]],
      ["lists no such action", []],
    ])("is off, with the server's reason, where there is no sign-in and the server %s", async (_what, catalogue) => {
      server.actions = ok(catalogue);
      draw("approval");
      await answered();
      expect(screen.getByRole("button", { name: RELEASE, description: WHY }).getAttribute("aria-disabled")).toBe("true");
    });

    it("is not drawn until the server's list of actions is read, and its dialog says when it could not be", async () => {
      server.actions = null;
      draw("approval");
      await waitFor(() => expect(held).toHaveLength(1));
      expect(buttons()).toEqual([]);
      act(() => held.pop()!(FAILS));
      await screen.findByRole("button", { name: RELEASE });
      press(RELEASE);
      // Asked again as the dialog opens: what offered it stays while that is on its way.
      await waitFor(() => expect(held).toHaveLength(1));
      expect(screen.getByRole("dialog").textContent).toContain("Reading how a release is approved here");
      expect(screen.getByRole("button", { name: RELEASE, hidden: true })).toBeTruthy();
      act(() => held.pop()!(FAILS));
      expect((await screen.findByRole("alert")).textContent).toContain("How a release is approved here could not be read");
      expect(screen.queryByRole("textbox")).toBeNull();
    });

    it("asks for no list of actions for a card that waits for no release", async () => {
      draw("rate_limit");
      await answered();
      expect(asked).not.toContain("/api/v1/actions");
    });
  });
});

describe("a dialog that is open when the server's answer changes", () => {
  const OPEN = [
    ["adjust", "impediment", ADJUST, "What should change", "Send back"],
    ["stop", "wedged", "Stop…", "Why (written on the card, optional)", "Stop the job"],
    ["approve_prod", "approval", RELEASE, "Comment (optional)", /^Release v/],
  ] as const;
  const open = async (kind: string, button: string, field: string) => {
    draw(kind);
    await answered();
    press(button);
    fireEvent.change(await screen.findByLabelText(field), { target: { value: "my own words" } });
  };

  it.each(OPEN)("closes on a no to `%s`, and keeps nothing it was given", async (action, kind, button, field) => {
    await open(kind, button, field);
    await nowSays(action, no(action));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("my own words");
    await nowSays(action, YES);
    // It does not come back by itself, and opened again it is empty.
    await waitFor(() => expect(screen.getByRole("button", { name: button }).getAttribute("aria-disabled")).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
    press(button);
    expect(((await screen.findByLabelText(field)) as HTMLInputElement).value).toBe("");
  });

  it.each(OPEN)("stays on a no to something that is not `%s`", async (action, kind, button, field) => {
    await open(kind, button, field);
    const other = action === "stop" ? "adjust" : "stop";
    await nowSays(other, no(other));
    expect(((await screen.findByLabelText(field)) as HTMLInputElement).value).toBe("my own words");
  });

  it.each(OPEN.slice(0, 2))("of `%s` keeps what was typed while the answer is read again for who is there now, and sends nothing meanwhile", async (_action, kind, button, field, send) => {
    await open(kind, button, field);
    server.whoami = ok({ ...ANA, id: "bia" });
    server.may = null;
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    await waitFor(() => expect(held).toHaveLength(1));
    expect(((await screen.findByLabelText(field)) as HTMLInputElement).value).toBe("my own words");
    expect((screen.getByRole("button", { name: send }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(screen.getByLabelText(field).closest("form")!);
    expect(asked.filter((path) => path.startsWith("/api/act/"))).toEqual([]);
    await act(async () => held.pop()!(ok({ project: "acme", actions: rows })));
    await waitFor(() => expect((screen.getByRole("button", { name: send }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("does not stop an answer already sent, whose outcome is said as ever", async () => {
    await open("impediment", ADJUST, "What should change");
    press("Send back");
    await waitFor(() => expect(asked).toContain("/api/act/adjust"));
    await nowSays("adjust", no("adjust"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () => held.pop()!(ok({ ok: true, message: "#7 goes back for one more pass" })));
    await waitFor(() => expect(useToasts.getState().toasts.map((toast) => toast.body)).toEqual(["#7 goes back for one more pass"]));
  });
});

describe("a release left for a new sign-in", () => {
  const KEPT = { project: "acme", issue: "7", version: "v9.9.9", comment: "kept" };

  it("opens again once the server has said that they may, and not before", async () => {
    keepRelease(KEPT);
    server.may = null;
    draw("approval");
    await waitFor(() => expect(held).toHaveLength(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(isKept("acme", "7")).toBe(true);
    await act(async () => held.pop()!(ok({ project: "acme", actions: rows })));
    expect(((await screen.findByLabelText("Version to release")) as HTMLInputElement).value).toBe("v9.9.9");
  });

  it("is dropped where whoever came back may not", async () => {
    keepRelease(KEPT);
    rows.approve_prod = no("approve_prod");
    draw("approval");
    await answered();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(isKept("acme", "7")).toBe(false);
  });
});

// The drawer of a board the person may only read hid the question with its answers.
describe("a held card's drawer, for a person who may change nothing on the board", () => {
  const drawer = async () => {
    rows = { card_move: no("card_move"), card_create: no("card_create"), ...rows };
    wrap(<BoardPage />);
    const it = await screen.findByRole("dialog");
    expect(await within(it).findByText(decision.question)).toBeTruthy();
    await answered();
    return within(it);
  };

  it("shows what the card asks, and none of its answers where they may give none", async () => {
    for (const action of ["resume", "skip"]) rows[action] = no(action);
    const it = await drawer();
    expect(it.queryByRole("button", { name: /Half-even|Only the total|Skip/ })).toBeNull();
  });

  it("offers the answer they may give, whatever the board is", async () => {
    rows.resume = no("resume");
    const it = await drawer();
    expect(it.getByRole("button", { name: "Skip" })).toBeTruthy();
    expect(it.queryByRole("button", { name: /Half-even/ })).toBeNull();
  });
});

describe("a floor of many held cards", () => {
  const floor = () =>
    wrap(
      ["acme", "borea"].flatMap((project) =>
        Array.from({ length: 20 }, (_, i) => {
          const kind = KINDS[i % KINDS.length]![1];
          return <Answers key={`${project}${i}`} project={project} issue={String(i)} kind={kind} job={jobOf(kind, project, String(i))} />;
        }),
      ),
    );
  const mays = () => asked.filter((path) => path.startsWith("/api/v1/may")).sort();

  it("asks once for each project, and nothing for a card", async () => {
    floor();
    await answered();
    expect(screen.getAllByRole("button", { name: "Stop…" }).length).toBeGreaterThan(2);
    expect(mays()).toEqual(["/api/v1/may?project=acme", "/api/v1/may?project=borea"]);
  });

  it("asks once more for a card only by an action whose answer the server says depends on it", async () => {
    rows.stop = { allowed: true, per_card: true };
    draw("wedged");
    await screen.findByRole("button", { name: "Stop…" });
    expect(mays()).toEqual(["/api/v1/may?project=acme", "/api/v1/may?project=acme&card=7"]);
  });
});
