// @vitest-environment jsdom
// The page's one second-hand stops while nothing on the page reads it. Whoever reads it next is told
// the time it is, not the time the last reader left at.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useNow } from "./clock";

const Reader = () => <time>{new Date(useNow()).toISOString()}</time>;
const read = () => screen.getByRole("time").textContent;

beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-12-27T10:00:00Z") }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("tells the time at once to a page opened after a while with none", () => {
  const { unmount } = render(<Reader />);
  expect(read()).toBe("2026-12-27T10:00:00.000Z");
  unmount();
  vi.advanceTimersByTime(5 * 60_000);
  render(<Reader />);
  expect(read()).toBe("2026-12-27T10:05:00.000Z");
});