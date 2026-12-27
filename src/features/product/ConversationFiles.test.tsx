// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#94 (the conversation's files): listed with size and where filed,
// filed into the product or discarded after a confirmation, the server's sentence said, and both
// lists read again. The core's `tests/test_the_product_owner_s_page.py` holds the same for `panel.html`.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "../../ui/toast";
import { ConversationFiles } from "./ConversationFiles";
import { discardedKey, useDiscarded } from "./discarded";
import { mayDoAll } from "../../testing/mayDoAll";

const A = "a".repeat(64);
const B = "b".repeat(64);
const hold = vi.hoisted(() => ({
  files: [] as Record<string, unknown>[],
  acts: [] as { name: string; params: Record<string, unknown> }[],
  reads: [] as string[],
  refuse: "",
}));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    hold.reads.push(path);
    return { files: hold.files };
  },
}));
vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, unknown>) => {
    hold.acts.push({ name, params });
    if (hold.refuse) {
      const { Refusal } = await import("../../api/http");
      throw new Refusal(409, { ok: false, message: hold.refuse });
    }
    return { ok: true, message: `${name} done`, data: {} };
  },
}));

let client: QueryClient;
const show = (room = false) => {
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return render(
    <QueryClientProvider client={client}>
      <ConversationFiles project="books" room={room} session="s1" agent="Nina" />
    </QueryClientProvider>,
  );
};
const asking = (question: string) => screen.getByRole("group", { name: question });
const said = () => useToasts.getState().toasts.map((t) => `${t.title}: ${t.body}`);

beforeEach(() => {
  hold.files = [
    { id: A, name: "spec.docx", size: 2048, filed: "" },
    { id: B, name: "ata.pdf", size: 10, filed: "from-chat/2026-09-25-ata.pdf" },
  ];
  hold.acts = [];
  hold.reads = [];
  hold.refuse = "";
  useToasts.setState({ toasts: [] });
  useDiscarded.setState({ keys: new Set() });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the files of a conversation", () => {
  it("are listed with their size and whether, and where, they were filed", async () => {
    show();
    expect(await screen.findByText("spec.docx")).toBeTruthy();
    expect(screen.getByText(/2 KB · only in this conversation/)).toBeTruthy();
    expect(screen.getByText(/10 B · in the product, at/)).toBeTruthy();
    expect(screen.getByText("from-chat/2026-09-25-ata.pdf")).toBeTruthy();
    expect(hold.reads).toEqual(["/api/product/books/attachments?room=0&session=s1"]);
    // only a file that is not the product's yet is offered to be filed; every one can be discarded
    expect(screen.getAllByRole("button", { name: "File into the product" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Discard" })).toHaveLength(2);
  });

  it("draws nothing when the conversation holds no file", async () => {
    hold.files = [];
    const { container } = show();
    await waitFor(() => expect(hold.reads).toHaveLength(1));
    await waitFor(() => expect(container.textContent).toBe(""));
  });

  it("are filed after a confirmation, the server's sentence said and both lists read again", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "File into the product" }));
    expect(asking("File “spec.docx” into the product?").textContent).toContain("from-chat/");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(hold.acts, "declined, and filed anyway").toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "File into the product" }));
    const invalidated = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(screen.getByRole("button", { name: "File into the product" }));
    fireEvent.click(screen.getByRole("button", { name: "File it" }));
    await waitFor(() => expect(hold.acts).toEqual([{ name: "product_file_attachment", params: { project: "books", attachment: A, room: "0", session: "s1" } }]));
    await waitFor(() => expect(said()).toContain("Filed: product_file_attachment done"));
    await waitFor(() => expect(invalidated.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey[0])).toEqual(expect.arrayContaining(["product-files", "product-docs"])));
    await waitFor(() => expect(hold.reads).toHaveLength(2));
  });

  it("are discarded after a confirmation that says it cannot be undone, and read as discarded in the thread", async () => {
    show(true);
    fireEvent.click((await screen.findAllByRole("button", { name: "Discard" }))[0]!);
    expect(asking("Discard “spec.docx”?").textContent).toMatch(/cannot be undone.*still names it.*stays/);
    expect(hold.acts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Discard it" }));
    await waitFor(() => expect(hold.acts).toEqual([{ name: "product_discard_attachment", params: { project: "books", attachment: A, room: "1", session: "" } }]));
    await waitFor(() => expect(said()).toContain("Discarded: product_discard_attachment done"));
    expect(useDiscarded.getState().keys.has(discardedKey({ project: "books", room: true, session: "s1" }, A))).toBe(true);
    await waitFor(() => expect(hold.reads).toHaveLength(2));
  });

  it("say the server's sentence when filing is refused, and are not marked discarded when that is", async () => {
    hold.refuse = "only a product admin may file into the product";
    show();
    fireEvent.click(await screen.findByRole("button", { name: "File into the product" }));
    fireEvent.click(screen.getByRole("button", { name: "File it" }));
    await waitFor(() => expect(said()).toContain("Not filed: only a product admin may file into the product"));
    // the question is still there to be answered again, or withdrawn
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Discard" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Discard it" }));
    await waitFor(() => expect(said().some((t) => t.startsWith("Not discarded"))).toBe(true));
    expect(useDiscarded.getState().keys.size).toBe(0);
  });
});
