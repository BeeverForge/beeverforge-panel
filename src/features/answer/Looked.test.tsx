// @vitest-environment jsdom
// At the production gate the plate and the release dialog say which stage was verified and where to
// look. A gate with no stage verified says so, an address that is not a web one is never a link, and
// an answer of a core that sends no `look` is drawn as it was.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineJob, GateLook, InboxItem } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { Answers, questionOf } from "./Answers";
import { GateFacts } from "./GateFacts";
import { usePending } from "./pending";

const ADDRESS = "https://staging.example.com/app";
const WAITS = "A production release waits for your approval.";
const VERIFIED: GateLook = { stage: "staging", url: ADDRESS, verified: true };

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("fetch", async (path: string) => {
    let body: unknown = [];
    if (path === "/api/v1/actions") body = [{ name: "approve_prod", required: ["project", "issue", "version"], optional: ["comment", "proof"] }];
    else if (path === "/api/v1/whoami") body = { id: "ana", display: "Ana", known: true, scopes: null };
    else if (path === "/api/v1/version") body = { version: "1", reads: ["may", "may_card"] };
    else if (path.startsWith("/api/v1/may?")) body = { actions: { approve_prod: { allowed: true } } };
    else if (path === "/api/v1/promote/acme/7") body = { latest_tag: "v1.2.0", suggestions: { patch: "v1.2.1" } };
    return new Response(JSON.stringify(body), { status: 200 });
  });
});
afterEach(() => {
  cleanup();
  usePending.setState({ byJob: {} });
  vi.unstubAllGlobals();
});

const jobWith = (look?: GateLook | null, more: Partial<EngineJob> = {}): EngineJob => ({
  project: "acme",
  issue: "7",
  status: "running",
  state: "awaiting_prod_approval",
  need: "approval",
  action: null,
  title: "Export the report",
  ...(look === undefined ? {} : { look }),
  ...more,
});
const needWith = (look?: GateLook | null, note = ""): InboxItem => ({ project: "acme", issue: "7", kind: "approval", note, ...(look === undefined ? {} : { look }) });

const wrap = (what: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WordsContext.Provider value={WORDS}>{what}</WordsContext.Provider>
    </QueryClientProvider>,
  );
/** What the plate stacks for a release: its question, its facts and its answers. */
const plate = (need: InboxItem | undefined, job: EngineJob) =>
  wrap(
    <>
      <p data-question>{questionOf("approval", need, job)}</p>
      <GateFacts project="acme" issue="7" need={need} job={job} atMerge={false} ground="plate" />
      <Answers project="acme" issue="7" kind="approval" need={need} job={job} onPlate />
    </>,
  );
const dialog = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /Review and release/ }));
  await screen.findByText("Approving as Ana");
  return screen.getByRole("dialog");
};
const looked = (within: ParentNode) => within.querySelector("[data-look]");
const NEW_TAB = " (opens in a new tab)";

describe.each([
  ["the plate", async (need: InboxItem | undefined, job: EngineJob) => plate(need, job).container as HTMLElement],
  [
    "the release dialog",
    async (need: InboxItem | undefined, job: EngineJob) => {
      wrap(<Answers project="acme" issue="7" kind="approval" need={need} job={job} />);
      return dialog();
    },
  ],
])("%s", (_where, draw) => {
  it.each([
    ["the inbox's item", needWith(VERIFIED), jobWith()],
    ["the job's own row", undefined, jobWith(VERIFIED)],
  ])("names the stage that was verified and links its address, from %s", async (_from, need, job) => {
    const line = looked(await draw(need, job))!;
    expect(line.textContent).toBe(`staging was verified. Look at staging at ${ADDRESS}${NEW_TAB}`);
    const link = line.querySelector("a")!;
    expect(link.getAttribute("href")).toBe(ADDRESS);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("says that no stage was verified, and claims none, where the project has no staging", async () => {
    const drawn = await draw(needWith({ stage: "", url: "", verified: false }), jobWith());
    expect(looked(drawn)!.textContent).toBe("No stage was verified before this approval. ");
    expect(drawn.textContent).not.toContain("was verified.");
    expect(drawn.querySelector("[data-look] a")).toBeNull();
  });

  it.each(["javascript:alert(1)", "data:text/html,hi", "ftp://files.example.com", "staging.example.com", "/staging"])("never links %s", async (url) => {
    const line = looked(await draw(needWith({ stage: "staging", url, verified: true }), jobWith()))!;
    expect(line.textContent).toBe(`staging was verified. Look at staging at ${url}`);
    expect(line.querySelector("a")).toBeNull();
  });

  it.each([
    ["the project declares no address", { stage: "staging", url: "", verified: true }, "staging was verified. The project declares no address for staging."],
    ["a place to look was not observed", { stage: "qa", url: "", verified: false }, "No stage was verified before this approval. The project declares no address for qa."],
    ["the run did not record whether it was verified", { stage: "staging", url: ADDRESS, verified: null }, `Look at staging at ${ADDRESS}${NEW_TAB}`],
  ])("says only what is known where %s", async (_what, look, said) => {
    expect(looked(await draw(needWith(look), jobWith()))!.textContent).toBe(said);
  });

  it.each([
    ["sends no look", undefined],
    ["could not ask the job", null],
  ])("adds nothing where the server %s", async (_what, look) => {
    expect(looked(await draw(needWith(look), jobWith(look)))).toBeNull();
  });
});

describe("the question of a release", () => {
  const NOTE = `staging was verified; look at staging at ${ADDRESS}`;

  it("does not repeat the server's sentence of what was looked at", () => {
    expect(questionOf("approval", needWith(VERIFIED, NOTE), jobWith(VERIFIED, { refused: "" }))).toBe(WAITS);
  });

  it("keeps the note that says the last approval was not acted on", () => {
    const refused = "your approval was not acted on — it was not signed";
    expect(questionOf("approval", needWith(VERIFIED, refused), jobWith(VERIFIED, { refused: "it was not signed" }))).toBe(refused);
  });

  it("keeps the note while the job's row is not read", () => {
    expect(questionOf("approval", needWith(VERIFIED, NOTE), undefined)).toBe(NOTE);
  });

  it("is what it was for a server that sends no look", () => {
    expect(questionOf("approval", needWith(undefined, ""), jobWith())).toBe(WAITS);
    expect(questionOf("approval", needWith(undefined, "a note"), jobWith())).toBe("a note");
  });

  it("draws an older answer's plate with the question and the button alone", async () => {
    const { container } = plate(needWith(), jobWith());
    await screen.findByRole("button", { name: /Review and release/ });
    expect(container.textContent).toBe(`${WAITS}Review and release…`);
  });
});
