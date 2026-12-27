// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#344. What a person sees of a request nobody answers. A read is given up,
// asked again and then offered; an action is sent once, and the page says it does not know whether it was
// done and reads again what would show it. These run the panel's own client, door and components over a
// `fetch` that does not answer.
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act as perform } from "../api/actions";
import { keys, q } from "../api/queries";
import type { BoardRead, ProjectRow } from "../api/types";
import { WordsContext } from "../api/words";
import { Answers } from "../features/answer/Answers";
import { jobKey, usePending } from "../features/answer/pending";
import { useAnswer, usePickup, useScan } from "../features/answer/useAnswer";
import { CardDrawer } from "../features/board/CardDrawer";
import { PrDrawer } from "../features/board/PrDrawer";
import { Preview } from "../features/board/Preview";
import { useBoardWrites } from "../features/board/useBoard";
import { RegisterProject } from "../features/floor/RegisterProject";
import { RunBriefing } from "../features/line/RunBriefing";
import { TechLead } from "../features/line/TechLead";
import { ConversationFiles } from "../features/product/ConversationFiles";
import { ProductPage } from "../features/product/ProductPage";
import { SentFiles } from "../features/product/SentFiles";
import { mayDoAll } from "../testing/may";
import { WORDS } from "../testing/words";
import { useToasts } from "../ui/toast";
import { AskingAgain } from "./AskingAgain";
import { MayUnread } from "./MayUnread";
import { useMay } from "../api/useMay";
import { queryClient } from "./queryClient";

vi.mock("../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ turns: [], presence: { state: "idle", ahead: 0 }, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, note: () => {}, loadEarlier: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({}),
}));

const MINUTE = 60_000;
/** What was sent, as `METHOD path`, without the query. */
const sent: string[] = [];
const times = (what: string) => sent.filter((it) => it === what).length;
type Answer = (signal: AbortSignal, body: string) => Promise<Response>;
/** A request that is never answered: only whoever sent it can end it. */
const lost: Answer = (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
const json = (body: unknown): Answer => async () => new Response(JSON.stringify(body));
/** The answers to each request by `METHOD path`; one that is not listed is answered with nothing. */
let answers: Record<string, Answer> = {};

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const toasts = () => useToasts.getState().toasts.map((t) => `${t.title} | ${t.body}`);
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <WordsContext.Provider value={WORDS}>{children}</WordsContext.Provider>
  </QueryClientProvider>
);

beforeEach(() => {
  sent.length = 0;
  answers = {};
  window.HTMLElement.prototype.scrollTo = () => {};
  vi.useFakeTimers();
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    const what = `${init.method ?? "GET"} ${path.split("?")[0]}`;
    sent.push(what);
    return (answers[what] ?? json({}))(init.signal!, String(init.body ?? ""));
  });
  useToasts.setState({ toasts: [] });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  usePending.setState({ byJob: {} });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a read nobody answers", () => {
  function Part({ read }: { read: { isError: boolean; isPending: boolean; error: Error | null } }) {
    return <p data-testid="part">{read.isError ? `could not be read: ${read.error!.message}` : read.isPending ? "reading" : "read"}</p>;
  }
  const Inbox = () => <Part read={useQuery(q.inbox())} />;
  const Board = () => <Part read={useQuery(q.board("acme"))} />;
  const Status = () => <Part read={useQuery({ queryKey: ["status"], queryFn: () => perform("product_status", { project: "acme" }) })} />;
  const open = (part: ReactNode) =>
    render(
      <>
        <AskingAgain />
        {part}
      </>,
      { wrapper },
    );
  const part = () => screen.getByTestId("part").textContent;

  it("is given up and asked again, which is said, and the page has its content without a click", async () => {
    answers["GET /api/v1/inbox"] = lost;
    open(<Inbox />);
    await pass(29_900);
    expect(sent).toHaveLength(1);
    expect(screen.queryByRole("status")).toBeNull();
    answers["GET /api/v1/inbox"] = json([]);
    await pass(200);
    expect(screen.getByRole("status").textContent).toBe("The API did not answer in 30 seconds. Asking again.");
    expect(part()).toBe("reading");
    await pass(900);
    expect(sent).toHaveLength(2);
    expect(part()).toBe("read");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("is said to be unread after its second try, is not asked for ever, and is offered again", async () => {
    answers["GET /api/v1/inbox"] = lost;
    open(<Inbox />);
    await pass(60_700);
    expect(part()).toBe("reading");
    await pass(200);
    expect(part()).toBe("could not be read: the API did not answer in 30 seconds: check that the deployment is running");
    expect(screen.getByRole("status").textContent).toContain("The API did not answer in 30 seconds, so a part of this page could not be read.");
    await pass(30 * MINUTE);
    expect(sent).toHaveLength(2);
    answers["GET /api/v1/inbox"] = json([]);
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    await pass(10);
    expect(sent).toHaveLength(3);
    expect(part()).toBe("read");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("is told after 2 minutes where a tracker is asked, and not asked of it again unless a person does", async () => {
    answers["GET /api/v1/board/acme"] = lost;
    open(<Board />);
    await pass(2 * MINUTE - 100);
    expect(part()).toBe("reading");
    await pass(200);
    expect(part()).toContain("the API did not answer in 2 minutes");
    await pass(30 * MINUTE);
    expect(sent).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    await pass(10);
    expect(sent).toHaveLength(2);
  });

  // The request lost in CI run 49846981095, the second one the issue was written from.
  it("is asked again when it is a row that only reads, though it is a POST", async () => {
    answers["POST /api/act/product_status"] = lost;
    open(<Status />);
    await pass(MINUTE);
    answers["POST /api/act/product_status"] = json({ ok: true, message: "" });
    await pass(1_000);
    expect(times("POST /api/act/product_status")).toBe(2);
    expect(part()).toBe("read");
  });

  // What a person may do is said by its own name, with its own button (#330): once, and not as "a part
  // of this page" beside it.
  it("is said once where it is what a person may do", async () => {
    answers["GET /api/v1/whoami"] = json({ id: "ana", scopes: null });
    answers["GET /api/v1/version"] = json({ version: "1", reads: ["may"] });
    answers["GET /api/v1/may"] = lost;
    const Create = () => <p data-testid="part">{useMay("acme", "card_create").state}</p>;
    open(
      <>
        <MayUnread frame />
        <Create />
      </>,
    );
    await pass(61_000);
    expect(times("GET /api/v1/may")).toBe(2);
    expect(part()).toBe("failed");
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toEqual([
      "What you may do could not be read (the API did not answer in 30 seconds: check that the deployment is running), so what depends on it is not offered until it is read again.Read what you may do again",
    ]);
    answers["GET /api/v1/may"] = json({ project: "acme", actions: { card_create: { allowed: true } } });
    fireEvent.click(screen.getByRole("button", { name: "Read what you may do again" }));
    await pass(10);
    expect(part()).toBe("allowed");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("is dropped in silence when the page that asked is left", async () => {
    answers["GET /api/v1/inbox"] = lost;
    const page = open(<Inbox />);
    await pass(1_000);
    page.rerender(<AskingAgain />);
    await pass(10 * MINUTE);
    expect(sent).toHaveLength(1);
    expect(screen.queryByRole("status")).toBeNull();
    expect(toasts()).toEqual([]);
  });

  const card7 = <CardDrawer key="7" project="acme" cardRef="7" preview={false} onClose={() => {}} />;
  const run7 = <RunBriefing project="acme" issue="7" onClose={() => {}} />;
  const techLead = <TechLead project="acme" inDrawer />;
  // The page under an open drawer cannot be pressed, so the drawer offers it itself.
  it.each([
    ["card", { card: { ref: "7", title: "Export", state: "open", readable: true, body: "" } }, <CardDrawer key="7" project="acme" cardRef="7" preview={false} onClose={() => {}} />],
    ["pull request", { pr: { ref: "7", state: "open", readable: true, body: "", diff: "", events: [] } }, <PrDrawer key="7" project="acme" pr="7" onClose={() => {}} />],
  ])("is offered again in the drawer of a %s, one never read and one read before", async (what, holds, drawer) => {
    answers["GET /api/v1/inbox"] = json([]);
    answers["GET /api/v1/board/acme"] = lost;
    render(drawer, { wrapper });
    await pass(2 * MINUTE + 100);
    expect(screen.getByRole("dialog").textContent).toContain(`This ${what} could not be read. the API did not answer in 2 minutes`);
    answers["GET /api/v1/board/acme"] = json({ board: true, ...holds });
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    await pass(100);
    expect(screen.queryByText(/could not be read\. the API/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask again" })).toBeNull();

    answers["GET /api/v1/board/acme"] = lost;
    act(() => void queryClient.invalidateQueries({ queryKey: ["board", "acme"] }));
    await pass(2 * MINUTE + 100);
    expect(screen.getByRole("dialog").textContent).toContain(`The ${what} could not be read just now`);
    expect(screen.getAllByRole("button", { name: "Ask again" })).toHaveLength(1);
  });

  it.each([
    ["the preview", "GET /api/v1/preview/acme/7", json({ unit: "7", state: "offered", live: false, headline: "It can be tried" }), /The preview could not be read/, card7, 2 * MINUTE],
    ["what waits on the card", "GET /api/v1/inbox", json([]), /What waits on this card could not be read/, card7, MINUTE],
    ["a run", "GET /api/v1/jobs/acme/7/detail", json({ title: "Export", state: "running" }), /the API did not answer in 30 seconds/, run7, MINUTE],
    ["a run's log", "GET /api/jobs/acme/7/events", json([]), /This run's log could not be read/, run7, MINUTE],
    ["the tech lead's conversation", "GET /api/v1/messages/acme", json({ project: "acme", messages: [], pending: [], suggestion: null }), /The tech lead's conversation could not be read/, techLead, MINUTE],
  ])("is offered again beside what a drawer could not read: %s", async (_, what, answer, said, drawer, given) => {
    answers["GET /api/v1/inbox"] = json([]);
    answers["GET /api/v1/board/acme"] = json({ board: true, card: { ref: "7", title: "Export", state: "open", readable: true, body: "" } });
    answers["GET /api/v1/jobs/acme/7/detail"] = json({ title: "Export", state: "running" });
    answers["GET /api/jobs/acme/7/events"] = json([]);
    answers[what] = lost;
    render(drawer, { wrapper });
    // Its limit, and the second between its two tries.
    await pass(given + 1_100);
    expect(document.body.textContent).toMatch(said);
    const asked = times(what);
    answers[what] = answer;
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    await pass(100);
    expect(times(what)).toBe(asked + 1);
    expect(document.body.textContent).not.toMatch(said);
    expect(screen.queryByRole("button", { name: "Ask again" })).toBeNull();
  });

  it("is asked again for the picture a message carried", async () => {
    const picture = `GET /api/product/acme/attachments/${"a".repeat(64)}`;
    URL.createObjectURL = () => "blob:made";
    URL.revokeObjectURL = () => {};
    answers[picture] = lost;
    const { container } = render(<SentFiles at={{ project: "acme", room: false, session: "s1" }} files={[{ id: "a".repeat(64), name: "screen.png" }]} />);
    await pass(29_900);
    expect(times(picture)).toBe(1);
    answers[picture] = async () => new Response("x");
    await pass(200);
    expect(times(picture)).toBe(2);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:made");
  });
});

describe("an action nobody answers", () => {  const card = { project: "acme", issue: "7" };
  /** Past every limit, and then as long again as a retry could wait. */
  const longEnough = () => pass(40 * MINUTE);

  it("leaves a card that was moved where the board, read again, says it is", async () => {
    const board = (column: string): BoardRead => ({ board: true, cards: [{ ref: "7", column, title: "Export" }] }) as BoardRead;
    answers["GET /api/v1/board/acme"] = json(board("To Do"));
    answers["POST /api/act/card_move"] = lost;
    const page = renderHook(() => ({ writes: useBoardWrites("acme"), board: useQuery(q.board("acme")) }), { wrapper }).result;
    await pass(10);
    const at = () => page.current.board.data?.cards?.[0]?.column;
    act(() => page.current.writes.move.mutate({ issue: "7", column: "Doing" }));
    await pass(10);
    expect(at()).toBe("Doing");
    // The server did move it, and its answer was lost.
    answers["GET /api/v1/board/acme"] = json(board("Doing"));
    const reads = times("GET /api/v1/board/acme");
    await pass(2 * MINUTE);
    expect(times("GET /api/v1/board/acme"), "the board was not read again").toBe(reads + 1);
    expect(at()).toBe("Doing");
    expect(toasts()).toEqual(["Moving #7: not confirmed | It is not known whether this was done: the API did not answer in 2 minutes. The board is read again, and shows where the card is."]);
    await longEnough();
    expect(times("POST /api/act/card_move")).toBe(1);
  });

  it.each([
    ["close", "Closing the card"],
    ["remove", "Removing the card"],
    ["comment", "Posting the comment"],
    ["mergePr", "Merging"],
  ] as const)("is not said to have failed when a card's `%s` was sent", async (write, title) => {
    const row = { close: "card_close", remove: "card_remove", comment: "card_comment", mergePr: "pr_merge" }[write];
    answers[`POST /api/act/${row}`] = lost;
    const page = renderHook(() => useBoardWrites("acme"), { wrapper }).result;
    act(() => page.current[write].mutate({ issue: "7" }));
    await longEnough();
    expect(toasts()).toEqual([`${title}: not confirmed | It is not known whether this was done: the API did not answer in 2 minutes. The board is read again: see what it shows before you do it again.`]);
    expect(times(`POST /api/act/${row}`)).toBe(1);
  });

  it("is not said to have failed when a gate was answered, and what needs a person is read again", async () => {
    answers["POST /api/act/merge"] = lost;
    const page = renderHook(() => ({ answer: useAnswer(), inbox: useQuery(q.inbox()), floor: useQuery(q.floor()), engine: useQuery(q.engine()) }), { wrapper }).result;
    await pass(10);
    act(() => page.current.answer.gate.mutate({ ...card, answer: "merge" }));
    const reads = ["GET /api/v1/inbox", "GET /api/v1/floor", "GET /api/v1/temporal/jobs"];
    const before = reads.map(times);
    await pass(2 * MINUTE + 10);
    expect(reads.map(times)).toEqual(before.map((n) => n + 1));
    expect(usePending.getState().byJob[jobKey("acme", "7")], "the card still shows the answer as travelling").toBeUndefined();
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toMatch(/, acme #7: not confirmed \| It is not known whether this was done: the API did not answer in 2 minutes\. The card is read again: see what it says before you answer it again\.$/);
    expect(toasts()[0]).not.toMatch(/not done/i);
    await longEnough();
    expect(times("POST /api/act/merge")).toBe(1);
  });

  it("keeps a gate's dialog open with what was typed, and says there that nobody knows", async () => {
    answers["POST /api/act/adjust"] = lost;
    mayDoAll(queryClient);
    render(<Answers {...card} kind="merge" job={{ ...card, status: "running", state: "awaiting_your_merge", need: "merge", options: [{ key: "adjust", label: "Adjust" }] }} />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
    fireEvent.change(screen.getByLabelText("What should change"), { target: { value: "Keep the header row." } });
    fireEvent.click(screen.getByRole("button", { name: "Send back" }));
    await longEnough();
    expect(screen.getByRole("alert").textContent).toBe("It is not known whether this was done: the API did not answer in 2 minutes");
    expect((screen.getByLabelText("What should change") as HTMLTextAreaElement).value).toBe("Keep the header row.");
    expect(times("POST /api/act/adjust")).toBe(1);
  });

  it("puts a pickup switch back only until the server has said where it is", async () => {
    answers["GET /api/v1/projects"] = json([{ name: "acme", enabled: false }]);
    answers["POST /api/projects/acme/enabled"] = lost;
    const page = renderHook(() => ({ pickup: usePickup(), projects: useQuery(q.projects()) }), { wrapper }).result;
    await pass(10);
    act(() => page.current.pickup.mutate({ project: "acme", enabled: true }));
    await pass(10);
    answers["GET /api/v1/projects"] = json([{ name: "acme", enabled: true }]);
    await pass(2 * MINUTE);
    expect(queryClient.getQueryData<ProjectRow[]>(keys.projects)![0]!.enabled).toBe(true);
    expect(toasts()).toEqual(["acme, pickup: not confirmed | It is not known whether this was done: the API did not answer in 2 minutes. The switch is read again, and shows what the server holds."]);
    await longEnough();
    expect(times("POST /api/projects/acme/enabled")).toBe(1);
  });

  it("is not said to have failed when a queue was read", async () => {
    answers["POST /api/projects/acme/scan"] = lost;
    const page = renderHook(() => ({ scan: useScan(), engine: useQuery(q.engine()) }), { wrapper }).result;
    await pass(10);
    act(() => page.current.scan.mutate("acme"));
    await longEnough();
    expect(toasts()[0]).toMatch(/^acme, reading the queue: not confirmed \| It is not known whether this was done/);
    expect(times("GET /api/v1/temporal/jobs")).toBe(2);
    expect(times("POST /api/projects/acme/scan")).toBe(1);
  });

  it("gives the question to the tech lead back, says it may have been taken, and reads the conversation again", async () => {
    answers["GET /api/v1/messages/acme"] = json({ project: "acme", messages: [], pending: [], suggestion: null });
    answers["POST /api/act/ask"] = lost;
    render(<TechLead project="acme" />, { wrapper });
    await pass(10);
    const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Ask the tech lead" });
    fireEvent.change(box(), { target: { value: "How is #7?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await pass(6 * MINUTE);
    expect(toasts(), "cut while the tech lead was still answering").toEqual([]);
    const reads = times("GET /api/v1/messages/acme");
    await longEnough();
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toMatch(/^Asking the tech lead: not confirmed \| It is not known whether this was done: the API did not answer in 15 minutes\. The conversation is read again/);
    expect(box().value).toBe("How is #7?");
    expect(times("GET /api/v1/messages/acme")).toBeGreaterThan(reads);
    expect(times("POST /api/act/ask")).toBe(1);
  });

  it("is not said to have failed when a preview was started, and the preview is read again", async () => {
    answers["GET /api/v1/preview/acme/7"] = json({ unit: "7", state: "offered", live: false, can_start: true, headline: "It can be tried" });
    answers["POST /api/preview/acme/7/start"] = lost;
    render(<Preview project="acme" unit="7" />, { wrapper });
    await pass(10);
    fireEvent.click(screen.getAllByRole("button")[0]!);
    await pass(10);
    expect(times("POST /api/preview/acme/7/start")).toBe(1);
    const reads = times("GET /api/v1/preview/acme/7");
    await longEnough();
    expect(toasts()[0]).toMatch(/^Preview: not confirmed \| It is not known whether this was done/);
    expect(times("GET /api/v1/preview/acme/7")).toBe(reads + 1);
    expect(times("POST /api/preview/acme/7/start")).toBe(1);
  });

  it("keeps the form of a project that may have been registered, and reads the floor's lines again", async () => {
    answers["GET /api/v1/address"] = json({ kind: "local", coordinates: false, refusal: "" });
    answers["POST /api/projects"] = lost;
    const close = vi.fn();
    const Lines = () => <p>{useQuery(q.projects()).status}</p>;
    render(
      <>
        <Lines />
        <RegisterProject onClose={close} />
      </>,
      { wrapper },
    );
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "ledger" } });
    fireEvent.change(screen.getByLabelText(/^Where the code is/), { target: { value: "/code/ledger" } });
    await pass(500);
    fireEvent.click(screen.getByRole("button", { name: "Register it" }));
    const reads = times("GET /api/v1/projects");
    await longEnough();
    expect(toasts()[0]).toMatch(/^Registering ledger: not confirmed \| It is not known whether this was done: the API did not answer in 15 minutes\. The floor is read again/);
    expect(close).not.toHaveBeenCalled();
    expect(times("GET /api/v1/projects")).toBe(reads + 1);
    expect(times("POST /api/projects")).toBe(1);
  });

  it.each([
    ["File into the product", "File it", "product_file_attachment", "Filing spec.docx"],
    ["Discard", "Discard it", "product_discard_attachment", "Discarding spec.docx"],
  ])("is not said to have failed for a conversation's file: %s", async (ask, yes, row, title) => {
    answers["GET /api/product/acme/attachments"] = json({ files: [{ id: "a".repeat(64), name: "spec.docx", size: 10, filed: "" }] });
    answers[`POST /api/act/${row}`] = lost;
    render(<ConversationFiles project="acme" room={false} session="s1" agent="Nina" />, { wrapper });
    await pass(10);
    fireEvent.click(screen.getByRole("button", { name: ask }));
    fireEvent.click(screen.getByRole("button", { name: yes }));
    await longEnough();
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toMatch(new RegExp(`^${title}: not confirmed \\| It is not known whether this was done`));
    expect(times("GET /api/product/acme/attachments")).toBe(2);
    expect(times(`POST /api/act/${row}`)).toBe(1);
  });

  it("is not said to have failed for a requirement, which is read again", async () => {
    answers["POST /api/act/product_requirements"] = json({ ok: true, message: "", data: { requirements: [{ number: 7, title: "Export", status: "accepted" }] } });
    answers["POST /api/act/product_break_down"] = lost;
    render(<ProductPage />, { wrapper });
    await pass(10);
    fireEvent.click(screen.getByRole("button", { name: /^Requirements( \d|$)/ }));
    await pass(10);
    fireEvent.click(screen.getByRole("button", { name: /^Break down/ }));
    fireEvent.click(screen.getByRole("button", { name: "File the cards" }));
    const reads = times("POST /api/act/product_requirements");
    await pass(2 * MINUTE + 10);
    expect(toasts()[0]).toMatch(/^Requirement 7: not confirmed \| It is not known whether this was done: the API did not answer in 2 minutes\. The requirements are read again/);
    expect(times("POST /api/act/product_requirements")).toBeGreaterThan(reads);
    await longEnough();
    expect(times("POST /api/act/product_break_down")).toBe(1);
  });
});
