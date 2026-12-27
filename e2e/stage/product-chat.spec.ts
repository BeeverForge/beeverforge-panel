// The conversation with the product role, as the product room holds it. These carry the promises the
// core's guards hold `panel.html` to (#16, slice b); each test names the core's file it carries. The
// role's replies are the scripted harness's (stage/README.md).
import { readFileSync } from "node:fs";
import { type Page, type Request, type WebSocketRoute } from "@playwright/test";
import { expect, test } from "../test";
import { bubbles, firstStage, type Frame, newConversation, productStream, productView, sayInRoom } from "../conversation";
import { outcomeLine } from "./stage";

const PRODUCT = "tidepool-mobile";
const thread = (page: Page) => page.locator('div[aria-live="polite"]');
const presence = (page: Page) => page.getByRole("main").locator("header").getByRole("status");

// Core: tests/test_a_turn_says_what_it_is_doing_while_the_person_waits.py
test("while the role works, one line says what it is doing, replaced as it moves, and a place in line is never hidden", async ({ page }) => {
  const stream = await productStream(page);
  const box = await newConversation(page, PRODUCT);
  const first = firstStage(stream);
  await box.fill(`How far along is the offline map?\n${outcomeLine("streams")}`);
  await box.press("Enter");
  // The core's own stage, in its words: told in the presence frame, never as a line.
  const stage = await first.words();
  await expect(presence(page)).toContainText(stage);
  first.release();
  await expect(bubbles(page, "agent", /./)).toHaveCount(1, { timeout: 40_000 });
  await expect(presence(page)).not.toContainText(stage);

  stream.tell({ kind: "presence", state: "thinking", ahead: 0, stage: "reading the board" });
  await expect(presence(page)).toContainText("reading the board");
  stream.tell({ kind: "presence", state: "thinking", ahead: 0, stage: "reviewing the card (1/2)" });
  await expect(presence(page)).toContainText("reviewing the card (1/2)");
  await expect(page.getByText("reading the board"), "the stage before was kept beside the one that replaced it").toHaveCount(0);
  // Where the answer will be, the role's own bubble says it too (#317). That bubble is no line of the
  // conversation, and a screen reader is told the stage by the head's line alone.
  const said = thread(page).locator('[data-who]:not([data-who="writing"])');
  await expect(said).toHaveCount(2);
  await expect(said.filter({ hasText: "reviewing the card" }), "a stage was drawn in the conversation as something said").toHaveCount(0);
  await expect(thread(page).locator('[data-who="writing"]')).toContainText("reviewing the card (1/2)");
  await expect(thread(page).locator('[data-who="writing"]')).toHaveAttribute("aria-live", "off");
  stream.tell({ kind: "presence", state: "thinking", ahead: 0 });
  await expect(presence(page)).toContainText(/is thinking$/);
  // Waiting in line behind someone else, the person is told their place, whatever the stage.
  stream.tell({ kind: "presence", state: "thinking", ahead: 1, stage: "reading the board" });
  await expect(presence(page)).toContainText("1 ahead of you");
  await expect(presence(page), "a stage hid the person's place in line").not.toContainText("reading the board");
});

/** The role's handles, as the core reads them (`HANDLES` in `beeverforge/product/addressing.py`). */
function coreHandles(): string[] {
  const source = readFileSync("contract/product/addressing.py", "utf8");
  const tuple = /^HANDLES = \(([^)]*)\)/m.exec(source)?.[1];
  if (!tuple) throw new Error("contract/product/addressing.py no longer defines HANDLES: the rule this test holds is read from it");
  return [...tuple.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
}

test.describe("a message in the project room is addressed to the role", () => {
  /** Sends `words` from the box and returns what reached the server. Nothing is let through, so
   *  the room the other tests read is left as it was. */
  async function sent(page: Page, stream: Awaited<ReturnType<typeof productStream>>, words: string) {
    const box = page.getByLabel(/^Message /);
    const before = stream.says().length;
    await box.fill(words);
    await box.press("Enter");
    await expect.poll(() => stream.says().length).toBe(before + 1);
    return String(stream.says().at(-1)!.text);
  }

  // Core: tests/test_a_yes_or_a_no_is_read_without_the_mention_that_addressed_it.py. The core reads
  // a yes past the role's handles; the panel's prefix and the handles it reads must be the core's.
  test("by a handle the core reads, unless a handle already names it", async ({ page }) => {
    const handles = coreHandles();
    expect(handles.length).toBeGreaterThan(0);
    const stream = await productStream(page);
    stream.toServer = (f) => (f.kind === "say" ? null : f);
    await page.goto(`/p/${PRODUCT}/product`);
    await page.getByRole("button", { name: /# Project room/ }).click();

    const prefixed = await sent(page, stream, "yes");
    const handle = /^@(\S+) yes$/.exec(prefixed)?.[1];
    expect(handle && handles.includes(handle), `"${prefixed}" is not addressed by a handle the core reads (${handles.join(", ")})`).toBe(true);
    for (const h of handles) {
      for (const words of [`@${h} yes`, `@${h.toUpperCase()}, yes`, `yes @${h}`]) {
        expect(await sent(page, stream, words), `"${words}" already names the role`).toBe(words);
      }
    }
    // A person named, or an address, is not the role: the prefix still goes in front.
    expect(await sent(page, stream, "@ana yes")).toBe(`@${handle} @ana yes`);
    expect(await sent(page, stream, "a@po.example yes")).toBe(`@${handle} a@po.example yes`);
  });

  // Core: tests/test_no_vendor_in_the_core.py (the page's part: the Ask button names the role in
  // words the room can see, and in a person's own conversation adds nothing).
  test("Ask writes the role's handle into a room message, and nothing into a private one", async ({ page }) => {
    const stream = await productStream(page);
    stream.toServer = (f) => (f.kind === "say" ? null : f);
    await page.goto(`/p/${PRODUCT}/product`);
    await page.getByRole("button", { name: /# Project room/ }).click();
    await (await productView(page, "Requirements")).getByRole("button", { name: /^Ask/ }).first().click();
    const box = page.getByLabel(/^Message /);
    await expect(box).toHaveValue(/^About requirement \d+ /);
    await box.pressSequentially("is it in the next release?");
    await box.press("Enter");
    await expect.poll(() => stream.says().length).toBe(1);
    expect(String(stream.says()[0]!.text)).toMatch(/^@\S+ About requirement \d+ .*is it in the next release\?$/);
    expect(await sent(page, stream, "@Product I asked already")).toBe("@Product I asked already");

    await page.locator("[data-first]").click();
    expect(await sent(page, stream, "only me")).toBe("only me");
  });
});

// Core: tests/test_the_panel_is_a_chat.py
test.describe("the product chat is a socket", () => {
  test("it reads on no clock: an open conversation left alone asks nothing", async ({ page }) => {
    await page.clock.install();
    // The engine stream is held open and silent for the whole test (#425). The floor's live queries
    // are read again whenever that stream moves something, so with the stage's real engine free to send
    // an event or reopen the stream during the window, the test counted a read set off by an event as
    // a read on a clock, and failed by chance. A route cannot hold a response open, and one left
    // unanswered would leave the link down, where the page does poll (`useLiveQueries.ts`); so the
    // page's own `EventSource` for that address is one that opens and never says a word. What is left
    // to count is what only a timer can read. (A promise, not a timer: the clock is the page's own.)
    await page.addInitScript(() => {
      const Real = window.EventSource;
      class Silent extends EventTarget {
        static readonly CONNECTING = 0;
        static readonly OPEN = 1;
        static readonly CLOSED = 2;
        readyState = 0;
        onopen: ((e: Event) => void) | null = null;
        onmessage: ((e: MessageEvent) => void) | null = null;
        onerror: ((e: Event) => void) | null = null;
        constructor(readonly url: string) {
          super();
          (window as unknown as { __silentStream?: boolean }).__silentStream = true;
          void Promise.resolve().then(() => {
            if (this.readyState !== 0) return;
            this.readyState = 1;
            this.onopen?.(new Event("open"));
          });
        }
        close() {
          this.readyState = 2;
        }
      }
      window.EventSource = new Proxy(Real, {
        construct: (target, args: [string | URL, EventSourceInit?]) =>
          new URL(String(args[0]), location.href).pathname === "/api/temporal/stream" ? (new Silent(String(args[0])) as unknown as EventSource) : new target(...args),
      });
    });
    // What the room reads when it opens, read once: its conversations, what waits for the person
    // (#225), and the requirements and documents it counts on their buttons (#102); then what its
    // Requirements view reads once opened, which is the status alone, the requirements being held.
    const at = (path: string) => page.waitForResponse((r) => new URL(r.url()).pathname === path);
    const onTheWay = new Set<Request>();
    page.on("request", (r) => void onTheWay.add(r));
    page.on("requestfinished", (r) => void onTheWay.delete(r));
    page.on("requestfailed", (r) => void onTheWay.delete(r));
    const read = (name: string) => at(`/api/act/${name}`);
    const opened = [...["product_sessions", "product_agenda", "product_requirements"].map(read), at(`/api/v1/product/${PRODUCT}/documents`)];
    await page.goto(`/p/${PRODUCT}/product`);
    await Promise.all(opened);
    expect(
      await page.evaluate(() => (window as unknown as { __silentStream?: boolean }).__silentStream === true),
      "the engine no longer opens /api/temporal/stream through EventSource: the silent stream was never used, and this test would count reads the stream sets off again (#425)",
    ).toBe(true);
    const viewed = [read("product_status")];
    await productView(page, "Requirements");
    await Promise.all(viewed);
    await expect(page.getByLabel(/^Message /)).toBeVisible();
    // The clock jumps ten minutes at once below and the network does not: a read still on its way then
    // would be given up by its limit and asked again (#344), which is no clock of the room's.
    await expect.poll(() => [...onTheWay].map((r) => new URL(r.url()).pathname), { message: "what the page asked as it opened is answered" }).toEqual([]);
    // Counted from here: the opening's own (a development build mounts twice) are not a clock.
    const reads: string[] = [];
    const sockets: string[] = [];
    page.on("websocket", (ws) => void (/\/api\/product\/stream/.test(ws.url()) && sockets.push(ws.url())));
    // EVERY read the page makes, the shell's too (#269): the tech lead's narration was read every 30 s
    // here while this counted the product's own reads only. The one read left on a clock is the
    // engine stream's own check that it missed nothing, once it has been silent for 60 s
    // (docs/ARCHITECTURE.md, "How it stays live"), so it is counted apart and held to that one a minute.
    page.on("request", (r) => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith("/api/")) reads.push(path);
    });
    // Ten minutes of the page's own time: a read on any interval of the old page's (5 s, 30 s) would show.
    await page.clock.runFor(10 * 60_000);
    const engine = reads.filter((p) => p === "/api/v1/temporal/jobs");
    expect(reads.filter((p) => p !== "/api/v1/temporal/jobs"), "the product room read again on a clock").toEqual([]);
    expect(engine.length, "the engine was read more often than its silence check, once a minute").toBeLessThanOrEqual(10);
    expect(sockets, "the conversation's socket was opened again with nothing wrong").toEqual([]);
  });

  test("a dropped socket is opened again after a wait that grows, never past 30 seconds", async ({ page }) => {
    await page.clock.install();
    let failing = false;
    let elapsed = 0;
    const attempts: number[] = [];
    const sent: Frame[] = [];
    let first = null as WebSocketRoute | null;
    await page.routeWebSocket(/\/api\/product\/stream/, async (ws) => {
      if (failing) {
        attempts.push(elapsed);
        await ws.close();
        return;
      }
      first = ws;
      const server = ws.connectToServer();
      ws.onMessage((data) => {
        sent.push(JSON.parse(String(data)) as Frame);
        server.send(data);
      });
    });
    await page.goto(`/p/${PRODUCT}/product`);
    await expect.poll(() => sent.filter((f) => f.kind === "subscribe")).toHaveLength(1);

    failing = true;
    await first!.close();
    for (let second = 0; second < 130; second++) {
      elapsed += 1;
      await page.clock.runFor(1000);
    }
    const gaps = attempts.map((at, i) => at - (i ? attempts[i - 1]! : 0));
    expect(attempts.length, `attempts at ${attempts.join(", ")} s`).toBeGreaterThanOrEqual(6);
    expect(gaps[0], "the page asked again at once, with no wait").toBeGreaterThanOrEqual(1);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]! + 1, `waits ${gaps.join(", ")} s: a wait shrank`).toBeGreaterThanOrEqual(gaps[i - 1]!);
    expect(Math.max(...gaps), `waits ${gaps.join(", ")} s are not capped at 30 s`).toBeLessThanOrEqual(31);
    expect(gaps.at(-1), `waits ${gaps.join(", ")} s never grew to the cap`).toBeGreaterThanOrEqual(29);
  });

  test("a socket that comes back asks for the same conversation again and is handed its history", async ({ page }) => {
    const stream = await productStream(page);
    await newConversation(page, PRODUCT);
    const subscribes = () => stream.sent.filter((f) => f.kind === "subscribe");
    await expect.poll(() => subscribes().some((f) => typeof f.session === "string" && f.session !== "")).toBe(true);
    const asked = subscribes().at(-1)!;
    const seen = subscribes().length;
    await stream.drop();
    expect(subscribes().length, "the socket came back and asked for nothing").toBeGreaterThan(seen);
    expect(subscribes().at(-1), "the catch-up asked for another conversation").toEqual(asked);
  });

  test("its address carries no credential", async ({ page }) => {
    // A credential the page holds, as a person who signed in with a token does.
    await page.addInitScript(() => localStorage.setItem("beeverforge_token", "e2e-not-a-real-token"));
    const stream = await productStream(page);
    await page.goto(`/p/${PRODUCT}/product`);
    await expect.poll(() => stream.urls.length).toBeGreaterThan(0);
    for (const address of stream.urls) {
      const url = new URL(address);
      expect(url.pathname).toBe("/api/product/stream");
      expect([...url.searchParams.keys()], `${address} names something in its query`).toEqual([]);
      expect(address).not.toContain("e2e-not-a-real-token");
    }
  });

  test("each message carries the page it was written on", async ({ page }) => {
    const stream = await productStream(page);
    stream.toServer = (f) => (f.kind === "say" ? null : f);
    const box = await newConversation(page, PRODUCT);
    await box.fill("Which trails close today?");
    await box.press("Enter");
    await expect.poll(() => stream.says().length).toBe(1);
    expect(stream.says()[0]!.context).toEqual({ page: "product", project: PRODUCT });
  });

  test("a message is drawn at once as sending, then marked by its own receipt, once", async ({ page }) => {
    const stream = await productStream(page);
    const held: Frame[] = [];
    stream.toPage = (f) => (f.kind === "ack" || f.kind === "said" ? (held.push(f), null) : f);
    const box = await newConversation(page, PRODUCT);
    const WORDS = "Does the tide warning use local time?";
    await box.fill(WORDS);
    await box.press("Enter");
    const mine = bubbles(page, "me", WORDS);
    await expect(mine).toContainText("sending…");
    await expect.poll(() => held.length).toBeGreaterThanOrEqual(2);
    expect(held.find((f) => f.kind === "ack"), "the core's receipt for the message").toMatchObject({ id: stream.says()[0]!.id, ok: true });
    // The core's receipt has words only when it has something to say; this one is given some to be read by.
    const RECEIPT = "kept for the role";
    for (const f of held) stream.tell(f.kind === "ack" ? { ...f, text: RECEIPT } : f);
    await expect(mine).toContainText(RECEIPT);
    await expect(mine).not.toContainText("sending…");
    await expect(mine, "the page's own message was drawn twice").toHaveCount(1);
  });

  // Core: tests/test_the_panel_is_a_chat.py and tests/test_the_web_offers_the_room_and_the_private_chat.py
  test("the page asks for the room or its own conversation and never names a person's key", async ({ page }) => {
    const stream = await productStream(page);
    await page.goto(`/p/${PRODUCT}/product`);
    const subscribes = () => stream.sent.filter((f) => f.kind === "subscribe");
    await page.getByRole("button", { name: /# Project room/ }).click();
    await expect.poll(() => subscribes().some((f) => f.room === true)).toBe(true);
    await page.locator("[data-first]").click();
    await expect.poll(() => subscribes().some((f) => f.room === false && !f.session)).toBe(true);
    await page.getByRole("button", { name: "New conversation", exact: true }).click();
    await expect.poll(() => subscribes().some((f) => Boolean(f.session))).toBe(true);
    // A private conversation is the server's to key by who the browser is; the page names at most
    // one of this person's own conversations, by the id it minted for it ("" for the first).
    for (const f of subscribes()) {
      expect(f, "a subscription names a conversation key").toEqual(
        f.room ? { kind: "subscribe", project: PRODUCT, room: true } : { kind: "subscribe", project: PRODUCT, room: false, session: expect.stringMatching(/^([0-9a-f]{16})?$/) },
      );
    }
  });
});

// Core: tests/test_the_product_chat_pages_the_whole_conversation.py
test("Earlier messages asks for the page before over the socket and puts it above, back to the start", async ({ page }) => {
  // The room, made longer than the page the history hands over. It holds what other tests said there too.
  const mark = `paged ${Date.now()} line`;
  const said = Array.from({ length: 45 }, (_, i) => `${mark} ${String(i).padStart(2, "0")}`);
  await sayInRoom(page, PRODUCT, said);
  await page.addInitScript(() => localStorage.setItem("bf.prod.room", "1"));
  const stream = await productStream(page);
  await page.goto(`/p/${PRODUCT}/product`);
  await expect.poll(() => stream.histories.length).toBe(1);
  const earlierButton = page.getByRole("button", { name: "Earlier messages" });
  const lines = page.getByRole("main").locator("[data-who]");
  const asked = () => stream.sent.filter((f) => f.kind === "earlier");
  const pages = () => stream.received.filter((f) => f.kind === "earlier");
  let cursor = String(stream.histories[0]!.earlier ?? "");
  expect(cursor, "the history handed over the whole conversation: nothing to page").not.toBe("");
  while (cursor) {
    const drawn = await lines.count();
    const n = asked().length;
    await earlierButton.click();
    await expect.poll(() => asked().length).toBe(n + 1);
    expect(asked().at(-1), "the page asked for another page than the one before what it shows").toEqual({ kind: "earlier", before: cursor });
    await expect.poll(() => pages().length).toBe(n + 1);
    await expect.poll(() => lines.count(), "the page before was not drawn").toBeGreaterThan(drawn);
    cursor = String(pages().at(-1)!.earlier ?? "");
  }
  await expect(earlierButton, "the start of the conversation still offers a page before it").toHaveCount(0);
  const drawn = await lines.locator("p").filter({ hasText: mark }).allTextContents();
  // When each was said is the core's to tell.
  const kept = [stream.histories[0]!, ...pages()].flatMap((f) => f.turns as { text: string; ts: string }[]).filter((t) => t.text.startsWith(mark));
  expect(kept.map((t) => t.text).sort(), "the pages do not hold every line once").toEqual(said);
  expect(drawn, "every line once, oldest first").toEqual(kept.sort((a, b) => (a.ts < b.ts ? -1 : 1)).map((t) => t.text));
});

// Core: tests/test_the_web_conversation_is_directed_at_the_person_in_it.py
test("a browser nobody identified is given a random visitor cookie of its own, once", async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL;
  const SHAPE = /^[A-Za-z0-9_-]{8,64}$/; // what the core keys a visitor by (`api/app.py::_VISITOR_SHAPE`)
  const minted: string[] = [];
  for (let n = 0; n < 2; n++) {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await page.goto(`/p/${PRODUCT}/product`);
    const visitor = async () => (await context.cookies()).find((c) => c.name === "beeverforge_visitor");
    const cookie = await visitor();
    expect(cookie, "no visitor cookie was minted").toBeTruthy();
    expect(cookie!.value).toMatch(SHAPE);
    expect(cookie!.path).toBe("/");
    expect(cookie!.sameSite).toBe("Lax");
    await page.reload();
    expect((await visitor())!.value, "a reload minted another visitor").toBe(cookie!.value);
    minted.push(cookie!.value);
    await context.close();
  }
  expect(minted[0], "two browsers were given the same visitor").not.toBe(minted[1]);
});

// Core: tests/test_the_web_offers_the_room_and_the_private_chat.py
test.describe("the room and the private conversation", () => {
  test("both are offered, and the one chosen is the one this browser opens next time", async ({ page }) => {
    await page.goto(`/p/${PRODUCT}/product`);
    const room = page.getByRole("button", { name: /# Project room/ });
    const mine = page.locator("[data-first]");
    await mine.click();
    await page.reload();
    await expect(mine).toHaveAttribute("aria-current", "true");
    // The head names the conversation open (#225).
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Your first conversation");
    await room.click();
    await page.reload();
    await expect(room).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Project room");
  });

  test("what another person says in the room arrives as it is said, and the room opened again holds it", async ({ page, browser }) => {
    const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const them = await other.newPage();
    for (const p of [page, them]) {
      await p.goto(`/p/${PRODUCT}/product`);
      await p.getByRole("button", { name: /# Project room/ }).click();
      await expect(p.getByLabel(/^Message /)).toBeVisible();
    }
    const WORDS = `Is the tide table updated hourly? (${Date.now()})`;
    await them.getByLabel(/^Message /).fill(WORDS);
    await them.getByLabel(/^Message /).press("Enter");
    await expect(thread(page).getByText(WORDS), "the room is a mailbox: what the other person said never arrived").toBeVisible();
    await page.locator("[data-first]").click();
    await expect(thread(page).getByText(WORDS)).toHaveCount(0);
    await page.getByRole("button", { name: /# Project room/ }).click();
    await expect(thread(page).getByText(WORDS), "the room opened again lost what was said there").toBeVisible();
    await expect(bubbles(page, "me", WORDS), "another visitor's line was drawn as the reader's").toHaveCount(0);
    await other.close();
  });
});
