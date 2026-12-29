// The questions the product room asks in place (#316), on a requirement: what each says, what it
// sends, and how it is withdrawn. A requirement that had replaced another asks what becomes of that
// one as well (#507). The room is the real one; the server is a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { useToasts } from "../../ui/toast";
import { ProductPage } from "./ProductPage";
import { mayDoAll } from "../../testing/mayDoAll";

const server = vi.hoisted(() => ({
  reqs: [] as Record<string, unknown>[],
  writes: [] as { name: string; params: Record<string, unknown> }[],
  refuse: "",
  /** A write the test holds back until it says so. */
  hold: undefined as Promise<void> | undefined,
}));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, unknown>) => {
    if (/^product_(accept|drop|break_down)$/.test(name)) {
      server.writes.push({ name, params });
      await server.hold;
      if (server.refuse) {
        const { Refusal } = await import("../../api/http");
        throw new Refusal(409, { ok: false, message: server.refuse });
      }
      return { ok: true, message: `${name} done`, data: {} };
    }
    return { ok: true, message: "", data: name === "product_requirements" ? { requirements: server.reqs } : name === "product_agenda" ? { items: [] } : {} };
  },
}));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ turns: [], presence: { state: "idle", ahead: 0 }, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, note: () => {}, loadEarlier: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "books" }),
}));

/** The room with its Requirements open, and the row of the requirement with this title. */
const rowOf = async (title: string) => {
  render(
    <QueryClientProvider client={mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
      <WordsContext.Provider value={WORDS}>
        <ProductPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Requirements( \d|$)/ }));
  const row = (await screen.findByText(title)).closest("li")!;
  const button = (name: string) => within(row).getByRole("button", { name }) as HTMLButtonElement;
  const question = () => within(row).queryByRole("group", { name: /^(Accept|Drop|Break) / });
  return { row, button, question, press: (name: string) => fireEvent.click(button(name)) };
};
const said = () => useToasts.getState().toasts.map((t) => `${t.title}: ${t.body}`);
const sent = (name: string, more: Record<string, unknown> = {}) => [{ name, params: { project: "books", number: "7", yes: true, ...more } }];

beforeEach(() => {
  localStorage.clear();
  server.reqs = [{ number: 7, title: "Export", status: "proposed" }];
  server.writes = [];
  server.refuse = "";
  server.hold = undefined;
  useToasts.setState({ toasts: [] });
  Element.prototype.scrollTo = () => {};
});
afterEach(cleanup);

describe("a question asked in place", () => {
  // Asked on a row low in the list, it had its buttons under the edge (#318).
  it("comes into view whole as it opens", async () => {
    const brought: Element[] = [];
    Element.prototype.scrollIntoView = function () {
      brought.push(this);
    };
    const { question, press } = await rowOf("Export");
    press("Drop");
    expect(brought).toEqual([question()]);
  });

  it("says what follows, sends nothing until it is answered, and leaves the focus on the row", async () => {
    const { button, question, press } = await rowOf("Export");
    press("Accept");
    expect(question()!.textContent).toContain("After this the factory argues from it, and work is filed onto the board.");
    expect(document.activeElement).toBe(button("Accept requirement 7"));
    expect(server.writes).toEqual([]);
    press("Accept requirement 7");
    await waitFor(() => expect(server.writes).toEqual(sent("product_accept")));
    await waitFor(() => expect(question()).toBeNull());
    expect(said()).toEqual(["Done: product_accept done"]);
    expect(document.activeElement).toBe(button("Ask"));
  });

  it("says where a breakdown's cards land", async () => {
    server.reqs = [{ number: 7, title: "Export", status: "accepted" }];
    const { question, press } = await rowOf("Export");
    press("Break down\u2026");
    expect(question()!.textContent).toMatch(/files its cards into Backlog/);
    press("File the cards");
    await waitFor(() => expect(server.writes).toEqual(sent("product_break_down")));
  });

  it.each([
    ["Cancel", (at: HTMLElement) => fireEvent.click(within(at).getByRole("button", { name: "Cancel" }))],
    ["Escape", () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })],
  ])("is withdrawn by %s, which gives the focus back and closes nothing else", async (_, withdraw) => {
    const { row, button, question, press } = await rowOf("Export");
    for (const name of ["Accept", "Drop"]) {
      press(name);
      withdraw(row);
      expect(question()).toBeNull();
      expect(document.activeElement).toBe(button(name));
    }
    expect(server.writes).toEqual([]);
    expect(screen.getByRole("heading", { name: "Requirements" })).toBeTruthy();
  });

  it("does not disarm by itself", async () => {
    const { question, press } = await rowOf("Export");
    vi.useFakeTimers();
    try {
      press("Accept");
      vi.advanceTimersByTime(60_000);
      expect(question()).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not answered by the key that asked, still held down", async () => {
    const { button, press } = await rowOf("Export");
    press("Accept");
    expect(fireEvent.keyDown(button("Accept requirement 7"), { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(button("Accept requirement 7"), { key: "Enter" })).toBe(true);
  });

  it("cannot be withdrawn, nor answered twice, once the answer is on its way", async () => {
    let let_go = () => {};
    server.hold = new Promise((r) => (let_go = r));
    const { row, button, question, press } = await rowOf("Export");
    press("Accept");
    press("Accept requirement 7");
    await waitFor(() => expect(button("Cancel").disabled).toBe(true));
    fireEvent.keyDown(within(row).getByText("Accept requirement 7?"), { key: "Escape" });
    fireEvent.submit(question()!);
    expect(question()).toBeTruthy();
    let_go();
    await waitFor(() => expect(question()).toBeNull());
    expect(server.writes).toHaveLength(1);
  });
});

describe("dropping a requirement", () => {
  const type = (reason: string) => fireEvent.change(screen.getByLabelText("Why is it dropped?"), { target: { value: reason } });

  it("waits for a reason, and sends it", async () => {
    const { button, question, press } = await rowOf("Export");
    press("Drop");
    expect(document.activeElement).toBe(screen.getByLabelText("Why is it dropped?"));
    expect(button("Drop requirement 7").disabled).toBe(true);
    type("   ");
    expect(button("Drop requirement 7").disabled).toBe(true);
    fireEvent.submit(question()!);
    expect(server.writes).toEqual([]);
    type(" nobody exports any more ");
    press("Drop requirement 7");
    // one that replaced nothing is asked nothing more, and sends no `replaced`
    await waitFor(() => expect(server.writes).toEqual(sent("product_drop", { reason: "nobody exports any more" })));
    expect(within(question() ?? document.body).queryByRole("radio")).toBeNull();
  });

  it("says a refusal in the server's words, and keeps what was typed", async () => {
    server.refuse = "requirement 7 changed since you read it";
    const { button, press } = await rowOf("Export");
    press("Drop");
    type("nobody exports any more");
    press("Drop requirement 7");
    await waitFor(() => expect(said()).toEqual(["Not done: requirement 7 changed since you read it"]));
    await waitFor(() => expect(button("Drop requirement 7").disabled).toBe(false));
    expect((screen.getByLabelText("Why is it dropped?") as HTMLInputElement).value).toBe("nobody exports any more");
  });

  // BeeverForge/beeverforge-panel#507
  describe("that had replaced another", () => {
    beforeEach(() => {
      server.reqs = [
        { number: 3, title: "Print", status: "superseded", superseded_by: 7 },
        { number: 7, title: "Export", status: "accepted", replaced_numbers: [3] },
      ];
    });

    it.each([
      ["restore", "Put requirement 3 back in force"],
      ["none", "Leave it with no requirement, on purpose"],
    ])("asks what becomes of it, chooses nothing, and sends `%s`", async (replaced, label) => {
      const { button, question, press } = await rowOf("Export");
      press("Drop");
      expect(question()!.textContent).toContain("It had replaced requirement 3 (Print).");
      expect(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).checked)).toEqual([false, false]);
      type("nobody exports any more");
      expect(button("Drop requirement 7").disabled, "sent without saying what becomes of the replaced one").toBe(true);
      fireEvent.submit(question()!);
      expect(server.writes).toEqual([]);
      fireEvent.click(screen.getByLabelText(label));
      press("Drop requirement 7");
      await waitFor(() => expect(server.writes).toEqual(sent("product_drop", { reason: "nobody exports any more", replaced })));
    });

    it("keeps the choice as well when the server refuses", async () => {
      server.refuse = "the repository could not be written";
      const { button, press } = await rowOf("Export");
      press("Drop");
      type("nobody exports any more");
      fireEvent.click(screen.getByLabelText("Put requirement 3 back in force"));
      press("Drop requirement 7");
      await waitFor(() => expect(said()).toEqual(["Not done: the repository could not be written"]));
      await waitFor(() => expect(button("Drop requirement 7").disabled).toBe(false));
      expect((screen.getByLabelText("Put requirement 3 back in force") as HTMLInputElement).checked).toBe(true);
    });

    it("names each one when it had replaced several", async () => {
      server.reqs = [{ number: 7, title: "Export", status: "accepted", replaced_numbers: [3, 4] }];
      const { question, press } = await rowOf("Export");
      press("Drop");
      expect(question()!.textContent).toContain("It had replaced requirements 3, 4.");
      expect(screen.getByLabelText("Put them back in force")).toBeTruthy();
      expect(screen.getByLabelText("Leave them with no requirement, on purpose")).toBeTruthy();
    });
  });
});
