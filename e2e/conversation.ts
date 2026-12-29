// The product conversation, for tests that need a hand on it: its socket passed through to the core
// of the stage (stage/README.md), whose product role is the scripted harness.
import { expect, type Page, type WebSocketRoute } from "@playwright/test";

export type Frame = Record<string, unknown>;

/** The product conversation's socket, passed through to the core. A test can change or hold
 *  back a frame either way, tell the page what the server did not, and drop the connection the way a
 *  network does, after which the page opens another and catches up. */
export async function productStream(page: Page) {
  const s = {
    toPage: (f: Frame): Frame | null => f,
    toServer: (f: Frame): Frame | null => f,
    /** Each address the page opened the socket at. */
    urls: [] as string[],
    /** Every frame the page sent, whether or not it was let through. */
    sent: [] as Frame[],
    /** Every frame the page was handed, as it was handed. */
    received: [] as Frame[],
    /** Each history frame the page was handed. */
    histories: [] as Frame[],
    /** How many connections the page opened, and on which one the last history came. */
    connections: 0,
    historyOn: 0,
    /** Nobody answers: a connection asked for is closed as it opens, as with no network. */
    down: false,
    route: null as WebSocketRoute | null,
  };
  await page.routeWebSocket(/\/api\/product\/stream/, (ws) => {
    if (s.down) return void ws.close();
    const connection = ++s.connections;
    s.urls.push(ws.url());
    const server = ws.connectToServer();
    s.route = ws;
    ws.onMessage((data) => {
      const f = JSON.parse(String(data)) as Frame;
      s.sent.push(f);
      const out = s.toServer(f);
      if (out) server.send(JSON.stringify(out));
    });
    server.onMessage((data) => {
      const out = s.toPage(JSON.parse(String(data)) as Frame);
      if (!out) return;
      s.received.push(out);
      if (out.kind === "history") {
        s.histories.push(out);
        s.historyOn = connection;
      }
      ws.send(JSON.stringify(out));
    });
  });
  return Object.assign(s, {
    says: () => s.sent.filter((f) => f.kind === "say"),
    tell: (f: Frame) => s.route!.send(JSON.stringify(f)),
    /** Closing the page's side closes the server's too; resolves with the history handed after.
     *  WAITED FOR ON A CONNECTION OPENED AFTER THE DROP: a history still on its way for the
     *  subscription before it is not the catch-up, and counting it returned before the page had
     *  opened the conversation again (CI, #293). */
    async drop(): Promise<Frame> {
      const dropped = s.connections;
      await s.route!.close();
      await expect.poll(() => s.historyOn > dropped, { message: "the page did not open the conversation again" }).toBe(true);
      return s.histories.at(-1)!;
    },
  });
}

type Stream = Awaited<ReturnType<typeof productStream>>;

/** Holds the page at the first stage the core tells of a turn, which the next replaces within a
 *  second or so, until the test has read it there. Set before the message is sent. */
export function firstStage(stream: Stream) {
  const through = stream.toPage;
  const held: Frame[] = [];
  let stage = "";
  stream.toPage = (f) => {
    if (stage && (f.kind === "presence" || f.kind === "reply_partial")) return (held.push(f), null);
    if (f.kind === "presence" && f.stage) stage = String(f.stage);
    return through(f);
  };
  return {
    async words() {
      await expect.poll(() => stage, { message: "the server never said what the role is doing" }).not.toBe("");
      return stage;
    },
    release() {
      stream.toPage = through;
      for (const f of held) stream.tell(f);
    },
  };
}

/** Has `lines` said in the project's room, and written in its history. IN THE ROOM, because a line
 *  there that does not name the role is kept as a line of its own and answered by nobody; what is sent
 *  together to the role is joined into one turn. A SOCKET A LINE, because the core takes a socket's
 *  lines one after another: so their order is the core's, not the order given. SOME AT A TIME, so each
 *  is still in the newest page of the history, forty lines, when it is looked for there. */
export async function sayInRoom(page: Page, product: string, lines: string[]) {
  await page.goto(`/p/${product}/product`);
  for (let at = 0; at < lines.length; at += 15) {
    await page.evaluate(
      ({ product, lines }) =>
        Promise.all(
          lines.map(
            (text) =>
              new Promise<void>((kept, failed) => {
                const url = new URL("/api/product/stream", location.href);
                url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
                const socket = new WebSocket(url);
                const read = () => socket.send(JSON.stringify({ kind: "subscribe", project: product, room: true }));
                let sent = false;
                socket.onopen = read;
                socket.onclose = () => failed(new Error(`the room was closed before it held "${text}"`));
                socket.onmessage = ({ data }) => {
                  const f = JSON.parse(String(data)) as { kind: string; ok?: boolean; text?: string; turns?: { text: string }[] };
                  if (f.kind === "ack" && !f.ok) failed(new Error(`the room did not take "${text}": ${f.text}`));
                  if (f.kind !== "history") return;
                  if (f.turns?.some((t) => t.text === text)) {
                    kept();
                    socket.close();
                    return;
                  }
                  if (!sent) socket.send(JSON.stringify({ kind: "say", id: crypto.randomUUID(), text }));
                  sent = true;
                  setTimeout(read, 300);
                };
              }),
          ),
        ),
      { product, lines: lines.slice(at, at + 15) },
    );
  }
}

/** A proposal that waits for the person's answer, HELD BY THE TEST IN THE CORE'S PLACE. The core
 *  offers its buttons to a person it can name and takes the yes from an approver of the product; the
 *  stage's panel is open, so whoever asks is nobody, and what the role proposes there is agreed to by
 *  typing. Told in the core's shapes: what waits, in its own frame and in each history
 *  (`api/product_chat.py::staged_for`); the outcome of `product_answer`; and, after a yes, the click
 *  and the reply to it in the histories that follow. A no is recorded nowhere. */
export function aProposal() {
  const token = `e2e|${Date.now().toString(16)}`;
  const STAGED: Frame = { token, approve: "Confirm and record", reject: "Do not record", proposal: null };
  const TEXT = `Title: Export the trail list (${token})`;
  let waits: Frame | null = STAGED;
  const recorded: Frame[] = [];
  const SAID = { approve: "Recorded: a proposed requirement.", reject: "Right, I've dropped the proposal. Nothing was recorded." };
  return {
    /** What the page is told of each answer. */
    SAID,
    /** What waits, and the words For you lists it with. */
    STAGED,
    TEXT,
    /** Has For you list it while it waits, as the core lists one of the person's own (`product/agenda.py::
     *  from_the_proposals`), in the conversation the page last opened. Set before the page is opened,
     *  which reads the list for its count. */
    async inForYou(page: Page, stream: Stream) {
      await page.route("**/api/act/product_agenda", async (route) => {
        const response = await route.fetch();
        const read = (await response.json()) as { data?: { items?: Frame[] } };
        const session = String(stream.sent.findLast((f) => f.kind === "subscribe")?.session ?? "");
        // Only once a conversation of the test's own is open: the first one is every test's.
        const item = { kind: "proposal", subject: token, direction: "awaited", said: "your answer to a proposal", what: TEXT, text: TEXT, since: new Date().toISOString(), when: "since today", yours: true, to: "you", chip: "awaited from you", card: "", opens: "conversation", at: "own", session, thread: `person:e2e/${session}`, ...STAGED };
        await route.fulfill({ response, json: { ...read, data: { ...read.data, items: [...(read.data?.items ?? []), ...(waits && session ? [item] : [])] } } });
      });
    },
    /** Has it wait on this page. Two pages given the same one share it, as two tabs do. */
    async on(page: Page, stream: Stream) {
      const through = stream.toPage;
      stream.toPage = (f) => {
        const out = through(f);
        return out?.kind === "history" ? { ...out, staged: waits, turns: [...(out.turns as Frame[]), ...recorded] } : out;
      };
      await page.route("**/api/act/product_answer", async (route) => {
        const { params } = route.request().postDataJSON() as { params: { token: string; answer: "approve" | "reject"; message_id: string } };
        // Any other proposal is the core's to answer.
        if (params.token !== token) return route.continue();
        waits = null;
        if (params.answer === "approve") {
          const ts = new Date().toISOString();
          recorded.push(
            { role: "person", actor: "ana", text: "sim", ts, id: params.message_id, in_reply_to: "", mine: true },
            { role: "agent", actor: "Nina", text: SAID.approve, ts, id: "", in_reply_to: params.message_id, mine: false },
          );
        }
        await route.fulfill({ json: { ok: true, message: SAID[params.answer], code: "", data: {} } });
      });
      if (stream.route) stream.tell({ kind: "staged", staged: waits });
    },
  };
}

const LABELS = { approve: "Confirm and record", reject: "Do not record" };
/** What waits in the room of `aRoomToRead`: the proposal's title, and the names of its two buttons. */
export const WAITS = { title: "Export the reconciled lines", ...LABELS };

/** The product's room, TOLD BY THE TEST IN THE CORE'S PLACE: a socket cannot be passed on to the viewers' core
 *  (`e2e/viewer.ts`), and what is said on this one reaches no core. Two lines and a proposal that waits, in the
 *  core's shapes (`api/product_chat.py`), and the agenda that lists it. `said` is handed whatever the page sends
 *  but the frame that asks for the conversation. Set after a viewer is signed in. */
export async function aRoomToRead(page: Page, said: (frame: Frame) => void) {
  const STAGED = { token: "e2e|viewer", ...LABELS, proposal: { title: WAITS.title } };
  const turns = [
    { id: "v1", role: "person", actor: "Ana", text: "Finance needs the week as a file.", ts: "2026-12-04T10:00:00Z", mine: false },
    { id: "v2", role: "agent", actor: "", text: "Shall I write it down?", ts: "2026-12-04T10:00:05Z", mine: false, in_reply_to: "v1" },
  ];
  const agenda = {
    about: "What waits between you and the product role, and since when.",
    empty: "Nothing waits on you or on the role.",
    items: [{ kind: "proposal", subject: STAGED.token, direction: "awaited", said: "an answer to a proposal", chip: "awaited", when: "since 2026-12-04", text: `Title: ${WAITS.title}`, opens: "conversation", at: "room", session: "", ...STAGED }],
  };
  await page.route("**/api/act/product_agenda", (route) => route.fulfill({ json: { ok: true, message: "", data: agenda } }));
  await page.routeWebSocket(/\/api\/product\/stream/, (ws) =>
    ws.onMessage((data) => {
      const frame = JSON.parse(String(data)) as Frame;
      if (frame.kind !== "subscribe") return said(frame);
      ws.send(JSON.stringify({ kind: "subscribed", private: false, room: true, session: "" }));
      ws.send(JSON.stringify({ kind: "history", turns, staged: STAGED, earlier: "" }));
    }),
  );
}

/** A conversation of its own, so no other test's lines or proposals are in it. */
export async function newConversation(page: Page, product: string) {
  await page.goto(`/p/${product}/product`);
  const box = page.getByLabel(/^Message /);
  await expect(box).toBeVisible();
  // On a screen that is not wide the conversations are a drawer, closed until it is asked for.
  const show = page.getByRole("button", { name: "Show the conversations" });
  if (await show.isVisible()) await show.click();
  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  return box;
}

/** The product's views, opened one at a time from the conversation's head (#225). */
export type ProductView = "For you" | "Requirements" | "Cards" | "Documents" | "System";

/** The switch for the product's views, in the conversation's head. */
export const viewButton = (page: Page, name: ProductView) =>
  // For you's name carries its count ("For you 2 waiting"); the others are their name alone.
  page.getByRole("navigation", { name: "The product" }).getByRole("button", name === "For you" ? { name: /^For you/ } : { name: new RegExp(`^${name}( \\d|$)`) });

/** One of the product's views, opened as a person opens it, in the panel beside the conversation.
 *  THE ONE PLACE THAT KNOWS HOW THE PAGE LAYS THE VIEWS OUT: what is in a view is found inside what
 *  this returns, by its role and name. A view already open is left open: pressing its button again
 *  would close it. */
export async function productView(page: Page, name: ProductView) {
  const button = viewButton(page, name);
  await expect(button).toBeVisible();
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  const panel = page.getByRole("complementary", { name, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

/** A line of the conversation: `me` is the person's own, `agent` the role's, `person` another's. */
export const bubbles = (page: Page, who: "me" | "agent" | "person", text: string | RegExp) =>
  page.getByRole("main").locator(`[data-who="${who}"]`).filter({ hasText: text });
