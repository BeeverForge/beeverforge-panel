import { describe, expect, it } from "vitest";
import { doneWindow, readDone, type DoneCard } from "./done.ts";

// What the core's `done_of` answers (floor/delivered.py at 9d040c7d): the window of the last days,
// then every delivered card a page at a time, and the sentence the header says.
const recent = (n: number): DoneCard[] => Array.from({ length: n }, (_, i) => ({ ref: String(100 + i), column: "Done", title: `Shipped ${i}` }));
const open: DoneCard[] = [{ ref: "1", column: "TO-DO", title: "Open" }];

describe("the Done column's window", () => {
  it("says what the last days hold and how much there is in all", () => {
    const { cards, window } = readDone("quarry-api", [...open, ...recent(19)], "Done", { everything: false, offset: 0 });
    expect(window?.said).toBe("19 delivered in the last 14 days, 63 in all");
    expect(cards.filter((c) => c.column === "Done")).toHaveLength(19);
    expect(window).toMatchObject({ shown: 19, total: 63, days: 14, at_most: 30, offset: 0, more: false });
  });

  it("shows at most 30 of the window, and says so in the sentence", () => {
    const { cards, window } = readDone("harbour-ledger", recent(35), "Done", { everything: false, offset: 0 });
    expect(cards).toHaveLength(30);
    expect(window?.said).toBe("30 delivered in the last 14 days, 35 in all");
  });

  it("pages every delivered card newest first, 30 at a time, and says when more follow", () => {
    const first = readDone("quarry-api", recent(19), "Done", { everything: true, offset: 0 });
    expect(first.window).toMatchObject({ shown: 30, days: null, offset: 0, more: true, total: 63, said: "30 delivered shown, newest first, 63 in all" });
    const last = readDone("quarry-api", recent(19), "Done", { everything: true, offset: 60 });
    expect(last.window).toMatchObject({ shown: 3, offset: 60, more: false, said: "3 delivered shown, from number 61, newest first, 63 in all" });
    expect(last.cards.map((c) => c.ref)).toEqual(["9041", "9042", "9043"]);
  });

  it("gives no window for cards that could not be read, never a zero", () => {
    expect(readDone("quarry-api", [...open, ...recent(2)], "Done", { everything: false, offset: 0, unread: true })).toEqual({ cards: open, window: null });
  });

  it("never says fewer in all than it shows", () => {
    expect(doneWindow(30, 12, false, 0, false).said).toBe("30 delivered in the last 14 days, at least 30 in all (the record is younger than the board)");
    expect(doneWindow(5, null, false, 0, false).said).toBe("5 delivered in the last 14 days, the total could not be counted");
  });
});