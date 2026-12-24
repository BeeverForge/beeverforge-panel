// The product conversation, for tests that need a hand on it: its socket passed through to the
// simulator, which plays the product role (docs/DEVELOPMENT.md, "The test bed").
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
    /** How many connections the page opened, and on which one the last history came. */
    connections: 0,
    historyOn: 0,
    route: null as WebSocketRoute | null,
  };
  await page.routeWebSocket(/\/api\/product\/stream/, (ws) => {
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

/** A conversation of its own, so no other test's lines or proposals are in it. */
export async function newConversation(page: Page, product: string) {
  await page.goto(`/p/${product}/product`);
  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  return page.getByLabel(/^Message /);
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
