// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#336. A preview is started, rebuilt, taken down and given its change's own
// shape only by whom the server lets, each by its own action; what it says, and the way into one that
// runs, are for everybody who reads the card. The components, the hook and the requests are the real
// ones; `fetch` is the server.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PreviewRead } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { useToasts } from "../../ui/toast";
import { CardDrawer } from "./CardDrawer";
import { Preview } from "./Preview";

const left = vi.hoisted(() => [] as string[]);
vi.mock("../product/leave", () => ({ leave: (address: string) => left.push(address) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({}),
}));

const ACTIONS = ["preview_start", "preview_rebuild", "preview_stop", "preview_own_shape"] as const;
type Action = (typeof ACTIONS)[number];

const UP: PreviewRead = {
  unit: "12",
  state: "live",
  live: true,
  headline: "The preview is up until 14:00.",
  who: "started by ana",
  started_at: 1_900_000_000,
  expires_at: 1_900_003_600,
  services: [{ name: "web", url: "https://web.preview.example/?key=k", from_change: true, health: "healthy" }],
  own_shape: "3f2a9c81d0e4",
  shape_from: "base",
  can_allow_shape: true,
};
const ENDED: PreviewRead = { unit: "12", state: "ended", live: false, headline: "The preview has ended.", why: "stopped by ana", can_start: true, services: [], started_at: 1_900_000_000 };
/** One nobody has started: the core's only sentence for it is that it can be. */
const NEVER: PreviewRead = { unit: "12", state: "", live: false, headline: "A preview of this change can be started.", why: "", can_start: true, services: [] };

let scopes: string[] | null;
let preview: PreviewRead;
let refused: Set<string>;
/** What the server says for one card, where its answer depends on the card. */
let onCard: Record<string, boolean> | null;
/** Paths the server never answers, and paths it fails. */
let never: string[];
let fails: string[];
let asked: string[];
let sent: string[];
/** Set while the server holds the answer to a verb, and called to give it. */
let answerVerb: (() => void) | null;
let holds: boolean;
let client: QueryClient;

const allowed = (name: string) => ({ allowed: !refused.has(name), ...(onCard && name in onCard ? { per_card: true } : {}) });

async function answer(path: string): Promise<unknown> {
  const url = new URL(path, "http://panel.invalid");
  if (url.pathname === "/api/v1/whoami") return { id: "ana", scopes, roles: ["r"] };
  if (url.pathname === "/api/v1/version") return { version: "1", reads: ["may", "may_card"] };
  if (url.pathname === "/api/v1/may") {
    const card = url.searchParams.get("card");
    return { project: "acme", card, actions: card ? Object.fromEntries(Object.entries(onCard ?? {}).map(([name, yes]) => [name, { allowed: yes, per_card: true }])) : Object.fromEntries(ACTIONS.map((name) => [name, allowed(name)])) };
  }
  if (url.pathname.startsWith("/api/v1/preview/")) return preview;
  if (url.pathname.startsWith("/api/preview/")) {
    sent.push(url.pathname);
    if (holds) await new Promise<void>((go) => (answerVerb = go));
    return { ok: true, code: "", state: "starting", message: "starting the preview", data: {} };
  }
  if (url.pathname === "/api/v1/board/acme") {
    const card = url.searchParams.get("card");
    return card ? { board: true, card: { ref: card, readable: true, title: "Card", body: "", state: "open", open: true, comments: [], words: {} } } : { board: true, columns: [], cards: [] };
  }
  if (url.pathname === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
  return [];
}

beforeEach(() => {
  scopes = null;
  preview = UP;
  refused = new Set();
  onCard = null;
  never = [];
  fails = [];
  asked = [];
  sent = [];
  answerVerb = null;
  holds = false;
  left.length = 0;
  useToasts.setState({ toasts: [] });
  window.history.replaceState(null, "");
  vi.stubGlobal("fetch", async (path: string) => {
    asked.push(path);
    if (never.includes(path)) return new Promise(() => undefined);
    if (fails.includes(path)) return new Response(JSON.stringify({ detail: "the registry is locked" }), { status: 503 });
    return new Response(JSON.stringify(await answer(path)), { status: 200 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock: the
 *  stand-in answers in a few, so a slow machine passes no later request by. */
const settled = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });
async function show(what: ReactNode) {
  cleanup();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>{what}</WordsContext.Provider>
    </QueryClientProvider>,
  );
  await settled();
}
const section = (props: { walk?: boolean } = {}) => <Preview project="acme" unit="12" autoOpen={props.walk} {...props} />;
const drawer = (ref = "12", walk = false) => <CardDrawer project="acme" cardRef={ref} preview={walk} onClose={() => {}} />;
const buttons = (within_: HTMLElement = document.body) => within(within_).queryAllByRole("button").map((b) => b.textContent);
const nowRefuses = async (...names: string[]) => {
  refused = new Set(names);
  await act(() => client.invalidateQueries({ queryKey: ["may"] }));
  await settled();
};

/** What each verb is called, over a preview that runs and one that has ended. */
const VERBS: [string, Action][] = [
  ["Rebuild from the latest change", "preview_rebuild"],
  ["Take it down", "preview_stop"],
  ["Run this change's own shape", "preview_own_shape"],
  ["Start it again", "preview_start"],
];
async function offered() {
  preview = UP;
  await show(section());
  const up = buttons();
  preview = ENDED;
  await show(section());
  return [...up, ...buttons()];
}

describe("each verb of a preview follows its own action", () => {
  it("is offered to whoever may do all four", async () => {
    expect(await offered()).toEqual(VERBS.map(([name]) => name));
  });

  it.each(ACTIONS)("with %s refused, only its own goes", async (action) => {
    refused = new Set([action]);
    expect(await offered()).toEqual(VERBS.filter(([, does]) => does !== action).map(([name]) => name));
  });

  it.each(["/api/v1/whoami", "/api/v1/version", "/api/v1/may?project=acme"])("is not offered while %s is being asked, nor when it could not be read", async (path) => {
    never = [path];
    expect(await offered()).toEqual([]);
    never = [];
    fails = [path];
    expect(await offered()).toEqual([]);
    expect(screen.getByText("The preview has ended.")).toBeTruthy();
  });

  it("asks about the card by the name the board gives it, where the answer depends on the card", async () => {
    onCard = { preview_stop: false };
    await show(drawer("PROJ-12"));
    expect(asked).toContain("/api/v1/preview/acme/12");
    expect(asked.filter((path) => path.startsWith("/api/v1/may"))).toEqual(["/api/v1/may?project=acme", "/api/v1/may?project=acme&card=PROJ-12"]);
    expect(screen.queryByRole("button", { name: "Take it down" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rebuild from the latest change" })).toBeTruthy();
  });
});

describe("a preview read by a person who may only read", () => {
  beforeEach(() => void (refused = new Set(ACTIONS)));

  it("says what it is and where it runs, in the card's drawer, with none of its verbs", async () => {
    await show(drawer());
    const part = screen.getByRole("heading", { name: "Preview" }).closest("section")!;
    expect(within(part).getByText("The preview is up until 14:00.")).toBeTruthy();
    expect(within(part).getByText("Started by ana")).toBeTruthy();
    expect(within(part).getByRole("link", { name: "web.preview.example/?key=k" })).toBeTruthy();
    expect(within(part).getByRole("link", { name: "Try it" }).getAttribute("href")).toBe("https://web.preview.example/?key=k");
    expect(within(part).getByText(/^Shape: the base's/)).toBeTruthy();
    expect(buttons(part)).toEqual([]);
  });

  it("is walked into by a link when it runs", async () => {
    await show(drawer("12", true));
    expect(left).toEqual(["https://web.preview.example/?key=k"]);
    expect(sent).toEqual([]);
    expect(screen.queryByText(/so it was not opened/)).toBeNull();
  });

  it("is not said to be stopped while it starts", async () => {
    preview = { ...NEVER, state: "starting", headline: "Starting a preview.", can_start: false };
    await show(section({ walk: true }));
    expect(screen.getByText("Starting a preview.")).toBeTruthy();
    expect(screen.queryByText(/so it was not opened/)).toBeNull();
    expect(buttons()).toEqual([]);
  });

  it.each([
    ["was never started", NEVER, "A preview of this change can be started."],
    ["has ended", ENDED, "stopped by ana"],
  ])("is not started by a link when it %s: the card says that it is not running, and what the server says of it", async (_, stopped, words) => {
    preview = stopped;
    await show(drawer("12", true));
    expect(screen.getByText("The preview is not running, so it was not opened.")).toBeTruthy();
    expect(screen.getByText(words)).toBeTruthy();
    expect([left, sent]).toEqual([[], []]);
    expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
    // Opened by itself, the card has nothing it did not do to speak of.
    await show(drawer());
    expect(screen.queryByText(/so it was not opened/)).toBeNull();
  });

  it("says that only to a person who is not offered to start it", async () => {
    refused = new Set();
    preview = NEVER;
    await show(drawer("12", true));
    expect(screen.getByRole("button", { name: "Start a preview" })).toBeTruthy();
    expect(screen.queryByText(/so it was not opened/)).toBeNull();
    expect(sent).toEqual([]);
  });
});

it("is not in the board's drawer for a credential for the product area alone, nor asked for", async () => {
  scopes = ["product"];
  await show(drawer());
  expect(screen.getByRole("heading", { name: "Thread" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Preview" })).toBeNull();
  expect(asked.filter((path) => path.includes("/preview/"))).toEqual([]);
});

describe("an answer that changes while the card is open", () => {
  it("leaves a start on its way to complete, and says what became of it", async () => {
    preview = ENDED;
    holds = true;
    await show(section());
    fireEvent.click(screen.getByRole("button", { name: "Start it again" }));
    await waitFor(() => expect(sent).toEqual(["/api/preview/acme/12/start"]));
    await nowRefuses("preview_start");
    expect(screen.queryByRole("button", { name: "Start it again" })).toBeNull();
    preview = { ...ENDED, starting: "Building the change" };
    act(() => answerVerb!());
    await settled();
    expect(useToasts.getState().toasts.map((t) => t.body)).toEqual(["starting the preview"]);
    // The record still says what it said before the start, and the section that the start is on its way.
    expect(document.querySelector('section[data-state="starting"]')).toBeTruthy();
  });

  it("takes back the question about the shape with its button", async () => {
    await show(section());
    fireEvent.click(screen.getByRole("button", { name: "Run this change's own shape" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await nowRefuses("preview_own_shape");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Take it down" })).toBeTruthy();
    expect(sent).toEqual([]);
  });
});
