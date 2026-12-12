// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#77. A parked decision is answered on what the server sent about it:
// the context the asking agent gave and the tech lead's take, in the core's shape
// (`contracts/decision.py::CoordinatorAdvice`), drawn once it arrives. Nothing is drawn for a part
// the server left empty, and no part waits behind a hover.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Decision, DecisionAdvice, EngineJob, InboxItem } from "../../api/types";
import { CONTEXT_FOLD_AT, foldOf } from "./decision";
import { DecisionFacts } from "./DecisionFacts";

const OPTIONS = [
  { key: "A", label: "Round half-even per line", consequence: "matches the criteria as written", recommended: true },
  { key: "B", label: "Round only the total", consequence: "keeps the old report's totals" },
  { key: "C", label: "Leave it to finance", consequence: "" },
];
const ASKED: Decision = { stage: "implementing", question: "Which rounding is right?", context: "The criteria can be met two ways.", options: OPTIONS, default: "A", advice: null };
const TAKE: DecisionAdvice = {
  summary: "The rule reads two ways.",
  // As a model may write it: the core matches an option's key in any case.
  recommend: "b",
  rationale: "It keeps the totals finance already signed.",
  watch_outs: "Lines no longer sum exactly.",
};
const EMPTY: DecisionAdvice = { summary: "", recommend: "", rationale: "", watch_outs: "" };

const of = (decision: Decision): InboxItem => ({ kind: "decision", decision });
const row = (decision: Decision): EngineJob => ({ project: "acme", issue: "7", status: "running", need: "decision", action: { kind: "decision", decision } });
const draw = (need?: InboxItem, job?: EngineJob, folded = false) => render(<DecisionFacts need={need} job={job} folded={folded} />);
const take = () => screen.queryByRole("group", { name: "The tech lead's take" });
const NOT_YET = "The tech lead's take has not arrived; it shows here if it does.";

afterEach(cleanup);

describe("the context", () => {
  it("is drawn as the server sent it, its line breaks kept", () => {
    draw(of({ ...ASKED, context: "First line.\nSecond line." }));
    expect(document.querySelector("[data-context]")?.textContent).toBe("First line.\nSecond line.");
  });

  it("is folded at a word past the fold, and the rest is one press away, with no hover", () => {
    const long = `${"word ".repeat(70)}THE END`;
    draw(of({ ...ASKED, context: long }));
    const context = document.querySelector("[data-context]")!;
    expect(context.textContent).not.toContain("THE END");
    expect(context.textContent!.length).toBeLessThan(CONTEXT_FOLD_AT + 40);
    const more = screen.getByRole("button", { name: "Show the whole context" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(context.textContent).toContain("THE END");
    expect(screen.getByRole("button", { name: "Show less" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("is cut at a word, and not at all when only a few words would be hidden", () => {
    const cut = foldOf(`${"abcd ".repeat(80)}`.trim())!;
    expect(cut.endsWith("abcd")).toBe(true);
    expect(foldOf("x".repeat(CONTEXT_FOLD_AT + 50))).toBeNull();
  });

  it("is not drawn when the server sent none", () => {
    draw(of({ ...ASKED, context: "" }));
    expect(document.querySelector("[data-context]")).toBeNull();
  });
});

describe("the tech lead's take", () => {
  it("shows the summary, the recommendation by its option's name, the rationale and the watch-out", () => {
    draw(of({ ...ASKED, advice: TAKE }));
    const t = take()!;
    expect(t.textContent).toContain("The rule reads two ways.");
    expect(within(t).getByText("B · Round only the total")).toBeTruthy();
    expect(t.textContent).toContain("It keeps the totals finance already signed.");
    expect(t.textContent).toContain("Watch out: Lines no longer sum exactly.");
    expect(screen.queryByText(NOT_YET)).toBeNull();
  });

  it("leaves out each part the server sent empty", () => {
    draw(of({ ...ASKED, advice: { ...EMPTY, recommend: "A" } }));
    expect(take()!.textContent).toBe("Tech leadRecommends A · Round half-even per line");
  });

  it("names a recommendation that is no option's key as the server sent it", () => {
    draw(of({ ...ASKED, advice: { ...EMPTY, summary: "Neither fits.", recommend: "D" } }));
    expect(within(take()!).getByText("D")).toBeTruthy();
  });

  it("keeps a rationale sent without a recommendation", () => {
    draw(of({ ...ASKED, advice: { ...EMPTY, rationale: "Both are defensible." } }));
    expect(take()!.textContent).toContain("Both are defensible.");
  });

  it.each([null, undefined, EMPTY])("is said not to have arrived while the decision carries none (%j)", (advice) => {
    draw(of({ ...ASKED, advice }));
    expect(take()).toBeNull();
    expect(screen.getByText(NOT_YET)).toBeTruthy();
  });

  it("is drawn once it arrives, from the job's row before the inbox is read again, then from the inbox", () => {
    const { rerender } = draw(of(ASKED), row(ASKED));
    expect(take()).toBeNull();
    // The stream's next frame carries the job's row with the take; the inbox has not been read again.
    rerender(<DecisionFacts need={of(ASKED)} job={row({ ...ASKED, advice: TAKE })} />);
    expect(take()?.textContent).toContain(TAKE.summary);
    expect(screen.queryByText(NOT_YET)).toBeNull();
    // The inbox read again carries it too, and a row that lags behind does not take it away.
    rerender(<DecisionFacts need={of({ ...ASKED, advice: TAKE })} job={row(ASKED)} />);
    expect(take()?.textContent).toContain(TAKE.summary);
    // With no inbox read at all, the row alone carries the decision and its take.
    rerender(<DecisionFacts job={row({ ...ASKED, advice: TAKE })} />);
    expect(take()?.textContent).toContain(TAKE.summary);
  });

  it("of another park is never drawn on this one", () => {
    draw(of(ASKED), row({ ...ASKED, question: "Which cache is right?", advice: TAKE }));
    expect(take()).toBeNull();
    expect(screen.getByText(NOT_YET)).toBeTruthy();
  });

  // The inbox copies `parked_at` from the job's action, so one park has one time on both copies.
  it("of a later park that asks the same question again is not drawn on the earlier one", () => {
    const at = (when: string, decision: Decision) => ({ need: { ...of(decision), parked_at: when }, job: { ...row(decision), action: { ...row(decision).action, parked_at: when } } });
    const earlier = at("2026-12-11T10:00:00Z", ASKED);
    const later = at("2026-12-11T10:20:00Z", { ...ASKED, advice: TAKE });
    const { rerender } = draw(earlier.need, later.job);
    expect(take()).toBeNull();
    const same = at("2026-12-11T10:20:00Z", { ...ASKED, advice: TAKE });
    rerender(<DecisionFacts need={later.need} job={same.job} />);
    expect(take()?.textContent).toContain(TAKE.summary);
  });
});

describe("on a strip", () => {
  it("is folded behind a summary, and lists what each answer does beside the context and the take", () => {
    // Sent with the space a model may leave around it: it is printed as the buttons print it.
    const options = OPTIONS.map((o) => (o.key === "B" ? { ...o, consequence: `  ${o.consequence}\n` } : o));
    draw(of({ ...ASKED, options, advice: TAKE }), undefined, true);
    const details = document.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector(":scope > summary")?.textContent).toBe("Why it asks, and what each answer does");
    const list = details.querySelector("dl[aria-label='What each answer does']")!;
    expect([...list.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual(["A · Round half-even per line", "B · Round only the total"]);
    expect([...list.querySelectorAll("dd")].map((dd) => dd.textContent)).toEqual(["matches the criteria as written", "keeps the old report's totals"]);
    expect(details.querySelector("[data-context]")?.textContent).toBe(ASKED.context);
    expect(within(details).getByRole("group", { name: "The tech lead's take" })).toBeTruthy();
  });

  it("lists no consequences where it is drawn whole: each one is beside its own button there", () => {
    draw(of({ ...ASKED, advice: TAKE }));
    expect(document.querySelector("details")).toBeNull();
    expect(document.querySelector("dl")).toBeNull();
  });
});

it("draws nothing when no decision was sent", () => {
  const { container } = draw({ kind: "decision" }, { action: { kind: "decision" } });
  expect(container.textContent).toBe("");
});
