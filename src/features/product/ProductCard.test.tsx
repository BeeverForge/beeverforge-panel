// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#73. A person opens a card in the product room and acts on it there:
// close or remove it with a reason (`product_withdraw_card`), accept the change they tried bound to
// the head shown (`product_accept_change`), send it back for another pass with its criteria only
// where they may be corrected (`product_adjust`), and queue it after the server's question about
// spending (`product_promote`). A control not offered shows the server's sentence; each outcome
// stays on the card; an empty board says so. The page is the real one, opened on its Cards view;
// the server is a stand-in with the shapes of `catalog._product_board` and the module's views.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
}));

const ROWS = ["product_withdraw_card", "product_accept_change", "product_adjust", "product_promote"];
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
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

function open() {
  localStorage.setItem("bf.prod.room", "0");
  // The room opens on the view left open: its Cards (#225).
  localStorage.setItem("bf.prod.panel", "cards");
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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
