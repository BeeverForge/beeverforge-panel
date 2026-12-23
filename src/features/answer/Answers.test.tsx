// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#7: why a card needs a person, and with what it is answered, are the
// server's to say, on the inbox's item or on the job's own row. The panel works out neither.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineJob, InboxItem } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { Answers, kindOf } from "./Answers";

const server = vi.hoisted(() => ({ answered: [] as string[] }));
vi.mock("../../api/actions", () => ({
  // Never answers: the card stays on its way, which is what a person reads while it travels.
  answerGate: (_project: string, _issue: string, answer: string) => {
    server.answered.push(answer);
    return new Promise(() => {});
  },
}));

const job: EngineJob = {
  project: "acme",
  issue: "7",
  status: "running",
  state: "awaiting_your_merge",
  need: "merge",
  options: [
    { key: "merge", label: "Merge" },
    { key: "discard", label: "Discard" },
  ],
};

const draw = (over: Partial<EngineJob> = {}, need?: InboxItem) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WordsContext.Provider value={WORDS}>
        <Answers project="acme" issue="7" kind="merge" job={{ ...job, ...over }} need={need} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
const buttons = () => screen.queryAllByRole("button").map((b) => b.textContent);

afterEach(() => {
  cleanup();
  server.answered.length = 0;
});

describe("why a card needs a person", () => {
  it("is the inbox's word, then the job row's", () => {
    expect(kindOf({ kind: "approval" }, job)).toBe("approval");
    expect(kindOf(undefined, job)).toBe("merge");
  });

  it("is nothing when the server asks nobody, whatever the state reads as", () => {
    expect(kindOf(undefined, { ...job, need: null })).toBeNull();
    expect(kindOf(undefined, undefined)).toBeNull();
  });
});

describe("a job that did not answer", () => {
  it("is offered no answer: the server's item has nothing to POST", () => {
    // the core's own item (`kind: "unread"`): nobody could ask whether it waits for a person
    const item: InboxItem = { project: "acme", issue: "7", kind: "unread", note: "It did not answer.", options: [] };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <WordsContext.Provider value={WORDS}>
          <Answers project="acme" issue="7" kind="unread" job={{ ...job, need: null, options: null }} need={item} />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
    expect(buttons()).toEqual([]);
  });
});

describe("a merge gate", () => {
  it("offers the answers on the job's row while the inbox is not read, and no others", () => {
    draw({ action: { kind: "merge_wait", can_review: true, adjusts_left: 2 } });
    expect(buttons()).toEqual(["Merge", "Discard"]);
  });

  it("offers the inbox's answers once it is read", () => {
    draw({}, { kind: "merge", options: [{ key: "merge", label: "Merge" }, { key: "adjust", label: "Adjust" }] });
    expect(buttons()).toEqual(["Merge", "Adjust…"]);
  });

  it("offers nothing the server did not", () => {
    draw({ options: [] });
    expect(buttons()).toEqual([]);
  });

  it("says what an answer is doing in the server's words", async () => {
    draw();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect((await screen.findByRole("status")).textContent).toBe(`${WORDS.gate.get("merge")!.doing}…`);
    expect(server.answered).toEqual(["merge"]);
  });
});

// BeeverForge/beeverforge-panel#77. What an option does is the reason to pick it. A hover title is
// read by neither a touch screen nor a keyboard, so it is printed beside the option's button and
// read with it.
describe("a decision", () => {
  const decision = {
    question: "Which rounding is right?",
    default: "A",
    options: [
      { key: "A", label: "Round half-even per line", consequence: "matches the criteria as written" },
      { key: "B", label: "Round only the total", consequence: "keeps the old report's totals" },
      { key: "C", label: "Leave it to finance" },
    ],
  };
  // Another card than #7: the merge above leaves #7's answer travelling, and a card whose answer
  // travels draws that instead of its answers.
  const ask = (compact?: boolean) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <WordsContext.Provider value={WORDS}>
          <Answers project="acme" issue="8" kind="decision" need={{ kind: "decision", decision }} compact={compact} />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );

  it("prints what each option does beside its button, and the button is described by it", () => {
    ask();
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "A · Round half-even per line (recommended)matches the criteria as written",
      "B · Round only the totalkeeps the old report's totals",
      "C · Leave it to finance",
    ]);
    expect(screen.getByRole("button", { name: /^A · Round half-even per line/, description: "matches the criteria as written" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^B · Round only the total/, description: "keeps the old report's totals" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^C · Leave it to finance/ }).getAttribute("aria-describedby")).toBeNull();
    expect(document.querySelectorAll("button[title]")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
  });

  it("keeps its options one row on a strip, where the strip's folded facts list what each does", () => {
    ask(true);
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByText("matches the criteria as written")).toBeNull();
    expect(buttons()).toEqual(["A · Round half-even per line (recommended)", "B · Round only the total", "C · Leave it to finance", "Skip"]);
  });
});
