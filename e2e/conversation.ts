// The product conversation, for tests that need a hand on it: its socket passed through to the
// simulator, which plays the product role (README.md, "The test bed").
import { expect, type Page, type WebSocketRoute } from "@playwright/test";

export type Frame = Record<string, unknown>;

/** The product conversation's socket, passed through to the simulator. A test can change or hold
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
    route: null as WebSocketRoute | null,
  };
  await page.routeWebSocket(/\/api\/product\/stream/, (ws) => {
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
      if (out.kind === "history") s.histories.push(out);
      ws.send(JSON.stringify(out));
    });
  });
  return Object.assign(s, {
    says: () => s.sent.filter((f) => f.kind === "say"),
    tell: (f: Frame) => s.route!.send(JSON.stringify(f)),
    /** Closing the page's side closes the server's too; resolves with the history handed after. */
    async drop(): Promise<Frame> {
      const seen = s.histories.length;
      await s.route!.close();
      await expect.poll(() => s.histories.length, { message: "the page did not open the conversation again" }).toBeGreaterThan(seen);
      return s.histories.at(-1)!;
    },
  });
}

/** A conversation of its own, so no other test's lines or proposals are in it. */
export async function newConversation(page: Page, product: string) {
  await page.goto(`/p/${product}/product`);
  await page.getByRole("button", { name: "New conversation" }).click();
  return page.getByLabel(/^Message /);
}

/** A line of the conversation: `me` is the person's own, `agent` the role's, `person` another's. */
export const bubbles = (page: Page, who: "me" | "agent" | "person", text: string | RegExp) =>
  page.getByRole("main").locator(`[data-who="${who}"]`).filter({ hasText: text });
