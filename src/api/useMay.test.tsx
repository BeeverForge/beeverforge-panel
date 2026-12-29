// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#330. What a control is drawn from: the server's answer, asked once for a
// project, and never a guess. The hook, the queries, the requests and the policy on asking again are the
// real ones; the server is a stand-in that answers as the core at `contract/core-ref` does.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isMayUnread, isRead, useMay, type May } from "./useMay";

type Answer = { status: number; body: unknown } | "lost" | "held";
const ok = (body: unknown): Answer => ({ status: 200, body });
const WHY = "ana does not hold the operator role that card_move requires: ask somebody who holds the operator role";
const ANA = { id: "ana", display: "Ana", known: true, scopes: null, roles: ["operator"], projects: null };
const ACME = {
  project: "acme",
  card: null,
  roles: ["viewer"],
  actions: {
    card_create: { allowed: true },
    card_move: { allowed: false, reason: "not_role", why: WHY },
    merge: { allowed: false, reason: "not_role" },
    approve_prod: { allowed: true, step_up: true },
    product_triage: { allowed: true, reads: true },
    product_adjust: { allowed: true, per_card: true },
  },
};

let server: Record<string, Answer>;
let asked: string[];
let held: (() => void)[];
let client: QueryClient;

beforeEach(() => {
  asked = [];
  held = [];
  server = { "/api/v1/whoami": ok(ANA), "/api/v1/version": ok({ version: "1", reads: ["may", "may_card"] }), "/api/v1/may?project=acme": ok(ACME) };
  vi.stubGlobal("fetch", async (path: string) => {
    asked.push(path);
    if (server[path] === "held") await new Promise<void>((let_go) => held.push(let_go));
    const answer = server[path] ?? { status: 404, body: { detail: "Not Found" } };
    if (answer === "lost" || answer === "held") throw new TypeError("Failed to fetch");
    return new Response(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body), { status: answer.status });
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const ask = (project: string | undefined, action: string, on?: { card?: string }) => renderHook(() => useMay(project, action, on), { wrapper });
/** Every state the hook has been in, so that one drawn for an instant is seen too. */
function follow(action: string, on?: { card?: string }) {
  const seen: May["state"][] = [];
  const hook = renderHook(
    () => {
      const may = useMay("acme", action, on);
      seen.push(may.state);
      return may;
    },
    { wrapper },
  );
  return { ...hook, seen };
}
const to = (hook: { result: { current: May } }, state: May["state"]) => waitFor(() => expect(hook.result.current.state).toBe(state));
/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock: the
 *  stand-in answers in a few, so a slow machine passes no later request by. */
const quiet = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });

describe("what the server says of an action", () => {
  it("is allowed, and says whether a proof may be asked for", async () => {
    const plain = ask("acme", "card_create");
    const stepped = ask("acme", "approve_prod");
    await to(plain, "allowed");
    expect(plain.result.current).toEqual({ state: "allowed", stepUp: false });
    expect(stepped.result.current).toEqual({ state: "allowed", stepUp: true });
  });

  it("is refused with the server's sentence, and with none where it gave none", async () => {
    const said = ask("acme", "card_move");
    await to(said, "refused");
    expect(said.result.current).toEqual({ state: "refused", why: WHY });
    expect(ask("acme", "merge").result.current).toEqual({ state: "refused" });
  });

  it("is unknown, and never allowed for an instant, while each of the three reads is on its way", async () => {
    for (const path of ["/api/v1/whoami", "/api/v1/version", "/api/v1/may?project=acme"]) {
      const answer = server[path]!;
      server[path] = "held";
      const hook = follow("card_create");
      await waitFor(() => expect(held).toHaveLength(1));
      await quiet();
      expect(hook.seen, path).not.toContain("allowed");
      expect(hook.result.current, path).toEqual({ state: "unknown" });
      server[path] = answer;
      act(() => held.pop()!());
      await to(hook, "allowed");
      expect(new Set(hook.seen), path).toEqual(new Set(["unknown", "allowed"]));
      hook.unmount();
      client.clear();
    }
  });

  it("is unknown for an action the server does not name, and says that it was answered so", async () => {
    await to(ask("acme", "card_create"), "allowed");
    expect(ask("acme", "no_such_action").result.current).toEqual({ state: "unknown", unsaid: true });
  });

  it("is asked without a project for what acts on none", async () => {
    server["/api/v1/may"] = ok({ project: null, card: null, roles: [], actions: { poller_pause: { allowed: true } } });
    await to(ask(undefined, "poller_pause"), "allowed");
    expect(asked.filter((path) => path.startsWith("/api/v1/may"))).toEqual(["/api/v1/may"]);
  });
});

describe("a read that failed", () => {
  const NOBODYS: [string, Answer][] = [
    ["a 404 that names no project", { status: 404, body: { detail: "there is no project 'acme'", code: "no_such_project" } }],
    ["a bare 404", { status: 404, body: { detail: "Not Found" } }],
    ["a grant source the core could not read", { status: 503, body: { detail: "the approver store could not be read", code: "unavailable" } }],
    ["a network failure", "lost"],
    ["a proxy's page in place of the answer", ok("<!doctype html><title>Welcome</title>")],
    ["an answer that names no actions", ok({ project: "acme", actions: null })],
  ];

  it.each(NOBODYS)("is failed, never allowed, for the answer: %s", async (_what, answer) => {
    server["/api/v1/may?project=acme"] = answer;
    const hook = follow("card_create");
    await to(hook, "failed");
    expect(hook.seen).not.toContain("allowed");
  });

  it.each([
    ["who this is", "/api/v1/whoami", { status: 500, body: { detail: "locked" } }],
    ["what the server serves", "/api/v1/version", { status: 500, body: { detail: "locked" } }],
    ["what the server serves, where a proxy answers", "/api/v1/version", ok("<!doctype html>")],
    ["what the server serves, where the list is not one", "/api/v1/version", ok({ version: "1", reads: "may" })],
  ] as [string, string, Answer][])("is failed for %s, and the answer is not asked for on a guess", async (_what, path, answer) => {
    server[path] = answer;
    const hook = follow("card_create");
    await to(hook, "failed");
    await quiet();
    expect(hook.seen).not.toContain("allowed");
    expect(asked.some((sent) => sent.startsWith("/api/v1/may"))).toBe(false);
  });

  it.each(["/api/v1/whoami", "/api/v1/version", "/api/v1/may?project=acme"])("at %s is asked again by the person alone, stays failed meanwhile, and then answers", async (path) => {
    const answer = server[path]!;
    server[path] = "lost";
    const hook = follow("card_create");
    await to(hook, "failed");
    await quiet();
    // Another control that mounts, and time, ask nothing.
    ask("acme", "card_move");
    await quiet();
    expect(asked.filter((sent) => sent === path)).toHaveLength(1);

    server[path] = "held";
    hook.seen.length = 0;
    act(() => (hook.result.current as Extract<May, { state: "failed" }>).retry());
    await waitFor(() => expect(held).toHaveLength(1));
    await quiet();
    expect(hook.result.current.state).toBe("failed");
    server[path] = answer;
    act(() => held.pop()!());
    await to(hook, "allowed");
    // "unknown" is the answer still to come once an earlier read of the three is back.
    expect(new Set(hook.seen).has("refused")).toBe(false);
  });

  it("is answered by today's rule once the person asks again and the core has been replaced by one that does not serve the answer", async () => {
    server["/api/v1/may?project=acme"] = { status: 404, body: { detail: "Not Found" } };
    const hook = follow("card_create");
    await to(hook, "failed");
    server["/api/v1/version"] = ok({ version: "0.9" });
    act(() => (hook.result.current as Extract<May, { state: "failed" }>).retry());
    await to(hook, "allowed");
    await quiet();
    expect(hook.result.current).toEqual({ state: "allowed", unsaid: true });
    expect(client.getQueryCache().getAll().filter(isMayUnread)).toEqual([]);
  });

  it("leaves an earlier answer standing, as a `whoami` that could not be read again does", async () => {
    const hook = follow("card_create");
    await to(hook, "allowed");
    server["/api/v1/may?project=acme"] = "lost";
    await act(() => client.invalidateQueries({ queryKey: ["may", "acme"] }));
    expect(client.getQueryCache().findAll({ queryKey: ["may", "acme"], type: "active" }).map((query) => query.state.status)).toEqual(["error"]);
    expect(hook.result.current.state).toBe("allowed");
  });
});

describe("a core that does not serve the answer", () => {
  it.each([[{ version: "0.9" }], [{ version: "0.9", reads: null }], [{ version: "0.9", reads: ["something_else"] }]])("%j leaves today's rule: allowed, and refused when pressed", async (version) => {
    server["/api/v1/version"] = ok(version);
    const hook = ask("acme", "card_move");
    await to(hook, "allowed");
    // Nobody said whether a proof is asked for.
    expect(hook.result.current).toEqual({ state: "allowed", unsaid: true });
    expect(asked.some((sent) => sent.startsWith("/api/v1/may"))).toBe(false);
  });
});

describe("a credential for the product area alone", () => {
  const KEPT: Answer = { status: 403, body: { detail: "this credential is scoped to product and that is part of the floor." } };
  beforeEach(() => void (server["/api/v1/whoami"] = ok({ ...ANA, scopes: ["product"], roles: ["requester"] })));

  it("is told what it may do as anybody is", async () => {
    // The core's answer to it: the version and what it serves, and nothing of what is installed.
    const allowed = ask("acme", "card_create");
    await to(allowed, "allowed");
    expect(allowed.result.current).toEqual({ state: "allowed", stepUp: false });
    expect(ask("acme", "card_move").result.current).toEqual({ state: "refused", why: WHY });
    expect(asked).toEqual(["/api/v1/whoami", "/api/v1/version", "/api/v1/may?project=acme"]);
  });

  it.each(["/api/v1/version", "/api/v1/may?project=acme"])("is told that a read failed where %s did", async (path) => {
    server[path] = { status: 500, body: { detail: "locked" } };
    const hook = follow("card_create");
    await to(hook, "failed");
    expect(new Set(hook.seen)).toEqual(new Set(["unknown", "failed"]));
  });

  it("is refused every action on an older core, which keeps the version read from it: that is no read that failed", async () => {
    server["/api/v1/version"] = KEPT;
    const move = follow("card_move");
    await to(move, "refused");
    for (const action of ["preview_start", "product_say"]) expect(ask("acme", action).result.current).toEqual({ state: "refused", unsaid: true });
    await quiet();
    expect(new Set(move.seen)).toEqual(new Set(["unknown", "refused"]));
    expect(client.getQueryCache().getAll().filter(isMayUnread)).toEqual([]);
    expect(asked.filter((path) => path !== "/api/v1/whoami")).toEqual(["/api/v1/version"]);
  });

  it("leaves nothing of that to the next person, who is not of the product area alone: there the same refusal is a read that failed", async () => {
    const answer = server["/api/v1/version"]!;
    server["/api/v1/version"] = KEPT;
    const hook = follow("card_create");
    await to(hook, "refused");
    server["/api/v1/whoami"] = ok({ ...ANA, scopes: [] });
    await act(() => client.invalidateQueries({ queryKey: ["whoami"] }));
    await to(hook, "failed");
    server["/api/v1/version"] = answer;
    act(() => (hook.result.current as Extract<May, { state: "failed" }>).retry());
    await to(hook, "allowed");
  });
});

describe("how often it asks", () => {
  it("asks each read once, however many controls ask, now or later", async () => {
    const first = ask("acme", "card_create");
    ask("acme", "card_move");
    ask("acme", "merge");
    await to(first, "allowed");
    ask("acme", "approve_prod", { card: "7" });
    await quiet();
    expect(asked).toEqual(["/api/v1/whoami", "/api/v1/version", "/api/v1/may?project=acme"]);
  });

  it("asks anew for another person, and does not show them the first one's answer", async () => {
    const hook = follow("card_create");
    await to(hook, "allowed");
    server["/api/v1/whoami"] = ok({ ...ANA, roles: ["viewer"] });
    server["/api/v1/may?project=acme"] = "held";
    hook.seen.length = 0;
    act(() => void client.invalidateQueries({ queryKey: ["whoami"] }));
    await waitFor(() => expect(held).toHaveLength(1));
    expect(hook.result.current).toEqual({ state: "unknown" });
    server["/api/v1/may?project=acme"] = ok({ ...ACME, actions: { card_create: { allowed: false, why: "not yours" } } });
    act(() => held.pop()!());
    await to(hook, "refused");
    expect(asked.filter((sent) => sent === "/api/v1/version")).toHaveLength(1);
  });

  it("drops an answer that arrives for a project the page has left", async () => {
    server["/api/v1/may?project=acme"] = "held";
    server["/api/v1/may?project=borea"] = ok({ ...ACME, project: "borea", actions: { card_create: { allowed: false, why: "not yours" } } });
    const hook = renderHook(({ project }) => useMay(project, "card_create"), { wrapper, initialProps: { project: "acme" } });
    await waitFor(() => expect(held).toHaveLength(1));
    hook.rerender({ project: "borea" });
    await to(hook, "refused");
    server["/api/v1/may?project=acme"] = ok(ACME);
    act(() => held.pop()!());
    await quiet();
    expect(hook.result.current).toEqual({ state: "refused", why: "not yours" });
  });
});

describe("an action whose answer depends on the card", () => {
  const ON_SEVEN = "/api/v1/may?project=acme&card=7";
  const answersSeven = (adjust: object) => (server[ON_SEVEN] = ok({ ...ACME, card: "7", actions: { product_adjust: { per_card: true, ...adjust } } }));

  it("is asked of the card, once, and follows its answer over the project's", async () => {
    answersSeven({ allowed: false, reason: "not_yours", why: "this card is not yours" });
    const hook = follow("product_adjust", { card: "7" });
    await to(hook, "refused");
    expect(hook.result.current).toEqual({ state: "refused", why: "this card is not yours" });
    expect(hook.seen).not.toContain("allowed");
    ask("acme", "product_adjust", { card: "7" });
    await quiet();
    expect(asked.filter((sent) => sent === ON_SEVEN)).toHaveLength(1);
  });

  it("is failed when the card's answer could not be read", async () => {
    server[ON_SEVEN] = { status: 404, body: { detail: "there is no card '7' on this board", code: "no_such_card" } };
    await to(ask("acme", "product_adjust", { card: "7" }), "failed");
  });

  it("is unknown, and not asked, on a core that answers for no card", async () => {
    server["/api/v1/version"] = ok({ version: "1", reads: ["may"] });
    await to(ask("acme", "card_create"), "allowed");
    const hook = follow("product_adjust", { card: "7" });
    await quiet();
    expect(new Set(hook.seen)).toEqual(new Set(["unknown"]));
    expect(asked).not.toContain(ON_SEVEN);
  });

  it("is the project's answer for an action that does not, and where no card is named", async () => {
    const other = ask("acme", "card_create", { card: "7" });
    await to(other, "allowed");
    expect(ask("acme", "product_adjust").result.current.state).toBe("allowed");
    await quiet();
    expect(asked).not.toContain(ON_SEVEN);
  });
});

describe("an action that changes nothing", () => {
  it("is the one the server marks as a read", () => {
    expect(isRead(ACME, "product_triage")).toBe(true);
    expect(isRead(ACME, "card_create")).toBe(false);
    expect(isRead(ACME, "no_such_action")).toBe(false);
    expect(isRead(undefined, "product_triage")).toBe(false);
  });
});

describe("the policy", () => {
  // The core's roles (`policy/vocabulary.py` at `contract/core-ref`), which the contract does not list.
  const ROLES = ["viewer", "requester", "product-owner", "operator", "approver", "admin", "producer"];
  const strings = (source: string) => {
    const found: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node)) found.push(node.text);
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true));
    return found;
  };

  it("is the core's: neither the hook nor the board names a role", () => {
    const board = ["BoardPage", "CardDrawer", "CardForm", "PrDrawer"].map((name) => `src/features/board/${name}.tsx`);
    const said = ["src/api/useMay.ts", ...board].flatMap((path) => strings(readFileSync(path, "utf8")));
    expect(said).toContain("card_move");
    expect(said.filter((word) => ROLES.includes(word))).toEqual([]);
  });

  it("is what the check reads: code, and not a comment", () => {
    expect(strings(`// "viewer"\nif (me.roles.includes("viewer")) go();`)).toEqual(["viewer"]);
  });
});
