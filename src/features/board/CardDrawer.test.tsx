// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#71. A comment draft belongs to the card it was begun on: opening
// another card starts a drawer of its own, and a post that lands clears the text it sent and
// nothing typed since, on its own card only (the core's `test_a_completed_comment_keeps_a_newer_
// draft.py`). A thread nobody could read offers no box; a read one says a comment cannot be taken
// back. Each comment shows who wrote it, a bot marked as one, exactly when, and its line breaks.
// The board and its drawer are the real ones; the server is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refusal } from "../../api/http";
import type { CardComment } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { ENGINE_LINK_UNREAD } from "../../ui/EngineLink";
import { useToasts } from "../../ui/toast";
import { useGateRuns } from "../answer/gateRun";
import { BoardPage } from "./BoardPage";

const server = vi.hoisted(() => ({
  search: {} as Record<string, unknown>,
  /** Each card's thread; `null` is a thread the tracker could not read. */
  comments: {} as Record<string, unknown>,
  posts: [] as { issue: string; message: string }[],
  /** The answer to the post in flight, given when a test says so. */
  land: null as null | ((out: { ok: boolean; message: string }) => void),
  refuse: null as null | ((why: Error) => void),
  /** The inbox's items; `null` is an inbox that could not be read. */
  inbox: [] as unknown[] | null,
  /** The engine's own rows, where a job says what its stop hears. */
  jobs: [] as unknown[],
  scopes: undefined as string[] | undefined,
  acts: [] as { name: string; params: Record<string, unknown> }[],
  /** What `product_board` answers as a card's `parked`, by card; `"fails"` is a read that could not be made. */
  parked: {} as Record<string, unknown>,
  /** The engine's jobs, given at once unless a test holds them back or fails them. */
  engine: null as null | (() => Promise<unknown>),
  started: false,
  /** What the server refuses an answer at a merge gate with. */
  refuseGate: null as Error | null,
  preview: {} as Record<string, unknown>,
  /** What the details of card 7's run say. */
  detail: {} as Record<string, unknown>,
}));

import { usePending } from "../answer/pending";
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    const url = new URL(path, "http://panel.invalid");
    if (url.pathname === "/api/v1/board/acme") {
      const card = url.searchParams.get("card")?.replace(/^#/, "");
      if (!card) return { board: true, columns: ["To Do"], column_keys: ["backlog"], backlog_column: "To Do", cards: [] };
      return { board: true, card: { ref: `#${card}`, readable: true, title: `Card ${card}`, body: "", state: "open", open: true, started: server.started, comments: card in server.comments ? server.comments[card] : [], words: {} } };
    }
    if (url.pathname === "/api/v1/whoami") return { id: "t", scopes: server.scopes };
    if (url.pathname === "/api/v1/version") return { version: "1" };
    if (url.pathname === "/api/v1/inbox") {
      if (!server.inbox) throw new Error("the inbox could not be read");
      return server.inbox;
    }
    if (url.pathname === "/api/v1/temporal/jobs") return server.engine ? server.engine() : { connected: true, jobs: server.jobs };
    if (url.pathname === "/api/v1/jobs/acme/7/detail") return { project: "acme", issue: "7", title: "Card 7", state: "on_hold", ...server.detail };
    if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false, ...server.preview };
    return [];
  },
}));
vi.mock("../../api/actions", () => ({
  answerGate: (project: string, issue: string, answer: string) => {
    server.acts.push({ name: answer, params: { project, issue } });
    return server.refuseGate ? Promise.reject(server.refuseGate) : Promise.resolve({ ok: true, message: "" });
  },
  act: (name: string, params: { issue: string; message: string; [k: string]: unknown }) => {
    server.acts.push({ name, params });
    if (name === "product_board") {
      const parked = server.parked[String(params.card)];
      if (parked === "fails") return Promise.reject(new Error(""));
      if (parked === "no card") return Promise.resolve({ ok: true, message: "", data: {} });
      if (parked === "refused") return Promise.reject(new Error("The board is closed to this credential."));
      return Promise.resolve({ ok: true, message: "", data: { card: { ref: String(params.card), readable: true, ...(parked ? { parked } : {}) } } });
    }
    if (name !== "card_comment") return Promise.resolve({ ok: true, message: "" });
    server.posts.push({ issue: params.issue, message: params.message });
    return new Promise((resolve, reject) => {
      server.land = resolve;
      server.refuse = reject;
    });
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, params, search }: { children: ReactNode; to?: string; params?: unknown; search?: unknown }) => (
    <a href="/" data-to={to} data-params={JSON.stringify(params)} data-search={JSON.stringify(search)}>
      {children}
    </a>
  ),
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => server.search,
}));

let client: QueryClient;
let rerender: (ui: ReactNode) => void;
const page = () => (
  <QueryClientProvider client={client}>
    <WordsContext.Provider value={WORDS}>
      <BoardPage />
    </WordsContext.Provider>
  </QueryClientProvider>
);

/** Opens `card` in the drawer, as the find box or Back does: the address changes, the page stays. */
async function openCard(card: string) {
  server.search = { card };
  rerender(page());
  await screen.findByRole("heading", { name: new RegExp(`^#${card} — Card ${card}$`) });
}
const box = () => screen.queryByLabelText(/^Comment on #/) as HTMLTextAreaElement | null;
const type = (text: string) => fireEvent.change(box()!, { target: { value: text } });
const post = () => fireEvent.click(screen.getByRole("button", { name: "Post comment" }));

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.search = {};
  server.comments = {};
  server.posts.length = 0;
  server.land = server.refuse = null;
  server.inbox = [];
  server.jobs = [];
  server.scopes = undefined;
  server.acts.length = 0;
  server.parked = {};
  server.engine = null;
  server.started = false;
  server.refuseGate = null;
  server.preview = {};
  useGateRuns.setState({ byJob: {} });
  usePending.setState({ byJob: {} });
  ({ rerender } = render(page()));
});
afterEach(cleanup);

// BeeverForge/beeverforge-panel#467. "Nobody said where" is an answer's to give: while the jobs are still
// being read, and when they could not be, the card's link into the engine says that instead.
describe("a started card's way into the engine", () => {
  const nobody = "Nobody said where this deployment's engine UI is.";
  const drawn = async (engine: () => Promise<unknown>) => {
    cleanup();
    client.clear();
    server.engine = engine;
    server.started = true;
    ({ rerender } = render(page()));
    await openCard("7");
  };

  it("does not say that nobody said where it is before the engine has answered", async () => {
    let land!: (answer: unknown) => void;
    await drawn(() => new Promise((resolve) => (land = resolve)));
    expect(await screen.findByTitle("Reading where the engine's UI is.")).toBeTruthy();
    expect(screen.queryByTitle(nobody)).toBeNull();
    land({ connected: true, jobs: [] });
    expect(await screen.findByTitle(nobody)).toBeTruthy();
  });

  it("says that the engine could not be read", async () => {
    await drawn(() => Promise.reject(new Error("the engine is away")));
    expect(await screen.findByTitle(ENGINE_LINK_UNREAD)).toBeTruthy();
    expect(screen.queryByTitle(nobody)).toBeNull();
  });
});

describe("a draft belongs to its card", () => {
  it("does not follow to another card, nor come back with Back", async () => {
    await openCard("7");
    type("half a thought about seven");
    await openCard("8");
    expect(box()!.value).toBe("");
    await openCard("7");
    expect(box()!.value).toBe("");
  });

  it("an open reason does not follow to another card", async () => {
    await openCard("7");
    fireEvent.click(screen.getByRole("button", { name: "Close card" }));
    expect(await screen.findByLabelText("Why? (one line)")).toBeTruthy();
    await openCard("8");
    expect(screen.queryByLabelText("Why? (one line)")).toBeNull();
  });
});

describe("a post that lands", () => {
  it("clears the draft it sent", async () => {
    await openCard("7");
    type("  ship it  ");
    post();
    await waitFor(() => expect(server.land).not.toBeNull());
    expect(server.posts).toEqual([{ issue: "7", message: "ship it" }]);
    server.land!({ ok: true, message: "posted" });
    await waitFor(() => expect(box()!.value).toBe(""));
  });

  it("keeps what was typed while it was on its way", async () => {
    await openCard("7");
    type("ship it");
    post();
    await waitFor(() => expect(server.land).not.toBeNull());
    type("ship it — and one more thing");
    server.land!({ ok: true, message: "posted" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Post comment" }).getAttribute("aria-busy")).toBeNull());
    expect(box()!.value).toBe("ship it — and one more thing");
  });

  it("never reaches the draft of a card opened meanwhile", async () => {
    await openCard("7");
    type("for seven");
    post();
    await waitFor(() => expect(server.land).not.toBeNull());
    await openCard("8");
    type("for seven");
    server.land!({ ok: true, message: "posted" });
    await new Promise((settled) => setTimeout(settled, 50));
    expect(box()!.value).toBe("for seven");
  });

  it("that was refused keeps the draft", async () => {
    await openCard("7");
    type("ship it");
    post();
    await waitFor(() => expect(server.refuse).not.toBeNull());
    server.refuse!(new Error("the tracker refused the comment"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Post comment" }).getAttribute("aria-busy")).toBeNull());
    expect(box()!.value).toBe("ship it");
  });
});

describe("the thread", () => {
  it("offers no comment box when it could not be read", async () => {
    server.comments["7"] = null;
    await openCard("7");
    expect(screen.getByText(/The thread could not be read/)).toBeTruthy();
    expect(box()).toBeNull();
    expect(screen.queryByRole("button", { name: "Post comment" })).toBeNull();
  });

  it("says, under the box, that a posted comment cannot be edited or deleted", async () => {
    await openCard("7");
    expect(box()!.getAttribute("aria-describedby")).toBe("comment-note");
    expect(document.getElementById("comment-note")?.textContent).toMatch(/^A posted comment cannot be edited or deleted from here/);
  });

  it("shows who wrote each comment, a bot as one, exactly when, and its line breaks", async () => {
    const thread: CardComment[] = [
      { author: "beeverforge[bot]", body: "Picked up.\nWorking on it.", created_at: "2026-11-30T09:05:00Z" },
      { author: null, body: "From the tracker's import.", created_at: "2026-11-29T18:40:00Z" },
      { author: "dana", body: "Thanks", created_at: "not a moment" },
    ];
    server.comments["7"] = thread;
    await openCard("7");
    const items = screen.getAllByRole("listitem").filter((li) => li.querySelector("time, b"));
    const [bot, nobody, dana] = items;
    expect(bot!.querySelector("b")?.textContent).toBe("beeverforge");
    expect(bot!.textContent).toContain("bot");
    expect(bot!.querySelector("time")?.getAttribute("dateTime")).toBe("2026-11-30T09:05:00Z");
    expect(bot!.querySelector("time")?.textContent).toMatch(/2026/);
    expect(bot!.querySelector("p")?.innerHTML.replaceAll("\n", "")).toBe("Picked up.<br>Working on it.");
    expect(nobody!.querySelector("b")?.textContent).toBe("unattributed");
    // A time the browser cannot read is shown as the tracker gave it, and the drawer still opens.
    expect(dana!.querySelector("time")?.textContent).toBe("not a moment");
    expect(dana!.textContent).not.toMatch(/\bbot\b/);
  });

  it("shows a collapsible Raw error section as plain text, never as markup", async () => {
    server.comments["7"] = [
      { author: "beeverforge[bot]", body: "Triage\n\n<details><summary>Raw error</summary>\n\n```\nTraceback: boom\n```\n\n</details>", created_at: "2026-12-05T12:21:00Z" },
    ];
    await openCard("7");
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/<\/?(details|summary)/);
    expect(text).toContain("Raw error");
    expect(text).toContain("Traceback: boom");
  });
});

describe("a card's waiting job is answered from its drawer", () => {
  const item = (project: string, issue: string) => ({ project, issue, title: "Card", kind: "merge", options: [{ key: "merge", label: "Merge" }, { key: "discard", label: "Close" }] });

  it("shows the inbox's answers for the same project and issue, and sends the same action", async () => {
    server.inbox = [item("acme", "7")];
    await openCard("7");
    fireEvent.click(await screen.findByRole("button", { name: "Merge" }));
    await waitFor(() => expect(server.acts.some((a) => a.name === "merge" && a.params.issue === "7" && a.params.project === "acme")).toBe(true));
  });

  const settled = () => waitFor(() => expect(client.getQueryState(["inbox"])?.status).not.toBe("pending"));

  it("shows no answer for a card with no item or another project's item, once the inbox has been read", async () => {
    server.inbox = [item("other", "7")];
    await openCard("7");
    await settled();
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
    await openCard("8");
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
  });

  // #77: a decision is answered from the drawer on what the server sent about it.
  it("shows a decision's context, what each answer does and the tech lead's take", async () => {
    const decision = {
      question: "Which rounding is right?",
      context: "The criteria can be met two ways.",
      default: "A",
      options: [
        { key: "A", label: "Per line", consequence: "matches the criteria as written" },
        { key: "B", label: "Total only", consequence: "keeps the old report's totals" },
      ],
      advice: { summary: "The rule reads two ways.", recommend: "B", rationale: "Finance signed the totals.", watch_outs: "" },
    };
    server.inbox = [{ project: "acme", issue: "7", title: "Card", kind: "decision", decision }];
    await openCard("7");
    expect(await screen.findByText("The criteria can be met two ways.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^B · Total only/, description: "keeps the old report's totals" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "The tech lead's take" }).textContent).toContain("Recommends B · Total only — Finance signed the totals.");
  });

  it("shows an item with no kind as an impediment, with Retry from the top and Skip", async () => {
    server.inbox = [{ project: "acme", issue: "7", title: "Card", options: [] }];
    await openCard("7");
    expect(await screen.findByRole("button", { name: /Retry from the top/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Skip/ })).toBeTruthy();
  });

  // #465: the note of a job that failed is cut by the server, and the run's details have the whole of it.
  it("opens the whole of a reason the server cut over the card, which stays open under it and has the focus back", async () => {
    const note = "job errored after retries: RuntimeError: could not start the box: Unable to find image…";
    const failure = "RuntimeError: could not start the box: Unable to find image 'acme-python:latest' locally\npull access denied";
    server.inbox = [{ project: "acme", issue: "7", title: "Card", kind: "impediment", note, options: [] }];
    server.detail = { why: note, failure, failure_cut: false };
    await openCard("7");
    const rest = await screen.findByRole("button", { name: /^Read the rest in the run's details/ });
    rest.focus();
    fireEvent.click(rest);
    const details = await screen.findByRole("dialog", { name: "acme #7 — Card 7" });
    expect(await within(details).findByText((_, el) => el?.tagName === "PRE" && el.textContent === failure)).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /^acme #7/ })).toBeNull());
    expect(screen.getByRole("dialog", { name: "#7 — Card 7" })).toBeTruthy();
    expect(document.activeElement).toBe(rest);
  });

  // #407: the inbox item does not say what a stop hears; the job's own row does, so the drawer reads it.
  it("offers Adjust on a parked job whose row says it hears one, and not on another project's", async () => {
    const row = (project: string) => ({ project, issue: "7", status: "running", state: "on_hold", action: { kind: "impediment", hears_adjust: true, adjusts_left: 2 } });
    server.inbox = [{ project: "acme", issue: "7", title: "Card", options: [] }];
    server.jobs = [row("acme")];
    await openCard("7");
    expect(await screen.findByRole("button", { name: "Adjust…" })).toBeTruthy();
    server.jobs = [row("other")];
    await client.refetchQueries();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Adjust…" })).toBeNull());
    expect(screen.getByRole("button", { name: /Retry from the top/ })).toBeTruthy();
  });

  // The drawer offers Merge, so it says what every other place that does says beside it (#65), and keeps
  // the server's refusal once its toast has gone (#466).
  it("shows what the review found and who accepted beside Merge, and leaves the preview to its own section", async () => {
    server.inbox = [
      {
        ...item("acme", "7"),
        pr_url: "https://forge.test/pr/7",
        review: { word: "Changes requested", clause: "one criterion is not met", level: "alarm", points: ["The total is rounded twice."] },
        accepted: { said: "Ana accepted an earlier version of this change.", current: false },
      },
    ];
    server.preview = { live: true };
    await openCard("7");
    await screen.findByRole("button", { name: "Merge" });
    expect(screen.getByText("Changes requested").parentElement!.textContent).toContain("one criterion is not met");
    expect(within(screen.getByRole("list", { name: "What the review found" })).getByText("The total is rounded twice.")).toBeTruthy();
    expect(screen.getByText("Ana accepted an earlier version of this change.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Open the pull request/ }).getAttribute("href")).toBe("https://forge.test/pr/7");
    expect(screen.getByRole("heading", { name: "Preview" })).toBeTruthy();
    // What the gate says of a preview it says once the preview has been read, and "Take it down" is drawn only then.
    expect(await screen.findByRole("button", { name: "Take it down" })).toBeTruthy();
    expect(screen.queryByText(/open it from the card/), "a way from the card to the card").toBeNull();
  });

  it("keeps the server's refusal of an answer beside the buttons, however long ago its toast left", async () => {
    server.inbox = [item("acme", "7")];
    server.refuseGate = new Refusal(403, { detail: "You may not merge on acme." });
    await openCard("7");
    fireEvent.click(await screen.findByRole("button", { name: "Merge" }));
    const kept = await screen.findByText(/^Merge was refused at .* You may not merge on acme\.$/);
    useToasts.setState({ toasts: [] });
    expect(screen.getByRole("dialog").contains(kept)).toBe(true);
    expect(await screen.findByRole("button", { name: "Merge" })).toBeTruthy();
  });

  it("shows no answer for a card that has no item in the inbox", async () => {
    server.inbox = null;
    await openCard("9");
    await waitFor(() => expect(client.getQueryState(["inbox"])?.status).toBe("error"));
    expect(await screen.findByText(/could not be read/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
  });

  it("offers no answer after a good read is followed by a failed one", async () => {
    server.inbox = [item("acme", "7")];
    await openCard("7");
    await screen.findByRole("button", { name: "Merge" });
    server.inbox = null;
    await client.refetchQueries({ queryKey: ["inbox"] });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Merge" })).toBeNull());
    expect(screen.getByText(/could not be read/)).toBeTruthy();
  });
});

describe("a card opened by a credential for the product area alone", () => {
  it("is read, with no Edit, Close, Remove, Reopen or comment box", async () => {
    server.scopes = ["product"];
    cleanup();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    ({ rerender } = render(page()));
    await openCard("7");
    await waitFor(() => expect(screen.getByText("Thread")).toBeTruthy());
    for (const name of ["Edit", "Close card", "Remove from the board", "Reopen", "Post comment"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(box()).toBeNull();
  });
});


// BeeverForge/beeverforge-panel#369 (core #482). A read-only viewer's drawer of a parked card says
// what the stop means and what they may do about it, in the server's words, and links to the card
// in the product room, where it is answered. No control is drawn.
describe("a parked card in the read-only board's drawer", () => {
  const PARKED = {
    line: "The work on #7 stopped and waits on a person's decision.",
    may: "Ask po-admin-12 to send it back from the product page.",
    open: "Open it on the product page",
  };
  async function asProductOwner() {
    server.scopes = ["product"];
    cleanup();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    ({ rerender } = render(page()));
    await openCard("7");
  }

  it("says what the stop means and what the viewer may do, and links to the card", async () => {
    server.parked = { "7": PARKED };
    await asProductOwner();
    expect(await screen.findByText(PARKED.line)).toBeTruthy();
    expect(screen.getByText(PARKED.may)).toBeTruthy();
    const link = screen.getByRole("link", { name: PARKED.open });
    expect(link.getAttribute("data-to")).toBe("/p/$project/product");
    expect(JSON.parse(link.getAttribute("data-params")!)).toEqual({ project: "acme" });
    expect(JSON.parse(link.getAttribute("data-search")!)).toEqual({ card: "7" });
    for (const name of ["Edit", "Close card", "Send it back with an instruction", "Narrow it"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("says nothing of a stop for a card that is not parked", async () => {
    await asProductOwner();
    await waitFor(() => expect(server.acts.some((a) => a.name === "product_board")).toBe(true));
    await waitFor(() => expect(screen.getByText("Thread")).toBeTruthy());
    expect(document.querySelector("[data-parked]")).toBeNull();
  });

  it("says when whether it is stopped could not be read", async () => {
    server.parked = { "7": "fails" };
    await asProductOwner();
    expect(await screen.findByText("Whether this card is stopped could not be read just now.")).toBeTruthy();
  });

  it("says the server's reason when it refused the read", async () => {
    server.parked = { "7": "refused" };
    await asProductOwner();
    expect(await screen.findByText("The board is closed to this credential.")).toBeTruthy();
    expect(screen.queryByText("Whether this card is stopped could not be read just now.")).toBeNull();
  });

  it("says plainly that it could not be read when the answer carries no card", async () => {
    server.parked = { "7": "no card" };
    await asProductOwner();
    expect(await screen.findByText("Whether this card is stopped could not be read just now.")).toBeTruthy();
  });

  it("is not asked for a viewer who works the board", async () => {
    server.parked = { "7": PARKED };
    await openCard("7");
    await waitFor(() => expect(screen.getByText("Thread")).toBeTruthy());
    expect(server.acts.some((a) => a.name === "product_board")).toBe(false);
    expect(screen.queryByText(PARKED.line)).toBeNull();
  });
});