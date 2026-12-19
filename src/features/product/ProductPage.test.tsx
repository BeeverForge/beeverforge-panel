// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#49. A person moves between products from the top bar, so the
// conversation left open is each product's own.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retryRead } from "../../app/queryClient";
import { useLive } from "../../live/status";
import { ProductPage } from "./ProductPage";

const room = vi.hoisted(() => ({
  turns: [] as { id: string; who: string; text: string; local?: boolean }[],
  notes: [] as { text: string; label?: string }[],
  asked: [] as string[],
  refused: {} as Record<string, string>,
  project: "",
  opened: [] as string[],
  presence: { state: "idle", ahead: 0 } as { state: string; ahead: number },
  reqs: [{ number: 7, title: "Export", status: "draft" }] as Record<string, unknown>[],
}));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => {
    room.asked.push(name);
    if (room.refused[name]) {
      const { Refusal } = await import("../../api/http");
      throw new Refusal(409, { ok: false, message: room.refused[name] });
    }
    return {
      ok: true,
      message: name === "product_triage" ? "Two cards wait for triage." : "",
      data: name === "product_requirements" ? { requirements: room.reqs } : name === "product_agenda" ? { items: [] } : {},
    };
  },
}));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: (project: string, shared: boolean, session: string) => {
    room.opened.push(`${project} ${shared ? "room" : session || "first"}`);
    return { turns: room.turns, presence: room.presence, ready: true, earlier: false, refusal: "", staged: null, setStaged: () => {}, say: () => true, note: (text: string, how: { label?: string } = {}) => room.notes.push({ text, label: how.label }), loadEarlier: () => {} };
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
  room.asked = [];
  const client = new QueryClient({ defaultOptions: { queries: { retry: retryRead } } });
  const tree = (
    <QueryClientProvider client={client}>
      <ProductPage />
    </QueryClientProvider>
  );
  const view = render(tree);
  return { again: () => view.rerender(tree) };
};

beforeEach(() => {
  localStorage.clear();
  room.presence = { state: "idle", ahead: 0 };
  room.turns = [];
  room.notes = [];
  room.refused = {};
  room.reqs = [{ number: 7, title: "Export", status: "draft" }];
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
  const requirements = () => fireEvent.click(screen.getByRole("button", { name: "Requirements" }));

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
    expect(screen.getByRole("button", { name: "Requirements" }).getAttribute("aria-pressed")).toBe("true");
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

// BeeverForge/beeverforge-panel#97. The room does not go stale, and does not hide a failed read.
describe("a reply of the role", () => {
  const reads = (name: string) => room.asked.filter((n) => n === name).length;

  it("reads again what waits on the person, the cards and the conversations", async () => {
    room.turns = [{ id: "a1", who: "agent", text: "earlier" }];
    const view = open("reply");
    await waitFor(() => expect(reads("product_sessions")).toBe(1));
    // the history read as the conversation opens is no reply
    expect(reads("product_agenda")).toBe(1);
    room.turns = [...room.turns, { id: "a2", who: "agent", text: "done" }];
    view.again();
    await waitFor(() => expect(reads("product_sessions")).toBe(2));
    await waitFor(() => expect(reads("product_agenda")).toBe(2));
  });

  it("is not told twice, and a line the page drew itself is no reply", async () => {
    room.turns = [{ id: "a1", who: "agent", text: "earlier" }];
    const view = open("reply-once");
    await waitFor(() => expect(reads("product_sessions")).toBe(1));
    room.turns = [...room.turns, { id: "n1", who: "agent", text: "Done.", local: true }];
    view.again();
    view.again();
    await new Promise((r) => setTimeout(r, 30));
    expect(reads("product_sessions")).toBe(1);
  });
});

describe("a read the server refused", () => {
  it("says the server's sentence for the conversations", async () => {
    room.refused.product_sessions = "the product role is not set up for this project";
    open("refused-sessions");
    expect(await screen.findByText(/the product role is not set up for this project/)).toBeTruthy();
  });

  it("says the server's sentence for what waits on the person", async () => {
    room.refused.product_agenda = "the agenda is not readable by this session";
    open("refused-agenda");
    fireEvent.click(screen.getByRole("button", { name: /^For you/ }));
    expect(await screen.findByText(/the agenda is not readable by this session/)).toBeTruthy();
  });

  it("says the server's sentence for the status", async () => {
    room.refused.product_status = "the product's documents could not be counted";
    open("refused-status");
    fireEvent.click(screen.getByRole("button", { name: "Requirements" }));
    expect(await screen.findByText(/the product's documents could not be counted/)).toBeTruthy();
  });

  it("says the server's sentence for the cards", async () => {
    room.refused.product_board = "the board is not readable by this session";
    open("refused-board");
    fireEvent.click(screen.getByRole("button", { name: "Cards" }));
    expect(await screen.findByText(/the board is not readable by this session/)).toBeTruthy();
    expect(screen.queryByText(/The board could not be read just now/)).toBeNull();
  });
});

describe("the report of the board", () => {
  it("is a line of the conversation, not a toast that leaves", async () => {
    open("report");
    fireEvent.click(screen.getByRole("button", { name: "Cards" }));
    fireEvent.click(await screen.findByRole("button", { name: "Triage the board" }));
    await waitFor(() => expect(room.notes).toEqual([{ text: "Two cards wait for triage.", label: "Triage" }]));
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
    fireEvent.click(screen.getByRole("button", { name: "Requirements" }));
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
