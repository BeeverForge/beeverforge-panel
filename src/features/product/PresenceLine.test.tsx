// @vitest-environment jsdom
// Each presence state says its own thing; none is drawn as another.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Presence } from "../../live/productSocket";
import { PresenceLine } from "./PresenceLine";

afterEach(cleanup);
const draw = (p: Presence) => {
  render(<PresenceLine presence={p} agent="Mira" />);
  return screen.getByRole("status");
};

describe("presence", () => {
  it("says the role is unreachable, not that the page is reconnecting", () => {
    const el = draw({ state: "offline", ahead: 0 });
    expect(el.textContent).toBe("Mira is unreachable");
    expect(el.getAttribute("data-state")).toBe("offline");
  });
  it("says the page is connecting, not that the role is unreachable", () => {
    const el = draw({ state: "connecting", ahead: 0 });
    expect(el.textContent).toBe("connecting…");
    expect(el.textContent).not.toMatch(/unreachable|thinking|answering|queue/);
  });
  it("says answering, not thinking", () => {
    const el = draw({ state: "answering", ahead: 0 });
    expect(el.textContent).toBe("Mira is answering");
    expect(el.textContent).not.toMatch(/thinking/);
  });
  it("says the stage while thinking", () => {
    expect(draw({ state: "thinking", ahead: 0, stage: "reading the board" }).textContent).toBe("Mira is reading the board");
  });
  it("says thinking when there is no stage", () => {
    expect(draw({ state: "thinking", ahead: 0 }).textContent).toBe("Mira is thinking");
  });
  it("says the person's actual place in the queue", () => {
    const el = draw({ state: "thinking", ahead: 3, stage: "waiting" });
    expect(el.textContent).toBe("In the queue: 3 ahead of you");
    expect(el.getAttribute("data-state")).toBe("queued");
  });
  it("counts one person ahead as a queue, not as thinking", () => {
    expect(draw({ state: "thinking", ahead: 1 }).textContent).toBe("In the queue: 1 ahead of you");
  });
  it("says nothing when idle", () => {
    expect(draw({ state: "idle", ahead: 0 }).textContent).toBe("");
  });
});
