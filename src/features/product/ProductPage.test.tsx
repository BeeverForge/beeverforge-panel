// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#49. A person moves between products from the top bar, so the
// conversation left open is each product's own.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext, type Words } from "../../api/words";
import { retryRead } from "../../app/queryClient";
import { useLive } from "../../live/status";
import { WORDS } from "../../testing/words";
import { useToasts } from "../../ui/toast";
import { ProductPage } from "./ProductPage";
import { mayDoAll } from "../../testing/mayDoAll";

type Row = { session: string; title: string; last: string; last_ts: string };
const room = vi.hoisted(() => ({
  sessions: [] as Row[],
  calls: [] as { name: string; params: Record<string, unknown> }[],
  refuse: "",
  turns: [] as { id: string; who: string; text: string; local?: boolean }[],
  notes: [] as { text: string; label?: string }[],
  asked: [] as string[],
  refused: {} as Record<string, string>,
  project: "",
  opened: [] as string[],
  // a read the test holds back until it says so, as a board's read is slow
  hold: {} as Record<string, Promise<void>>,
  presence: { state: "idle", ahead: 0 } as { state: string; ahead: number },
  reqs: [{ number: 7, title: "Export", status: "draft" }] as Record<string, unknown>[],
  findings: [] as Record<string, unknown>[],
  docs: {} as Record<string, unknown>,
  status: "",
}));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => {
    if (room.refused.documents) {
      const { Refusal } = await import("../../api/http");
      throw new Refusal(409, { ok: false, message: "the documents are not readable by this session" });
    }
    return room.docs;
  },
}));
vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, unknown> = {}) => {
    room.asked.push(name);
    await room.hold[name];
    room.calls.push({ name, params });
    if (room.refuse && name === "product_session_rename") {
      const { Refusal } = await import("../../api/http");
      throw new Refusal(409, { ok: false, message: room.refuse });
    }
    if (room.refused[name]) {
      const { Refusal } = await import("../../api/http");
      throw new Refusal(409, { ok: false, message: room.refused[name] });
    }
    return {
      ok: true,
      message: name === "product_triage" ? "Two cards wait for triage." : name === "product_status" ? room.status : "",
      data: name === "product_requirements" ? { requirements: room.reqs, findings: room.findings } : name === "product_sessions" ? { sessions: room.sessions } : name === "product_agenda" ? { items: [] } : {},
    };
  },
}));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: (project: string, shared: boolean, session: string) => {
    room.opened.push(`${project} ${shared ? "room" : session || "first"}`);
    return { turns: room.turns, presence: room.presence, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, note: (text: string, how: { label?: string } = {}) => room.notes.push({ text, label: how.label }), loadEarlier: () => {} };
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: room.project }),
}));

const open = (project: string, words: Words = WORDS) => {
  room.project = project;
  room.opened = [];
  room.asked = [];
  const client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: retryRead } } }));
  const tree = (
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={words}>
        <ProductPage />
      </WordsContext.Provider>
    </QueryClientProvider>
  );
  const view = render(tree);
  return { again: () => view.rerender(tree) };
};

beforeEach(() => {
  localStorage.clear();
  room.presence = { state: "idle", ahead: 0 };
  room.hold = {};
  room.sessions = [];
  room.calls = [];
  room.refuse = "";
  room.turns = [];
  room.notes = [];
  room.refused = {};
  room.reqs = [{ number: 7, title: "Export", status: "draft" }];
  room.findings = [];
  room.docs = {};
  room.status = "";
  localStorage.setItem("bf.prod.room", "0");
  Element.prototype.scrollTo = () => {};
});
afterEach(cleanup);

describe("the conversation a product was left on", () => {
  it("is opened for that product alone", () => {
    localStorage.setItem("bf.prod.session.borea", "s1");
    open("borea");
    expect(room.opened.at(-1)).toBe("borea s1");
    cleanup();
    open("ceres");
    expect(room.opened.at(-1)).toBe("ceres first");
  });

  it("is remembered under the product's own name", () => {
    localStorage.setItem("bf.prod.session.borea", "s1");
    open("ceres");
    expect(localStorage.getItem("bf.prod.session.ceres")).toBe("");
    expect(localStorage.getItem("bf.prod.session.borea")).toBe("s1");
  });
});

describe("a draft typed in a conversation", () => {
  it("is there again after switching to another conversation and back", () => {
    open("borea");
    const box = () => screen.getByLabelText("Message the product role") as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: "half a thought" } });
    fireEvent.input(box());
    fireEvent.click(screen.getByText("# Project room"));
    expect(box().value).toBe("");
    fireEvent.click(screen.getByText("Your first conversation"));
    expect(box().value).toBe("half a thought");
  });
});

describe("Ask on a requirement", () => {
  const box = () => screen.getByLabelText("Message the product role") as HTMLTextAreaElement;
  const ask = async () => fireEvent.click(await screen.findByRole("button", { name: "Ask" }));
  // The requirements are a view of the panel, opened from the conversation's head (#225).
  const requirements = () => fireEvent.click(screen.getByRole("button", { name: /^Requirements( \d|$)/ }));

  it("fills the box again when the page is opened a second time", async () => {
    open("ask-twice");
    requirements();
    await ask();
    await waitFor(() => expect(box().value).toBe("About requirement 7 (Export): "));
    fireEvent.change(box(), { target: { value: "" } });
    fireEvent.input(box());
    cleanup();
    // The view left open is opened again on the next visit.
    open("ask-twice");
    expect(screen.getByRole("button", { name: /^Requirements( \d|$)/ }).getAttribute("aria-pressed")).toBe("true");
    await ask();
    await waitFor(() => expect(box().value).toBe("About requirement 7 (Export): "));
  });

  it("counts as a draft that survives switching conversation and back", async () => {
    open("ask-draft");
    requirements();
    await ask();
    await waitFor(() => expect(box().value).toBe("About requirement 7 (Export): "));
    fireEvent.click(screen.getByText("# Project room"));
    expect(box().value).toBe("");
    fireEvent.click(screen.getByText("Your first conversation"));
    expect(box().value).toBe("About requirement 7 (Export): ");
  });
});

// BeeverForge/beeverforge-panel#371. A view opened again is read again (the core's page read a tab
// whenever it was opened), and shows what it held until the answer lands.
describe("a view opened again", () => {
  const view = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name: typeof name === "string" ? new RegExp(`^${name}( \\d|$)`) : name }));
  const reads = (name: string) => room.asked.filter((n) => n === name).length;

  it("is read again at once, never held for a few seconds", async () => {
    open("again-read");
    view("Requirements");
    await screen.findByRole("button", { name: "Ask" });
    expect(reads("product_requirements")).toBe(1);
    view("Cards");
    await waitFor(() => expect(reads("product_board")).toBe(1));
    // the second answer is held back, so what the view held is shown while it is on its way
    let land!: () => void;
    room.hold.product_requirements = new Promise<void>((r) => (land = r));
    view("Requirements");
    await waitFor(() => expect(reads("product_requirements")).toBe(2));
    expect(screen.getByRole("button", { name: "Ask" })).toBeTruthy();
    expect(screen.queryByText(/Reading/)).toBeNull();
    land();
  });

  // The browser run that found this: a view reopened while its read was still on its way joins that
  // read (one request, not two); once the answer has landed, reopening asks again, however soon.
  it("joins the read still on its way, and reads again once it has landed", async () => {
    let land!: () => void;
    room.hold.product_board = new Promise<void>((r) => (land = r));
    open("slow");
    view("Cards");
    await waitFor(() => expect(reads("product_board")).toBe(1));
    view("Requirements");
    view("Cards");
    await new Promise((r) => setTimeout(r, 30));
    expect(reads("product_board"), "a read on its way is joined, not asked twice").toBe(1);
    room.hold.product_board = Promise.resolve();
    land();
    await screen.findByText(/The board could not be read just now/);
    view("Requirements");
    view("Cards");
    await waitFor(() => expect(reads("product_board")).toBe(2));
    view("Requirements");
    view("Cards");
    await waitFor(() => expect(reads("product_board")).toBe(3));
  });

  // For you is a view like the others, with one difference: the room's count read is its first
  // opening's read, so opening it once asks nothing more (the spec: "read when the page opens and never
  // on a clock"); closed and opened again, it asks again each time (#371).
  it("reads again at For you's first opening when the room's count read has grown old", async () => {
    const now = Date.now();
    open("late-agenda");
    await waitFor(() => expect(reads("product_agenda")).toBe(1));
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 10 * 60_000);
    view(/^For you/);
    await waitFor(() => expect(reads("product_agenda")).toBe(2));
    clock.mockRestore();
  });

  it("takes the room's count read as For you's first opening, and reads again at each opening after it", async () => {
    open("one-agenda");
    await waitFor(() => expect(reads("product_agenda")).toBe(1));
    view(/^For you/);
    await screen.findByRole("complementary", { name: "For you" });
    await new Promise((r) => setTimeout(r, 50));
    expect(reads("product_agenda"), "the first opening asks nothing more").toBe(1);
    view("Requirements");
    view(/^For you/);
    await waitFor(() => expect(reads("product_agenda")).toBe(2));
    view("Requirements");
    view(/^For you/);
    await waitFor(() => expect(reads("product_agenda")).toBe(3));
  });
});

// BeeverForge/beeverforge-panel#102. The conversations' rail: search, the first conversation, rename.
describe("the conversations of one's own", () => {
  const FIRST = { session: "", title: "What does the export do?", last: "It writes a csv.", last_ts: "2026-12-01T10:00:00Z" };
  const OTHER = { session: "s2", title: "Month-end questions", last: "Who closes the books?", last_ts: "2026-12-02T10:00:00Z" };
  const rail = () => within(screen.getByRole("complementary", { name: "Conversations" }));
  const calls = (name: string) => room.calls.filter((c) => c.name === name);

  it("are searched by title and last line, and the first stays where it is", async () => {
    room.sessions = [FIRST, OTHER, { session: "s3", title: "Releases", last: "Friday at five", last_ts: "2026-12-03T10:00:00Z" }];
    open("search");
    await rail().findByText("Month-end questions");
    const box = rail().getByRole("searchbox", { name: "Search your conversations" });
    fireEvent.change(box, { target: { value: "books" } });
    expect(rail().queryByText("Releases")).toBeNull();
    expect(rail().getByText("Month-end questions")).toBeTruthy();
    expect(rail().getByText("What does the export do?")).toBeTruthy();
    fireEvent.change(box, { target: { value: "nothing like it" } });
    expect(rail().getByText("No conversation of yours matches.")).toBeTruthy();
    expect(rail().queryByText("Month-end questions")).toBeNull();
  });

  it("offers the first one its title, last line, rename and delete", async () => {
    room.sessions = [FIRST];
    open("first");
    expect(await rail().findByText("What does the export do?")).toBeTruthy();
    expect(rail().getByText(/It writes a csv\./)).toBeTruthy();
    expect(rail().queryByText("Your first conversation")).toBeNull();
    expect(rail().getByRole("button", { name: "Rename" })).toBeTruthy();
    expect(rail().getByRole("button", { name: "Delete" })).toBeTruthy();
  });

  it("deletes the first when the person confirms, naming no session", async () => {
    room.sessions = [FIRST];
    open("first-delete");
    await rail().findByText("What does the export do?");
    fireEvent.click(rail().getByRole("button", { name: "Delete" }));
    fireEvent.click(rail().getByRole("button", { name: "Delete conversation" }));
    await waitFor(() => expect(calls("product_session_delete")).toEqual([{ name: "product_session_delete", params: { project: "first-delete", session: "" } }]));
  });

  it("does not keep what was half typed in the first conversation once it is deleted", async () => {
    room.sessions = [FIRST];
    open("first-draft");
    await rail().findByText("What does the export do?");
    const box = () => screen.getByLabelText("Message the product role") as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: "half a thought" } });
    fireEvent.input(box());
    fireEvent.click(rail().getByRole("button", { name: "Delete" }));
    fireEvent.click(rail().getByRole("button", { name: "Delete conversation" }));
    await waitFor(() => expect(box().value).toBe(""));
    fireEvent.click(screen.getByText("# Project room"));
    fireEvent.click(rail().getByText("What does the export do?"));
    expect(box().value).toBe("");
  });

  it("leaves the room as it was when a conversation is deleted while the room is open", async () => {
    room.sessions = [FIRST];
    localStorage.setItem("bf.prod.room", "1");
    open("room-delete");
    await rail().findByText("What does the export do?");
    const box = () => screen.getByLabelText("Message the product role") as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: "to the room" } });
    fireEvent.input(box());
    const before = box();
    fireEvent.click(rail().getByRole("button", { name: "Delete" }));
    fireEvent.click(rail().getByRole("button", { name: "Delete conversation" }));
    await waitFor(() => expect(calls("product_session_delete")).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 30));
    // the room's own box, not one opened again (that would restore the draft and hide the difference)
    expect(box()).toBe(before);
    expect(box().value).toBe("to the room");
    expect(room.opened.at(-1)).toBe("room-delete room");
  });

  // BeeverForge/beeverforge-panel#449. The room is open and the private conversation kept beside it
  // is deleted: the kept one is forgotten, so the room and the dock do not open the erased id again.
  it("forgets the conversation kept beside the room once it is deleted from the room", async () => {
    room.sessions = [FIRST, OTHER];
    localStorage.setItem("bf.prod.room", "1");
    localStorage.setItem("bf.prod.session.kept-delete", "s2");
    open("kept-delete");
    const row = (await rail().findByText("Month-end questions")).closest("div") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Delete" }));
    fireEvent.click(within(row).getByRole("button", { name: "Delete conversation" }));
    await waitFor(() => expect(calls("product_session_delete")).toEqual([{ name: "product_session_delete", params: { project: "kept-delete", session: "s2" } }]));
    await waitFor(() => expect(localStorage.getItem("bf.prod.session.kept-delete")).toBe(""));
    // the room stays as it was; the next visit to one's own opens the first conversation, not the erased one
    expect(room.opened.at(-1)).toBe("kept-delete room");
    cleanup();
    localStorage.setItem("bf.prod.room", "0");
    open("kept-delete");
    expect(room.opened.at(-1)).toBe("kept-delete first");
  });

  it("names a first conversation with no title, when asking to delete it, as its row does", async () => {
    room.sessions = [{ ...FIRST, title: "" }];
    open("first-untitled");
    // the listed row, untitled, offers Delete; the row drawn before the list is read does not
    fireEvent.click(await rail().findByRole("button", { name: "Delete" }));
    expect(rail().getByText("Your first conversation")).toBeTruthy();
    const question = rail().getByRole("group", { name: "Delete “Your first conversation”?" });
    expect(question.textContent).toMatch(/is erased.*stays/);
    fireEvent.click(within(question).getByRole("button", { name: "Keep it" }));
    expect(rail().queryByRole("group")).toBeNull();
    expect(calls("product_session_delete")).toEqual([]);
  });

  it("does not save a name left as it was, and saves a changed one", async () => {
    room.sessions = [FIRST];
    open("rename");
    await rail().findByText("What does the export do?");
    fireEvent.click(rail().getByRole("button", { name: "Rename" }));
    const box = rail().getByLabelText("Conversation name");
    fireEvent.blur(box);
    expect(calls("product_session_rename")).toEqual([]);
    fireEvent.click(rail().getByRole("button", { name: "Rename" }));
    const again = rail().getByLabelText("Conversation name");
    fireEvent.change(again, { target: { value: "Export" } });
    fireEvent.blur(again);
    await waitFor(() => expect(calls("product_session_rename")).toEqual([{ name: "product_session_rename", params: { project: "rename", session: "", title: "Export" } }]));
  });

  it("says why a rename was refused", async () => {
    room.sessions = [OTHER];
    room.refuse = "a conversation is not renamed while it is answered";
    open("refused");
    await rail().findByText("Month-end questions");
    fireEvent.click(rail().getByRole("button", { name: "Rename" }));
    const box = rail().getByLabelText("Conversation name");
    fireEvent.change(box, { target: { value: "Other" } });
    fireEvent.blur(box);
    await waitFor(() => expect(useToasts.getState().toasts.map((x) => x.body)).toContain("a conversation is not renamed while it is answered"));
  });

  it("names the first conversation in the head by its title", async () => {
    room.sessions = [FIRST];
    open("head");
    expect(await screen.findByRole("heading", { name: "What does the export do?" })).toBeTruthy();
  });
});

// BeeverForge/beeverforge-panel#97. The room does not go stale, and does not hide a failed read.
describe("a reply of the role", () => {
  const reads = (name: string) => room.asked.filter((n) => n === name).length;

  it("reads again what waits on the person, the cards and the conversations", async () => {
    room.turns = [{ id: "a1", who: "agent", text: "earlier" }];
    const view = open("reply");
    await waitFor(() => expect(reads("product_sessions")).toBe(1));
    // the history read as the conversation opens is no reply
    expect(reads("product_agenda")).toBe(1);
    room.turns = [...room.turns, { id: "a2", who: "agent", text: "done" }];
    view.again();
    await waitFor(() => expect(reads("product_sessions")).toBe(2));
    await waitFor(() => expect(reads("product_agenda")).toBe(2));
  });

  it("is not told twice, and a line the page drew itself is no reply", async () => {
    room.turns = [{ id: "a1", who: "agent", text: "earlier" }];
    const view = open("reply-once");
    await waitFor(() => expect(reads("product_sessions")).toBe(1));
    room.turns = [...room.turns, { id: "n1", who: "agent", text: "Done.", local: true }];
    view.again();
    view.again();
    await new Promise((r) => setTimeout(r, 30));
    expect(reads("product_sessions")).toBe(1);
  });
});

describe("a read the server refused", () => {
  it("says the server's sentence for the conversations", async () => {
    room.refused.product_sessions = "the product role is not set up for this project";
    open("refused-sessions");
    expect(await screen.findByText(/the product role is not set up for this project/)).toBeTruthy();
  });

  it("says the server's sentence for what waits on the person", async () => {
    room.refused.product_agenda = "the agenda is not readable by this session";
    open("refused-agenda");
    fireEvent.click(screen.getByRole("button", { name: /^For you/ }));
    expect(await screen.findByText(/the agenda is not readable by this session/)).toBeTruthy();
  });

  it("says the server's sentence for the status", async () => {
    room.refused.product_status = "the product's documents could not be counted";
    open("refused-status");
    fireEvent.click(screen.getByRole("button", { name: "Requirements" }));
    expect(await screen.findByText(/the product's documents could not be counted/)).toBeTruthy();
  });

  it("says the server's sentence for the cards", async () => {
    room.refused.product_board = "the board is not readable by this session";
    open("refused-board");
    fireEvent.click(screen.getByRole("button", { name: "Cards" }));
    expect(await screen.findByText(/the board is not readable by this session/)).toBeTruthy();
    expect(screen.queryByText(/The board could not be read just now/)).toBeNull();
  });
});

describe("the report of the board", () => {
  it("is a line of the conversation, not a toast that leaves", async () => {
    open("report");
    fireEvent.click(screen.getByRole("button", { name: "Cards" }));
    fireEvent.click(await screen.findByRole("button", { name: "Triage the board" }));
    await waitFor(() => expect(room.notes).toEqual([{ text: "Two cards wait for triage.", label: "Triage" }]));
  });

  // BeeverForge/beeverforge-panel#450. On a phone the Cards view is a sheet over the conversation the
  // report is said in: the sheet closes as the line lands, and the focus goes back to its switch.
  describe("asked for on a phone", () => {
    const matchMedia = window.matchMedia;
    const fitTo = (width: number) => {
      window.matchMedia = ((query: string) => {
        const min = /min-width:\s*(\d+)px/.exec(query);
        const max = /max-width:\s*(\d+)px/.exec(query);
        const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
        return { matches, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false };
      }) as typeof window.matchMedia;
    };
    afterEach(() => {
      window.matchMedia = matchMedia;
    });
    const cardsSheet = () => screen.queryByRole("complementary", { name: "Cards" });
    const cardsSwitch = () => screen.getByRole("button", { name: /^Cards( \d|$)/ });

    it("closes the Cards sheet as the report lands, so the line is seen", async () => {
      fitTo(390);
      open("report-phone");
      fireEvent.click(cardsSwitch());
      expect(screen.getByRole("region", { name: "Conversation" }).hasAttribute("data-covered")).toBe(true);
      fireEvent.click(await screen.findByRole("button", { name: "Triage the board" }));
      await waitFor(() => expect(room.notes).toEqual([{ text: "Two cards wait for triage.", label: "Triage" }]));
      await waitFor(() => expect(cardsSheet()).toBeNull());
      expect(screen.getByRole("region", { name: "Conversation" }).hasAttribute("data-covered")).toBe(false);
      await waitFor(() => expect(document.activeElement).toBe(cardsSwitch()));
    });

    it("keeps the Cards view open beside the conversation at a wider fit", async () => {
      fitTo(1600);
      open("report-wide");
      fireEvent.click(cardsSwitch());
      fireEvent.click(await screen.findByRole("button", { name: "What is waiting on me" }));
      await waitFor(() => expect(room.notes).toHaveLength(1));
      await new Promise((r) => setTimeout(r, 30));
      expect(cardsSheet()).toBeTruthy();
    });
  });
});

// BeeverForge/beeverforge-panel#265. The row a breakdown is retried from says what the last one left
// out, from the core's `filed` (not the `unfiled` it no longer sends).
describe("what the last breakdown left out, on the requirement's row", () => {
  const LEFT = [
    { front: "Export the audit trail", why: "the review refused the card" },
    { front: "", why: "" },
  ];
  const rows = async () => {
    open("left-out");
    fireEvent.click(screen.getByRole("button", { name: /^Requirements( \d|$)/ }));
    return (await screen.findAllByRole("listitem"))[0]!;
  };

  it("says how many fronts, beside the retry, and each one's title and cause a click away", async () => {
    room.reqs = [{ number: 7, title: "Export", status: "accepted", filed: { cards: [], not_filed: 2, left_out: LEFT } }];
    const row = await rows();
    expect(within(row).getByText(/2 not filed by the last breakdown/)).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Break down…" })).toBeTruthy();
    const why = row.querySelector("details")!;
    expect(why.open).toBe(false);
    expect(within(why).getByText("Export the audit trail —")).toBeTruthy();
    expect(why.textContent).toContain("the review refused the card");
    expect(why.textContent).toContain("no short reason was recorded");
  });

  it("says nothing of it when none was left out", async () => {
    room.reqs = [{ number: 7, title: "Export", status: "accepted", filed: { cards: [], not_filed: 0, left_out: [] } }];
    const row = await rows();
    expect(within(row).getByRole("button", { name: "Break down…" })).toBeTruthy();
    expect(row.textContent).not.toMatch(/not filed/);
    expect(row.querySelector("details")).toBeNull();
  });

  it("says nothing of it when the row carries no `filed`", async () => {
    room.reqs = [{ number: 7, title: "Export", status: "accepted" }];
    const row = await rows();
    expect(row.textContent).not.toMatch(/not filed/);
  });
});

// BeeverForge/beeverforge-panel#102 (the requirements' part): counts on the views, the findings, and what
// accepting will do.
describe("the requirements of the product", () => {
  const view = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("say how many are written down on their button, and how many documents were read and not", async () => {
    room.reqs = [{ number: 1, title: "A", status: "accepted" }, { number: 2, title: "B", status: "proposed" }];
    room.docs = {
      checked_at: "2026-12-01T10:00:00Z",
      documents: [{ path: "a.md" }, { path: "requirements/0001.md" }],
      documents_internal: [{ path: "b.md" }],
      unreadable: [{ path: "c.pdf", reason: "protected" }],
    };
    open("counts");
    await waitFor(() => expect(screen.getByRole("button", { name: /^Requirements( \d|$)/ }).getAttribute("title")).toBe("Requirements: 2 written down"));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Documents( \d|$)/ }).getAttribute("title")).toBe("Documents: 2 read, 1 could not be read"));
  });

  it("say no count for a read the server refused, never 0", async () => {
    room.refused.product_requirements = "the requirements are not readable by this session";
    room.refused.documents = "the documents are not readable by this session";
    open("no-counts");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("button", { name: /^Requirements( \d|$)/ }).getAttribute("title")).toBe("Requirements");
    expect(screen.getByRole("button", { name: /^Documents( \d|$)/ }).getAttribute("title")).toBe("Documents");
  });

  it("say no count for documents the server has not read yet", async () => {
    room.docs = {};
    open("not-read");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("button", { name: /^Documents( \d|$)/ }).getAttribute("title")).toBe("Documents");
  });

  // jsdom lays out no container query, so the narrow head is pinned in the stylesheet: the words and the
  // count it stops drawing are clipped, never display:none, which would take them out of the name (the
  // browser suite found Requirements nameless in a narrow head).
  it("keep the name of a button whose words the narrow head stops drawing", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("src/features/product/product.module.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const narrow = css.slice(css.indexOf("@container chat (max-width: 820px)"));
    const rule = narrow.slice(0, narrow.indexOf("}", narrow.indexOf("{", narrow.indexOf(".pbtn:not(.forYou) .lbl"))) + 1);
    expect(rule).toContain(".pbtn:not(.forYou) .lbl");
    expect(rule).not.toMatch(/display:\s*none/);
    expect(rule).toMatch(/clip-path:/);
  });

  it("name the button by what is seen, count included, and the words after it", async () => {
    room.reqs = [{ number: 1, title: "A", status: "accepted" }];
    room.docs = { checked_at: "2026-12-01T10:00:00Z", documents: [{ path: "a.md" }], unreadable: [{ path: "c.pdf" }] };
    open("names");
    expect(await screen.findByRole("button", { name: "Requirements 1 written down" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Documents 1 read, 1 could not be read" })).toBeTruthy();
  });

  it("list the findings as the server said them, level, message and path", async () => {
    room.findings = [{ level: "warning", message: "REQ-0003 contradicts REQ-0001", path: "requirements/0003.md" }];
    open("findings");
    view("Requirements");
    expect(await screen.findByText(/REQ-0003 contradicts REQ-0001/)).toBeTruthy();
    expect(screen.getByText(/requirements\/0003\.md/)).toBeTruthy();
    expect(screen.getByText("warning")).toBeTruthy();
  });

  it("list the findings even when nothing is written down", async () => {
    room.reqs = [];
    room.findings = [{ level: "error", message: "the folder is unreadable" }];
    open("findings-empty");
    view("Requirements");
    expect(await screen.findByText(/the folder is unreadable/)).toBeTruthy();
    expect(screen.getByText(/Nothing is written down yet/)).toBeTruthy();
  });

  it("say nothing of findings when there are none", async () => {
    open("no-findings");
    view("Requirements");
    await screen.findByRole("button", { name: "Ask" });
    expect(screen.queryByRole("list", { name: "Findings" })).toBeNull();
  });

  it("tell a requirement read from the code that accepting files no work, and any other that it does", async () => {
    room.reqs = [
      { number: 7, title: "Export", status: "observed", came_from_the_code: true },
      { number: 8, title: "Mail", status: "proposed" },
    ];
    open("accept-words");
    view("Requirements");
    const accepts = await screen.findAllByRole("button", { name: "Accept" });
    fireEvent.click(accepts[0]!);
    fireEvent.click(accepts[1]!);
    // both questions are open: one asked in place stays until it is answered or withdrawn
    const said = (n: number) => screen.getByRole("group", { name: `Accept requirement ${n}?` }).textContent!;
    expect(said(7)).toMatch(/no work is filed/);
    expect(said(8)).toMatch(/work is filed onto the board/);
    expect(said(8)).not.toMatch(/no work is filed/);
    expect(room.asked).not.toContain("product_accept");
  });
});

// BeeverForge/beeverforge-panel#370. What each status means and allows is the server's
// (`requirement_statuses` of the vocabulary); the row draws its buttons and the legend from it, and
// has no rule of its own for a status.
describe("what each requirement status allows, as the vocabulary says it", () => {
  const ASK = "Ask";
  const BREAK = "Break down\u2026";
  const ACCEPT = "Accept";
  const DROP = "Drop";
  const rowOf = async (title: string) => {
    fireEvent.click(screen.getByRole("button", { name: /^Requirements( \d|$)/ }));
    return (await screen.findByText(title)).closest("li")!;
  };
  const shown = (row: HTMLElement) => within(row).getAllByRole("button").map((b) => b.textContent);

  it.each([
    ["proposed", [ASK, ACCEPT, DROP]],
    ["observed", [ASK, ACCEPT, DROP]],
    ["accepted", [ASK, BREAK, DROP]],
    ["superseded", [ASK]],
    ["dropped", [ASK]],
  ])("offers a %s requirement only %j", async (status, buttons) => {
    room.reqs = [{ number: 7, title: "Export", status }];
    open("by-status");
    expect(shown(await rowOf("Export"))).toEqual(buttons);
  });

  it("offers a status the vocabulary does not name only Ask", async () => {
    room.reqs = [{ number: 7, title: "Export", status: "archived" }];
    open("unknown-status");
    expect(shown(await rowOf("Export"))).toEqual([ASK]);
  });

  it("offers what the vocabulary says, and has no rule of its own for a status", async () => {
    const said = { meaning: "waiting on the legal review", allows: "Accept", acts: ["product_accept"] };
    const words = { ...WORDS, requirementStatuses: new Map([...WORDS.requirementStatuses, ["superseded", said]]) };
    room.reqs = [{ number: 7, title: "Export", status: "superseded" }];
    open("own-words", words);
    expect(shown(await rowOf("Export"))).toEqual([ASK, ACCEPT]);
  });

  it("draws a legend of every status the vocabulary names, each with what it means and allows", async () => {
    open("legend");
    fireEvent.click(screen.getByRole("button", { name: /^Requirements( \d|$)/ }));
    const legend = await screen.findByLabelText("What each status means and allows");
    const entries = [...legend.querySelectorAll("div")];
    expect(entries.map((e) => e.querySelector("dt")!.textContent)).toEqual([...WORDS.requirementStatuses.keys()]);
    for (const [status, w] of WORDS.requirementStatuses) {
      const entry = entries.find((e) => e.querySelector("dt")!.textContent === status)!;
      expect(entry.textContent).toContain(w.meaning);
      expect(entry.textContent).toContain(`Allows: ${w.allows}`);
    }
  });

  it("says what its cards are, in the server's words for the stage of each column", async () => {
    room.reqs = [
      {
        number: 7,
        title: "Export",
        status: "accepted",
        filed: {
          cards: [
            { ref: "#4", stage: "in_progress", closed: false },
            { ref: "#5", stage: "todo", closed: false },
            { ref: "#6", stage: "done", closed: true },
            { ref: "#8", stage: "paused", closed: false },
          ],
          not_filed: 0,
          left_out: [],
        },
      },
    ];
    open("cards");
    const text = (await rowOf("Export")).textContent!;
    expect(text).toContain(`4 cards: #4 (${WORDS.stages.get("in_progress")}); #5 (${WORDS.stages.get("todo")}); #6 closed; #8 (paused)`);
  });

  it("says a board it could not read, never no card", async () => {
    room.reqs = [{ number: 7, title: "Export", status: "accepted", filed: { cards: null, not_filed: 0, left_out: [] } }];
    open("no-board");
    expect((await rowOf("Export")).textContent).toContain("The board could not be read, so where its cards are is not known.");
  });

  it("says nothing of cards for a row with none", async () => {
    room.reqs = [{ number: 7, title: "Export", status: "accepted", filed: { cards: [], not_filed: 0, left_out: [] } }];
    open("no-cards");
    expect((await rowOf("Export")).textContent).not.toMatch(/card/);
  });

  it("offers to file what is missing only where the vocabulary allows a breakdown", async () => {
    const left = { cards: [], not_filed: 1, left_out: [{ front: "Audit", why: "no criterion" }] };
    room.reqs = [
      { number: 7, title: "Export", status: "accepted", filed: left },
      { number: 8, title: "Mail", status: "proposed", filed: left },
    ];
    open("retry");
    const accepted = await rowOf("Export");
    expect(accepted.textContent).toContain("files what is missing");
    expect(screen.getByText("Mail").closest("li")!.textContent).not.toContain("files what is missing");
  });

  it("says what the checks found beside a front's reason, where it differs, and not twice", async () => {
    room.reqs = [
      {
        number: 7,
        title: "Export",
        status: "accepted",
        filed: {
          cards: [],
          not_filed: 3,
          left_out: [
            { front: "Audit", why: "the review refused the card", found: "no acceptance criterion" },
            { front: "Mail", why: "the time ran out", found: "the time ran out" },
            { front: "Chart", why: "", found: "" },
          ],
        },
      },
    ];
    open("found");
    const why = (await rowOf("Export")).querySelector("details")!;
    const lines = [...why.querySelectorAll("li")].map((l) => l.textContent);
    expect(lines[0]).toContain("the review refused the card \u00b7 no acceptance criterion");
    expect(lines[1]).toMatch(/the time ran out$/);
    expect(lines[1]).not.toContain("\u00b7");
    expect(lines[2]).not.toContain("\u00b7");
  });

  it("says in the head the agreements a revision carried, beside the promise count, as the server wrote it", async () => {
    room.status = "4 requirements written down: **1** counting as a promise; **1** agreement waiting to be confirmed again on its revision.";
    open("head");
    fireEvent.click(screen.getByRole("button", { name: /^Requirements( \d|$)/ }));
    const head = await screen.findByText(/agreement waiting to be confirmed again on its revision/);
    expect(head.textContent).toContain("1 counting as a promise; 1 agreement waiting to be confirmed again on its revision");
  });
});

// The head of the conversation says what the session is when the server ended it, in the server's
// own words, and not the role's presence or "reconnecting" for good.
describe("the head of the conversation when the session ended", () => {
  // The head names the conversation open (#225): here the person's first.
  const head = () => screen.getByRole("heading", { name: "Your first conversation" }).parentElement!;
  afterEach(() => useLive.getState().set({ product: "connecting", productEnded: null }));

  it("says signed out when the server said the session was", () => {
    room.presence = { state: "connecting", ahead: 0 };
    useLive.getState().set({ product: "ended", productEnded: { why: "signed_out", detail: "" } });
    open("signed-out");
    expect(within(head()).getByRole("status").textContent).toBe("signed out");
  });

  it("says the server's other reason as that, never as signed out", () => {
    room.presence = { state: "connecting", ahead: 0 };
    useLive.getState().set({ product: "ended", productEnded: { why: "not_allowed", detail: "" } });
    open("not-allowed");
    expect(within(head()).getByRole("status").textContent).toBe("not allowed");
  });

  it("says offline once the page has run out of attempts, not that it is reconnecting", () => {
    room.presence = { state: "connecting", ahead: 0 };
    useLive.getState().set({ product: "offline" });
    open("offline");
    expect(within(head()).getByRole("status").textContent).toBe("offline");
  });

  it("says the role's own presence while the session stands", () => {
    room.presence = { state: "connecting", ahead: 0 };
    useLive.getState().set({ product: "reconnecting" });
    open("reconnecting");
    expect(within(head()).getByRole("status").textContent).toBe("connecting…");
    cleanup();
    room.presence = { state: "idle", ahead: 0 };
    useLive.getState().set({ product: "live" });
    open("live");
    expect(within(head()).getByRole("status").textContent).toBe("");
  });

  it("stops saying it once the page is live again", () => {
    room.presence = { state: "idle", ahead: 0 };
    useLive.getState().set({ product: "ended", productEnded: { why: "signed_out", detail: "" } });
    open("again");
    expect(within(head()).getByRole("status").textContent).toBe("signed out");
    act(() => useLive.getState().set({ product: "live", productEnded: null }));
    expect(within(head()).getByRole("status").textContent).toBe("");
  });
});

describe("the typing bubble", () => {
  const bubble = () => screen.queryByLabelText("Nina is answering") ?? document.querySelector("[aria-label$='is answering']");
  it("is not drawn while the person is queued behind someone", () => {
    room.presence = { state: "thinking", ahead: 2 };
    open("queued");
    expect(bubble()).toBeNull();
  });
  it("is drawn once the role is answering this person", () => {
    room.presence = { state: "answering", ahead: 0 };
    open("answered");
    expect(bubble()).not.toBeNull();
  });
});
