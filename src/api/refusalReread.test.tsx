// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#338. A refusal of who the person is asks again who they are and what they
// may do on that project, once for a burst; a refusal for another reason asks neither. The gate, the hook, the
// writes and the requests are the real ones; `fetch` is the server, and the clock is the app's, moved by hand.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGate } from "../app/AuthGate";
import { Clock } from "../app/clock";
import { MayUnread } from "../app/MayUnread";
import { act as perform, approveRelease, decide, previewVerb, scan, setPickup } from "./actions";
import { refusedOnSocket, request } from "./http";
import { q, WHO_AGAIN_MS } from "./queries";
import { useMay } from "./useMay";

const SENTENCE = "ana does not hold the operator role that card_move requires";
const WHOAMI = "/api/v1/whoami";
const ACME = "/api/v1/may?project=acme";
const ATLAS = "/api/v1/may?project=atlas";
const CARD = "/api/v1/may?project=acme&card=7";

type Answer = { status: number; body: unknown };
/** A refusal as `/api/act` answers it: the whole outcome, under the status of its code. */
const outcome = (status: number, code: string, reason = code): Answer => ({ status, body: { ok: false, message: SENTENCE, code, data: { reason }, detail: SENTENCE } });

let asked: string[];
let may: { allowed: boolean } | Answer;
let refusal: Answer;
/** Set while the server holds each read of what a person may do. */
let held: Promise<void> | null;
let at: number;
let client: QueryClient;
let seen: string[];

beforeEach(() => {
  asked = [];
  seen = [];
  may = { allowed: true };
  refusal = outcome(403, "denied", "not_role");
  held = null;
  at = 1_000_000;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    asked.push(path);
    let answer: Answer = { status: 200, body: [] };
    if (init?.method === "POST") answer = refusal;
    else if (path === WHOAMI) answer = { status: 200, body: { id: "ana", known: true, scopes: null, roles: ["viewer"], projects: null } };
    else if (path === "/api/v1/version") answer = { status: 200, body: { version: "1", reads: ["may", "may_card"] } };
    else if (path.startsWith("/api/v1/may")) {
      if (held) await held;
      answer = "status" in may ? may : { status: 200, body: { actions: { card_move: { ...may, per_card: true } } } };
    } else if (path.startsWith("/api/v1/read")) answer = { status: 403, body: { detail: "this credential may not read that" } };
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** What a control on each is drawn from: two projects, and a card of the first. */
function Controls() {
  const states = [useMay("acme", "card_move").state, useMay("atlas", "card_move").state, useMay("acme", "card_move", { card: "7" }).state].join(" ");
  if (seen.at(-1) !== states) seen.push(states);
  return <p data-testid="states">{states}</p>;
}
const quiet = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });
const now = () => at;
async function open() {
  render(
    <QueryClientProvider client={client}>
      <Clock.Provider value={now}>
        <AuthGate>
          <MayUnread />
          <Controls />
        </AuthGate>
      </Clock.Provider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(states()).toBe("allowed allowed allowed"));
  await quiet();
  asked.length = 0;
}
const states = () => screen.getByTestId("states").textContent;
const times = (path: string) => asked.filter((p) => p === path).length;
/** The reads asked again since, for `whoami`, one project, its card and the other project. */
const again = () => [times(WHOAMI), times(ACME), times(CARD), times(ATLAS)];
const move = (project = "acme") => perform("card_move", { project, issue: "7", column: "TO-DO" }).catch((e: unknown) => e);

describe("a refusal of who the person is", () => {
  it.each([
    ["a 403 with its reason", () => outcome(403, "denied", "not_role")],
    ["a 403 with the sentence alone", (): Answer => ({ status: 403, body: { detail: SENTENCE } })],
    ["not_admin under another status", () => outcome(409, "conflict", "not_admin")],
    ["out_of_scope under a 200", () => outcome(200, "denied", "out_of_scope")],
    ["not_the_installations under a 200", () => outcome(200, "denied", "not_the_installations")],
  ])("asks both again: %s", async (_what, answer) => {
    await open();
    refusal = answer();
    may = { allowed: false };
    expect(await move()).toMatchObject({ message: SENTENCE });
    await waitFor(() => expect(states()).toBe("refused allowed refused"));
    expect(again()).toEqual([1, 1, 1, 0]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["a decision on a stopped job", () => decide("acme", "7", "resume")],
    ["a release", () => approveRelease("acme", "7", { version: "v1", comment: "" })],
    ["a scan", () => scan("acme")],
    ["pickup's switch", () => setPickup("acme", true)],
    ["a preview", () => previewVerb("acme", "7", "start")],
    ["a message on the socket, whose answer gives no reason", async () => refusedOnSocket("acme")],
  ])("knows the project of %s", async (_what, press) => {
    await open();
    refusal = { status: 403, body: { detail: SENTENCE } };
    await press().catch(() => {});
    await quiet();
    expect(again()).toEqual([1, 1, 1, 0]);
  });

  // The core answers a right taken away and a password not accepted with one 403, so both are asked about.
  it.each([
    ["the person's own password", { version: "v1", comment: "", proof: "test" }],
    ["an approver's", { version: "v1", comment: "", approver: "bo", password: "test" }],
  ])("asks again of a release sent with %s", async (_what, body) => {
    await open();
    refusal = { status: 403, body: { detail: "not an authorized approver / bad password" } };
    may = { allowed: false };
    await approveRelease("acme", "7", body).catch(() => {});
    await waitFor(() => expect(states()).toBe("refused allowed refused"));
    expect(again()).toEqual([1, 1, 1, 0]);
  });

  it.each([
    ["a 403", () => outcome(403, "denied", "not_role")],
    ["a 200", () => outcome(200, "denied", "not_role")],
  ])("asks who this is and no more for a row that a page only reads, refused with %s", async (_what, answer) => {
    await open();
    refusal = answer();
    await perform("product_sessions", { project: "acme" }, { reads: true }).catch(() => {});
    await quiet();
    expect(again()).toEqual([1, 0, 0, 0]);
  });

  it("asks once for a burst, and again once the limit has passed on the clock", async () => {
    await open();
    await Promise.all([move(), move(), move(), move(), move()]);
    await quiet();
    expect(again()).toEqual([1, 1, 1, 0]);
    at += WHO_AGAIN_MS - 1;
    await move();
    await quiet();
    expect(again()).toEqual([1, 1, 1, 0]);
    at += 1;
    await move();
    await quiet();
    expect(again()).toEqual([2, 2, 2, 0]);
  });

  it("asks of another project refused in the same burst, and of who it is once", async () => {
    await open();
    await Promise.all([move(), move("atlas"), move("atlas")]);
    await quiet();
    expect(again()).toEqual([1, 1, 1, 1]);
  });

  it("keeps the answer it has while it asks, so nothing flickers", async () => {
    await open();
    let letGo = () => {};
    held = new Promise<void>((go) => (letGo = go));
    may = { allowed: false };
    await move();
    await quiet();
    expect(states()).toBe("allowed allowed allowed");
    letGo();
    await waitFor(() => expect(states()).toBe("refused allowed refused"));
    expect(seen.slice(seen.indexOf("allowed allowed allowed"))).not.toContainEqual(expect.stringContaining("unknown"));
  });

  it("offers nothing on the answer it contradicted when that cannot be read again, and says so", async () => {
    await open();
    expect(screen.queryByText(/What you may do could not be read/)).toBeNull();
    may = { status: 500, body: { detail: "the grants could not be read" } };
    await move();
    await waitFor(() => expect(states()).toBe("failed allowed failed"));
    expect(screen.getByText(/What you may do could not be read \(the grants could not be read\)/)).toBeTruthy();
  });

  it("does not leave an earlier answer for where the project is next opened", async () => {
    await open();
    client.setQueryData(q.may({ project: "acme", card: "9", who: "ana" }).queryKey, { actions: { card_move: { allowed: true } } });
    await move();
    await quiet();
    expect(client.getQueryData(q.may({ project: "acme", card: "9", who: "ana" }).queryKey)).toBeUndefined();
  });
});

describe("what does not ask", () => {
  it.each([
    ["conflict", outcome(409, "conflict")],
    ["invalid", outcome(400, "invalid")],
    ["a job that is busy, under a 200", outcome(200, "conflict", "key_in_flight")],
    ["the engine out of reach", outcome(503, "unavailable", "engine_unreachable")],
    ["four eyes, on this card and not on this person", outcome(409, "conflict", "four_eyes")],
  ])("a refusal for another reason: %s", async (_what, answer) => {
    await open();
    refusal = answer;
    expect(await move()).toMatchObject({ message: SENTENCE });
    await quiet();
    expect(again()).toEqual([0, 0, 0, 0]);
  });


  it("asks who this is and no more when a read is refused, that of what they may do included: no loop", async () => {
    await open();
    may = { status: 403, body: { detail: "not yours" } };
    await request("/api/v1/read-1").catch(() => {});
    await quiet();
    expect(again()).toEqual([1, 0, 0, 0]);
    at += WHO_AGAIN_MS;
    await move();
    await quiet();
    at += WHO_AGAIN_MS;
    await quiet();
    // The move's own, and no other for the 403 each of them came to.
    expect(again()).toEqual([2, 1, 1, 0]);
  });
});
