// @vitest-environment jsdom
// Who reads the conversation on screen is the server's to say. A browser that keeps no cookies asks for
// its own conversation and is given the project's room (the core's `api/product_chat.py`,
// `conversation_for`), and the page called it private. Here the page says what the server said, and what
// a person writes there stays with them until they send it to the room themselves. The page, the dock's
// drawer and the conversation's hook are the real ones; the socket and the server's answers are stand-ins.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLive } from "../../live/status";
import DockDrawer from "./DockDrawer";
import { ProductPage } from "./ProductPage";

/** What the list of conversations says, how often it was read, and the product open: a draft and a
 *  message not sent outlive the page, as they do in a browser, so each test has a product of its own. */
const server = vi.hoisted(() => ({ keyed: true as boolean | undefined, lists: 0, project: "", n: 0, sessions: [] as unknown[] }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => {
    if (name !== "product_sessions") return { ok: true, message: "", data: {} };
    server.lists += 1;
    return { ok: true, message: "", data: { agent: "Nina", sessions: server.sessions, keyed: server.keyed } };
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: server.project }),
}));

class Socket {
  static all: Socket[] = [];
  static OPEN = 1;
  readyState = Socket.OPEN;
  sent: { kind: string; id?: string; text?: string; room?: boolean; session?: string }[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    Socket.all.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  send(frame: string) {
    this.sent.push(JSON.parse(frame));
  }
  close() {}
}
const socket = () => Socket.all.at(-1)!;
const hear = (...frames: Record<string, unknown>[]) => act(() => frames.forEach((f) => socket().onmessage?.({ data: JSON.stringify(f) })));
/** What the core opens: the person's own conversation, or the project's room, asked for or in its place. */
const opens = (reads: "own" | "project", turns: unknown[] = []) =>
  hear({ kind: "subscribed", private: reads === "own", room: reads === "project", session: "" }, { kind: "history", turns, staged: null });
const REFUSED = "that is not a conversation of yours this page can open.";
/** Every message that reached the server, on any connection. */
const said = () => Socket.all.flatMap((s) => s.sent.filter((f) => f.kind === "say"));

async function openPage(at: { room?: boolean; session?: string } = {}) {
  localStorage.setItem("bf.prod.room", at.room ? "1" : "0");
  if (at.session) localStorage.setItem(`bf.prod.session.${server.project}`, at.session);
  mount(<ProductPage />);
  await screen.findByLabelText("Message Nina");
  await screen.findByRole("complementary", { name: "Conversations" });
}
async function openDock() {
  localStorage.setItem("bf.prod.room", "0");
  mount(<DockDrawer project={server.project} onClose={() => {}} />);
  await screen.findByLabelText("Message Nina");
}
const mount = (what: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{what}</QueryClientProvider>);

const rail = () => within(screen.getByRole("complementary", { name: "Conversations" }));
/** The conversation's own head: in the dock, the drawer's stands above it. */
const head = () => [...document.querySelectorAll("header")].at(-1)!;
const first = () => rail().getByRole("button", { name: /^Your first conversation/ });
const fresh = () => rail().getByRole<HTMLButtonElement>("button", { name: "New conversation" });
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message Nina");
const why = () => screen.queryByRole("group", { name: "Who reads this conversation" });
const type = (value: string) => fireEvent.input(box(), { target: { value } });
const send = (text: string) => {
  type(text);
  fireEvent.keyDown(box(), { key: "Enter" });
};
/** Any word that says the conversation is one person's alone. */
const PRIVATE = /private|only you/i;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("WebSocket", Socket);
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  window.matchMedia = ((query: string) => ({ matches: /min-width/.test(query), media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1600 });
  Socket.all = [];
  Object.assign(server, { keyed: true, lists: 0, sessions: [], project: `borea${++server.n}` });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useLive.getState().set({ product: "connecting", productEnded: null });
});

describe("who reads a conversation", () => {
  it("is not said until the server has said it, in the head, the rail or its note", async () => {
    server.keyed = undefined;
    await openPage();
    await waitFor(() => expect(socket().sent).toMatchObject([{ kind: "subscribe", room: false }]));
    expect(document.body.textContent).not.toMatch(PRIVATE);
    expect(head().textContent).not.toMatch(/shared/i);
    expect(why()).toBeNull();
  });

  it("is the person alone where the server opened their own, and nothing more is asked of them there", async () => {
    await openPage();
    opens("own");
    expect(head().textContent).toContain("Private");
    expect(rail().getByText("Only you can read this conversation.")).toBeTruthy();
    expect(first().textContent).toContain("private — only you");
    expect(why()).toBeNull();
    send("How far along is it?");
    expect(said().map((f) => f.text)).toEqual(["How far along is it?"]);
    expect(screen.queryByRole("button", { name: "Take it back" })).toBeNull();
    expect(fresh().disabled).toBe(false);
  });

  it("is the project where the server opened its room in place of one's own: nothing says private, and why is said before anything is written", async () => {
    await openPage();
    opens("project", [{ role: "person", text: "Is it built?", id: "x1", actor: "", mine: false, ts: "2026-12-04T10:00:00Z" }]);
    expect(document.body.textContent).not.toMatch(PRIVATE);
    expect(within(head()).getByRole("heading", { name: "Project room" })).toBeTruthy();
    expect(head().textContent).toContain("Shared");
    expect(rail().getByText("The project reads what is written here. What you write is held until you send it there.")).toBeTruthy();
    expect(first().textContent).toContain("opens the project room in this browser");
    const row = why()!;
    expect(within(row).getByRole("status").textContent).toBe("The project reads what is written here");
    expect(row.textContent).toContain("This browser keeps no cookies from this page");
    expect(row.textContent).toContain("let the browser keep cookies for this page and try again");
    // Told to who comes to the box without passing by the row.
    const described = box().getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent).join(" ");
    expect(described).toMatch(/^The project reads what is written here This browser keeps no cookies/);
  });

  it("is said of the conversation it was said of, and not of the next one opened", async () => {
    await openPage();
    opens("own");
    fireEvent.click(fresh());
    expect(head().textContent).not.toMatch(PRIVATE);
    expect(rail().queryByText("Only you can read this conversation.")).toBeNull();
    opens("own");
    expect(head().textContent).toContain("Private");
  });

  it("has the list read again, once, where it said otherwise than the conversation that opened", async () => {
    await openPage();
    await waitFor(() => expect(server.lists).toBe(1));
    server.keyed = false;
    opens("project");
    await waitFor(() => expect(server.lists).toBe(2));
    opens("project");
    await act(async () => {});
    expect(server.lists).toBe(2);
  });

  it("is the project in the room the person chose, where no row explains it and a message goes at once", async () => {
    server.keyed = false;
    await openPage({ room: true });
    opens("project");
    expect(head().textContent).toContain("Shared");
    expect(why()).toBeNull();
    send("Is it built?");
    expect(said().map((f) => f.text)).toEqual(["@po Is it built?"]);
    await waitFor(() => expect(document.body.textContent).not.toMatch(PRIVATE));
  });
});

describe("what is written where the server opened the room in place of one's own", () => {
  const held = (text: string) => within(screen.getByText(text).closest<HTMLElement>("[data-who]")!);
  const toRoom = (text: string) => fireEvent.click(held(text).getByRole("button", { name: "Send it to the project room" }));
  // What the server's list says to such a browser.
  beforeEach(() => void (server.keyed = false));

  it("is held in the thread, whether it was sent before the server said or after, and says why", async () => {
    server.keyed = true;
    await openPage();
    send("before");
    expect(screen.queryByRole("button", { name: "Take it back" }), "a private conversation being opened is no failure").toBeNull();
    opens("project");
    send("after");
    for (const text of ["before", "after"]) {
      expect(held(text).getByText("Not sent: this browser can only write to the project room")).toBeTruthy();
      expect(held(text).getAllByRole("button").map((b) => b.textContent)).toEqual(["Send it to the project room", "Take it back"]);
    }
    expect(said()).toEqual([]);
    expect(document.body.textContent).not.toContain("Waits to send");
  });

  it("goes to the room when the person sends it there, once, named as the room needs it, and alone", async () => {
    await openPage();
    opens("project");
    send("Is it built?");
    send("Keep this one");
    toRoom("Is it built?");
    await waitFor(() => expect(socket().sent).toMatchObject([{ kind: "subscribe", room: true }]));
    expect(said(), "sent before the room was open").toEqual([]);
    opens("project");
    expect(said().map((f) => f.text)).toEqual(["@po Is it built?"]);
    expect(socket().sent.at(-1)!.kind).toBe("say");
    expect(rail().getByRole("button", { name: /^# Project room/ }).getAttribute("aria-current")).toBe("true");
    // The other one is still where it was written, and its row says so.
    expect(screen.queryByText("Keep this one")).toBeNull();
    expect(first().textContent).toContain("A message is held: open it to send it or take it back");
    fireEvent.click(first());
    opens("project");
    expect(held("Keep this one").getByRole("button", { name: "Take it back" })).toBeTruthy();
    expect(screen.queryByText("Is it built?")).toBeNull();
    expect(said()).toHaveLength(1);
  });

  it("comes back to the box when the person takes it back, after what is being written, and never goes", async () => {
    await openPage();
    opens("project");
    send("Is it built?");
    type("And the prices?");
    fireEvent.click(held("Is it built?").getByRole("button", { name: "Take it back" }));
    expect(box().value).toBe("And the prices?\nIs it built?");
    expect(document.activeElement).toBe(box());
    expect(document.querySelector("[data-waits]")).toBeNull();
    opens("own");
    expect(said()).toEqual([]);
  });

  it("is not offered to the room with files the server kept for the person alone, and gives them back with its words", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: true, id: "a".repeat(64), name: "prices.txt", type: "text/plain", size: 10 }), { status: 200 }));
    server.keyed = true;
    await openPage();
    opens("own");
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "prices.txt", { type: "text/plain" })] } });
    const files = () => screen.queryByRole("list", { name: "Files for this message" });
    await waitFor(() => expect(files()?.querySelector("li")?.getAttribute("data-status")).toBe("ready"));
    // The connection goes, the message waits, and the browser that comes back has no cookie any more.
    socket().readyState = 3;
    act(() => socket().onclose?.());
    send("Are these right?");
    expect(files()).toBeNull();
    fireEvent(window, new Event("online"));
    await act(async () => {});
    opens("project");
    expect(held("Are these right?").getByText("Not sent: this browser can only write to the project room, and its files were attached for you alone")).toBeTruthy();
    expect(held("Are these right?").queryByRole("button", { name: "Send it to the project room" })).toBeNull();
    fireEvent.click(held("Are these right?").getByRole("button", { name: "Take it back" }));
    expect(box().value).toBe("Are these right?");
    expect(files()?.textContent).toContain("prices.txt");
    expect(said()).toEqual([]);
    // Without them, it is the person's to send there.
    fireEvent.click(screen.getByRole("button", { name: "Remove prices.txt" }));
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(held("Are these right?").getByRole("button", { name: "Send it to the project room" })).toBeTruthy();
  });

  it("goes to the person's own conversation once trying again opens it, and the row goes", async () => {
    await openPage();
    opens("project");
    send("Is it built?");
    const refused = socket();
    await waitFor(() => expect(fresh().disabled).toBe(true));
    fireEvent.click(within(why()!).getByRole("button", { name: "Try again" }));
    await act(async () => {});
    expect(socket()).not.toBe(refused);
    expect(document.activeElement).toBe(box());
    opens("own");
    expect(why()).toBeNull();
    expect(head().textContent).toContain("Private");
    expect(fresh().disabled, "the list was read before the conversation opened, and is the older word").toBe(false);
    expect(said().map((f) => f.text)).toEqual(["Is it built?"]);
    expect(socket().sent.at(-1)!.text).toBe("Is it built?");
  });
});

describe("a conversation of one's own by name, in a browser that has none", () => {
  it("shows the server's sentence, holds what is written, and offers no new conversation as if it worked", async () => {
    server.keyed = false;
    await openPage({ session: "s1abc" });
    await waitFor(() => expect(socket().sent).toMatchObject([{ kind: "subscribe", room: false, session: "s1abc" }]));
    hear({ kind: "refused", why: REFUSED });
    expect(screen.getByText(REFUSED)).toBeTruthy();
    await waitFor(() => expect(fresh().disabled).toBe(true));
    expect(document.getElementById(fresh().getAttribute("aria-describedby")!)!.textContent).toContain("This browser keeps no cookies from this page, so it has no conversation of its own.");
    expect(within(why()!).getByRole("status").textContent).toBe("This browser has no conversation of its own");
    expect(document.body.textContent).not.toMatch(PRIVATE);
    expect(rail().getByText("this browser cannot open it")).toBeTruthy();
    send("Is it built?");
    expect(screen.getByRole("button", { name: "Send it to the project room" })).toBeTruthy();
    expect(said()).toEqual([]);
  });

  it("is refused in the server's sentence alone where the browser has conversations of its own", async () => {
    await openPage({ session: "s1abc" });
    await waitFor(() => expect(first().textContent).toContain("private — only you"));
    hear({ kind: "refused", why: REFUSED });
    expect(screen.getByText(REFUSED)).toBeTruthy();
    expect(why()).toBeNull();
    expect(fresh().disabled).toBe(false);
  });
});

describe("a conversation that was open as the person's own, and is refused", () => {
  /** The connection drops and comes back, with whatever cookies the browser has by then. */
  const reconnects = async () => {
    fireEvent(window, new Event("online"));
    await act(async () => {});
  };

  it("is called private no longer as the connection comes back, and takes no file and no message", async () => {
    const uploads = vi.fn(async () => new Response(JSON.stringify({ ok: true, id: "a".repeat(64), name: "prices.txt", type: "text/plain", size: 10 }), { status: 200 }));
    vi.stubGlobal("fetch", uploads);
    await openPage({ session: "s1abc" });
    opens("own");
    expect(head().textContent).toContain("Private");
    socket().readyState = 3;
    act(() => socket().onclose?.());
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "prices.txt", { type: "text/plain" })] } });
    server.keyed = false;
    await reconnects();
    hear({ kind: "refused", why: REFUSED });
    expect(head().textContent).not.toMatch(PRIVATE);
    expect(rail().queryByText("Only you can read this conversation.")).toBeNull();
    await waitFor(() => expect(fresh().disabled).toBe(true));
    expect(document.body.textContent).not.toMatch(PRIVATE);
    expect(within(why()!).getByRole("status").textContent).toBe("This browser has no conversation of its own");
    send("Is it built?");
    await act(async () => {});
    expect(uploads).not.toHaveBeenCalled();
    expect(said()).toEqual([]);
  });

  it("holds what is written next, where it is refused on a connection that never dropped", async () => {
    await openPage();
    opens("own");
    hear({ kind: "resync" }, { kind: "refused", why: REFUSED });
    expect(head().textContent).not.toMatch(PRIVATE);
    send("Is it built?");
    expect(said()).toEqual([]);
    opens("own");
    expect(head().textContent).toContain("Private");
    expect(said().map((f) => f.text)).toEqual(["Is it built?"]);
  });

  it("stays the person's own where all that broke is a page of its earlier lines", async () => {
    await openPage();
    opens("own");
    hear({ kind: "refused", id: "", why: "something broke on our side", conversation: "c1" });
    expect(screen.getByText("something broke on our side")).toBeTruthy();
    expect(head().textContent).toContain("Private");
  });
});

describe("the dock's drawer", () => {
  it("says who reads it by the server's word too, and holds what is written until the person sends it to the room", async () => {
    await openDock();
    expect(document.body.textContent).not.toMatch(PRIVATE);
    opens("project");
    expect(document.body.textContent).not.toMatch(PRIVATE);
    expect(within(head()).getByRole("heading", { name: "Project room" })).toBeTruthy();
    expect(why()).toBeTruthy();
    send("Is it built?");
    expect(said()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Send it to the project room" }));
    await waitFor(() => expect(socket().sent).toMatchObject([{ kind: "subscribe", room: true }]));
    opens("project");
    expect(said().map((f) => f.text)).toEqual(["@po Is it built?"]);
    expect(why()).toBeNull();
  });

  it("shows the server's refusal of one's own by name, and why this browser has none", async () => {
    server.keyed = false;
    localStorage.setItem(`bf.prod.session.${server.project}`, "s1abc");
    await openDock();
    hear({ kind: "refused", why: REFUSED });
    expect(screen.getByText(REFUSED)).toBeTruthy();
    expect(within(why()!).getByRole("status").textContent).toBe("This browser has no conversation of its own");
    expect(document.body.textContent).not.toMatch(PRIVATE);
  });

  it("says private where the server opened the person's own", async () => {
    await openDock();
    opens("own");
    expect(head().textContent).toContain("Private");
    expect(why()).toBeNull();
  });
});
