// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#372, held for #15. The core's tests/test_a_pending_card_save_is_one_submission.py:
// a second save while one is pending sends nothing; a blank title sends nothing; and an answer that
// arrives after the person has left the form is still said, in the server's words, because the
// write happened whether or not anyone was looking.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Unreachable } from "../../api/http";
import { useToasts } from "../../ui/toast";
import { mayDoAll } from "../../testing/mayDoAll";
import { CardForm } from "./CardForm";

const server = vi.hoisted(() => ({
  sent: [] as { name: string; params: Record<string, unknown> }[],
  /** Settles the writes that are waiting for their answer. */
  answers: [] as { ok: (v: unknown) => void; fail: (e: unknown) => void }[],
}));

vi.mock("../../api/actions", () => ({
  act: (name: string, params: Record<string, unknown>) => {
    if (name === "card_check") return Promise.resolve({ ok: true, message: "", data: { refusal: "", fields: null } });
    server.sent.push({ name, params });
    return new Promise((ok, fail) => server.answers.push({ ok, fail }));
  },
}));

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const writes = () => server.sent.filter((a) => a.name !== "card_check");
const title = (value: string) => fireEvent.change(screen.getByLabelText("Title"), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const toasts = () => useToasts.getState().toasts.map((t) => [t.tone, t.title, t.body]);

beforeEach(() => {
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }));
  server.sent.length = 0;
  server.answers.length = 0;
  useToasts.setState({ toasts: [] });
});
afterEach(() => {
  cleanup();
  client.clear();
});

describe("a second save while one is pending", () => {
  it.each([
    ["a new card", <CardForm key="n" project="acme" onClose={() => {}} />, "Create card", "card_create"],
    ["an edited card", <CardForm key="e" project="acme" editing={{ ref: "7", title: "Keep it", body: "## Objective\n\nKeep it" }} onClose={() => {}} />, "Save", "card_edit"],
  ])("sends nothing on %s", async (_what, form, label, name) => {
    render(form, { wrapper });
    title("Keep it");
    await waitFor(() => expect(button(label).disabled).toBe(false));
    fireEvent.click(button(label));
    await waitFor(() => expect(writes()).toHaveLength(1));
    // Pressing it again sends nothing. A second write would be recorded only after the mutation's own
    // awaited steps, so the count is read a moment later, not at once.
    fireEvent.click(button(label));
    fireEvent.click(button(label));
    await new Promise((r) => setTimeout(r, 50));
    expect(writes().map((w) => w.name)).toEqual([name]);
    // And the button says why: it is busy, and cannot be pressed.
    expect(button(label).disabled).toBe(true);
  });
});

describe("a blank title", () => {
  it("sends nothing, whether pressed or submitted", async () => {
    render(<CardForm project="acme" onClose={() => {}} />, { wrapper });
    title("   ");
    expect(button("Create card").disabled).toBe(true);
    fireEvent.click(button("Create card"));
    // A form submitted by any other road (Enter in a field) is refused by the handler itself.
    fireEvent.submit(screen.getByLabelText("Title").closest("form")!);
    await new Promise((r) => setTimeout(r, 20));
    expect(writes()).toEqual([]);
  });
});

describe("an answer that comes after the form was left", () => {
  it("says the card was created", async () => {
    const form = render(<CardForm project="acme" onClose={() => {}} />, { wrapper });
    title("Keep it");
    await waitFor(() => expect(button("Create card").disabled).toBe(false));
    fireEvent.click(button("Create card"));
    await waitFor(() => expect(writes()).toHaveLength(1));
    form.unmount();
    server.answers[0]!.ok({ ok: true, message: "Created #8.", data: { issue: "8" } });
    await waitFor(() => expect(toasts()).toEqual([["ok", "Card created", "Created #8."]]));
  });

  it("says the save was not confirmed when the answer was lost", async () => {
    const form = render(<CardForm project="acme" editing={{ ref: "7", title: "Keep it", body: "## Objective\n\nKeep it" }} onClose={() => {}} />, { wrapper });
    await waitFor(() => expect(button("Save").disabled).toBe(false));
    fireEvent.click(button("Save"));
    await waitFor(() => expect(writes()).toHaveLength(1));
    form.unmount();
    server.answers[0]!.fail(new Unreachable("connection lost"));
    await waitFor(() => expect(useToasts.getState().toasts.map((t) => [t.tone, t.title])).toEqual([["alarm", expect.stringMatching(/unconfirmed/)]]));
  });
});
