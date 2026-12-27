// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#76. A click on a staged proposal sends its own `message_id`, and
// the sentence `product_answer` returns (done, rejected or refused) is drawn in the conversation
// at once, never dropped. The page is the real one; the conversation and the server are stand-ins.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAnswers } from "./answers";
import { ProductPage } from "./ProductPage";
import { mayDoAll } from "../../testing/mayDoAll";

const server = vi.hoisted(() => ({
  answers: [] as Record<string, unknown>[],
  notes: [] as [string, Record<string, unknown>][],
  refuse: "",
  /** A status other than the server's verdict: a gateway's, or 0 for a connection that dropped. */
  fail: null as number | null,
  turns: [] as unknown[],
}));

vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", async () => {
  const { Refusal, Unreachable } = await import("../../api/http");
  return {
    act: async (name: string, params: Record<string, unknown>) => {
      if (name !== "product_answer") return { ok: true, message: "", data: {} };
      server.answers.push(params);
      if (server.fail === 0) throw new Unreachable(new TypeError("Failed to fetch"));
      if (server.fail) throw new Refusal(server.fail, null);
      if (server.refuse) throw new Refusal(409, { ok: false, detail: server.refuse });
      return { ok: true, message: params.answer === "approve" ? "Recorded: a proposed requirement" : "Not recorded. Nothing was written.", data: {} };
    },
  };
});
vi.mock("../../live/productSocket", () => ({
  newSession: () => "click-5f3a9c01",
  useProductConversation: () => ({
    turns: server.turns,
    presence: { state: "idle" },
    ready: true,
    earlier: false,
    refusal: "",
    staged: { token: "t1", approve: "Confirm and record", reject: "Do not record" },
    setStaged: () => {},
    note: (text: string, how: Record<string, unknown>) => server.notes.push([text, how]),
    say: () => true,
    loadEarlier: () => {},
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  Element.prototype.scrollTo = () => {};
  // Every click here has the same id, which on the page is one of its own.
  useAnswers.setState({ given: {} });
  server.answers = [];
  server.notes = [];
  server.refuse = "";
  server.fail = null;
  server.turns = [];
  render(
    <QueryClientProvider client={mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
      <ProductPage />
    </QueryClientProvider>,
  );
});
afterEach(cleanup);

describe("a click on a staged proposal", () => {
  it("sends the click's own id, and draws what the approval came to as the answer to it", async () => {
    fireEvent.click(screen.getByRole("button", { name: "Confirm and record" }));
    await waitFor(() => expect(server.notes).toHaveLength(1));
    expect(server.answers).toEqual([{ project: "borea", token: "t1", answer: "approve", yes: true, message_id: "click-5f3a9c01" }]);
    expect(server.notes[0]).toEqual(["Recorded: a proposed requirement", { answers: "click-5f3a9c01", token: "t1", pressed: "Confirm and record", outcome: "recorded" }]);
  });

  it("draws what a rejection came to", async () => {
    fireEvent.click(screen.getByRole("button", { name: "Do not record" }));
    await waitFor(() => expect(server.notes).toHaveLength(1));
    expect(server.notes[0]).toEqual(["Not recorded. Nothing was written.", { answers: "click-5f3a9c01", token: "t1", pressed: "Do not record", outcome: "declined" }]);
  });

  it("draws a refusal in the conversation, marked as one, in the server's words", async () => {
    server.refuse = "that proposal changed or was already answered — nothing was recorded";
    fireEvent.click(screen.getByRole("button", { name: "Confirm and record" }));
    await waitFor(() => expect(server.notes).toHaveLength(1));
    expect(server.notes[0]).toEqual(["that proposal changed or was already answered — nothing was recorded", { answers: "click-5f3a9c01", token: "t1", pressed: "Confirm and record", outcome: "refused" }]);
  });

  // The review of #127: a gateway that did not answer, or a connection that dropped, is not the
  // server refusing; the answer may have been recorded, and the history's reply replaces the note.
  it.each([
    ["a gateway that did not answer", 504],
    ["a connection that dropped", 0],
  ])("does not call %s a refusal, and answers the click", async (_what, status) => {
    server.fail = status;
    fireEvent.click(screen.getByRole("button", { name: "Confirm and record" }));
    await waitFor(() => expect(server.notes).toHaveLength(1));
    expect(server.notes[0]![0]).toMatch(/^Whether your answer was recorded is not known: .+\. The conversation will show it once it is read again\.$/);
    expect(server.notes[0]![1]).toEqual({ answers: "click-5f3a9c01", token: "t1", pressed: "Confirm and record", outcome: "unknown" });
  });
});

describe("a note in the conversation", () => {
  it("says a refusal is one, above its words", async () => {
    cleanup();
    server.turns = [{ id: "n1", who: "agent", speaker: "", text: "that proposal changed", ts: "2026-12-04T10:00:00Z", mine: false, local: true, outcome: "refused", pressed: "Confirm and record" }];
    render(
      <QueryClientProvider client={mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
        <ProductPage />
      </QueryClientProvider>,
    );
    // On no reply that could be told: a strip of its own, in the thread, that points at none.
    const strip = (await screen.findByText("that proposal changed")).closest("[role=group]")!;
    expect(strip.getAttribute("data-state")).toBe("refused");
    expect(strip.getAttribute("data-notch")).toBeNull();
    expect(strip.textContent).toMatch(/^Refusedthat proposal changed/);
  });
});
