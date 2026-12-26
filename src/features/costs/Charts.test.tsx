// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DayChart } from "./Charts";

afterEach(cleanup);

describe("spend per day", () => {
  const byDay = { "2026-05-01": 3, "2026-05-03": 1.5 };
  const caption = () => document.querySelector("figcaption")?.textContent;

  it("says the window at rest, and any one of its days through the slider", () => {
    render(<DayChart byDay={byDay} />);
    expect(caption()).toBe("3 days · highest day $3.00");
    const day = screen.getByRole("slider", { name: "Day" });
    // Focus alone reads the newest day; a day with no spend is one of them.
    fireEvent.focus(day);
    expect(caption()).toBe("2026-05-03 — $1.50");
    fireEvent.change(day, { target: { value: "1" } });
    expect(caption()).toBe("2026-05-02 — $0.00");
    expect(day.getAttribute("aria-valuetext")).toBe("2026-05-02 — $0.00");
    fireEvent.blur(day);
    expect(caption()).toBe("3 days · highest day $3.00");
  });

  it("offers no slider where nothing was spent", () => {
    render(<DayChart byDay={{}} />);
    expect(screen.queryByRole("slider")).toBeNull();
  });
});