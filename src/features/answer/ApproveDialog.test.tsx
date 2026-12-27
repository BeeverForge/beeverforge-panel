// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#341 and #503. A production release is asked for the way the server
// approves it: by the person signed in, or with a login and a password where it still needs those. A
// sign-in that is too old is made again without losing what was typed, and no credential is kept.
// The dialog, the sign-in gate and the requests are the real ones; the server is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineJob } from "../../api/types";
import { WordsContext } from "../../api/words";
import { AuthGate } from "../../app/AuthGate";
import { WORDS } from "../../testing/words";
import { Answers } from "./Answers";
import { usePending } from "./pending";

const left = vi.hoisted(() => [] as string[]);
vi.mock("../../app/signIn", async (original) => ({
  ...(await original<typeof import("../../app/signIn")>()),
  leaveFor: (address: string) => void left.push(address),
}));

type Answer = { status: number; body: unknown };
const ok = (body: unknown): Answer => ({ status: 200, body });
const NEEDS_LOGIN = { name: "approve_prod", required: ["project", "issue", "approver", "password", "version"], optional: ["comment"] };
const TAKES_LOGIN = { name: "approve_prod", required: ["project", "issue", "version"], optional: ["comment", "approver", "password", "proof"] };
const BY_PERSON = { name: "approve_prod", required: ["project", "issue", "version"], optional: ["comment", "proof"] };
const ANA = { id: "ana@acme", display: "Ana Lima", known: true, scopes: null };
const STALE = "production needs you to have proved who you are within the last 300 seconds, and your last proof is more than 300 seconds old (signed in 09:12) — sign in again at /auth/login?step_up=1, where your identity provider asks you to prove it is you, then approve again";
const WANTS_PASSWORD = "production needs you to prove who you are again within the last 300 seconds, and that was refused: the password was not accepted — send your own password again with the approval, as `proof`, or in the approval dialog under your own name";
const KEY = "beeverforge_release";
/** What the core answers where nobody is signed in: nobody is an approver by themselves. */
const NOBODYS = { actions: { approve_prod: { allowed: false, reason: "not_role", why: "this credential is not an approver of this project" } } };

let server: Record<"actions" | "whoami" | "may" | "approve", Answer> & { promote: () => Promise<Answer> };
let posted: unknown[];
let client: QueryClient;

beforeEach(() => {
  posted = [];
  left.length = 0;
  sessionStorage.clear();
  window.history.replaceState(null, "", "/p/acme?tab=runs");
  server = {
    actions: ok([BY_PERSON]),
    whoami: ok(ANA),
    may: ok({ actions: { approve_prod: { allowed: true } } }),
    approve: ok({ ok: true, signaled: true }),
    promote: async () => ok({ latest_tag: "v1.2.0", suggestions: { patch: "v1.2.1", minor: "v1.3.0" } }),
  };
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    let answer = ok([]);
    if (path === "/api/v1/actions") answer = server.actions;
    else if (path === "/api/v1/whoami") answer = server.whoami;
    else if (path === "/api/v1/version") answer = ok({ version: "1", reads: ["may", "may_card"] });
    else if (path === "/api/v1/may?project=acme") answer = server.may;
    else if (path === "/api/v1/promote/acme/7") answer = await server.promote();
    else if (path === "/api/temporal/approve/acme/7") {
      posted.push(JSON.parse(String(init?.body)));
      answer = server.approve;
    }
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
});
afterEach(() => {
  cleanup();
  usePending.setState({ byJob: {} });
  vi.unstubAllGlobals();
});

const draw = (...issues: string[]) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <AuthGate>
          {(issues.length ? issues : ["7"]).map((issue, i) => {
            const job: EngineJob = { project: "acme", issue, status: "running", state: "awaiting_prod_approval", need: "approval", title: "Export the report" };
            return <Answers key={i} project="acme" issue={issue} kind="approval" job={job} />;
          })}
        </AuthGate>
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
};
/** What this person may do has been answered: the dialog says and asks nothing more for it. */
const mayRead = () => waitFor(() => expect(client.getQueriesData({ queryKey: ["may", "acme"] }).some(([, answer]) => answer)).toBe(true));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const REVIEW = { name: /Review and release/ };
const open = async () => {
  draw();
  // Drawn once the server has said that this person may ask for a release.
  await screen.findByRole("button", REVIEW);
  press(REVIEW.name);
};
const versionField = async () => (await screen.findByLabelText("Version to release")) as HTMLInputElement;
const fill = async (comment = "Fixes the export.") => {
  fireEvent.change(await versionField(), { target: { value: "v1.2.9" } });
  fireEvent.change(screen.getByLabelText(/Comment/), { target: { value: comment } });
};
const noForm = () => {
  expect(screen.queryByLabelText("Version to release")).toBeNull();
  expect(screen.queryByRole("button", { name: /^Release/ })).toBeNull();
};

describe("which form a release is asked for with", () => {
  it("asks for no login and no password where the person signed in approves, and sends neither", async () => {
    await open();
    expect(await screen.findByText("Approving as Ana Lima")).toBeTruthy();
    expect(screen.queryByLabelText(/login|password/i)).toBeNull();
    await fill();
    press("Release v1.2.9");
    await waitFor(() => expect(posted).toEqual([{ version: "v1.2.9", comment: "Fixes the export." }]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks for both where the server requires both, whoever is signed in", async () => {
    server.actions = ok([NEEDS_LOGIN]);
    await open();
    fireEvent.change(await screen.findByLabelText("Approver login"), { target: { value: "ana" } });
    await fill();
    expect((screen.getByRole("button", { name: "Release v1.2.9" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "hunter2" } });
    expect(screen.queryByText(/^Approving as/)).toBeNull();
    press("Release v1.2.9");
    await waitFor(() => expect(posted).toEqual([{ approver: "ana", password: "hunter2", version: "v1.2.9", comment: "Fixes the export." }]));
  });

  it("asks for both while nobody is signed in and the server still takes them, on a deployment with no sign-in: there is no other way", async () => {
    server.actions = ok([TAKES_LOGIN]);
    server.whoami = ok({ id: "", known: false, logout: null });
    server.may = ok(NOBODYS);
    await open();
    expect(await screen.findByLabelText("Approver login")).toBeTruthy();
  });

  it.each([
    ["the deployment has a sign-in, though the server still takes a login and a password", TAKES_LOGIN, "/auth/logout", NOBODYS],
    ["only a person approves, and the server refused nobody beforehand", BY_PERSON, null, { actions: { approve_prod: { allowed: true } } }],
  ])("tells somebody not signed in to sign in, with no form, where %s", async (_where, row, logout, may) => {
    server.may = ok(may);
    server.actions = ok([row]);
    server.whoami = ok({ id: "", known: false, logout });
    await open();
    expect(await screen.findByText(/A production release is approved by a named person: sign in with your own credential\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(`${window.location.origin}/auth/login?next=${encodeURIComponent("/p/acme?tab=runs")}`);
    noForm();
  });

  it("asks for no release while who is signed in could not be read: nobody has said that they may (#333)", async () => {
    server.whoami = { status: 500, body: { detail: "locked" } };
    draw();
    await waitFor(() => expect(client.getQueryState(["whoami"])?.status).toBe("error"));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    ["could not be read", { status: 500, body: { detail: "the catalogue is locked" } }, /the catalogue is locked/],
    ["is not a list", ok({ hello: 1 }), /not a list of actions/],
    ["names no production approval", ok([]), /names no production approval/],
  ])("guesses no form when the catalogue %s, and reads it again when asked", async (_what, answer, said) => {
    server.actions = answer;
    await open();
    expect((await screen.findByRole("alert")).textContent).toMatch(said);
    noForm();
    server.actions = ok([BY_PERSON]);
    press("Read again");
    expect(await versionField()).toBeTruthy();
  });
});

describe("a proof that it is you again", () => {
  const PROOF = "Your password, if the server asked for it";

  it("is said before the press where the server says it may be asked for", async () => {
    server.may = ok({ actions: { approve_prod: { allowed: true, step_up: true } } });
    await open();
    expect(await screen.findByText(/You may be asked to prove it is you again/)).toBeTruthy();
  });

  it("is not said where the server does not say it", async () => {
    await open();
    await versionField();
    await mayRead();
    expect(screen.queryByText(/prove it is you again/)).toBeNull();
  });

  it("by a newer sign-in is a link to this deployment's own page, whatever address the sentence holds", async () => {
    server.approve = { status: 403, body: { detail: `${STALE} https://evil.example/auth/login?step_up=1` } };
    await open();
    await fill();
    press("Release v1.2.9");
    const link = await screen.findByRole("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe(`/auth/login?step_up=1&next=${encodeURIComponent("/p/acme?tab=runs")}`);
    expect(screen.getByRole("alert").textContent).toContain(STALE);
    expect(screen.queryByLabelText(PROOF)).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    link.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link);
    expect(JSON.parse(sessionStorage.getItem(KEY)!)).toEqual({ project: "acme", issue: "7", version: "v1.2.9", comment: "Fixes the export." });
  });

  it.each([
    ["as `proof`", BY_PERSON, { proof: "s3cret" }],
    ["under the person's own id while the server takes a login", TAKES_LOGIN, { approver: "ana@acme", password: "s3cret" }],
  ] as [string, object, object][])("by a password is asked for only once refused, and sent %s", async (_how, row, sent) => {
    server.actions = ok([row]);
    server.may = ok({ actions: { approve_prod: { allowed: true, step_up: true } } });
    server.approve = { status: 403, body: { detail: WANTS_PASSWORD } };
    await open();
    await fill();
    await screen.findByText(/prove it is you again/);
    expect(screen.queryByLabelText(PROOF)).toBeNull();
    press("Release v1.2.9");
    fireEvent.change(await screen.findByLabelText(PROOF), { target: { value: "s3cret" } });
    expect(screen.queryByRole("link", { name: "Sign in again" })).toBeNull();
    server.approve = ok({ ok: true });
    press("Release v1.2.9");
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[0]).toEqual({ version: "v1.2.9", comment: "Fixes the export." });
    expect(posted[1]).toEqual({ version: "v1.2.9", comment: "Fixes the export.", ...sent });
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("s3cret");
  });

  it("is not asked for when the server refused for another reason and asks for no proof", async () => {
    server.approve = { status: 403, body: { detail: "ana@acme is not an approver of this project" } };
    await open();
    await fill();
    await mayRead();
    press("Release v1.2.9");
    // The field would be drawn with the refusal: one answer brings both.
    await screen.findByText(/is not an approver/);
    expect(screen.queryByLabelText(PROOF)).toBeNull();
    expect((await versionField()).value).toBe("v1.2.9");
  });
});

describe("what was typed, across a sign-in", () => {
  const keepFor = (issue: string) => sessionStorage.setItem(KEY, JSON.stringify({ project: "acme", issue, version: "v1.2.9", comment: "Fixes the export." }));

  it("is kept when the session had ended, with no credential, and the browser goes to sign in", async () => {
    server.actions = ok([NEEDS_LOGIN]);
    server.approve = { status: 401, body: { detail: "unauthorized", login: "/auth/login" } };
    await open();
    fireEvent.change(await screen.findByLabelText("Approver login"), { target: { value: "ana" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "hunter2" } });
    await fill();
    press("Release v1.2.9");
    await waitFor(() => expect(left).toEqual([`${window.location.origin}/auth/login?next=${encodeURIComponent("/p/acme?tab=runs")}`]));
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(KEY)!)).toEqual({ project: "acme", issue: "7", version: "v1.2.9", comment: "Fixes the export." }));
  });

  it("opens the dialog once, filled in, though two places draw the job, and sends nothing by itself", async () => {
    keepFor("7");
    draw("7", "7");
    expect((await versionField()).value).toBe("v1.2.9");
    expect((screen.getByLabelText(/Comment/) as HTMLTextAreaElement).value).toBe("Fixes the export.");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(sessionStorage.getItem(KEY)).toBeNull();
    await screen.findByText("In production now: v1.2.0");
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(client.getMutationCache().getAll()).toEqual([]);
    expect(posted).toEqual([]);
    cleanup();
    draw();
    await screen.findByRole("button", REVIEW);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens nothing for another job, and is dropped when that one's release is opened", async () => {
    keepFor("8");
    await open();
    expect((await versionField()).value).not.toBe("v1.2.9");
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });
});

describe("the suggested version", () => {
  const late = () => {
    let land = () => {};
    const read = new Promise<Answer>((done) => (land = () => done(ok({ latest_tag: "v1.2.0", suggestions: { patch: "v1.2.1" } }))));
    server.promote = () => read;
    return () => land();
  };

  it("does not land in the field while somebody is in it", async () => {
    const land = late();
    await open();
    const field = await versionField();
    fireEvent.focus(field);
    land();
    await screen.findByText("In production now: v1.2.0");
    expect(field.value).toBe("");
    // What a key adds goes onto what the field holds.
    fireEvent.change(field, { target: { value: `${field.value}1.2.15` } });
    fireEvent.blur(field);
    expect(field.value).toBe("1.2.15");
    expect(screen.getByRole("button", { name: "Release 1.2.15" })).toBeTruthy();
  });

  // On a later opening the form is drawn at once, from the catalogue already read, with the version still
  // on its way: a dialog that opened on the field would hold it empty.
  it("fills the field of a dialog opened again, whose form is drawn before the suggestion lands", async () => {
    const land = late();
    await open();
    await versionField();
    press("Not now");
    press(/Review and release/);
    const field = screen.getByLabelText("Version to release") as HTMLInputElement;
    expect(field.value).toBe("");
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(field);
    land();
    await waitFor(() => expect(field.value).toBe("v1.2.1"));
  });

  it("fills the field nobody has touched, and one left with nothing typed", async () => {
    const land = late();
    await open();
    const field = await versionField();
    expect(field.value).toBe("");
    land();
    await waitFor(() => expect(field.value).toBe("v1.2.1"));
    fireEvent.focus(field);
    expect(field.value).toBe("v1.2.1");
    fireEvent.blur(field);
    expect(field.value).toBe("v1.2.1");
  });
});
