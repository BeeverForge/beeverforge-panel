// @vitest-environment jsdom
// A line's stations where they do not all fit, as on a phone: the strip opens on the one the card is
// at, follows the card, and can then be scrolled with the keyboard.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { StationStrip } from "./StationStrip";

const STATION = 100;
let shown = 300;
let resized: () => void = () => {};

// jsdom lays nothing out: every station is 100px wide, one after another, in a strip as wide as `shown`.
const strip = () => screen.getByRole("list", { name: "Stations" });
const stationsDrawn = () => [...strip().children];
beforeEach(() => {
  shown = 300;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(seen: () => void) {
        resized = seen;
      }
      observe() {
        resized();
      }
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(() => shown);
  vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(function (this: Element) {
    return this.children.length * STATION;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const i = stationsDrawn().indexOf(this);
    return i < 0 ? new DOMRect(0, 0, shown, 40) : new DOMRect(i * STATION - strip().scrollLeft, 0, STATION, 40);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const at = (i: number) => (
  <WordsContext.Provider value={WORDS}>
    <StationStrip stations={WORDS.stations} position={{ at: i, mode: "moving" }} times={new Map()} singleAgent={false} />
  </WordsContext.Provider>
);
/** How far the middle of station `i` stands from the middle of the strip. */
const offCentre = (i: number) => {
  const box = stationsDrawn()[i]!.getBoundingClientRect();
  return box.left + box.width / 2 - shown / 2;
};

describe("a strip its stations do not fit", () => {
  it("opens on the station the card is at", () => {
    render(at(5));
    expect(strip().scrollLeft).toBeGreaterThan(0);
    expect(offCentre(5)).toBe(0);
  });

  it("follows the card to its next station", () => {
    const { rerender } = render(at(3));
    expect(offCentre(3)).toBe(0);
    rerender(at(4));
    expect(offCentre(4)).toBe(0);
  });

  it("stays where a person scrolled it while the card has not moved", () => {
    const { rerender } = render(at(5));
    strip().scrollLeft = 0;
    rerender(at(5));
    expect(strip().scrollLeft).toBe(0);
  });

  it("takes the keyboard's focus only while it scrolls", () => {
    render(at(5));
    expect(strip().tabIndex).toBe(0);
    shown = 2000;
    act(() => resized());
    expect(strip().hasAttribute("tabindex")).toBe(false);
  });
});

it("a strip its stations fit is neither scrolled nor a stop of the keyboard", () => {
  shown = 2000;
  render(at(5));
  expect(strip().scrollLeft).toBe(0);
  expect(strip().hasAttribute("tabindex")).toBe(false);
});