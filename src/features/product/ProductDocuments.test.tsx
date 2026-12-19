// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#74. The Documents tab lists every document the role reads, the
// internal ones too (a document nobody labelled is internal), and every one it could not read,
// leaving the requirements to their own tab; it groups them by folder with their type, searches
// both, downloads each with the person's credential and says when a download fails; and it says
// when the list is cut. The tab is the real one; the server is a stand-in with `DocumentsRead`'s
// shape.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { components } from "../../api/generated/openapi";
import { queryClient } from "../../app/queryClient";
import { useToasts } from "../../ui/toast";
import { ProductDocuments } from "./ProductDocuments";

type DocumentsRead = components["schemas"]["DocumentsRead"];

const server = vi.hoisted(() => ({ docs: {} as unknown, reads: 0, hold: Promise.resolve() as Promise<void> }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    if (path !== "/api/v1/product/borea/documents") throw new Error(`no stand-in for ${path}`);
    server.reads += 1;
    await server.hold;
    return server.docs;
  },
}));

const READ: DocumentsRead = {
  project: "borea",
  checked_at: "2026-12-04T09:00:00Z",
  read: 5,
  listed_all: true,
  documents: [{ path: "policies/returns.md", title: "Returns policy", type: "policy", audience: "client" }],
  documents_internal: [
    { path: "README.md", title: "", type: "overview", audience: "internal" },
    { path: "policies/leave policy.md", title: "Leave policy", type: "policy", audience: "internal" },
    { path: "requirements/0001-export.md", title: "Export", type: "requirement", audience: "internal" },
  ],
  unreadable: [{ path: "contracts/supplier.pdf", type: "contract", audience: "client", reason: "a scanned PDF holds no text" }],
  unreadable_internal: [
    { path: "contracts/old.docx", type: "contract", audience: "internal", reason: "the file is password-protected" },
    { path: "requirements/0002-broken.md", type: "requirement", audience: "internal", reason: "no title" },
  ],
};

let onAsk: (path: string) => void;
function open(docs: DocumentsRead) {
  server.docs = docs;
  onAsk = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProductDocuments project="borea" onAsk={onAsk} />
    </QueryClientProvider>,
  );
}
const folders = () => screen.getAllByRole("group").map((g) => g.querySelector("summary")?.firstChild?.textContent);
const rows = () => [...document.querySelectorAll("li")].map((li) => li.querySelector("b")?.textContent);

beforeEach(() => {
  server.reads = 0;
  server.hold = Promise.resolve();
  useToasts.setState({ toasts: [] });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("what the tab lists", () => {
  it("lists the documents only the role reads, so a repository of internal documents is not empty", async () => {
    open({ ...READ, documents: [], unreadable: [], unreadable_internal: [] });
    await screen.findByText("Leave policy");
    expect(screen.queryByText("The context repository holds no document yet.")).toBeNull();
    expect(rows()).toEqual(["README.md", "Leave policy"]);
  });

  it("shows both lists of what could not be read, each with why", async () => {
    open(READ);
    expect((await screen.findByText("supplier.pdf")).closest("li")?.textContent).toContain("Could not be read: a scanned PDF holds no text");
    expect(screen.getByText("old.docx").closest("li")?.textContent).toContain("Could not be read: the file is password-protected");
  });

  it("leaves the requirements to their own tab", async () => {
    open(READ);
    await screen.findByText("Returns policy");
    expect(screen.queryByText(/requirements\//)).toBeNull();
    expect(screen.queryByText("Export")).toBeNull();
  });

  it("groups them by folder, the repository's root first, each with its path and type", async () => {
    open(READ);
    await screen.findByText("Returns policy");
    expect(folders()).toEqual(["The repository's root", "contracts/", "policies/"]);
    const policies = screen.getAllByRole("group")[2]!;
    expect(within(policies).getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent)).toEqual(["Leave policy", "Returns policy"]);
    expect(screen.getByText("Leave policy").closest("li")?.textContent).toContain("policies/leave policy.md · policy");
  });

  it("searches what was read and what could not be, by title and path", async () => {
    open(READ);
    await screen.findByText("Returns policy");
    fireEvent.change(screen.getByLabelText("Search the documents"), { target: { value: "contracts/" } });
    expect(rows()).toEqual(["old.docx", "supplier.pdf"]);
    fireEvent.change(screen.getByLabelText("Search the documents"), { target: { value: "leave" } });
    expect(rows()).toEqual(["Leave policy"]);
    fireEvent.change(screen.getByLabelText("Search the documents"), { target: { value: "nothing like it" } });
    expect(screen.getByText("No document matches.")).toBeTruthy();
  });

  it("says when the list is cut", async () => {
    open({ ...READ, listed_all: false, read: 140 });
    expect(await screen.findByText("The first 3 of 140 documents are listed.")).toBeTruthy();
  });

  it("says nothing was read yet before the first pass", async () => {
    open({ ...READ, checked_at: null, documents: [], documents_internal: [] });
    expect(await screen.findByText(/The documents have not been read yet/)).toBeTruthy();
  });

  it("asks about a document in the conversation", async () => {
    open(READ);
    await screen.findByText("Leave policy");
    fireEvent.click(within(screen.getByText("Leave policy").closest("li")!).getByRole("button", { name: "Ask" }));
    expect(onAsk).toHaveBeenCalledWith("policies/leave policy.md");
  });
});

// BeeverForge/beeverforge-panel#371. Documents is one of the room's views: opened again, it is read
// again at once, however soon, and shows what it held until the answer lands. The client here has
// the app's own defaults (its few seconds of trust in a read included), so a hold would show.
describe("the tab opened again", () => {
  it("is read again at once, and shows what it held while the answer is on its way", async () => {
    server.docs = READ;
    const client = new QueryClient({ defaultOptions: { queries: { ...queryClient.getDefaultOptions().queries, retry: false } } });
    const tab = () => (
      <QueryClientProvider client={client}>
        <ProductDocuments project="borea" onAsk={() => {}} />
      </QueryClientProvider>
    );
    const first = render(tab());
    await screen.findByText("Leave policy");
    expect(server.reads).toBe(1);
    first.unmount();
    let land!: () => void;
    server.hold = new Promise<void>((r) => (land = r));
    render(tab());
    await waitFor(() => expect(server.reads, "opened again within seconds, it asks again").toBe(2));
    expect(screen.getByText("Leave policy")).toBeTruthy();
    land();
  });
});

describe("downloading a document", () => {
  it("fetches it with the person's credential, at its own address, and saves it under its own name", async () => {
    localStorage.setItem("beeverforge_token", "s3cret");
    const fetched: { url: string; auth: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      fetched.push({ url, auth: new Headers(init.headers).get("authorization") });
      return new Response("# Leave policy", { status: 200 });
    });
    const saved: string[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:doc", revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(`${this.download} ${this.href}`);
    });
    open(READ);
    await screen.findByText("Leave policy");
    fireEvent.click(screen.getByRole("button", { name: "Download policies/leave policy.md" }));
    await waitFor(() => expect(saved).toEqual(["leave policy.md blob:doc"]));
    expect(fetched).toEqual([{ url: "/api/product/borea/documents/file/policies/leave%20policy.md", auth: "Bearer s3cret" }]);
    click.mockRestore();
  });

  it("says, in the server's words, when it could not be downloaded", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ detail: "contracts/old.docx is not a document this product holds" }), { status: 404 }));
    open(READ);
    await screen.findByText("old.docx");
    fireEvent.click(screen.getByRole("button", { name: "Download contracts/old.docx" }));
    await waitFor(() => expect(useToasts.getState().toasts).toHaveLength(1));
    expect(useToasts.getState().toasts[0]).toMatchObject({ tone: "alarm", title: "contracts/old.docx could not be downloaded", body: "contracts/old.docx is not a document this product holds" });
  });
});
