// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#344. A request lost between the browser and the core is never answered,
// and only `whoami` and the words were ever given up. These run the panel's own door over a `fetch` that
// does not answer: what each request is given, what is said of a read and of an action, and what is not cut.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "./actions";
import { askedAgain, get, getFile, noAnswer, post, Refusal, Unanswered, Unreachable } from "./http";
import { limitOf, spoken } from "./limits";

const MINUTE = 60_000;
interface Sent {
  path: string;
  method: string;
  signal: AbortSignal;
}
const sent: Sent[] = [];
/** A request that is never answered: only whoever sent it can end it. */
const lost = (signal: AbortSignal) => new Promise<Response>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
/** The answers in the order the requests arrive; the last one answers every later request. */
function serve(...answers: ((signal: AbortSignal) => Promise<Response>)[]) {
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    sent.push({ path, method: init.method ?? "GET", signal: init.signal! });
    return (answers[sent.length - 1] ?? answers.at(-1)!)(init.signal!);
  });
}
/** What a request came to, without waiting for it: undefined while it is still waited for. */
function follow(request: Promise<unknown>) {
  const at: { value?: unknown; error?: unknown } = {};
  request.then(
    (value) => (at.value = value),
    (error: unknown) => (at.error = error),
  );
  return at;
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  sent.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a read that is never answered", () => {
  it.each([
    ["/api/v1/inbox", 30_000, "30 seconds"],
    ["/api/v1/whoami", 8_000, "8 seconds"],
    ["/api/v1/floor", MINUTE, "a minute"],
    ["/api/v1/board/acme?card=7", 2 * MINUTE, "2 minutes"],
    // On a card the core reads that card from its tracker first.
    ["/api/v1/may?project=acme", 30_000, "30 seconds"],
    ["/api/v1/may?project=acme&card=7", 2 * MINUTE, "2 minutes"],
  ])("is given up: %s after %i ms, and its request ended", async (path, ms, said) => {
    serve(lost);
    const read = follow(get(path));
    await pass(ms - 1);
    expect(read.error).toBeUndefined();
    expect(sent[0]!.signal.aborted).toBe(false);
    await pass(1);
    expect(read.error).toBeInstanceOf(Unanswered);
    expect((read.error as Error).message).toBe(`the API did not answer in ${said}: check that the deployment is running`);
    expect(sent[0]!.signal.aborted).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("is given up as well when its answer begins and never ends", async () => {
    serve(async (signal) => new Response(new ReadableStream({ start: (body) => signal.addEventListener("abort", () => body.error(signal.reason)) })));
    const read = follow(get("/api/v1/inbox"));
    await pass(30_000);
    expect(read.error).toBeInstanceOf(Unanswered);
  });

  it("is asked again by a page that reads outside the query client, once, and not for a failure of another kind", async () => {
    serve(lost, async () => new Response(JSON.stringify({ kind: "local" })));
    const read = follow(askedAgain(() => get("/api/v1/address?repo_path=x")));
    await pass(30_000);
    expect(sent).toHaveLength(2);
    expect(read.value).toEqual({ kind: "local" });

    sent.length = 0;
    serve(lost);
    const never = follow(askedAgain(() => get("/api/v1/address?repo_path=x")));
    await pass(10 * MINUTE);
    expect(sent).toHaveLength(2);
    expect(never.error).toBeInstanceOf(Unanswered);

    sent.length = 0;
    serve(async () => new Response(JSON.stringify({ detail: "no" }), { status: 404 }));
    await expect(askedAgain(() => get("/api/v1/address?repo_path=x"))).rejects.toBeInstanceOf(Refusal);
    expect(sent).toHaveLength(1);
  });

  it("leaves no clock behind once it is answered", async () => {
    serve(async () => new Response("[]"));
    await expect(get("/api/v1/inbox")).resolves.toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a read the page itself drops", () => {
  it("ends at once and in silence: it is a cancel, never a read nobody answered", async () => {
    serve(lost);
    const page = new AbortController();
    const read = follow(get("/api/v1/inbox", page.signal));
    await pass(5_000);
    page.abort();
    await pass(0);
    expect(sent[0]!.signal.aborted).toBe(true);
    expect((read.error as Error).name).toBe("AbortError");
    expect(read.error).not.toBeInstanceOf(Unreachable);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("an action that is never answered", () => {
  it.each([
    ["a catalogued action", () => act("card_move", { project: "acme", issue: "7", column: "Doing" })],
    ["one with a route of its own", () => post("/api/projects/acme/enabled", { enabled: true }, { project: "acme" })],
  ])("is sent once, and says that nobody knows whether it was done: %s", async (_what, send) => {
    serve(lost);
    const done = follow(send());
    await pass(2 * MINUTE - 1);
    expect(done.error).toBeUndefined();
    await pass(1);
    expect(done.error).toBeInstanceOf(Unanswered);
    expect((done.error as Error).message).toBe("it is not known whether this was done: the API did not answer in 2 minutes");
    expect(noAnswer(done.error)).toBe(true);
    await pass(60 * MINUTE);
    expect(sent).toHaveLength(1);
  });

  it("says the same of a connection that dropped, and of a hop in front that waited in vain, but not of a refusal", async () => {
    serve(() => Promise.reject(new TypeError("Failed to fetch")));
    const dropped = follow(act("stop", { project: "acme", issue: "7", reason: "" }));
    await pass(0);
    expect((dropped.error as Error).message).toBe("it is not known whether this was done: the panel could not reach its API");
    expect(noAnswer(new Refusal(504, null))).toBe(true);
    // The API answers a 503 itself, in a sentence that says what became of the action.
    expect([409, 500, 503].map((status) => noAnswer(new Refusal(status, null)))).toEqual([false, false, false]);
  });
});

describe("what the server takes its time over", () => {
  // The core gives the tech lead 6 minutes and a proposal's answer 12, with the request open meanwhile.
  it.each([
    ["ask", 6],
    ["product_answer", 12],
  ])("is waited for: `%s`, answered after %i minutes", async (name, minutes) => {
    const slow = () => new Promise<Response>((answer) => setTimeout(() => answer(new Response(JSON.stringify({ ok: true, message: "It is at review." }))), minutes * MINUTE));
    // Given up sooner, it ends there, as a browser's does.
    serve((signal) => Promise.race([slow(), lost(signal)]));
    const done = follow(act(name, { project: "acme" }));
    await pass(minutes * MINUTE);
    expect(done.value).toEqual({ ok: true, message: "It is at review." });
    expect(sent).toHaveLength(1);
  });

  it("and ends too, after a quarter of an hour", async () => {
    serve(lost);
    const done = follow(act("ask", { project: "acme" }));
    await pass(15 * MINUTE);
    expect((done.error as Error).message).toContain("the API did not answer in 15 minutes");
  });
});

describe("a file on its way", () => {
  it("is not cut once its answer began, however long it takes", async () => {
    let end = () => {};
    serve(async () => new Response(new ReadableStream({ start: (body) => (end = () => (body.enqueue(new TextEncoder().encode("bytes")), body.close())) })));
    const file = await getFile("/api/product/borea/attachments/x?room=1");
    const read = follow(file.text());
    await pass(30 * MINUTE);
    expect(sent[0]!.signal.aborted).toBe(false);
    end();
    await pass(0);
    expect(read.value).toBe("bytes");
  });

  it("is given up when no answer begins", async () => {
    serve(lost);
    const file = follow(getFile("/api/product/borea/attachments/x?room=1"));
    await pass(30_000);
    expect(file.error).toBeInstanceOf(Unanswered);
  });
});

describe("which requests only read", () => {
  // The rows the panel posts to, as the core's catalogue describes them at `contract/core-ref`.
  const READS = ["card_check", "product_agenda", "product_board", "product_pending", "product_requirement", "product_requirements", "product_sessions", "product_status", "product_triage", "project_board_columns"];
  const WRITES = ["ask", "card_close", "card_comment", "card_create", "card_edit", "card_move", "card_remove", "card_reopen", "merge", "pr_merge", "product_accept", "product_accept_change", "product_adjust", "product_answer", "product_break_down", "product_discard_attachment", "product_drop", "product_file_attachment", "product_promote", "product_resume_parked", "product_session_delete", "product_session_rename", "product_withdraw_card", "stop"];

  it("are the reads by GET and the rows that write nothing", () => {
    for (const name of READS) expect(limitOf(`/api/act/${name}`, "POST").reads, name).toBe(true);
    expect(limitOf("/api/v1/projects").reads).toBe(true);
  });

  it("are no others, and one that writes is never asked again by itself", () => {
    for (const name of WRITES) expect(limitOf(`/api/act/${name}`, "POST"), name).toMatchObject({ reads: false, again: 0 });
    for (const path of ["/api/projects", "/api/projects/acme/scan", "/api/temporal/approve/acme/7", "/api/preview/acme/7/start"]) expect(limitOf(path, "POST"), path).toMatchObject({ reads: false, again: 0 });
  });

  it("have a person told of one that is lost within 2 minutes, and given up within little more", () => {
    for (const path of ["/api/v1/inbox", "/api/v1/whoami", "/api/v1/floor/acme", "/api/v1/board/acme", "/api/v1/product/acme/system"]) {
      const { ms, again } = limitOf(path);
      expect(ms, path).toBeLessThanOrEqual(2 * MINUTE);
      expect(ms * (again + 1), path).toBeLessThanOrEqual(2 * MINUTE);
    }
  });

  it("say their limit in words", () => {
    expect([8_000, 30_000, MINUTE, 15 * MINUTE].map(spoken)).toEqual(["8 seconds", "30 seconds", "a minute", "15 minutes"]);
  });
});
