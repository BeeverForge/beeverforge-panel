// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#332. A button this person may not use stays where it is, in the tab order,
// does nothing, and says why: as its description, and beside it on focus, under a pointer and on a press.
// Space and Enter reach a page as the click the browser makes of them, so a click is what is sent here; the
// keys themselves are pressed in e2e/stage/floor-viewer.spec.ts.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button";

const WHY = "ana does not hold the operator role that scan requires";
/** Whether the reason is open. jsdom has no popover, so what the page asks of it is kept. */
let open: boolean;

beforeEach(() => {
  open = false;
  HTMLElement.prototype.togglePopover = function (force) {
    return (open = Boolean(force));
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(HTMLElement.prototype, "togglePopover");
});

const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Send" });

describe("a refused button", () => {
  it("does nothing when it is pressed, and sends no form", () => {
    const [press, down, submit] = [vi.fn(), vi.fn(), vi.fn((e: { preventDefault: () => void }) => e.preventDefault())];
    const drawn = (refused?: string) => (
      <form onSubmit={submit}>
        <Button type="submit" onClick={press} onPointerDown={down} refused={refused}>
          Send
        </Button>
      </form>
    );
    const { rerender } = render(drawn(WHY));
    fireEvent.pointerDown(button());
    fireEvent.click(button());
    expect([press, down, submit].map((did) => did.mock.calls.length)).toEqual([0, 0, 0]);
    // The same button, once it may: what is held above is the refusal and not the way it is pressed here.
    rerender(drawn());
    fireEvent.pointerDown(button());
    fireEvent.click(button());
    expect([press, down, submit].map((did) => did.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("keeps its place in the tab order, also while it would be disabled or busy, and is described by the reason", () => {
    render(
      <Button refused={WHY} disabled busy title="Send it now">
        Send
      </Button>,
    );
    expect(button().disabled).toBe(false);
    expect(button().tabIndex).toBe(0);
    expect(button().getAttribute("aria-disabled")).toBe("true");
    act(() => button().focus());
    expect(document.activeElement).toBe(button());
    expect(screen.getByRole("button", { description: WHY })).toBe(button());
    // The browser's own tooltip would open over the reason.
    expect(button().title).toBe("");
  });

  it("opens the reason on focus and on a press, and closes it on Escape, on leaving it and on a press elsewhere", () => {
    render(<Button refused={WHY}>Send</Button>);
    expect(open).toBe(false);
    act(() => button().focus());
    expect(open).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(open).toBe(false);
    fireEvent.click(button());
    expect(open).toBe(true);
    act(() => button().blur());
    expect(open).toBe(false);
    fireEvent.click(button());
    fireEvent.pointerDown(document.body);
    expect(open).toBe(false);
  });

  it("keeps the reason open when it becomes another, as when the server answers, and Escape still closes it", () => {
    const { rerender } = render(<Button refused="Reading whether you may send it.">Send</Button>);
    act(() => button().focus());
    rerender(<Button refused={WHY}>Send</Button>);
    expect(open).toBe(true);
    expect(screen.getByRole("tooltip", { hidden: true }).textContent).toBe(WHY);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(open).toBe(false);
  });

  it("opens the reason under a pointer, which may cross to it and read it", () => {
    vi.useFakeTimers();
    render(<Button refused={WHY}>Send</Button>);
    const reason = screen.getByRole("tooltip", { hidden: true });
    fireEvent.pointerEnter(button());
    expect(open).toBe(true);
    fireEvent.pointerLeave(button());
    fireEvent.pointerEnter(reason);
    act(() => void vi.advanceTimersByTime(1000));
    expect(open).toBe(true);
    fireEvent.pointerLeave(reason);
    act(() => void vi.advanceTimersByTime(1000));
    expect(open).toBe(false);
  });
});

it("a button nobody refused says nothing of it, and is disabled as before", () => {
  const { rerender } = render(<Button title="Send it now">Send</Button>);
  expect(button().hasAttribute("aria-disabled") || button().hasAttribute("aria-describedby")).toBe(false);
  expect(button().title).toBe("Send it now");
  expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
  rerender(<Button disabled>Send</Button>);
  expect(button().disabled).toBe(true);
});
