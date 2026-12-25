import { type Page } from "@playwright/test";
import { expect, test } from "../test";
import { seriousViolations } from "../a11y";
import { WHOAMI_TRACE_HEADER, traceWhoami } from "../../scripts/whoami-trace";

// BeeverForge/beeverforge-panel#49. The top bar inside a line, and the floor's without page links.
// A product's requirements are a page of the line beside its room (#225, decision 7).
const PAGES = ["Line", "Board", "Logs", "Costs", "Product", "Requirements"];

const banner = (page: Page) => page.getByRole("banner");
const tabs = (page: Page, line: string) => banner(page).getByRole("navigation", { name: `Pages of ${line}` });
const picker = (page: Page, line: string) => banner(page).getByRole("button", { name: `${line} — choose another line` });
const at = (path: string) => (url: URL) => url.pathname === path;

test("the floor's bar links no page, and every run is reached from the floor", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("region", { name: "Production lines" }).waitFor();
  await expect(banner(page).getByRole("navigation")).toHaveCount(0);
  await expect(banner(page).getByRole("link")).toHaveCount(1);
  await page.getByRole("link", { name: /^All (\d+ )?runs$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "All runs" })).toBeVisible();
});

test("from the floor to a line's board, and on to another line's board", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("region", { name: "Production lines" }).getByRole("link", { name: "harbour-ledger", exact: true }).click();
  await tabs(page, "harbour-ledger").getByRole("link", { name: "Board" }).click();
  await expect(page).toHaveURL(at("/p/harbour-ledger/board"));
  await expect(tabs(page, "harbour-ledger").getByRole("link", { name: "Board" })).toHaveAttribute("aria-current", "page");
  await picker(page, "harbour-ledger").click();
  await page.getByRole("option", { name: /^quarry-api/ }).click();
  await expect(page).toHaveURL(at("/p/quarry-api/board"));
  await expect(page.getByRole("region", { name: /^Backlog/ })).toBeVisible();
  await expect(picker(page, "quarry-api")).toBeVisible();
});

test("the keyboard alone changes line, and Escape gives the focus back", async ({ page }) => {
  await page.goto("/p/harbour-ledger/costs");
  await picker(page, "harbour-ledger").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByPlaceholder("Find a line")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(picker(page, "harbour-ledger")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByPlaceholder("Find a line")).toBeFocused();
  await page.keyboard.type("tide");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(at("/p/tidepool-mobile/costs"));
});

test("the command palette opens a line's board from both names", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("region", { name: "Production lines" }).waitFor();
  await page.keyboard.press("Control+K");
  await page.getByPlaceholder(/Find a card/).fill("harb board");
  await page.getByRole("option", { name: "harbour-ledger · Board" }).click();
  await expect(page).toHaveURL(at("/p/harbour-ledger/board"));
});

test("a line without a product role offers no product room", async ({ page }) => {
  await page.route("**/api/v1/product/projects", (route) => route.fulfill({ json: [{ name: "harbour-ledger" }] }));
  await page.goto("/p/atlas-docs");
  await expect(tabs(page, "atlas-docs").getByRole("link")).toHaveText(["Line", "Board", "Logs", "Costs"]);
  await page.goto("/p/harbour-ledger");
  await expect(tabs(page, "harbour-ledger").getByRole("link")).toHaveText(PAGES);
});

/** Nothing scrolls the page sideways, and nothing in the bar reaches past the screen. */
async function fits(page: Page) {
  const over = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = document.documentElement.scrollWidth - width;
    const out = Array.from(document.querySelector("header")!.querySelectorAll("a, button, [role=status]"))
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.left < -0.5 || box.right > width + 0.5))
      .map(({ el }) => el.getAttribute("aria-label") || el.textContent);
    return { wide: Math.max(0, wide), out };
  });
  expect(over).toEqual({ wide: 0, out: [] });
}

// A long name is what has to give way; no line need be registered under it to draw its bar.
const LONG = "a-production-line-with-a-very-long-registered-name";
let traceSequence = 0;

for (const width of [320, 375, 768, 899, 900, 1024, 1100, 1101, 1440]) {
  test(`a line's pages fit ${width}px, and each destination is named`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const tail of ["", "/board", "/logs", "/costs", "/product", "/product/requirements"]) {
      await page.goto(`/p/tidepool-mobile${tail}`);
      await expect(picker(page, "tidepool-mobile")).toBeVisible();
      await expect(page.locator("main h1").first()).toBeVisible();
      await page.waitForLoadState("networkidle").catch(() => {});
      await fits(page);
      // Enough of the name to say which line this is, not an initial and dots.
      expect((await picker(page, "tidepool-mobile").locator("span").boundingBox())!.width).toBeGreaterThanOrEqual(70);
    }
    await page.goto(`/p/${LONG}/logs`);
    await expect(picker(page, LONG)).toBeVisible();
    await expect(banner(page).getByRole("status")).toBeVisible();
    await fits(page);

    await page.goto("/p/tidepool-mobile/board");
    if (width < 900) {
      await banner(page).getByRole("button", { name: "Board — choose another page" }).click();
      const list = page.getByRole("dialog", { name: "Pages of tidepool-mobile" });
      await expect(list.getByRole("link")).toHaveText(PAGES);
      for (const name of PAGES) await expect(list.getByRole("link", { name, exact: true }).getByText(name)).toBeVisible();
      await page.keyboard.press("Escape");
    } else {
      for (const name of PAGES) await expect(tabs(page, "tidepool-mobile").getByRole("link", { name, exact: true }).getByText(name)).toBeVisible();
    }
    const more = banner(page).getByRole("button", { name: "More" });
    if (width <= 1100) {
      await more.click();
      const menu = page.getByRole("dialog", { name: "More" });
      await expect(menu.getByRole("link", { name: "The floor" })).toBeVisible();
      await expect(menu.getByRole("button", { name: /Switch to the (light|dark) theme/ })).toBeVisible();
    } else {
      // More shows wherever the bar hides the identity; above that the bar holds it all.
      if (width <= 1279) await expect(more).toBeVisible();
      else await expect(more).toBeHidden();
      // The way back to the floor is named in the bar itself.
      await expect(banner(page).getByRole("link", { name: /the floor$/ }).getByText("Floor", { exact: true })).toBeVisible();
    }
  });
}

// The stage has no login page, so signing out is said by the read the page makes of who it is.
for (const width of [320, 700, 768, 1024, 1101, 1440]) {
  test(`signing out is named at ${width}px, on the floor and in a line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route("**/api/v1/whoami", async (route) => {
      const id = process.env.PANEL_TRACE_WHOAMI === "1" ? `pw-${process.pid}-${++traceSequence}` : undefined;
      traceWhoami(id, "playwright", "fetch-started");
      try {
        const response = await route.fetch(id ? { headers: { ...route.request().headers(), [WHOAMI_TRACE_HEADER]: id } } : {});
        traceWhoami(id, "playwright", "fetch-answered", { status: response.status() });
        await route.fulfill({ response, json: { ...((await response.json()) as object), logout: "/auth/logout" } });
        traceWhoami(id, "playwright", "fulfilled");
      } catch (error) {
        traceWhoami(id, "playwright", "failed");
        throw error;
      }
    });
    for (const [path, folded] of [
      ["/", width <= 700],
      // A line's bar folds signing out into More up to 1279px, so the line's name keeps its room.
      ["/p/tidepool-mobile", width <= 1279],
    ] as const) {
      await page.goto(path);
      if (folded) await banner(page).getByRole("button", { name: "More" }).click();
      const where = folded ? page.getByRole("dialog", { name: "More" }) : banner(page);
      // The words themselves on screen, not only a name for assistive technology.
      await expect.poll(async () => (await where.getByRole("link", { name: "Sign out" }).getByText("Sign out").boundingBox())?.width ?? 0).toBeGreaterThan(30);
      if (folded) await page.keyboard.press("Escape");
      await fits(page);
      // Signed in is when a line's wide bar is fullest: the line's name still shows whole.
      if (path !== "/" && width > 1100) {
        expect(await picker(page, "tidepool-mobile").locator("span").evaluate((name) => name.scrollWidth - name.clientWidth)).toBeLessThanOrEqual(0);
      }
    }
    await page.unrouteAll({ behavior: "wait" });
  });
}

for (const width of [320, 768, 1440]) {
  test(`a page that is not live says so and still fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route("**/api/temporal/stream*", (route) => route.abort());
    for (const path of ["/p/tidepool-mobile/board", "/"]) {
      await page.goto(path);
      const state = banner(page).getByRole("status");
      await expect(state).toHaveAttribute("data-tone", "alarm");
      // In words, not only a colour: the text takes room on screen.
      await expect.poll(async () => (await state.locator("span").boundingBox())?.width ?? 0).toBeGreaterThan(30);
      await fits(page);
    }
  });
}

for (const width of [320, 768]) {
  test(`a connection that does not open is said in words at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    // Never answered, so the stream neither opens nor fails.
    await page.route("**/api/temporal/stream*", () => {});
    await page.goto("/p/tidepool-mobile/board");
    const state = banner(page).getByRole("status");
    await expect(state).toHaveText("connecting");
    await expect.poll(async () => (await state.locator("span").boundingBox())?.width ?? 0).toBeGreaterThan(30);
    await fits(page);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
}

for (const theme of ["dark", "light"] as const) {
  test(`the open lists have no serious accessibility violation in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
    // The line on screen needs somebody: its coral word on the selected row is the hardest to
    // read, and no line of the stage needs anybody while this runs.
    await page.route("**/api/v1/floor", async (route) => {
      const response = await route.fetch();
      const floor = (await response.json()) as { per_project: Record<string, object> };
      floor.per_project["atlas-docs"] = { ...floor.per_project["atlas-docs"], level: "warn", cause: "needs_you", short: "Needs you" };
      await route.fulfill({ response, json: floor });
    });
    await page.goto("/p/atlas-docs");
    await picker(page, "atlas-docs").click();
    await expect(page.getByRole("option", { selected: true })).toContainText("needs you");
    expect(await seriousViolations(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 375, height: 800 });
    for (const button of ["Line — choose another page", "More"]) {
      await banner(page).getByRole("button", { name: button }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
      await page.keyboard.press("Escape");
    }
    // A read still being rewritten when the test ends fails whichever test runs next.
    await page.unrouteAll({ behavior: "wait" });
  });
}

const LONG_WHO = "a-person-with-a-remarkably-long-sign-in-name@example.org";
const asLongWho = (page: Page, logout: string | null) =>
  page.route("**/api/v1/whoami", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), id: LONG_WHO, display: LONG_WHO, scopes: ["floor", "product"], logout } });
  });

test("on a line at 1200px the identity is reachable from More", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await asLongWho(page, "/auth/logout");
  await page.goto("/p/tidepool-mobile");
  await expect(picker(page, "tidepool-mobile")).toBeVisible();
  await expect(page.getByTestId("signed-in-as")).toBeHidden();
  await banner(page).getByRole("button", { name: "More" }).click();
  const menu = page.getByRole("dialog", { name: "More" });
  await expect(menu).toContainText(`Signed in as ${LONG_WHO} · floor, product`);
  await page.keyboard.press("Escape");
  await page.unrouteAll({ behavior: "wait" });
});

for (const width of [1101, 1280, 1440]) {
  test(`a long identity is cut before the line's name is, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await asLongWho(page, "/auth/logout");
    await page.goto("/p/tidepool-mobile");
    await expect(picker(page, "tidepool-mobile")).toBeVisible();
    await page.waitForLoadState("networkidle").catch(() => {});
    expect(await picker(page, "tidepool-mobile").locator("span").evaluate((name) => name.scrollWidth - name.clientWidth)).toBeLessThanOrEqual(0);
    await fits(page);
    await page.unrouteAll({ behavior: "wait" });
  });
}

test("on the floor with no sign-out address at 320px the identity is in More and the live words keep their room", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await asLongWho(page, null);
  await page.goto("/");
  // Measure the bar the person reads once the page is live: while the streams still connect, or
  // if they fail, the state says so in longer words, and a single read could catch either (#165).
  const state = banner(page).getByRole("status");
  await expect(state).toHaveAttribute("data-tone", "ok");
  await expect(state).not.toHaveAttribute("data-opening");
  // With no sign-out address the floor still has More, because who is signed in has to show somewhere.
  const more = banner(page).getByRole("button", { name: "More" });
  await expect(more).toBeVisible();
  await expect(page.getByTestId("signed-in-as")).toBeHidden();
  await fits(page);
  await more.click();
  const menu = page.getByRole("dialog", { name: "More" });
  await expect(menu).toContainText(`Signed in as ${LONG_WHO} · floor, product`);
  await expect(menu.getByRole("button", { name: /Switch to the (light|dark) theme/ })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Sign out" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  // The live words keep their room: shown, and not cut. ("live" itself is about 19px wide, so the
  // 30px floor of the not-live guard above does not apply to it.)
  const words = state.locator("span");
  await expect(words.first()).toBeVisible();
  await expect.poll(() => words.first().evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.unrouteAll({ behavior: "wait" });
});
