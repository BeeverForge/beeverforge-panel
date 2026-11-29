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
