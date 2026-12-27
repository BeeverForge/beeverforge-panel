// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#68. A tech lead's proposal is approved by pressing one button, so
// everything it will do is above it: the action and the card it is on (never the description of
// a parameter in their place), every parameter it carries (an `adjust`'s instruction among them)
// with what the server says each is, and, for one that can no longer be pressed, a sentence that
// says why and what to do. The proposals are shaped as the core stages them: `params` holds what
// the proposal adds, and `labels` describes every parameter of the verb.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StagedSuggestion } from "../../api/types";
import { Proposal } from "./Proposal";

const DESCRIBED = {
  project: "the project's name in this deployment's registry, e.g. `podbeam`",
  issue: "the ticket's number on the client's board, digits only, e.g. `87`",
  instruction: "WHAT TO CHANGE, in one or two concrete sentences the coding pass will work from",
};
const adjust: StagedSuggestion = {
  token: "tl:adjust:87:2026-12-03T10:00:00Z",
  action: "adjust",
  issue: "87",
  params: { instruction: "Keep the header row when the week is empty.\nAdd a test for it." },
  labels: DESCRIBED,
  live: true,
  reason: "",
};
const resume: StagedSuggestion = { token: "tl:resume:7:2026-12-03T10:00:00Z", action: "resume", issue: "7", params: {}, labels: { ...DESCRIBED, choice: "which of the options the parked job offered" }, live: true, reason: "" };

const draw = (suggestion: StagedSuggestion, onApprove = vi.fn(), busy = false) => {
  render(<Proposal suggestion={suggestion} offered busy={busy} onApprove={onApprove} />);
  return onApprove;
};

afterEach(cleanup);

describe("what the proposal is", () => {
  it("names the action and the card by number, and not by what the number is", () => {
    draw(adjust);
    expect(screen.getByText(/It proposes:/).textContent).toBe("It proposes: adjust #87");
    // The description of `issue` is what the server says the parameter is, not the card it names.
    expect(screen.getByText(/It proposes:/).textContent).not.toContain("ticket's number");
  });

  it("names the action alone when the proposal is not about a card", () => {
    draw({ ...resume, action: "scan", issue: "" });
    expect(screen.getByText(/It proposes:/).textContent).toBe("It proposes: scan");
  });
});

describe("what it will do", () => {
  it("shows every parameter the proposal carries, above the button, with what the server says it is", () => {
    draw(adjust);
    const list = screen.getByLabelText("What it will do");
    expect(list).toBeTruthy();
    expect(within(list).getByText("instruction")).toBeTruthy();
    expect(within(list).getByText(/Keep the header row when the week is empty/)).toBeTruthy();
    expect(within(list).getByText(DESCRIBED.instruction)).toBeTruthy();
    const button = screen.getByRole("button", { name: "Do it" });
    // Above the button, in the page's order: it is read before it is pressed.
    expect(list.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the line breaks of a value", () => {
    draw(adjust);
    const value = screen.getByText(/Keep the header row/);
    expect(value.textContent).toMatch(/^Keep the header row when the week is empty\.\s*Add a test for it\.$/);
    expect(value.querySelector("br")).not.toBeNull();
  });

  it("shows several parameters in the order they were sent, and no description the server did not give", () => {
    draw({ ...adjust, params: { instruction: "do it", extra: "another thing" }, labels: { instruction: "WHAT TO CHANGE" } });
    const terms = screen.getAllByRole("term").map((t) => t.textContent);
    expect(terms).toEqual(["instruction", "extra"]);
    expect(screen.getByText("WHAT TO CHANGE")).toBeTruthy();
    expect(screen.getByText("another thing").closest("dd")!.querySelectorAll("small")).toHaveLength(0);
  });

  it("does not draw the description of a parameter the proposal does not carry", () => {
    draw(adjust);
    expect(screen.queryByText(DESCRIBED.project)).toBeNull();
    expect(screen.queryByText(DESCRIBED.issue)).toBeNull();
  });

  it("draws no parameters for a proposal that carries nothing beyond the card", () => {
    draw(resume);
    expect(screen.queryByLabelText("What it will do")).toBeNull();
    expect(screen.queryAllByRole("term")).toEqual([]);
  });
});

describe("approving it", () => {
  it("is the one button, and it sends the token of what was shown", () => {
    const approve = draw(adjust);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(approve).toHaveBeenCalledWith("tl:adjust:87:2026-12-03T10:00:00Z");
  });
});

describe("a proposal that can no longer be pressed", () => {
  it.each([
    ["answered", /^Already carried out\.$/],
    ["expired", /expired — ask again so the tech lead looks at the floor as it is now/],
    ["replaced", /closed \(replaced\) — ask again to get a current one/],
  ])("says %s as a sentence", (reason, sentence) => {
    draw({ ...adjust, live: false, reason });
    expect(screen.getByText(sentence)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Do it" })).toBeNull();
    // What was proposed is still shown: a button that vanishes teaches the wrong lesson.
    expect(screen.getByText(/It proposes:/).textContent).toBe("It proposes: adjust #87");
    expect(screen.queryByText(reason, { exact: true })).toBeNull();
  });
});