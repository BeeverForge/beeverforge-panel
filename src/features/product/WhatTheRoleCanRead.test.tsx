// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#266 (part of #16), the core's
// tests/test_the_system_layer_is_read_through_the_api.py:
// test_the_system_tab_says_what_the_role_can_read_with_dates_or_none and
// test_the_system_tab_says_why_a_dated_item_could_not_be_read. The System tab draws `product_status`'s
// `readable` above the map: the documents, the knowledge bundle and the concepts, each with its
// date or "none", the repositories the bundle lacks, and the reason an item could not be read.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SystemMap } from "./SystemMap";

const server = vi.hoisted(() => ({ status: {} as unknown, fails: false }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async () => ({ state: "not-published", why: "not yet" }),
  post: async () => {
    if (server.fails) throw new Error("the status could not be read");
    return server.status;
  },
}));

const show = (readable: unknown) => {
  server.status = { ok: true, message: "ready", data: readable === undefined ? {} : { readable } };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SystemMap project="quayside" />
    </QueryClientProvider>,
  );
};
const item = async (title: string) => (await screen.findByText(title, { selector: "b" })).closest("li")!.textContent!;
afterEach(() => {
  cleanup();
  server.fails = false;
});

describe("what the role can read", () => {
  it("is said with each item's date or none, and the repositories missing from the bundle, above a map not published yet", async () => {
    show({ documents: { count: 2, at: "2026-11-30" }, bundle: { at: null, missing: ["acme/web"] }, concepts: { count: 0, at: null } });
    expect(await screen.findByRole("heading", { name: "What the role can read" })).toBeTruthy();
    expect(await item("Documents")).toContain("2026-11-30");
    expect(await item("Knowledge bundle")).toContain("none");
    expect(await item("Knowledge bundle")).toContain("no bundle: acme/web");
    expect(await item("Concepts")).toContain("none");
    expect(await screen.findByText("not yet")).toBeTruthy();
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings[0]).toBe("What the role can read");
  });

  it("gives the reason an item with a date could not be read, beside the date", async () => {
    show({
      documents: { count: 1, at: "2026-11-30" },
      bundle: { at: "2026-11-29", why: "acme/api's manifest could not be read", missing: [] },
      concepts: { count: 0, at: null },
    });
    const bundle = await item("Knowledge bundle");
    expect(bundle).toContain("acme/api's manifest could not be read");
    expect(bundle).toContain("2026-11-29");
    expect(bundle).not.toContain("none");
  });

  it("says an item the server left out could not be read, never none", async () => {
    show({ documents: { count: 0, at: null } });
    expect(await item("Knowledge bundle")).toContain("could not be read");
    expect(await item("Concepts")).toContain("could not be read");
  });

  it("says an item with a reason and no date has none, beside the reason", async () => {
    show({
      documents: { count: null, at: null, why: "the documents' index could not be read — see the worker's log" },
      bundle: { at: null, why: "the context repository could not be read here, so its bundles are not known", missing: [] },
      concepts: { count: null, at: null },
    });
    const documents = await item("Documents");
    expect(documents).toContain("the documents' index could not be read");
    expect(documents).toContain("none");
    expect(await item("Knowledge bundle")).toContain("none");
  });

  it("says the server's answer carried nothing, when it answered and sent no `readable`", async () => {
    show(undefined);
    expect(await screen.findByText("The server's answer carried nothing about what the role can read.")).toBeTruthy();
  });

  it("says a failed read with its cause, as a failure", async () => {
    server.fails = true;
    show({});
    const note = await screen.findByText(/What the role can read could not be read — the status could not be read/);
    expect(note.closest('[role="status"]')).toBeTruthy();
    expect(screen.queryByText(/just now/)).toBeNull();
  });
});
