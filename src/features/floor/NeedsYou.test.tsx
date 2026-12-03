// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#64. What needs a person is never "nothing" because a read failed:
// after a good read, a failed one says it could not check, and what it kept is dated.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InboxItem } from "../../api/types";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { NeedsYou } from "./NeedsYou";

// The rows are the answers' and the router's own: this page is about what stands over them.
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a> }));
vi.mock("../answer/Answers", async (original) => ({ ...(await original<typeof import("../answer/Answers")>()), Answers: () => null }));

// Stamped by the server, so how long it has waited is not read from the run's log.
const waiting: InboxItem = { project: "acme", issue: "7", title: "Add a login", kind: "decision", parked_at: "2026-12-03T10:00:00Z" };
const draw = (props: Partial<Parameters<typeof NeedsYou>[0]>) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WordsContext.Provider value={WORDS}>
        <NeedsYou items={[]} jobs={[]} error={null} loading={false} {...props} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );

afterEach(cleanup);

describe("what needs you", () => {
  it("says nothing needs you when a read found nothing", () => {
    draw({});
    expect(screen.getByText(/Nothing needs you/)).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByLabelText("0 waiting")).toBeTruthy();
  });

  it("does not say it after a good read when the newest read failed, and quotes the server", () => {
    draw({ items: [], error: new Error("the engine store is locked"), readAt: Date.now() - 30_000 });
    expect(screen.queryByText(/Nothing needs you/)).toBeNull();
    const said = screen.getByRole("status").textContent ?? "";
    expect(said).toContain("Could not check what needs you");
    expect(said).toContain("the engine store is locked");
    expect(said).toContain("This is not the same as nothing waiting");
    expect(said).toMatch(/was that nothing waited; it may have changed/);
    // The count is not a zero either.
    expect(screen.getByLabelText("could not be checked").textContent).toBe("?");
  });

  it("does not say it when no read ever succeeded", () => {
    draw({ items: undefined, error: new Error("the engine is away") });
    expect(screen.queryByText(/Nothing needs you/)).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("the engine is away");
  });

  it("keeps what it last said, dated, over a read that failed", () => {
    draw({ items: [waiting], error: new Error("the engine is away"), readAt: Date.now() - 45_000 });
    expect(screen.getByRole("status").textContent).toMatch(/Below is what it said 4\ds ago; it may have changed/);
    expect(screen.getByText("Add a login")).toBeTruthy();
    expect(screen.getByLabelText("1 waiting, as last read")).toBeTruthy();
  });

  it("draws a list that was read without a mark", () => {
    draw({ items: [waiting] });
    expect(screen.getByText("Add a login")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("is only loading before the first answer", () => {
    draw({ items: undefined, loading: true });
    expect(screen.queryByText(/Nothing needs you/)).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
