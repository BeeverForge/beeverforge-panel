// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#49. A person moves between products from the top bar, so the
// conversation left open is each product's own.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLive } from "../../live/status";
import { ProductPage } from "./ProductPage";

const room = vi.hoisted(() => ({
  project: "",
  opened: [] as string[],
  presence: { state: "idle", ahead: 0 } as { state: string; ahead: number },
  reqs: [{ number: 7, title: "Export", status: "draft" }] as Record<string, unknown>[],
  findings: [] as Record<string, unknown>[],
  docs: {} as Record<string, unknown>,
  confirmed: [] as string[],
  /** The reads the server refuses: an action's name, or "documents". */
  refuse: [] as string[],
}));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => {
    if (room.refuse.includes("documents")) {
      const { Refusal } = await import("../../api/http");
      throw new Refusal(409, { ok: false, message: "the documents are not readable by this session" });
    }
    return room.docs;
  },
}));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => {
    if (room.refuse.includes(name)) {
      const { Refusal } = await import("../../api/http");
      throw new Refusal(409, { ok: false, message: "the requirements are not readable by this session" });
    }
    return { ok: true, message: "", data: name === "product_requirements" ? { requirements: room.reqs, findings: room.findings } : {} };
  },
}));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: (project: string, shared: boolean, session: string) => {
    room.opened.push(`${project} ${shared ? "room" : session || "first"}`);
    return { turns: [], presence: room.presence, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {} };
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: room.project }),
}));

const open = (project: string) => {
  room.project = project;
  room.opened = [];
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProductPage />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  localStorage.clear();
  room.presence = { state: "idle", ahead: 0 };
  room.reqs = [{ number: 7, title: "Export", status: "draft" }];
  room.findings = [];
  room.docs = {};
  room.confirmed = [];
  room.refuse = [];
  localStorage.setItem("bf.prod.room", "0");
  Element.prototype.scrollTo = () => {};
});
afterEach(cleanup);

describe("the conversation a product was left on", () => {
  it("is opened for that product alone", () => {
    localStorage.setItem("bf.prod.session.borea", "s1");
    open("borea");
    expect(room.opened.at(-1)).toBe("borea s1");
    cleanup();
    open("ceres");
    expect(room.opened.at(-1)).toBe("ceres first");
  });

  it("is remembered under the product's own name", () => {
    localStorage.setItem("bf.prod.session.borea", "s1");
    open("ceres");
    expect(localStorage.getItem("bf.prod.session.ceres")).toBe("");
    expect(localStorage.getItem("bf.prod.session.borea")).toBe("s1");
  });
});

describe("a draft typed in a conversation", () => {
  it("is there again after switching to another conversation and back", () => {
    open("borea");
    const box = () => screen.getByLabelText("Message the product role") as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: "half a thought" } });
    fireEvent.input(box());
    fireEvent.click(screen.getByText("# Project room"));
    expect(box().value).toBe("");
    fireEvent.click(screen.getByText("Your first conversation"));
    expect(box().value).toBe("half a thought");
  });
});

describe("Ask on a requirement", () => {
  const box = () => screen.getByLabelText("Message the product role") as HTMLTextAreaElement;
  const ask = async () => fireEvent.click(await screen.findByRole("button", { name: "Ask" }));
  // The requirements are a view of the panel, opened from the conversation's head (#225).
  const requirements = () => fireEvent.click(screen.getByRole("button", { name: /^Requirements( \d|$)/ }));

  it("fills the box again when the page is opened a second time", async () => {
    open("ask-twice");
    requirements();
    await ask();
    await waitFor(() => expect(box().value).toBe("About requirement 7 (Export): "));
    fireEvent.change(box(), { target: { value: "" } });
    fireEvent.input(box());
    cleanup();
    // The view left open is opened again on the next visit.
    open("ask-twice");
    expect(screen.getByRole("button", { name: /^Requirements( \d|$)/ }).getAttribute("aria-pressed")).toBe("true");
    await ask();
    await waitFor(() => expect(box().value).toBe("About requirement 7 (Export): "));
  });

  it("counts as a draft that survives switching conversation and back", async () => {
    open("ask-draft");
    requirements();
    await ask();
    await waitFor(() => expect(box().value).toBe("About requirement 7 (Export): "));
    fireEvent.click(screen.getByText("# Project room"));
    expect(box().value).toBe("");
    fireEvent.click(screen.getByText("Your first conversation"));
    expect(box().value).toBe("About requirement 7 (Export): ");
  });
});

// BeeverForge/beeverforge-panel#265. The row a breakdown is retried from says what the last one left
// out, from the core's `filed` (not the `unfiled` it no longer sends).
describe("what the last breakdown left out, on the requirement's row", () => {
  const LEFT = [
    { front: "Export the audit trail", why: "the review refused the card" },
    { front: "", why: "" },
  ];
  const rows = async () => {
    open("left-out");
    fireEvent.click(screen.getByRole("button", { name: /^Requirements( \d|$)/ }));
    return (await screen.findAllByRole("listitem"))[0]!;
  };

  it("says how many fronts, beside the retry, and each one's title and cause a click away", async () => {
    room.reqs = [{ number: 7, title: "Export", status: "accepted", filed: { cards: [], not_filed: 2, left_out: LEFT } }];
    const row = await rows();
    expect(within(row).getByText(/2 not filed by the last breakdown/)).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Break down…" })).toBeTruthy();
    const why = row.querySelector("details")!;
    expect(why.open).toBe(false);
    expect(within(why).getByText("Export the audit trail —")).toBeTruthy();
    expect(why.textContent).toContain("the review refused the card");
    expect(why.textContent).toContain("no short reason was recorded");
  });

  it("says nothing of it when none was left out", async () => {
    room.reqs = [{ number: 7, title: "Export", status: "accepted", filed: { cards: [], not_filed: 0, left_out: [] } }];
    const row = await rows();
    expect(within(row).getByRole("button", { name: "Break down…" })).toBeTruthy();
    expect(row.textContent).not.toMatch(/not filed/);
    expect(row.querySelector("details")).toBeNull();
  });

  it("says nothing of it when the row carries no `filed`", async () => {
    room.reqs = [{ number: 7, title: "Export", status: "accepted" }];
    const row = await rows();
    expect(row.textContent).not.toMatch(/not filed/);
  });
});

// BeeverForge/beeverforge-panel#102 (the requirements' part): counts on the views, the findings, and what
// accepting will do.
describe("the requirements of the product", () => {
  const view = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("say how many are written down on their button, and how many documents were read and not", async () => {
    room.reqs = [{ number: 1, title: "A", status: "accepted" }, { number: 2, title: "B", status: "proposed" }];
    room.docs = {
      checked_at: "2026-12-01T10:00:00Z",
      documents: [{ path: "a.md" }, { path: "requirements/0001.md" }],
      documents_internal: [{ path: "b.md" }],
      unreadable: [{ path: "c.pdf", reason: "protected" }],
    };
    open("counts");
    await waitFor(() => expect(screen.getByRole("button", { name: /^Requirements( \d|$)/ }).getAttribute("title")).toBe("Requirements: 2 written down"));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Documents( \d|$)/ }).getAttribute("title")).toBe("Documents: 2 read, 1 could not be read"));
  });

  it("say no count for a read the server refused, never 0", async () => {
    room.refuse = ["product_requirements", "documents"];
    open("no-counts");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("button", { name: /^Requirements( \d|$)/ }).getAttribute("title")).toBe("Requirements");
    expect(screen.getByRole("button", { name: /^Documents( \d|$)/ }).getAttribute("title")).toBe("Documents");
  });

  it("say no count for documents the server has not read yet", async () => {
    room.docs = {};
    open("not-read");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("button", { name: /^Documents( \d|$)/ }).getAttribute("title")).toBe("Documents");
  });

  it("name the button by what is seen, count included, and the words after it", async () => {
    room.reqs = [{ number: 1, title: "A", status: "accepted" }];
    room.docs = { checked_at: "2026-12-01T10:00:00Z", documents: [{ path: "a.md" }], unreadable: [{ path: "c.pdf" }] };
    open("names");
    expect(await screen.findByRole("button", { name: "Requirements 1 written down" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Documents 1 read, 1 could not be read" })).toBeTruthy();
  });

  it("list the findings as the server said them, level, message and path", async () => {
    room.findings = [{ level: "warning", message: "REQ-0003 contradicts REQ-0001", path: "requirements/0003.md" }];
    open("findings");
    view("Requirements");
    expect(await screen.findByText(/REQ-0003 contradicts REQ-0001/)).toBeTruthy();
    expect(screen.getByText(/requirements\/0003\.md/)).toBeTruthy();
    expect(screen.getByText("warning")).toBeTruthy();
  });

  it("list the findings even when nothing is written down", async () => {
    room.reqs = [];
    room.findings = [{ level: "error", message: "the folder is unreadable" }];
    open("findings-empty");
    view("Requirements");
    expect(await screen.findByText(/the folder is unreadable/)).toBeTruthy();
    expect(screen.getByText(/Nothing is written down yet/)).toBeTruthy();
  });

  it("say nothing of findings when there are none", async () => {
    open("no-findings");
    view("Requirements");
    await screen.findByRole("button", { name: "Ask" });
    expect(screen.queryByRole("list", { name: "Findings" })).toBeNull();
  });

  it("tell a requirement read from the code that accepting files no work, and any other that it does", async () => {
    const confirm = vi.spyOn(window, "confirm").mockImplementation((m) => (room.confirmed.push(String(m)), false));
    room.reqs = [
      { number: 7, title: "Export", status: "observed", came_from_the_code: true },
      { number: 8, title: "Mail", status: "proposed" },
    ];
    open("accept-words");
    view("Requirements");
    const accepts = await screen.findAllByRole("button", { name: "Accept" });
    fireEvent.click(accepts[0]!);
    fireEvent.click(accepts[1]!);
    expect(room.confirmed[0]).toMatch(/no work is filed/);
    expect(room.confirmed[1]).toMatch(/work is filed onto the board/);
    expect(room.confirmed[1]).not.toMatch(/no work is filed/);
    confirm.mockRestore();
  });
});

// The head of the conversation says what the session is when the server ended it, in the server's
// own words, and not the role's presence or "reconnecting" for good.
describe("the head of the conversation when the session ended", () => {
  // The head names the conversation open (#225): here the person's first.
  const head = () => screen.getByRole("heading", { name: "Your first conversation" }).parentElement!;
  afterEach(() => useLive.getState().set({ product: "connecting", productEnded: null }));

  it("says signed out when the server said the session was", () => {
    room.presence = { state: "connecting", ahead: 0 };
    useLive.getState().set({ product: "ended", productEnded: { why: "signed_out", detail: "" } });
    open("signed-out");
    expect(within(head()).getByRole("status").textContent).toBe("signed out");
  });

  it("says the server's other reason as that, never as signed out", () => {
    room.presence = { state: "connecting", ahead: 0 };
    useLive.getState().set({ product: "ended", productEnded: { why: "not_allowed", detail: "" } });
    open("not-allowed");
    expect(within(head()).getByRole("status").textContent).toBe("not allowed");
  });

  it("says offline once the page has run out of attempts, not that it is reconnecting", () => {
    room.presence = { state: "connecting", ahead: 0 };
    useLive.getState().set({ product: "offline" });
    open("offline");
    expect(within(head()).getByRole("status").textContent).toBe("offline");
  });

  it("says the role's own presence while the session stands", () => {
    room.presence = { state: "connecting", ahead: 0 };
    useLive.getState().set({ product: "reconnecting" });
    open("reconnecting");
    expect(within(head()).getByRole("status").textContent).toBe("connecting…");
    cleanup();
    room.presence = { state: "idle", ahead: 0 };
    useLive.getState().set({ product: "live" });
    open("live");
    expect(within(head()).getByRole("status").textContent).toBe("");
  });

  it("stops saying it once the page is live again", () => {
    room.presence = { state: "idle", ahead: 0 };
    useLive.getState().set({ product: "ended", productEnded: { why: "signed_out", detail: "" } });
    open("again");
    expect(within(head()).getByRole("status").textContent).toBe("signed out");
    act(() => useLive.getState().set({ product: "live", productEnded: null }));
    expect(within(head()).getByRole("status").textContent).toBe("");
  });
});

describe("the typing bubble", () => {
  const bubble = () => screen.queryByLabelText("Nina is answering") ?? document.querySelector("[aria-label$='is answering']");
  it("is not drawn while the person is queued behind someone", () => {
    room.presence = { state: "thinking", ahead: 2 };
    open("queued");
    expect(bubble()).toBeNull();
  });
  it("is drawn once the role is answering this person", () => {
    room.presence = { state: "answering", ahead: 0 };
    open("answered");
    expect(bubble()).not.toBeNull();
  });
});
