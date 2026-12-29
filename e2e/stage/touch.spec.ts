import type { Locator, Page } from "@playwright/test";
import { productView } from "../conversation";
import { expect } from "../test";
import { test } from "./stage";

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const cabinet = (page: Page) => page.getByRole("region", { name: "Production lines" });
const box = async (at: Locator) => (await at.boundingBox())!;

/** What of these a finger would miss: shorter than `least`, or printed under another control's area. */
const missed = (at: Locator, least: number) =>
  at.evaluateAll((all, least) => {
    const out: string[] = [];
    for (const el of all as HTMLElement[]) {
      const said = el.getAttribute("aria-label") ?? el.textContent!.trim();
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      if (r.height < least - 0.5) out.push(`"${said}" is ${r.height.toFixed(1)}px tall`);
      const css = getComputedStyle(el);
      const top = r.top + parseFloat(css.paddingTop) + 1;
      const bottom = r.bottom - parseFloat(css.paddingBottom) - 1;
      for (const y of [top, (top + bottom) / 2, bottom]) {
        const hit = document.elementFromPoint(r.left + r.width / 2, y)?.closest("a, button, label");
        if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) out.push(`"${said}" is under "${hit.getAttribute("aria-label") ?? hit.textContent!.trim()}"`);
      }
    }
    return [...new Set(out)];
  }, least);

test.describe("under a finger, on a phone", () => {
  test.use(PHONE);

  test("a button is 44px tall, and a link or a switch in a row at least 32px and under nothing else", async ({ page, stage }) => {
    const card = await stage({ project: "tidepool-mobile", title: `By finger ${Date.now()}`, outcome: "flags" });
    await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
    await page.goto("/");
    const plate = cabinet(page).getByRole("button", { name: "Discard" }).first();
    await expect(plate).toBeVisible();
    const buttons = page.getByRole("main").getByRole("button");
    const inRows = page.getByRole("main").locator("a[href], label:has([role=switch])");
    expect(await buttons.count()).toBeGreaterThan(4);
    expect(await inRows.count()).toBeGreaterThan(6);
    for (const width of [390, 320, 820]) {
      await page.setViewportSize({ width, height: 844 });
      // The plate turns over as it opens, and is foreshortened until it lies flat.
      await expect.poll(() => missed(buttons, 44), `${width}px`).toEqual([]);
      expect(await missed(inRows, 32), `${width}px`).toEqual([]);
    }
  });

  // BeeverForge/beeverforge-panel#465. Under a reason the core cut stands a button inside a sentence, and on a strip
  // another one is right above it. The core's own notes are short here, so a cut one takes their place.
  test("the way to the rest of a cut reason is as tall, on the plate, on a strip and in Needs you", async ({ page, stage }) => {
    const note = "job errored after retries: RuntimeError: could not start the box (docker run exited 125): Unable to find image…";
    for (const project of ["tidepool-mobile", "harbour-ledger"]) {
      const card = await stage({ project, title: `Cut by finger ${Date.now()}`, outcome: "holds" });
      await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("on_hold");
    }
    await page.route("**/api/v1/inbox", async (route) => {
      const items = (await (await route.fetch()).json()) as { kind: string }[];
      await route.fulfill({ json: items.map((item) => (item.kind === "impediment" ? { ...item, note } : item)) });
    });
    await page.goto("/");
    const main = page.getByRole("main");
    await expect(cabinet(page).getByRole("button", { name: "Read all of it" }).first()).toBeVisible();
    // Two asks, each in the cabinet and in Needs you.
    await expect.poll(() => main.getByRole("button", { name: /^Read the rest in the run's details/ }).count()).toBeGreaterThanOrEqual(4);
    for (const width of [390, 320, 820]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(() => missed(main.getByRole("button"), 44), `${width}px`).toEqual([]);
    }
  });

  test("a conversation is renamed and deleted with a tap", async ({ page }) => {
    const said = `By finger ${Date.now()}`;
    const conversations = page.getByRole("button", { name: "Show the conversations" });
    await page.goto("/p/harbour-ledger/product");
    await conversations.tap();
    await page.getByRole("button", { name: "New conversation", exact: true }).tap();
    const message = page.getByLabel(/^Message /);
    await message.fill(said);
    await message.press("Enter");
    await expect(page.locator('[data-who="me"]').filter({ hasText: said })).not.toContainText("sending…");
    await page.reload();
    await conversations.tap();
    const row = page.getByRole("button", { name: new RegExp(`^${said}`) }).locator("..");
    for (const name of ["Rename", "Delete"]) {
      const button = row.getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      const at = await box(button);
      expect([at.width, at.height], name).toEqual([44, 44]);
    }
    await row.getByRole("button", { name: "Delete", exact: true }).tap();
    await expect(row.getByRole("group", { name: `Delete “${said}”?` })).toBeInViewport({ ratio: 1 });
    await row.getByRole("button", { name: "Keep it" }).tap();
    await row.getByRole("button", { name: "Rename", exact: true }).tap();
    await expect(page.getByLabel("Conversation name")).toHaveValue(said);
  });

  // #470. A conversation is named by its first message, which can be a sentence.
  test("a conversation with a long name keeps its head on the screen, and the name clear of the buttons", async ({ page }) => {
    const said = `Open a card titled 'Bench acceptance ${Date.now()} confirm: product side of the bench', with the whole of its story`;
    await page.goto("/p/harbour-ledger/product");
    await page.getByRole("button", { name: "Show the conversations" }).tap();
    await page.getByRole("button", { name: "New conversation", exact: true }).tap();
    const message = page.getByLabel(/^Message /);
    await message.fill(said);
    await message.press("Enter");
    const name = page.getByRole("main").getByRole("heading", { name: /^Open a card titled/ });
    await expect(name).toBeVisible();
    const buttons = name.locator("xpath=ancestor::header[1]").getByRole("button");
    expect(await buttons.count()).toBeGreaterThan(4);
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}px: the page scrolls sideways`).toBeLessThanOrEqual(0);
      const at = await box(name);
      expect(at.width, `${width}px: no room is left for the name`).toBeGreaterThan(40);
      for (const button of await buttons.all()) {
        const b = await box(button);
        expect(b.x + b.width, `${width}px: a button is off the screen`).toBeLessThanOrEqual(width);
        expect(at.x + at.width <= b.x || at.x >= b.x + b.width, `${width}px: the name runs under "${await button.getAttribute("aria-label")}"`).toBe(true);
      }
    }
  });
  test("the spend chart's print keeps its size", async ({ page }) => {
    await page.goto("/p/quarry-api/costs");
    const chart = page.getByRole("img", { name: /^Spend per day/ });
    await expect(chart).toBeVisible();
    const print = await chart.evaluate((svg: SVGSVGElement) => [...svg.querySelectorAll("text")].map((t) => parseFloat(getComputedStyle(t).fontSize) * svg.getScreenCTM()!.a));
    expect(print.length).toBeGreaterThan(2);
    for (const size of print) expect(size).toBeCloseTo(11, 0);
  });

  test("a line opens on the station its card is at", async ({ page, stage }) => {
    const card = await stage({ project: "tidepool-mobile", title: `Where it is ${Date.now()}`, outcome: "flags" });
    await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
    await page.goto("/p/tidepool-mobile");
    const strip = page.getByRole("list", { name: "Stations" });
    const here = strip.locator('[aria-current="step"]');
    await expect(here).toBeInViewport({ ratio: 1 });
    expect(await strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  });
});

// BeeverForge/beeverforge-panel#318. A tablet holds the conversation and a view side by side, whichever way it
// is held, and the edge between them is moved by a finger too.
for (const [width, height] of [[820, 1180], [1180, 820]] as const) {
  test.describe(`under a finger, on a tablet ${width}px wide`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("the product's views are pressed, their edge is moved and a requirement is dropped", async ({ page }) => {
      await page.route(
        (url) => url.pathname === "/api/v1/may",
        async (route) => {
          const response = await route.fetch();
          const said = (await response.json()) as { actions?: object };
          await route.fulfill({ response, json: { ...said, actions: { ...said.actions, product_drop: { allowed: true } } } });
        },
      );
      await page.goto("/p/harbour-ledger/product");
      const pressed = "button:visible, a[href]:visible, summary:visible";
      for (const name of ["For you", "Cards", "Documents", "System", "Requirements"] as const) {
        const view = await productView(page, name);
        if (name === "Cards") await expect(view.getByRole("button", { name: "Read the cards again" })).toBeVisible();
        if (name === "Requirements") await expect(view.locator("li[data-status]").first()).toBeVisible();
        expect(await missed(view.locator(pressed), 32), name).toEqual([]);
        expect(await missed(page.getByRole("main").locator(pressed), 24), `${name}, and the conversation beside it`).toEqual([]);
      }

      const edge = page.getByRole("separator", { name: "Resize the panel" });
      const line = await box(edge);
      const x = line.x + line.width / 2;
      const y = line.y + 300;
      const held = await page.evaluate(([x, y]) => [-11, 11].map((by) => document.elementFromPoint(x! + by, y!)?.getAttribute("role")), [x, y]);
      expect(held, "a finger 24px wide is on the edge").toEqual(["separator", "separator"]);
      // A finger's drag, by the browser's own input. It rests before it lifts: the browser takes the first tap
      // after a flick for the end of the flick, on any page.
      const was = Number(await edge.getAttribute("aria-valuenow"));
      const finger = await page.context().newCDPSession(page);
      const touch = (type: string, at?: number) => finger.send("Input.dispatchTouchEvent", { type: type as "touchMove", touchPoints: at === undefined ? [] : [{ x: at, y }] });
      await touch("touchStart", x);
      for (const by of [10, 20, 30, 40, 40, 40]) {
        await touch("touchMove", x + by);
        await page.waitForTimeout(40);
      }
      await touch("touchEnd");
      await expect(edge).toHaveAttribute("aria-valuenow", String(was - 40));

      const row = page.getByRole("complementary", { name: "Requirements", exact: true }).getByRole("listitem").filter({ hasText: "read from the code" });
      await row.getByRole("button", { name: "Drop", exact: true }).tap();
      const question = row.getByRole("group", { name: /^Drop requirement \d+\?$/ });
      await expect(question).toBeInViewport({ ratio: 1 });
      expect(await missed(question.getByRole("button"), 44)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page scrolls sideways").toBeLessThanOrEqual(0);
    });
  });
}

test.describe("on the narrowest phone", () => {
  test.use({ ...PHONE, viewport: { width: 320, height: 800 } });

  test("a card's title that starts with a long word stays clear of its buttons", async ({ page, stage }) => {
    const card = await stage({ project: "tidepool-mobile", title: `Internationalisation ${Date.now()}`, outcome: "flags" });
    await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
    await page.goto("/p/tidepool-mobile");
    const title = page.getByRole("heading", { level: 2, name: /^Internationalisation/ });
    await expect(title).toBeVisible();
    const print = await title.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }));
    });
    const button = await box(page.getByRole("button", { name: "Run details" }));
    const engine = await box(page.getByRole("main").locator("section").filter({ has: title }).getByText("Engine").first());
    for (const b of [button, engine]) for (const line of print) expect(line.right <= b.x || line.left >= b.x + b.width || line.bottom <= b.y + 1 || line.top >= b.y + b.height - 1, "the title runs under a button").toBe(true);
  });
});

test.describe("with the keyboard, on a small window", () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test("going back up the floor, what has the focus is never under the top bar", async ({ page }) => {
    await page.goto("/");
    await expect(cabinet(page).getByRole("link", { name: "harbour-ledger", exact: true })).toBeVisible();
    const last = page.getByRole("main").locator("a[href], button:not(:disabled)").last();
    await last.focus();
    const under: string[] = [];
    let stops = 0;
    for (; stops < 150; stops++) {
      const at = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const bar = document.querySelector("header")!;
        return { out: !el.closest("main"), said: el.getAttribute("aria-label") ?? el.textContent!.trim(), top: el.getBoundingClientRect().top, bar: bar.getBoundingClientRect().bottom };
      });
      if (at.out) break;
      if (at.top < at.bar) under.push(at.said);
      await page.keyboard.press("Shift+Tab");
    }
    expect(stops).toBeGreaterThan(10);
    expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)).toBe(true);
    expect(under).toEqual([]);
  });
});

test("the pickup switch keeps its thumb inside its track, on and off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const gaps = (on: string) =>
    cabinet(page).locator(`[role=switch][data-state=${on}]`).first().evaluate((track) => {
      const [t, b] = [track.getBoundingClientRect(), track.firstElementChild!.getBoundingClientRect()];
      return Math.min(b.left - t.left, t.right - b.right, b.top - t.top, t.bottom - b.bottom);
    });
  expect(await gaps("checked")).toBeGreaterThanOrEqual(1);
  expect(await gaps("unchecked")).toBeGreaterThanOrEqual(1);
});

test("an address of no page says so in a heading, with a way back that reads as a link", async ({ page }) => {
  // One the image hands to the panel, as it does everything under a card, and the panel has no page for. An
  // address the image does not know is the core's to answer.
  await page.goto("/p/harbour-ledger/card/1/nowhere");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to the floor" })).toHaveCSS("text-decoration-line", "underline");
});