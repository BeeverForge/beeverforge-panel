// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#364. What a page draws, and asks for, where the deployment leaves a feature out: each
// piece beside itself as it is where nothing is left out. The pieces and the requests are the real ones; `fetch` is the
// server. Every page is walked on the stage in `e2e/stage/not-offered.spec.ts`; what is here are the states it lacks.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { offersOf, OffersContext, readyFor } from "../api/offers";
import type { EngineJob, FloorCause, InboxItem } from "../api/types";
import { WordsContext } from "../api/words";
import { WORDS } from "../testing/words";
import { EngineLink } from "../ui/EngineLink";
import { toast, Toaster, useToasts } from "../ui/toast";
import { questionOf } from "./answer/Answers";
import { CutReason } from "./answer/Evidence";
import { GateFacts } from "./answer/GateFacts";
import { Preview } from "./board/Preview";
import { BoxMark } from "./floor/BoxMark";
import { NoLines } from "./floor/NoLines";
import { AlsoCauses, besideOf, Command, OnTheirLines } from "./floor/Verdict";
import { HowToChange } from "./line/HowToChange";
import { RunBriefing } from "./line/RunBriefing";
import { PreviewWalk } from "./product/PreviewWalk";

const left = vi.hoisted(() => [] as string[]);
vi.mock("./product/leave", () => ({ leave: (address: string) => left.push(address) }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children, title }: { children: ReactNode; title?: string }) => <a href="/" title={title}>{children}</a> }));

const TELL = "Tell the platform team.";
const without = (...keys: string[]) => offersOf(WORDS, { not_offered: keys, shell_remedy: keys.includes("shell_remedy") ? TELL : undefined });
const PROVE = "`beeverforge box prove borea`";
const UNPROVEN = `borea will be refused — the box has never been proven — run ${PROVE}`;
const REASON = `borea will be refused — the box has never been proven. ${TELL}`;

let asked: string[];
function draw(ui: ReactNode, ...keys: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <OffersContext.Provider value={without(...keys)}>{ui}</OffersContext.Provider>
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  return container;
}

beforeAll(() => readyFor({ not_offered: ["shell_remedy"] }));
beforeEach(() => {
  asked = [];
  left.length = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    asked.push(path);
    const body = path.startsWith("/api/v1/preview/")
      ? { unit: "12", state: "live", live: true, headline: "The preview is up.", log_dir: "/var/previews/12", why: `Its base moved. Run ${PROVE}`, services: [{ name: "web", url: "https://web.preview.example/", from_change: true }] }
      : path === "/api/v1/whoami"
        ? { id: "ana" }
        : { actions: { project_add: { allowed: true } } };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  });
});
afterEach(() => {
  cleanup();
  act(() => useToasts.setState({ toasts: [] }));
  vi.unstubAllGlobals();
});
/** Long enough for a read that would have been asked to be. */
const quiet = () => act(() => new Promise((done) => setTimeout(done, 20)));

describe("a preview", () => {
  const gate = { project: "acme", issue: "12", kind: "merge" } as InboxItem;
  it.each([
    ["on a card and a run", <Preview key="p" project="acme" unit="12" walk />],
    ["by the link that walks into one", <PreviewWalk key="p" project="acme" card="12" />],
    ["at a merge gate", <GateFacts key="p" project="acme" issue="12" need={gate} atMerge />],
  ])("is drawn, asked for and walked into %s, and none of it where the deployment offers none", async (_, ui) => {
    const offered = draw(ui);
    await waitFor(() => expect(offered.textContent).toMatch(/preview/i));
    expect(asked).toContain("/api/v1/preview/acme/12");
    cleanup();
    await quiet();
    asked = [];
    left.length = 0;

    const gone = draw(ui, "preview");
    await quiet();
    expect(gone.textContent).toBe("");
    expect(asked.filter((path) => path.includes("preview"))).toEqual([]);
    expect(left).toEqual([]);
  });

  it("says why and where its logs are, and no command", async () => {
    const all = draw(<Preview project="acme" unit="12" />);
    await waitFor(() => expect(all.textContent).toContain("beeverforge preview logs acme 12 reads them."));
    const gone = draw(<Preview project="acme" unit="12" />, "shell_remedy");
    await waitFor(() => expect(gone.textContent).toContain(`Its base moved. ${TELL}`));
    expect(gone.textContent).toContain("Its logs are kept in /var/previews/12.");
    expect(gone.textContent).not.toMatch(/beeverforge \w/);
  });
});

it.each([
  ["with an address", { href: "https://engine.example/run" }],
  ["with none", { hint: "Nobody set it." }],
  ["not read yet", { read: "pending" as const }],
  ["said in words", { hint: "Nobody set it.", said: true }],
])("a way into the engine %s is drawn, and not where the deployment offers none", (_, link) => {
  expect(draw(<EngineLink {...link} />).firstChild).not.toBeNull();
  expect(draw(<EngineLink {...link} />, "engine_link").firstChild).toBeNull();
});

describe("a floor with no line names the ways to register one that the deployment offers", () => {
  it.each([
    [[], "Register one with New production line, the button under this table, or with beeverforge project init <name> <path>."],
    [["shell_remedy"], "Register one with New production line, the button under this table."],
    [["register_project"], "Register one with beeverforge project init <name> <path>."],
    [["register_project", "shell_remedy"], TELL],
  ])("without %j", async (keys, said) => {
    const floor = draw(<NoLines />, ...keys);
    await waitFor(() => expect(floor.textContent).toBe(`No project is registered on this deployment yet.${said}`));
  });
});

describe("a verdict, where the people here cannot run a command", () => {
  const cannot = without("shell_remedy");
  it.each([
    ["its clause names it", { clause: UNPROVEN, cmd: "beeverforge box prove borea" }, "", ""],
    ["the command is beside it", { clause: "two builds run", cmd: "docker compose pull", detail: "from a checkout: docker compose up -d --build" }, TELL, ""],
    ["only its detail names it", { clause: "two builds run", detail: "They are older. Run `docker compose pull`" }, TELL, "They are older."],
    ["none is named", { clause: "nothing is running", detail: "Pickup is off." }, "", "Pickup is off."],
  ])("says the deployment's sentence once, and keeps its reason, when %s", (_, verdict, cmd, detail) => expect(besideOf(cannot, verdict)).toEqual({ cmd, detail }));

  it("says it in words, not as something to run", () => {
    expect(draw(<Command cmd="docker compose pull" />).textContent).toBe("Rundocker compose pull");
    const said = draw(<Command cmd={TELL} />, "shell_remedy");
    expect([said.textContent, said.querySelector("code")]).toEqual([TELL, null]);
  });

  it("names no command in the causes it demoted, nor in what a pointer shows of them", () => {
    const also = [{ cause: "box_unproven", project: "borea", level: "warn", word: "Refused", clause: UNPROVEN, cmd: "beeverforge box prove borea" }] as FloorCause[];
    expect(draw(<AlsoCauses also={also} more={0} />).textContent).toContain("run beeverforge box prove borea");
    expect(draw(<AlsoCauses also={also} more={0} />, "shell_remedy").textContent).toBe(`Also — ${REASON}`);
    const beside = [{ ...also[0], clause: "the poller is dark" }] as FloorCause[];
    expect(draw(<AlsoCauses also={beside} more={0} />, "shell_remedy").textContent).toBe(`Also — the poller is dark. ${TELL}`);
    expect(draw(<OnTheirLines also={also} />, "shell_remedy").querySelector("a")!.title).toBe(REASON);
    expect(draw(<BoxMark box={{ state: "unproven", word: "Box unproven", reason: UNPROVEN, tone: "alarm" }} />, "shell_remedy").firstElementChild!.getAttribute("title")).toBe(REASON);
  });
});

// What a run failed with is its output, as its log is, so it stays as it was written (#465). What the server says of it is
// the server's.
describe("a run that failed", () => {
  const failure = "RuntimeError: `git push --force origin` was refused:\n  the branch is protected; docker compose logs -f worker has the rest";
  const details = async (detail: object, ...keys: string[]) => {
    vi.stubGlobal("fetch", async (path: string) => new Response(JSON.stringify(path.startsWith("/api/v1/jobs/") || path.includes("/detail") ? { project: "acme", issue: "12", ...detail } : []), { headers: { "content-type": "application/json" } }));
    draw(<RunBriefing project="acme" issue="12" onClose={() => {}} />, ...keys);
    await waitFor(() => expect(document.querySelector("dl")).not.toBeNull());
    return document.body;
  };

  it("keeps the text it failed with, and its lead sentence names no command", async () => {
    const page = await details({ why: `The box was lost. Run ${PROVE}. job errored after retries: RuntimeError: \`git push --force origin\` was refused: the branch…`, failure }, "shell_remedy");
    expect(page.querySelector("pre")!.textContent).toBe(failure);
    expect(page.querySelector("section p")!.textContent).toBe(`The box was lost. ${TELL} Job errored after retries:`);
  });

  it("has the server's sentence without its command where there is no such text", async () => {
    expect((await details({ why: `The box was lost. Run ${PROVE}` }, "shell_remedy")).textContent).toContain(`The box was lost. ${TELL}`);
  });
});

describe("a reason that the server cut", () => {
  const need = (note: string) => ({ project: "acme", issue: "12", kind: "impediment", note }) as InboxItem;
  const CUT = "The server cut this reason where it says “…”.";
  it("points at the cut where it is drawn, and still leads to the rest where the deployment's sentence took its place", () => {
    const plain = need("job errored after retries: the box was lost while it…");
    const named = need("job errored after retries: git push --force was refused while it…");
    expect(draw(<CutReason need={plain} />, "shell_remedy").textContent).toBe(`${CUT} Read the rest in Run details.`);
    expect(draw(<CutReason need={named} />).textContent).toBe(`${CUT} Read the rest in Run details.`);
    expect(draw(<CutReason need={named} />, "shell_remedy").textContent).toBe("Read the rest in Run details.");
  });
});

describe("what a card asks", () => {
  const { said } = without("shell_remedy");
  const note = `The box did not start. Run ${PROVE}\n$ docker compose up -d\nexit 1`;
  it("is the server's reason without its command", () => {
    expect(questionOf("impediment", { note } as InboxItem, undefined, said)).toBe(`The box did not start. ${TELL}`);
    expect(questionOf("impediment", undefined, { action: { note } } as EngineJob)).toBe(`The box did not start. Run ${PROVE}`);
  });

  it("is an agent's question as it was written: it is what a person decides", () => {
    const question = "Shall the docs say `docker compose up -d`, or `make up`?";
    expect(questionOf("decision", { note, decision: { question } } as InboxItem, undefined, said)).toBe(question);
  });
});

it("an answer the server gave to an action names no command either", () => {
  const shown = draw(<Toaster />, "shell_remedy");
  act(() => toast.ok("borea registered", `borea is registered. Once ${PROVE} passes, it is ready.`));
  expect(shown.textContent).toBe(`borea registeredborea is registered. ${TELL}`);
});

it("how to change a line's settings is the repository's file and the deployment's sentence", () => {
  const how = draw(<HowToChange project="borea" hostedBoards={["GitHub"]} />, "shell_remedy").textContent!;
  expect(how).toContain(".beeverforge/project.yaml");
  expect(how).toContain(TELL);
  expect(how).not.toMatch(/docker|chmod|beeverforge \w|box prove|--\w/);
});
