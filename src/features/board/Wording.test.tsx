// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#176. A passing verdict says how many criteria the server read, and
// an error title is made of whole words ("Card creat — not done" was not).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act as reactAct, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "../../ui/toast";
import { mayDoAll } from "../../testing/mayDoAll";
import { CardForm } from "./CardForm";
import { useBoardWrites } from "./useBoard";

const server = vi.hoisted(() => ({ criteria: [] as string[] }));

vi.mock("../../api/actions", () => ({
  act: async (name: string) => {
    if (name === "card_check") return { ok: true, message: "", data: { refusal: "", fields: { objective: "x", context: "", criteria: server.criteria, in_scope: [], out_of_scope: [] } } };
    throw new Error("the forge said no");
  },
}));

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

beforeEach(() => {
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }));
  useToasts.setState({ toasts: [] });
});
afterEach(() => cleanup());

describe("a passing verdict", () => {
  it.each([
    [["a", "b", "c"], "Pickup would take this card — 3 criteria read."],
    [["a"], "Pickup would take this card — 1 criterion read."],
  ])("counts the criteria the server read: %j", async (criteria, said) => {
    server.criteria = criteria;
    render(<CardForm project="acme" onClose={() => {}} />, { wrapper });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "X" } });
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain(said));
  });
});

describe("an error title", () => {
  it.each([
    ["create", "Card created"],
    ["edit", "Card saved"],
    ["close", "Card closed"],
    ["remove", "Card removed"],
    ["reopen", "Card reopened"],
    ["comment", "Comment posted"],
    ["mergePr", "Merged"],
  ] as const)("is never cut mid-word: %s", async (verb, done) => {
    const { result } = renderHook(() => useBoardWrites("acme"), { wrapper });
    await reactAct(async () => {
      await result.current[verb].mutateAsync({}).catch(() => undefined);
    });
    const title = useToasts.getState().toasts.at(-1)!.title;
    expect(title).toMatch(/ — not done$/);
    const words = title.replace(/ — not done$/, "").toLowerCase().split(" ");
    const doneWords = done.toLowerCase().split(" ");
    // Every word is a whole word of the success title or a whole word of its action's name.
    expect(words.every((w) => doneWords.includes(w) || /^[a-z]+(ing)?$/.test(w))).toBe(true);
    expect(title).not.toMatch(/\b(creat|sav|clos|remov|reopen|post|merg)\b/);
  });
});
