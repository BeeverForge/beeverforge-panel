// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#76. A click on a staged proposal sends its own `message_id`, and
// the sentence `product_answer` returns (done, rejected or refused) is drawn in the conversation
// at once, never dropped. The page is the real one; the conversation and the server are stand-ins.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductPage } from "./ProductPage";

const server = vi.hoisted(() => ({
  answers: [] as Record<string, unknown>[],
  notes: [] as [string, Record<string, unknown>][],
  refuse: "",
}));

vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", async () => {
  const { Refusal } = await import("../../api/http");
  return {
    act: async (name: string, params: Record<string, unknown>) => {
      if (name !== "product_answer") return { ok: true, message: "", data: {} };
      server.answers.push(params);
      if (server.refuse) throw new Refusal(409, { ok: false, detail: server.refuse });
      return { ok: true, message: params.answer === "approve" ? "Recorded: a proposed requirement" : "Not recorded. Nothing was written.", data: {} };
    },
  };
});
vi.mock("../../live/productSocket", () => ({
  newSession: () => "click-5f3a9c01",
  useProductConversation: () => ({
    turns: [],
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
  server.answers = [];
  server.notes = [];
  server.refuse = "";
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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
    expect(server.notes[0]).toEqual(["Recorded: a proposed requirement", { answers: "click-5f3a9c01" }]);
  });

  it("draws what a rejection came to", async () => {
    fireEvent.click(screen.getByRole("button", { name: "Do not record" }));
    await waitFor(() => expect(server.notes).toHaveLength(1));
    expect(server.notes[0]).toEqual(["Not recorded. Nothing was written.", { answers: "click-5f3a9c01" }]);
  });

  it("draws a refusal in the conversation, marked as one, in the server's words", async () => {
    server.refuse = "that proposal changed or was already answered — nothing was recorded";
    fireEvent.click(screen.getByRole("button", { name: "Confirm and record" }));
    await waitFor(() => expect(server.notes).toHaveLength(1));
    expect(server.notes[0]).toEqual(["that proposal changed or was already answered — nothing was recorded", { label: "Refused" }]);
  });
});
