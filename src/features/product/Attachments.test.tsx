// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#75. A file sent with a message is kept for the conversation that
// is open, the room or one of the person's own by its session; what a message may carry (types,
// size, count) is read and applied before anything goes up; each file shows its picture, size and
// whether it is sending, refused or ready, and a message waits for them; dropping files shows the
// box will take them; a pasted screenshot is named for when it was taken; and the message sent
// carries its files at once. The page is the real one; the server and the conversation are
// stand-ins.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductPage } from "./ProductPage";
import { keys } from "../../api/queries";
import { mayDoAll } from "../../testing/mayDoAll";

const KEPT = "a".repeat(64);
const server = vi.hoisted(() => ({
  limits: {} as Record<string, unknown>,
  limitsRead: 0,
  uploads: [] as { url: string; name: string }[],
  /** What the server was asked to do, the list of conversations aside; and whether it refuses. */
  acts: [] as { name: string; params: Record<string, unknown> }[],
  refuses: false,
  /** The id the server answers for a file by its name, where a test gives one. */
  ids: {} as Record<string, string>,
  /** What the server says this person may do, where a test gives it: asked only then. */
  may: null as null | Record<string, { allowed: boolean; reason?: string; why?: string }>,
  /** Each upload waits for `release()` when held. */
  hold: false,
  waiting: [] as (() => void)[],
  said: [] as { text: string; attachments: unknown[] }[],
  /** Who the server said reads the conversation. */
  readers: "own",
  /** Whether the conversation's connection is up, what the list of conversations said, and how often it was read. */
  presence: "idle",
  keyed: undefined as boolean | undefined,
  lists: 0,
}));

vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    if (path.startsWith("/api/v1/may")) return { roles: ["requester"], actions: server.may ?? {} };
    if (path !== "/api/v1/product/borea/attachments") return {};
    server.limitsRead += 1;
    return server.limits;
  },
}));
vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, unknown>) => {
    if (name !== "product_sessions") {
      server.acts.push({ name, params });
      if (server.refuses) throw new Error("a file in the project's room is everybody's");
      return { ok: true, message: "", data: {} };
    }
    server.lists += 1;
    return { ok: true, message: "", data: { sessions: [], keyed: server.keyed } };
  },
}));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({
    turns: [],
    presence: { state: server.presence },
    ready: true,
    readers: server.readers,
    earlier: false,
    refusal: "",
    staged: null,
    setStaged: () => {},
    note: () => {},
    say: (text: string, attachments: unknown[]) => (server.said.push({ text, attachments }), true),
    loadEarlier: () => {},
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "borea" }),
}));

function open(where: { room?: boolean; session?: string } = {}) {
  localStorage.setItem("bf.prod.room", where.room ? "1" : "0");
  if (where.session) localStorage.setItem("bf.prod.session.borea", where.session);
  const client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  // A server that says what this person may do, where a test gives its answer (`server.may`).
  if (server.may) client.setQueryData(keys.version, { version: "1", reads: ["may"] });
  const tree = () => (
    <QueryClientProvider client={client}>
      <ProductPage />
    </QueryClientProvider>
  );
  const view = render(tree());
  return { again: () => view.rerender(tree()) };
}
const file = (name: string, size = 10, type = "text/plain") => new File(["x".repeat(size)], name, { type });
const pick = (...files: File[]) => fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files } });
const chips = () => (screen.queryByRole("list", { name: "Files for this message" }) ? within(screen.getByRole("list", { name: "Files for this message" })).getAllByRole("listitem") : []);
const box = () => screen.getByLabelText(/^Message /) as HTMLTextAreaElement;
const send = () => fireEvent.keyDown(box(), { key: "Enter" });
/** Long enough for whatever is on its way to arrive, by turns of the event loop and not by the clock. */
const quiet = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollTo = () => {};
  server.limits = { accept: [".png", ".pdf", ".txt"], max_bytes: 1000, max_per_message: 2 };
  server.limitsRead = 0;
  server.uploads = [];
  server.acts = [];
  server.refuses = false;
  server.ids = {};
  server.may = null;
  server.hold = false;
  server.waiting = [];
  server.said = [];
  Object.assign(server, { readers: "own", presence: "idle", keyed: undefined, lists: 0 });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:picture", revokeObjectURL: () => {} }));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const name = decodeURIComponent(new Headers(init.headers).get("x-attachment-name") ?? "");
    server.uploads.push({ url, name });
    if (server.hold) await new Promise<void>((go) => server.waiting.push(go));
    return new Response(JSON.stringify({ ok: true, id: server.ids[name] ?? KEPT, name, type: "text/plain", size: 10 }), { status: 200 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("which conversation a file is kept for", () => {
  it.each([
    [{ session: "s1" }, "/api/product/borea/attachments?room=0&session=s1"],
    [{ room: true }, "/api/product/borea/attachments?room=1"],
    [{}, "/api/product/borea/attachments?room=0"],
  ])("%o", async (where, url) => {
    open(where);
    await screen.findByLabelText(/^Message /);
    pick(file("notes.txt"));
    await waitFor(() => expect(server.uploads).toEqual([{ url, name: "notes.txt" }]));
  });
});

// A file goes up as it is attached, before any message, to the conversation the server makes of the
// request. For a browser with none of its own that is the project's room.
describe("a file attached in one's own conversation", () => {
  it("waits for the server's word that it is one's own, and then goes up", async () => {
    server.readers = "";
    const view = open();
    pick(file("notes.txt"), file("taken-off.txt"));
    await waitFor(() => expect(chips()).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Remove taken-off.txt" }));
    expect(chips()[0]!.getAttribute("data-status")).toBe("sending");
    expect(server.uploads).toEqual([]);
    server.readers = "own";
    view.again();
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("ready"));
    expect(server.uploads.map((u) => u.name)).toEqual(["notes.txt"]);
  });

  it("never goes up where the server opened the project's room, before its word or after, and says why", async () => {
    server.readers = "";
    const view = open();
    pick(file("notes.txt"));
    server.readers = "project";
    view.again();
    pick(file("more.txt"));
    await waitFor(() => expect(chips()).toHaveLength(2));
    for (const chip of chips()) expect(chip.textContent).toContain("not sent: this browser can only write to the project room");
    expect(server.uploads).toEqual([]);
  });

  // The list was read while the browser still kept its cookie. The server says otherwise of the conversation
  // it opens after that, and a file that went up on the list's word would be the project's by then.
  it("does not go up on the word of the list of conversations, which can be older than the browser's cookies", async () => {
    Object.assign(server, { readers: "", keyed: true });
    const view = open({ session: "s1" });
    await waitFor(() => expect(server.lists).toBeGreaterThan(0));
    await quiet();
    pick(file("notes.txt"));
    await quiet();
    expect(chips()[0]!.getAttribute("data-status")).toBe("sending");
    expect(server.uploads).toEqual([]);
    server.readers = "project";
    view.again();
    await waitFor(() => expect(chips()[0]!.textContent).toContain("not sent: this browser can only write to the project room"));
    expect(server.uploads).toEqual([]);
  });

  it.each([
    ["own", ["notes.txt"]],
    ["project", []],
  ])("waits while the connection is down, whatever was said before it dropped, and follows the next word: %s", async (readers, sent) => {
    server.presence = "connecting";
    const view = open();
    pick(file("notes.txt"));
    await quiet();
    expect(server.uploads).toEqual([]);
    Object.assign(server, { presence: "idle", readers });
    view.again();
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).not.toBe("sending"));
    expect(server.uploads.map((u) => u.name)).toEqual(sent);
  });
});

describe("what a message may carry", () => {
  it("is applied before anything goes up: type, size and count, each said", async () => {
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    await waitFor(() => expect(server.limitsRead).toBe(1));
    await new Promise((settled) => setTimeout(settled, 0));
    pick(file("tool.exe"), file("big.pdf", 5000), file("a.txt"), file("b.txt"), file("c.txt"));
    await waitFor(() => expect(chips()).toHaveLength(5));
    expect(chips().map((c) => [c.getAttribute("data-status"), c.textContent])).toEqual([
      ["refused", "tool.exenot sent: this type of file is not read here"],
      ["refused", "big.pdfnot sent: larger than the 1000 B a file may be"],
      [expect.any(String), expect.stringMatching(/^a\.txt/)],
      [expect.any(String), expect.stringMatching(/^b\.txt/)],
      ["refused", "c.txtnot sent: at most 2 files in one message"],
    ]);
    await waitFor(() => expect(server.uploads.map((u) => u.name)).toEqual(["a.txt", "b.txt"]));
  });
});

describe("a file on its way", () => {
  it("shows its picture and that it is sending, and the message waits for it", async () => {
    server.hold = true;
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    pick(file("shot.png", 10, "image/png"));
    await waitFor(() => expect(chips()).toHaveLength(1));
    expect(chips()[0]!.querySelector("img")?.getAttribute("src")).toBe("blob:picture");
    expect(chips()[0]!.textContent).toContain("sending…");
    fireEvent.change(box(), { target: { value: "see this" } });
    send();
    expect(server.said).toEqual([]);
    expect(screen.getByText("Wait for the files to finish sending.")).toBeTruthy();
    expect(screen.getByText("Wait for the files to finish sending.").getAttribute("role")).toBe("status");
    server.waiting.forEach((go) => go());
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("ready"));
    expect(screen.queryByText("Wait for the files to finish sending.")).toBeNull();
    expect(screen.getByText(/^Enter sends/).getAttribute("role")).toBe("status");
    expect(chips()[0]!.textContent).toContain("10 B");
    send();
    expect(server.said).toEqual([{ text: "see this", attachments: [{ id: KEPT, name: "shot.png", type: "text/plain", size: 10, url: "blob:picture" }] }]);
    expect(chips()).toEqual([]);
  });

  it("a message of files alone is sent with them", async () => {
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    pick(file("notes.txt"));
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("ready"));
    send();
    expect(server.said).toEqual([{ text: "", attachments: [expect.objectContaining({ id: KEPT, name: "notes.txt" })] }]);
  });
});

describe("a file taken off the message before it is sent", () => {
  const OTHER = "b".repeat(64);
  const takeOff = (name: string) => fireEvent.click(screen.getByRole("button", { name: `Remove ${name}` }));
  const erased = (attachment: string, where: { room: string; session: string }) => ({ name: "product_discard_attachment", params: { project: "borea", attachment, ...where, draft: "1" } });
  /** What the server was asked to erase: the page asks it other things too. */
  const erasures = () => server.acts.filter((a) => a.name === "product_discard_attachment");

  it.each([
    ["one's own conversation", { session: "s1" }, { room: "0", session: "s1" }],
    ["the project's room", { room: true }, { room: "1", session: "" }],
  ])("is erased on the server as the unsent file alone, in %s", async (_, where, said) => {
    open(where);
    await screen.findByLabelText(/^Message /);
    pick(file("notes.txt"));
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("ready"));
    takeOff("notes.txt");
    expect(chips()).toEqual([]);
    await quiet();
    expect(erasures()).toEqual([erased(KEPT, said)]);
  });

  it("is erased once it has arrived, when it was taken off while it went up", async () => {
    server.hold = true;
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    pick(file("notes.txt"));
    await waitFor(() => expect(chips()[0]!.textContent).toContain("sending…"));
    takeOff("notes.txt");
    await quiet();
    expect(erasures()).toEqual([]);
    server.waiting.forEach((go) => go());
    await quiet();
    expect(erasures()).toEqual([erased(KEPT, { room: "0", session: "s1" })]);
    expect(chips()).toEqual([]);
  });

  it("stays on the server while another file of the message has the same bytes", async () => {
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    pick(file("notes.txt"), file("copy.txt"));
    await waitFor(() => expect(chips().map((c) => c.getAttribute("data-status"))).toEqual(["ready", "ready"]));
    takeOff("notes.txt");
    await quiet();
    expect(erasures()).toEqual([]);
    takeOff("copy.txt");
    await quiet();
    expect(erasures()).toEqual([erased(KEPT, { room: "0", session: "s1" })]);
  });

  it.each([
    ["the same name", "notes.txt"],
    ["another name", "copy.txt"],
  ])("stays on the server while a file of its size, under %s, is still going up", async (_, other) => {
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    pick(file("notes.txt"));
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("ready"));
    server.hold = true;
    pick(file(other));
    await waitFor(() => expect(chips()[1]?.textContent).toContain("sending…"));
    fireEvent.click(screen.getAllByRole("button", { name: "Remove notes.txt" })[0]!);
    await quiet();
    expect(erasures()).toEqual([]);
    server.waiting.forEach((go) => go());
    await quiet();
    expect(erasures()).toEqual([]);
    expect(chips().map((c) => c.getAttribute("data-status"))).toEqual(["ready"]);
  });

  it("is erased while a file of another size is still going up", async () => {
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    pick(file("notes.txt"));
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("ready"));
    server.hold = true;
    pick(file("long.txt", 20));
    await waitFor(() => expect(chips()[1]?.textContent).toContain("sending…"));
    takeOff("notes.txt");
    await quiet();
    expect(erasures()).toEqual([erased(KEPT, { room: "0", session: "s1" })]);
  });

  it("takes no other file of the message with it", async () => {
    server.ids = { "other.txt": OTHER };
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    pick(file("notes.txt"), file("other.txt"));
    await waitFor(() => expect(chips().map((c) => c.getAttribute("data-status"))).toEqual(["ready", "ready"]));
    takeOff("other.txt");
    await quiet();
    expect(erasures()).toEqual([erased(OTHER, { room: "0", session: "s1" })]);
    send();
    expect(server.said).toEqual([{ text: "", attachments: [expect.objectContaining({ id: KEPT, name: "notes.txt" })] }]);
  });

  it("asks the server nothing for a file that never went up, nor for one its message carried", async () => {
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    await waitFor(() => expect(server.limitsRead).toBe(1));
    await new Promise((settled) => setTimeout(settled, 0));
    pick(file("movie.mov"));
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("refused"));
    takeOff("movie.mov");
    pick(file("notes.txt"));
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("ready"));
    send();
    await quiet();
    expect(server.said).toHaveLength(1);
    expect(erasures()).toEqual([]);
  });

  it.each([
    ["may", true, 1],
    ["may not", false, 0],
  ])("is asked of the server only where it says this person %s take a file out", async (_, allowed, asked) => {
    server.may = { product_say: { allowed: true }, product_discard_attachment: allowed ? { allowed } : { allowed, reason: "not_role", why: "a product owner takes it out" } };
    open({ session: "s1" });
    // The picker is drawn once the server has said that this person may write here.
    await waitFor(() => expect(document.querySelector('input[type="file"]')).toBeTruthy());
    pick(file("notes.txt"));
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("ready"));
    takeOff("notes.txt");
    await quiet();
    expect(chips()).toEqual([]);
    expect(erasures()).toHaveLength(asked);
  });

  it("is off the message all the same where the server refuses, and nothing is said of it", async () => {
    server.refuses = true;
    open({ room: true });
    await screen.findByLabelText(/^Message /);
    pick(file("notes.txt"));
    await waitFor(() => expect(chips()[0]!.getAttribute("data-status")).toBe("ready"));
    takeOff("notes.txt");
    await quiet();
    expect(erasures()).toHaveLength(1);
    expect(chips()).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/^Enter sends/)).toBeTruthy();
  });
});

describe("dropping and pasting", () => {
  it("shows the conversation takes files while they are held over it", async () => {
    open({ session: "s1" });
    const chat = (await screen.findByLabelText(/^Message /)).closest("section")!;
    fireEvent.dragOver(chat, { dataTransfer: { types: ["Files"], files: [] } });
    expect(chat.getAttribute("data-dropping")).toBe("true");
    fireEvent.drop(chat, { dataTransfer: { types: ["Files"], files: [file("dropped.txt")] } });
    expect(chat.getAttribute("data-dropping")).toBeNull();
    await waitFor(() => expect(server.uploads.map((u) => u.name)).toEqual(["dropped.txt"]));
  });

  it("names a pasted screenshot for when it was taken", async () => {
    open({ session: "s1" });
    await screen.findByLabelText(/^Message /);
    fireEvent.paste(box(), { clipboardData: { files: [file("image.png", 10, "image/png")] } });
    await waitFor(() => expect(server.uploads).toHaveLength(1));
    expect(server.uploads[0]!.name).toMatch(/^screenshot-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.png$/);
  });
});
