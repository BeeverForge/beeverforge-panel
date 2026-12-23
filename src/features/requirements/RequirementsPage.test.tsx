// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#224. A product's requirements on a page of their own: what is valid
// today by default, with a count; filters by state, requester and text, kept in the address; the
// replaced and dropped ones behind their own view, read-only, each saying what replaced it or why it
// was dropped; a requirement opened to what it says (#242) and where its cards are on the board. The
// rows are shaped as the core's `product_requirements` sends them (`catalog._product_requirements`),
// and the opened one as `product_requirement` does (`requirement_view.read`).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { requirementsSearch, type Requirement, type RequirementWhole } from "./requirements";
import { RequirementsPage } from "./RequirementsPage";

const server = vi.hoisted(() => ({
  rows: [] as unknown[] | null,
  fail: null as Error | null,
  asked: 0,
  hold: false,
  /** One requirement read whole, by its number: what it says, or how the read ended. */
  whole: new Map<number, unknown>(),
  opened: [] as unknown[],
}));
vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, unknown>) => {
    if (name === "product_requirement") {
      server.opened.push(params.number);
      const whole = server.whole.get(Number(params.number));
      if (whole === "never answers") return new Promise(() => {});
      if (whole instanceof Error) throw whole;
      return { ok: true, message: "", data: whole };
    }
    if (name !== "product_requirements") throw new Error(`the page asked for ${name}`);
    server.asked += 1;
    // a read that has not answered yet
    if (server.hold) return new Promise(() => {});
    if (server.fail) throw server.fail;
    return { ok: true, message: "", data: { project: params.project, requirements: server.rows } };
  },
}));

const nothingFiled = { cards: [], not_filed: 0, left_out: [] };
const row = (r: Partial<Requirement> & Pick<Requirement, "number" | "title" | "status">): Requirement => ({
  asked_by: "unrecorded",
  date: "",
  affects: [],
  came_from_the_code: false,
  live: true,
  superseded_by: null,
  dropped_reason: "",
  filed: nothingFiled,
  ...r,
});
/** A requirement read whole that says nothing: each test writes the parts it is about. */
const whole = (w: Partial<RequirementWhole> & Pick<RequirementWhole, "number">): RequirementWhole => ({
  why: "",
  criteria: [],
  out_of_scope: [],
  decisions: [],
  questions: [],
  answered_questions: [],
  cards: [],
  documents: [],
  gaps: [],
  ...w,
});

/** Two products' worth of states: accepted, proposed and observed, one replaced, two dropped. */
const ROWS: Requirement[] = [
  row({ number: 1, title: "Finance can download the week's reconciled lines", status: "accepted", asked_by: "finance-lead", date: "2026-10-02", affects: ["`src/ledger/export.py`"], filed: { cards: [{ ref: "#4", stage: "todo", closed: false }, { ref: "#9", stage: "done", closed: true }], not_filed: 1, left_out: [{ front: "Export the audit trail", why: "the review refused it", found: "no acceptance criterion" }, { front: "Mail the totals", why: "the time ran out", found: "the time ran out" }] } }),
  row({ number: 3, title: "Nobody posts into a month finance has closed", status: "proposed", asked_by: "controller", date: "2026-11-03" }),
  row({ number: 4, title: "The aged-debt report groups invoices into four age buckets", status: "observed", came_from_the_code: true, evidence: "code", filed: { cards: null, not_filed: 0, left_out: [] } }),
  row({ number: 5, title: "Bank statements are keyed in by hand", status: "superseded", live: false, asked_by: "controller", superseded_by: 6 }),
  row({ number: 6, title: "Bank statements are imported from CAMT.053 files", status: "accepted", asked_by: "controller" }),
  row({ number: 7, title: "Remittance advice arrives by fax", status: "dropped", live: false, asked_by: "finance-lead", dropped_reason: "the last supplier that faxed moved to e-mail" }),
  row({ number: 8, title: "A printed trail map", status: "dropped", live: false }),
];
/** A file that says `superseded` and names no replacement (the core's `superseded-without-target`). */
const UNNAMED = row({ number: 9, title: "Suppliers are paid by cheque", status: "superseded", live: false });

let router: ReturnType<typeof makeRouter>;

function makeRouter(address: string) {
  const root = createRootRoute();
  const line = createRoute({ getParentRoute: () => root, path: "/p/$project" });
  const page = createRoute({ getParentRoute: () => line, path: "product/requirements", validateSearch: requirementsSearch, component: RequirementsPage });
  const board = createRoute({ getParentRoute: () => line, path: "board", component: () => <p>the board</p> });
  const room = createRoute({ getParentRoute: () => line, path: "product", component: () => <p>the room</p> });
  return createRouter({ routeTree: root.addChildren([line.addChildren([page, board, room])]), history: createMemoryHistory({ initialEntries: [address] }) });
}

async function open(address = "/p/harbour-ledger/product/requirements") {
  router = makeRouter(address);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WordsContext.Provider value={WORDS}>
        <RouterProvider router={router} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Requirements", level: 1 });
}

const list = () => screen.getByRole("list", { name: /^(Requirements valid today|Archived requirements)$/ });
/** The requirements listed, by their name as the page writes it: each row's own button opens it. */
const listed = () => [...list().querySelectorAll("button[aria-expanded]")].map((b) => b.textContent?.match(/REQ-\d{4}/)?.[0]).sort();
const count = () => screen.getAllByRole("status").find((x) => /valid today|archived/.test(x.textContent ?? ""))?.textContent;
const view = (name: RegExp) => within(screen.getByRole("group", { name: "Which requirements" })).getByRole("button", { name });

beforeEach(() => {
  // The router restores the scroll on each navigation, which jsdom does not draw.
  window.scrollTo = () => {};
  server.rows = ROWS;
  server.fail = null;
  server.asked = 0;
  server.hold = false;
  server.opened = [];
  server.whole = new Map(ROWS.map((r) => [r.number, whole({ number: r.number, cards: r.filed?.cards ?? null })]));
});
afterEach(cleanup);

describe("the requirements page", () => {
  it("lists what is valid today, with a count, and keeps what was replaced or dropped out of it", async () => {
    await open();
    await waitFor(() => expect(listed()).toEqual(["REQ-0001", "REQ-0003", "REQ-0004", "REQ-0006"]));
    expect(count()).toBe("4 valid today");
    expect(view(/^Valid today/).textContent).toBe("Valid today 4");
    expect(view(/^Archived/).textContent).toBe("Archived 3");
    expect(view(/^Valid today/).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the replaced and dropped ones behind their own view, each saying what replaced it or why", async () => {
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /^Archived/ }));
    await waitFor(() => expect(listed()).toEqual(["REQ-0005", "REQ-0007", "REQ-0008"]));
    expect(count()).toBe("3 archived");
    expect(router.state.location.search).toEqual({ view: "archived" });
    const items = within(list()).getAllByRole("listitem");
    expect(items[0]!.textContent).toContain("Replaced by REQ-0006 — Bank statements are imported from CAMT.053 files");
    expect(items[1]!.textContent).toContain("Dropped: the last supplier that faxed moved to e-mail");
    expect(items[2]!.textContent).toContain(`Dropped — ${WORDS.requirementStatuses.get("dropped")!.meaning}. Its file names no replacement and gives no reason.`);
  });

  it("archives a requirement whose file says it was replaced and names nothing, and says so", async () => {
    server.rows = [...ROWS, UNNAMED];
    await open("/p/harbour-ledger/product/requirements?view=archived");
    await waitFor(() => expect(listed()).toEqual(["REQ-0005", "REQ-0007", "REQ-0008", "REQ-0009"]));
    expect(within(list()).getAllByRole("listitem")[3]!.textContent).toContain(`Superseded — ${WORDS.requirementStatuses.get("superseded")!.meaning}. Its file names no replacement and gives no reason.`);
  });

  it("offers nothing to do to a requirement, archived or not: it reads", async () => {
    await open("/p/harbour-ledger/product/requirements?view=archived&open=7");
    await screen.findByRole("region", { name: "REQ-0007 in detail" });
    expect(screen.queryAllByRole("button", { name: /^(Accept|Drop|Break down)/ })).toEqual([]);
  });

  it("opens what replaced a requirement in the list it belongs to", async () => {
    await open("/p/harbour-ledger/product/requirements?view=archived");
    fireEvent.click(await screen.findByRole("button", { name: "REQ-0006 — Bank statements are imported from CAMT.053 files" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ open: 6 }));
    expect(list().getAttribute("aria-label")).toBe("Requirements valid today");
    const detail = await screen.findByRole("region", { name: "REQ-0006 in detail" });
    // and the one it replaced is its history
    expect(within(detail).getByRole("button", { name: "REQ-0005 — Bank statements are keyed in by hand" })).toBeTruthy();
  });

  it("shows a requirement opened by its address in the list it belongs to, whatever filter hid it", async () => {
    await open("/p/harbour-ledger/product/requirements?open=5&state=accepted");
    await screen.findByRole("region", { name: "REQ-0005 in detail" });
    expect(list().getAttribute("aria-label")).toBe("Archived requirements");
    expect(listed()).toEqual(["REQ-0005"]);
    // the count is of what matches, and says the opened one apart
    expect(count()).toBe("Showing 0 of 3 archived, and REQ-0005, open, which the filters would hide");
  });

  it("names a replacement the list does not hold, and offers nothing to open", async () => {
    server.rows = ROWS.map((r) => (r.number === 5 ? { ...r, superseded_by: 99 } : r));
    await open("/p/harbour-ledger/product/requirements?view=archived");
    await waitFor(() => expect(listed()).toEqual(["REQ-0005", "REQ-0007", "REQ-0008"]));
    const item = within(list()).getAllByRole("listitem")[0]!;
    expect(item.textContent).toContain("Replaced by REQ-0099, which is not in this product's list.");
    expect(within(item).queryAllByRole("button", { name: /REQ-0099/ })).toEqual([]);
  });

  it("says it is reading while the read is on its way", async () => {
    server.hold = true;
    await open();
    expect((await screen.findByRole("status")).textContent).toBe("Reading the requirements…");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("narrows by state, by who asked and by words, says how many it shows, and keeps them in the address", async () => {
    await open();
    await waitFor(() => expect(listed()).toHaveLength(4));
    fireEvent.change(screen.getByRole("combobox", { name: "State" }), { target: { value: "accepted" } });
    await waitFor(() => expect(listed()).toEqual(["REQ-0001", "REQ-0006"]));
    expect(count()).toBe("Showing 2 of 4 valid today");
    fireEvent.change(screen.getByRole("combobox", { name: "Asked by" }), { target: { value: "controller" } });
    await waitFor(() => expect(listed()).toEqual(["REQ-0006"]));
    expect(router.state.location.search).toEqual({ state: "accepted", by: "controller" });
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(listed()).toHaveLength(4));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "finance month" } });
    await waitFor(() => expect(listed()).toEqual(["REQ-0003"]));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "req-0004" } });
    await waitFor(() => expect(listed()).toEqual(["REQ-0004"]));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nothing has this" } });
    expect(await screen.findByText("No requirement valid today matches these filters.")).toBeTruthy();
    expect(count()).toBe("Showing 0 of 4 valid today");
  });

  it("offers each state and requester of the list it narrows, with how many hold it", async () => {
    await open();
    await waitFor(() => expect(listed()).toHaveLength(4));
    const options = (name: string) => within(screen.getByRole("combobox", { name })).getAllByRole("option").map((o) => o.textContent);
    expect(options("State")).toEqual(["Any state", "accepted (2)", "observed (1)", "proposed (1)"]);
    expect(options("Asked by")).toEqual(["Anyone", "controller (2)", "finance-lead (1)", "Not recorded (1)"]);
  });

  it("opens a requirement to where each of its cards is on the board, in the server's words", async () => {
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /REQ-0001/ }));
    const detail = await screen.findByRole("region", { name: "REQ-0001 in detail" });
    const card = within(detail).getByRole("link", { name: "#4" });
    expect(card.parentElement!.textContent).toContain(WORDS.stages.get("todo"));
    expect(within(detail).getByRole("link", { name: "#9" }).parentElement!.textContent).toContain(`${WORDS.stages.get("done")} · closed`);
    expect(detail.textContent).toContain("Export the audit trail — the review refused it · no acceptance criterion");
    // what the checks found is said once where it is the reason
    expect(detail.textContent).toMatch(/Mail the totals — the time ran out(?! ·)/);
    expect(detail.textContent).toContain("src/ledger/export.py");
    expect(router.state.location.search).toEqual({ open: 1 });
    // The card opens on the board, by its number.
    fireEvent.click(card);
    await screen.findByText("the board");
    expect(router.state.location.pathname).toBe("/p/harbour-ledger/board");
    expect(router.state.location.search).toEqual({ card: "4" });
  });

  it("says a board it could not read, and a requirement with no card, as two different things", async () => {
    await open("/p/harbour-ledger/product/requirements?open=4");
    expect(await screen.findByText("The board could not be read, so where its cards are is not known.")).toBeTruthy();
    cleanup();
    await open("/p/harbour-ledger/product/requirements?open=3");
    expect(await screen.findByText("No card on the board executes it yet.")).toBeTruthy();
  });

  it("says a product with nothing written down, and an archive with nothing in it", async () => {
    server.rows = [];
    await open();
    expect(await screen.findByText(/Nothing is written down for this product yet/)).toBeTruthy();
    cleanup();
    server.rows = ROWS.filter((r) => r.number <= 4);
    await open("/p/harbour-ledger/product/requirements?view=archived");
    expect(await screen.findByText("No requirement of this product was replaced or dropped.")).toBeTruthy();
  });
});

describe("an opened requirement", () => {
  const REQ1 = "/p/harbour-ledger/product/requirements?open=1";
  const detail = () => screen.findByRole("region", { name: "REQ-0001 in detail" });
  /** One part of what it says: its heading and what stands under it. */
  const part = async (title: string) => (await screen.findByRole("heading", { name: title, level: 2 })).parentElement!;

  it("is read by its number, only when it is opened", async () => {
    await open();
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(server.opened).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /REQ-0003/ }));
    await waitFor(() => expect(server.opened).toEqual(["3"]));
  });

  it("says why it is wanted, what must be true and whether it was delivered, and what is out of scope", async () => {
    server.whole.set(1, whole({
      number: 1,
      why: "Somebody copies `the ledger` by hand.",
      criteria: [{ text: "one row per line", met: true }, { text: "an empty week is a header", met: false }, { text: "a test covers both", met: null }],
      out_of_scope: ["any format but CSV"],
    }));
    await open(REQ1);
    expect((await part("Why")).querySelector("code")?.textContent).toBe("the ledger");
    const must = within(await part("What must be true")).getAllByRole("listitem").map((li) => li.textContent);
    expect(must).toEqual(["one row per lineDelivered", "an empty week is a headerOn a card, not delivered yet", "a test covers bothNo card carries it"]);
    expect((await part("Out of scope")).textContent).toContain("any format but CSV");
  });

  it("says each decision with its day and who took it, the questions open, and the ones answered apart", async () => {
    server.whole.set(1, whole({
      number: 1,
      decisions: [{ date: "2026-10-28", who: "controller, in the product room", text: "the whole file is refused" }, { date: "", who: "", text: "amounts are in euro" }],
      questions: ["Who may download it?"],
      answered_questions: ["Is it weekly? — answered on 2026-10-28: see the decision register"],
    }));
    await open(REQ1);
    const taken = within(await part("Decisions")).getAllByRole("listitem").map((li) => li.textContent);
    expect(taken).toEqual(["the whole file is refused2026-10-28 · controller, in the product room", "amounts are in eurono date recorded · nobody recorded as deciding it"]);
    expect((await part("Open questions")).textContent).toBe("Open questionsWho may download it?");
    expect((await part("Answered questions")).textContent).toContain("Is it weekly?");
  });

  it("says a part with nothing in it, and one the server did not send, as two different things", async () => {
    await open(REQ1);
    expect((await part("Decisions")).textContent).toContain("No decision is recorded.");
    expect((await part("Open questions")).textContent).toContain("No question is open.");
    expect((await part("Why")).textContent).toContain("No reason is written down.");
    expect(screen.queryByRole("heading", { name: "Answered questions" })).toBeNull();
    cleanup();
    server.whole.set(1, { number: 1, cards: [] });
    await open(REQ1);
    for (const title of ["Why", "What must be true", "Out of scope", "Open questions", "Decisions"]) {
      expect((await part(title)).textContent, title).toContain("The server did not send this part");
    }
    expect((await detail()).textContent).not.toMatch(/No decision is recorded|No question is open/);
  });

  it("says a read that failed as one, keeps its facts and its cards, and reads it again when asked", async () => {
    const { Unreachable } = await import("../../api/http");
    server.whole.set(1, new Unreachable(new Error("offline")));
    await open(REQ1);
    expect(await screen.findByText(/Its text, decisions and open questions could not be read — this is not evidence that it has none/)).toBeTruthy();
    expect(screen.queryByText("No decision is recorded.")).toBeNull();
    expect(within(await detail()).getByRole("link", { name: "#4" })).toBeTruthy();
    server.whole.set(1, whole({ number: 1, why: "The close starts from it." }));
    fireEvent.click(screen.getByRole("button", { name: "Read it again" }));
    expect(await screen.findByText("The close starts from it.")).toBeTruthy();
    expect(screen.queryByText(/could not be read/)).toBeNull();
  });

  it("says a refusal in the server's own sentence", async () => {
    const { Refusal } = await import("../../api/http");
    server.whole.set(1, new Refusal(404, { ok: false, message: "the product holds no requirement 1." }));
    await open(REQ1);
    expect(await screen.findByText("The server refused to read this requirement: the product holds no requirement 1.")).toBeTruthy();
  });

  it("says what the server could not read of it, and that delivery is then not known", async () => {
    const gap = "the board could not be read, so the cards and what they delivered are not known";
    server.whole.set(1, whole({ number: 1, criteria: [{ text: "one row per line", met: null }], cards: null, gaps: [gap] }));
    await open(REQ1);
    expect(await screen.findByText(`Part of this could not be read: ${gap}.`)).toBeTruthy();
    expect((await part("What must be true")).textContent).toContain("Not known: the board could not be read");
    expect(screen.getByText("The board could not be read, so where its cards are is not known.")).toBeTruthy();
  });

  it("names its cards by their titles and the documents its text cites", async () => {
    server.whole.set(1, whole({ number: 1, cards: [{ ref: "#4", title: "Weekly export", stage: "todo", closed: false }], documents: [{ id: "d1", name: "Closing the month" }] }));
    await open(REQ1);
    expect(await screen.findByText("Closing the month")).toBeTruthy();
    expect(within(await detail()).getByRole("link", { name: "#4" }).parentElement!.textContent).toBe(`#4 Weekly export · ${WORDS.stages.get("todo")}`);
  });

  it("is reading until the read answers, with its facts already there", async () => {
    server.whole.set(1, "never answers");
    await open(REQ1);
    expect(await screen.findByText("Reading what it says…")).toBeTruthy();
    expect((await detail()).textContent).toContain("finance-lead");
    expect(screen.queryByRole("heading", { name: "Decisions" })).toBeNull();
  });

  it("is read again with the list when the page is", async () => {
    await open(REQ1);
    await part("Decisions");
    expect(server.opened).toEqual(["1"]);
    fireEvent.click(screen.getByRole("button", { name: "Read again" }));
    await waitFor(() => expect(server.opened).toEqual(["1", "1"]));
  });
});

describe("a read with no list", () => {
  it("says a failure as one, never as an empty product", async () => {
    const { Unreachable } = await import("../../api/http");
    server.fail = new Unreachable(new Error("offline"));
    await open();
    const note = await screen.findByText(/The requirements could not be read — this is not evidence that there are none/);
    expect(note.textContent).toContain("the panel could not reach its API");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("says a refusal in the server's own sentence", async () => {
    const { Refusal } = await import("../../api/http");
    server.fail = new Refusal(409, { ok: false, message: "the product corpus could not be read." });
    await open();
    expect(await screen.findByText("The server refused to list the requirements: the product corpus could not be read.")).toBeTruthy();
  });

  it("reads again when asked", async () => {
    await open();
    await waitFor(() => expect(listed()).toHaveLength(4));
    const before = server.asked;
    fireEvent.click(screen.getByRole("button", { name: "Read again" }));
    await waitFor(() => expect(server.asked).toBe(before + 1));
  });
});
