// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#73. A person opens a card in the product room and acts on it there:
// close or remove it with a reason (`product_withdraw_card`), accept the change they tried bound to
// the head shown (`product_accept_change`), send it back for another pass with its criteria only
// where they may be corrected (`product_adjust`), and queue it after the server's question about
// spending (`product_promote`). A control not offered shows the server's sentence; each outcome
// stays on the card; an empty board says so. The page is the real one, opened on its Cards view;
// the server is a stand-in with the shapes of `catalog._product_board` and the module's views.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomCard } from "./ProductCard";
import { ProductPage } from "./ProductPage";

const server = vi.hoisted(() => ({
  list: [] as unknown[] | null,
  cards: {} as Record<string, unknown>,
  calls: [] as { name: string; params: Record<string, unknown> }[],
  /** A row's refusal, by action. */
  refuse: {} as Record<string, string>,
  /** What a row does to the card it was pressed on, by action. */
  after: {} as Record<string, () => void>,
  /** A refused press leaves a card the next read cannot find. */
  lose: false,
  /** The server says of every act that this person may not do it. */
  refusesAll: false,
  /** It refuses closing and removing alone, on these cards: it answers of each card. */
  keeps: [] as string[],
}));

const ROWS = ["product_withdraw_card", "product_accept_change", "product_adjust", "product_promote", "product_resume_parked"];
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    if (!server.refusesAll && !server.keeps.length) return {};
    if (path === "/api/v1/version") return { version: "1", reads: ["may", "may_card"] };
    if (path.startsWith("/api/v1/may")) {
      const card = new URL(path, "http://panel.invalid").searchParams.get("card") ?? "";
      const kept = (name: string) => name === "product_withdraw_card" && server.keeps.includes(card);
      return { actions: Object.fromEntries([...ROWS, "product_say"].map((name) => [name, server.refusesAll || kept(name) ? { allowed: false, why: "ask somebody who holds the role" } : { allowed: true, per_card: name === "product_withdraw_card" }])) };
    }
    return {};
  },
}));
vi.mock("../../api/actions", async () => {
  const { Refusal } = await import("../../api/http");
  return {
    act: async (name: string, params: Record<string, unknown>) => {
      if (name === "product_board") {
        const card = params.card ? (server.cards[String(params.card)] ?? { ref: String(params.card), readable: false }) : null;
        return { ok: true, message: server.list === null ? "I could not read the board just now." : "the board", data: { cards: server.list, card } };
      }
      if (ROWS.includes(name)) {
        server.calls.push({ name, params });
        if (server.refuse[name]) {
          if (server.lose) server.cards = {};
          throw new Refusal(409, { ok: false, detail: server.refuse[name] });
        }
        server.after[name]?.();
        return { ok: true, message: `${name} said it was done` };
      }
      // What waits for the person, counted in the conversation's head (#225): nothing, as the core
      // lists it, so no read of it is said to have failed.
      if (name === "product_agenda") return { ok: true, message: "", data: { items: [] } };
      return { ok: true, message: "", data: {} };
    },
  };
});
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ turns: [], presence: { state: "idle" }, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

const WORDS = {
  close: "Close card",
  remove: "Remove from the board",
  ask_close: "Closing #7 tells the product role it is not wanted.",
  ask_remove: "Removing #7 takes it off the board for good.",
  reason: "Why? (one line)",
  confirm: "Confirm",
  cancel: "Cancel",
  note: "Closing or removing a card goes through the product role.",
};
const CARD: RoomCard = {
  ref: "7",
  readable: true,
  title: "Export the weekly report",
  body: "## Objective\nFinance downloads the week as a CSV.",
  state: "open",
  open: true,
  column: "Backlog",
  owed: "The product role owes you an answer on #7 by Friday.",
  started: false,
  removes: true,
  words: WORDS,
  queue: { offered: true, words: { queue: "Queue it (To Do)", ask: "Putting #7 in To Do starts the work, and that spends money." } },
};
const STARTED: RoomCard = {
  ...CARD,
  column: "In Review",
  started: true,
  queue: undefined,
  accept: { offered: true, head: "abc1234", words: { note: "You tried the change in its preview.", accept: "This is it — accept" } },
  adjust: { offered: true, corrects: false, criteria: ["the CSV has a header"], words: { note: "One pass left.", adjust: "Send back for another pass", ask: "What is still wrong?", instruction: "What is still wrong", criteria: "What it must meet", send: "Send", cancel: "Cancel" } },
};

let client: QueryClient;
function open() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  localStorage.setItem("bf.prod.room", "0");
  // The room opens on the view left open: its Cards (#225).
  localStorage.setItem("bf.prod.panel", "cards");
  render(
    <QueryClientProvider client={client}>
      <ProductPage />
    </QueryClientProvider>,
  );
}
async function openCard(card: RoomCard) {
  server.list = [{ ref: card.ref, title: card.title, column: card.column }];
  server.cards = { [card.ref!]: card };
  open();
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`#${card.ref} ${card.title}`) }));
  return screen.findByRole("article");
}
const sent = (name: string) => server.calls.filter((c) => c.name === name).map((c) => c.params);
/** The row's sentence, kept on the card as its status. */
const said = async (text: string) => {
  const it = await screen.findByText(text);
  expect(it.getAttribute("role")).toBe("status");
  return it;
};

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollTo = () => {};
  server.list = [];
  server.cards = {};
  server.calls = [];
  server.refuse = {};
  server.after = {};
  server.lose = false;
  server.refusesAll = false;
  server.keeps = [];
});
afterEach(cleanup);

describe("the cards", () => {
  it("say so when the board is empty", async () => {
    open();
    expect(await screen.findByText("No open cards.")).toBeTruthy();
  });

  it("say so when the board could not be read", async () => {
    server.list = null;
    open();
    expect(await screen.findByText("I could not read the board just now.")).toBeTruthy();
  });
});

describe("a card opened in the room", () => {
  // Whether this person may queue the card, accept its change or send it back the core has already worked out in
  // the view it hands over, of the card and the person both: what it says of a person and a project (#335) is not
  // laid over it a second time. Of closing and removing the view says what the card allows and not who may, so
  // those two alone go with what the server says of the person.
  it.each([
    ["not started", CARD, ["Close card", "Remove from the board", "Queue it (To Do)"]],
    ["in review", STARTED, ["Close card", "This is it — accept", "Send back for another pass"]],
    ["with nothing offered to this person", { ...STARTED, accept: { offered: false, note: "Ana tries it." }, adjust: { offered: false, note: "Ana sends it back." } }, ["Close card"]],
    ["closed", { ...CARD, state: "closed", open: false }, []],
  ])("%s, has the controls its own view offers, and those alone; closing and removing it only for who may", async (_which, view, names) => {
    const controls = (card: HTMLElement) => within(card).queryAllByRole("button").map((b) => b.textContent).filter((name) => name !== "All cards");
    const usual = controls(await openCard(view as RoomCard));
    expect([...usual].sort()).toEqual([...names].sort());
    cleanup();
    server.refusesAll = true;
    const card = await openCard(view as RoomCard);
    await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>("Message the product role").getAttribute("aria-describedby")).toBeTruthy());
    expect(controls(card)).toEqual(usual.filter((name) => !/^(Close|Remove)/.test(name ?? "")));
    expect(within(card).queryByText(WORDS.note)).toBeNull();
  });

  it("shows its title, column, text and what is owed, and goes back to the list", async () => {
    const card = await openCard(CARD);
    expect(within(card).getByRole("heading", { name: "#7 Export the weekly report" })).toBeTruthy();
    expect(within(card).getByText("Backlog")).toBeTruthy();
    expect(within(card).getByText("Finance downloads the week as a CSV.")).toBeTruthy();
    expect(within(card).getByText(CARD.owed!)).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "All cards" }));
    expect(await screen.findByRole("button", { name: /#7 Export the weekly report/ })).toBeTruthy();
  });

  it("says it is closed, and offers nothing", async () => {
    const card = await openCard({ ...CARD, state: "closed", open: false });
    expect(within(card).getByText("Backlog · closed")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Close card" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Queue it (To Do)" })).toBeNull();
  });

  it("says it could not be read", async () => {
    server.list = [{ ref: "9", title: "Gone", column: "" }];
    open();
    fireEvent.click(await screen.findByRole("button", { name: /#9 Gone/ }));
    expect(await screen.findByText(/^This card could not be read\./)).toBeTruthy();
  });
});

describe("closing and removing", () => {
  it("closes with a reason through the product role, and the outcome stays on the card", async () => {
    const card = await openCard(CARD);
    fireEvent.click(within(card).getByRole("button", { name: "Close card" }));
    expect(within(card).getByText(WORDS.ask_close)).toBeTruthy();
    fireEvent.change(within(card).getByLabelText("Why? (one line)"), { target: { value: " not needed after all " } });
    fireEvent.click(within(card).getByRole("button", { name: "Confirm" }));
    await said("product_withdraw_card said it was done");
    expect(sent("product_withdraw_card")).toEqual([{ project: "borea", number: "7", reason: "not needed after all", remove: false }]);
  });

  it("removes with a reason, and a removed card says what the row said, not that it could not be read", async () => {
    server.after.product_withdraw_card = () => delete server.cards["7"];
    const card = await openCard(CARD);
    fireEvent.click(within(card).getByRole("button", { name: "Remove from the board" }));
    expect(within(card).getByText(WORDS.ask_remove)).toBeTruthy();
    fireEvent.change(within(card).getByLabelText("Why? (one line)"), { target: { value: "a duplicate of #3" } });
    fireEvent.click(within(card).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.queryByRole("article")).toBeNull());
    await said("product_withdraw_card said it was done");
    expect(screen.queryByText(/could not be read/)).toBeNull();
    expect(sent("product_withdraw_card")).toEqual([{ project: "borea", number: "7", reason: "a duplicate of #3", remove: true }]);
  });

  it("is offered by what the server says of this card, not of another", async () => {
    server.keeps = ["9"];
    const card = await openCard(CARD);
    expect(await within(card).findByRole("button", { name: "Close card" })).toBeTruthy();
    cleanup();
    server.keeps = ["7"];
    const kept = await openCard(CARD);
    // Another control of the card is there, and the server has answered of the person and of the card.
    await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>("Message the product role").readOnly).toBe(false));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(within(kept).getByRole("button", { name: "Queue it (To Do)" })).toBeTruthy();
    expect(within(kept).queryByRole("button", { name: /^(Close|Remove)/ })).toBeNull();
  });

  it("is asked no more once it stops being theirs, and does not ask again by itself", async () => {
    server.keeps = ["9"];
    const card = await openCard(CARD);
    fireEvent.click(await within(card).findByRole("button", { name: "Close card" }));
    expect(within(card).getByText(WORDS.ask_close)).toBeTruthy();
    server.keeps = ["7"];
    await act(async () => void (await client.invalidateQueries({ queryKey: ["may"] })));
    await waitFor(() => expect(within(card).queryByText(WORDS.ask_close)).toBeNull());
    server.keeps = ["9"];
    await act(async () => void (await client.invalidateQueries({ queryKey: ["may"] })));
    expect(await within(card).findByRole("button", { name: "Close card" })).toBeTruthy();
    expect(within(card).queryByText(WORDS.ask_close)).toBeNull();
  });

  it("offers no removal of a card the factory started", async () => {
    const card = await openCard(STARTED);
    expect(within(card).getByRole("button", { name: "Close card" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Remove from the board" })).toBeNull();
  });

  // The review of #125: whether the tracker removes is the server's to say (`card_view.removes`).
  it("offers no removal where the server says this tracker cannot remove", async () => {
    const card = await openCard({ ...CARD, removes: false });
    expect(within(card).getByRole("button", { name: "Close card" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Remove from the board" })).toBeNull();
  });

  it("says a card it could no longer read is unread, under the refusal that came before", async () => {
    server.refuse.product_withdraw_card = "the tracker did not answer";
    server.lose = true;
    const card = await openCard(CARD);
    fireEvent.click(within(card).getByRole("button", { name: "Close card" }));
    fireEvent.change(within(card).getByLabelText("Why? (one line)"), { target: { value: "not needed" } });
    fireEvent.click(within(card).getByRole("button", { name: "Confirm" }));
    await said("the tracker did not answer");
    expect(await screen.findByText(/^This card could not be read\./)).toBeTruthy();
  });

  it("keeps the reason when the row refuses, and says why in its words", async () => {
    server.refuse.product_withdraw_card = "a job holds #7 — stop it first";
    const card = await openCard(CARD);
    fireEvent.click(within(card).getByRole("button", { name: "Close card" }));
    fireEvent.change(within(card).getByLabelText("Why? (one line)"), { target: { value: "not needed" } });
    fireEvent.click(within(card).getByRole("button", { name: "Confirm" }));
    const outcome = await said("a job holds #7 — stop it first");
    expect(outcome.getAttribute("data-ok")).toBe("false");
    expect((within(card).getByLabelText("Why? (one line)") as HTMLInputElement).value).toBe("not needed");
  });
});

describe("queueing", () => {
  it("asks the server's question about spending first, then queues", async () => {
    const card = await openCard(CARD);
    fireEvent.click(within(card).getByRole("button", { name: "Queue it (To Do)" }));
    expect(within(card).getByText("Putting #7 in To Do starts the work, and that spends money.")).toBeTruthy();
    expect(sent("product_promote")).toEqual([]);
    fireEvent.click(within(card).getByRole("button", { name: "Queue it (To Do)" }));
    await said("product_promote said it was done");
    expect(sent("product_promote")).toEqual([{ project: "borea", numbers: ["7"], yes: true }]);
  });

  it("is not sent when the question is cancelled", async () => {
    const card = await openCard(CARD);
    fireEvent.click(within(card).getByRole("button", { name: "Queue it (To Do)" }));
    fireEvent.click(within(card).getAllByRole("button", { name: "Cancel" })[0]!);
    expect(within(card).queryByText(/spends money/)).toBeNull();
    expect(sent("product_promote")).toEqual([]);
  });

  it("shows the server's sentence, and no button, where it is not offered", async () => {
    const card = await openCard({ ...CARD, queue: { offered: false, note: "Putting #7 in To Do spends money — it is a yes for Dana." } });
    expect(within(card).getByText("Putting #7 in To Do spends money — it is a yes for Dana.")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /Queue it/ })).toBeNull();
  });
});

describe("accepting the change", () => {
  it("accepts with the head the card showed", async () => {
    const card = await openCard(STARTED);
    expect(within(card).getByText("You tried the change in its preview.")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "This is it — accept" }));
    await said("product_accept_change said it was done");
    expect(sent("product_accept_change")).toEqual([{ project: "borea", number: "7", head: "abc1234" }]);
  });

  it("shows the server's sentence, and no button, where it is not offered", async () => {
    const card = await openCard({ ...STARTED, accept: { offered: false, note: "Nothing was tried on #7 yet." } });
    expect(within(card).getByText("Nothing was tried on #7 yet.")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /accept/ })).toBeNull();
  });
});

describe("another pass", () => {
  it("sends the instruction alone where the criteria may not be corrected", async () => {
    const card = await openCard(STARTED);
    fireEvent.click(within(card).getByRole("button", { name: "Send back for another pass" }));
    expect(within(card).getByText("What is still wrong?")).toBeTruthy();
    expect(within(card).queryByLabelText("What it must meet")).toBeNull();
    fireEvent.change(within(card).getByLabelText("What is still wrong"), { target: { value: " the header is missing " } });
    fireEvent.click(within(card).getByRole("button", { name: "Send" }));
    await said("product_adjust said it was done");
    expect(sent("product_adjust")).toEqual([{ project: "borea", number: "7", instruction: "the header is missing" }]);
  });

  it.each([
    ["the number the server names", 12000, 12000],
    ["what an older server takes, where it names none", undefined, 2000],
  ])("takes as many characters as the pass does: %s", async (_name, limit, taken) => {
    const card = await openCard({ ...STARTED, adjust: { ...STARTED.adjust, limit } });
    fireEvent.click(within(card).getByRole("button", { name: "Send back for another pass" }));
    const box = within(card).getByLabelText<HTMLTextAreaElement>("What is still wrong");
    expect(box.maxLength).toBe(taken);
    const asked = "the header is missing; ".repeat(140).trim();
    fireEvent.change(box, { target: { value: asked } });
    fireEvent.click(within(card).getByRole("button", { name: "Send" }));
    await said("product_adjust said it was done");
    expect(sent("product_adjust")).toEqual([{ project: "borea", number: "7", instruction: asked }]);
  });

  it("sends the criteria as edited where they may be corrected", async () => {
    const card = await openCard({ ...STARTED, adjust: { ...STARTED.adjust, corrects: true } });
    fireEvent.click(within(card).getByRole("button", { name: "Send back for another pass" }));
    const criteria = within(card).getByLabelText("What it must meet") as HTMLTextAreaElement;
    expect(criteria.value).toBe("the CSV has a header");
    fireEvent.change(criteria, { target: { value: "the CSV has a header\nthe totals row is last" } });
    fireEvent.change(within(card).getByLabelText("What is still wrong"), { target: { value: "add the totals" } });
    fireEvent.click(within(card).getByRole("button", { name: "Send" }));
    await said("product_adjust said it was done");
    expect(sent("product_adjust")).toEqual([{ project: "borea", number: "7", instruction: "add the totals", criteria: "the CSV has a header\nthe totals row is last" }]);
  });

  it("shows the server's sentence, and no button, where it is not offered", async () => {
    const card = await openCard({ ...STARTED, adjust: { offered: false, note: "No pass is left on #7: it goes to a person at the merge." } });
    expect(within(card).getByText("No pass is left on #7: it goes to a person at the merge.")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /another pass/ })).toBeNull();
  });
});

// BeeverForge/beeverforge-panel#369 (core #482). A card whose work stopped says what the stop means,
// in the server's words; a product admin sends it back with an instruction or narrows it
// (`product_resume_parked`) where the server offers it, and anybody else is told who may. The card
// shows the latest comments people wrote, and says when its comments could not be read.
describe("a parked card", () => {
  const PARKED: RoomCard = {
    ...CARD,
    column: "Needs Tech Intervention",
    started: true,
    queue: undefined,
    parked: {
      line: "The work on #7 stopped and waits on a person's decision. What is needed from you: send it back with an instruction for the next attempt, or narrow what it must meet.",
      offered: true,
      corrects: true,
      criteria: ["The report lists the month's invoices"],
      words: { send_back: "Send it back with an instruction", narrow: "Narrow it", ask_instruction: "What should the next attempt do differently?", ask_narrow: "What must it meet now?", instruction: "The instruction", criteria: "What it must meet", send: "Send", cancel: "Cancel" },
    },
  };

  it("says what the stop means, in the server's words", async () => {
    const card = await openCard(PARKED);
    expect(within(card).getByText(/The work on #7 stopped and waits on a person's decision/)).toBeTruthy();
  });

  it.each([
    ["the number the server names", 12000, 12000],
    ["what an older server takes, where it names none", undefined, 2000],
  ])("takes as many characters for the next attempt as the server does: %s", async (_name, limit, taken) => {
    const card = await openCard({ ...PARKED, parked: { ...PARKED.parked, limit } });
    fireEvent.click(within(card).getByRole("button", { name: "Send it back with an instruction" }));
    expect(within(card).getByLabelText<HTMLTextAreaElement>("The instruction").maxLength).toBe(taken);
  });

  it("sends it back with an instruction alone", async () => {
    const card = await openCard(PARKED);
    fireEvent.click(within(card).getByRole("button", { name: "Send it back with an instruction" }));
    expect(within(card).getByText("What should the next attempt do differently?")).toBeTruthy();
    expect(within(card).queryByLabelText("What it must meet")).toBeNull();
    fireEvent.change(within(card).getByLabelText("The instruction"), { target: { value: " Skip the flaky test " } });
    fireEvent.click(within(card).getByRole("button", { name: "Send" }));
    await said("product_resume_parked said it was done");
    expect(sent("product_resume_parked")).toEqual([{ project: "borea", number: "7", instruction: "Skip the flaky test" }]);
  });

  it("narrows it, with the bar as edited, where the server says it may be narrowed", async () => {
    const card = await openCard(PARKED);
    fireEvent.click(within(card).getByRole("button", { name: "Narrow it" }));
    const bar = within(card).getByLabelText("What it must meet") as HTMLTextAreaElement;
    expect(bar.value).toBe("The report lists the month's invoices");
    fireEvent.change(bar, { target: { value: "- The report downloads as a CSV" } });
    fireEvent.click(within(card).getByRole("button", { name: "Send" }));
    await said("product_resume_parked said it was done");
    expect(sent("product_resume_parked")).toEqual([{ project: "borea", number: "7", instruction: "", criteria: "- The report downloads as a CSV" }]);
  });

  it("offers no narrowing where the server does not, and sends nothing for an empty answer", async () => {
    const card = await openCard({ ...PARKED, parked: { ...PARKED.parked, corrects: false } });
    expect(within(card).queryByRole("button", { name: "Narrow it" })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Send it back with an instruction" }));
    // Send is not offered until there is something to send, rather than doing nothing when pressed.
    const send = within(card).getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(within(card).getByLabelText("The instruction"), { target: { value: "  " } });
    expect(send.disabled).toBe(true);
    fireEvent.change(within(card).getByLabelText("The instruction"), { target: { value: "Try again" } });
    expect(send.disabled).toBe(false);
    expect(sent("product_resume_parked")).toEqual([]);
  });

  it("does not send the bar unchanged as a narrowing", async () => {
    const card = await openCard(PARKED);
    fireEvent.click(within(card).getByRole("button", { name: "Narrow it" }));
    const send = () => within(card).getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(send().disabled).toBe(true);
    fireEvent.change(within(card).getByLabelText("What it must meet"), { target: { value: "The report downloads as a CSV" } });
    expect(send().disabled).toBe(false);
    fireEvent.change(within(card).getByLabelText("What it must meet"), { target: { value: "The report lists the month's invoices" } });
    expect(send().disabled).toBe(true);
  });

  it("says a refusal in the server's words and keeps what was written", async () => {
    server.refuse.product_resume_parked = "#7 is not stopped: nothing to send back.";
    const card = await openCard(PARKED);
    fireEvent.click(within(card).getByRole("button", { name: "Send it back with an instruction" }));
    fireEvent.change(within(card).getByLabelText("The instruction"), { target: { value: "Try again" } });
    fireEvent.click(within(card).getByRole("button", { name: "Send" }));
    await said("#7 is not stopped: nothing to send back.");
    expect((within(card).getByLabelText("The instruction") as HTMLTextAreaElement).value).toBe("Try again");
  });

  it("tells anybody else who may, and draws no button", async () => {
    const card = await openCard({ ...PARKED, parked: { line: "The work on #7 stopped. It waits on a product admin: po-admin-12.", offered: false, note: "Ask po-admin-12 to send it back." } });
    expect(within(card).getByText(/It waits on a product admin: po-admin-12\./)).toBeTruthy();
    expect(within(card).getByText("Ask po-admin-12 to send it back.")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /send it back|narrow/i })).toBeNull();
  });

  it("draws a card that is not parked without any of it", async () => {
    const card = await openCard(CARD);
    expect(card.querySelector("[data-parked]")).toBeNull();
  });
});

describe("the comments on a card", () => {
  it("shows the latest ones people wrote, with their authors", async () => {
    const card = await openCard({ ...CARD, comments: [{ author: "eng-bruno-31", body: "The CSV writer leaks a file handle on retry." }, { author: "ana-asked-77", body: "Could the CSV part ship first?" }] });
    const list = within(card).getByRole("list");
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["eng-bruno-31The CSV writer leaks a file handle on retry.", "ana-asked-77Could the CSV part ship first?"]);
  });

  it("keeps the line breaks a comment was written with, and names a comment with no author", async () => {
    const card = await openCard({ ...CARD, comments: [{ author: "", body: "first line\nsecond line" }] });
    const item = within(card).getByRole("listitem");
    expect(within(item).getByText("unattributed")).toBeTruthy();
    expect(item.querySelector("br")).not.toBeNull();
  });

  it("draws nothing for a card the server sent none for, and says when they could not be read", async () => {
    const none = await openCard({ ...CARD, comments: [] });
    expect(none.querySelector("[data-comments]")).toBeNull();
    cleanup();
    const unread = await openCard({ ...CARD, comments: null });
    expect(within(unread).getByText("Its comments could not be read just now.").closest("[role=status]")).toBeTruthy();
  });
});