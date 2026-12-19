import { type Page } from "@playwright/test";
import { expect, test } from "./test";
import { simLive, simSpeed, simStage } from "./sim";

// BeeverForge/beeverforge-panel#14: the promises the core's guards held `panel.html` to about its
// streams, signing in, the surface a credential is given, and the frame every page shares, held here
// against the running panel. The unit tests hold each rule; these hold the page that is served.

const banner = (page: Page) => page.getByRole("banner");

/** `/api/v1/whoami` answered as a credential scoped to `scopes`, the rest of the rig's answer kept. */
async function asWho(page: Page, who: Record<string, unknown>) {
  await page.route("**/api/v1/whoami", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), ...who } });
  });
}
const PRODUCT_OWNER = { id: "bia", display: "Bia", known: true, scopes: ["product"], logout: null };

// The core's tests/test_a_stream_ends_when_its_credential_does.py, its page half: a stream the server
// ends is closed, the header says why in the server's words, and it is opened again only once a plain
// read of the floor answers. The event's name is the server's (`stream_ended` in its vocabulary).
test("a jobs stream the server ends says why, and comes back once the floor answers", async ({ page }) => {
  const words = (await (await page.request.get("/api/v1/vocabulary")).json()) as { stream_ended: string };
  const asked: string[] = [];
  await page.route("**/api/temporal/stream*", async (route) => {
    asked.push(route.request().url());
    if (asked.length > 1) return route.continue();
    await route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
      body: `event: ${words.stream_ended}\ndata: ${JSON.stringify({ why: "signed_out", detail: "the session that opened this stream signed out" })}\n\n`,
    });
  });
  // The floor's own read, which the page asks before it opens the stream again, refuses until the
  // test lets it answer (403: a refusal the page does not retry, and no sign-in prompt).
  let floorAnswers = false;
  await page.route("**/api/v1/floor", (route) => (floorAnswers ? route.continue() : route.fulfill({ status: 403, json: { detail: "not yet" } })));
  await page.goto("/");
  const state = banner(page).getByRole("status");
  await expect(state).toHaveText("signed out");
  await expect(state).toHaveAttribute("data-tone", "alarm");
  // Past the page's first ask of the floor (5 s after the ending), which was refused: not reopened.
  await page.waitForTimeout(7_000);
  expect(asked, "the stream was opened again while the floor refused").toHaveLength(1);
  await expect(state).toHaveText("signed out");
  floorAnswers = true;
  await expect(state).toHaveText("live", { timeout: 30_000 });
  expect(asked).toHaveLength(2);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The core's tests/test_sso_is_a_row_the_core_ships.py, its page half: a 401 that names a login page
// is followed, not answered with a prompt, and the stored token it refused is dropped.
test("a 401 that names a login page sends the browser there, and drops the stored token", async ({ page }) => {
  await page.addInitScript(() => {
    if (!location.pathname.startsWith("/auth/")) localStorage.setItem("beeverforge_token", "refused-one");
  });
  await page.route("**/api/v1/whoami", (route) => route.fulfill({ status: 401, json: { detail: "unauthorized", login: "/auth/login" } }));
  await page.route("**/auth/login**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Sign in</title><p>the deployment's login</p>" }));
  await page.goto("/p/harbour-ledger/board");
  await expect(page).toHaveURL((url) => url.pathname === "/auth/login" && url.searchParams.get("next") === "/p/harbour-ledger/board");
  expect(await page.evaluate(() => localStorage.getItem("beeverforge_token"))).toBeNull();
  await expect(page.getByRole("dialog", { name: /asks for a credential/ })).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The core's tests/test_a_credential_is_scoped.py: a credential for the product area alone is sent to
// the product room and shown none of the floor's chrome; `scopes: null` is an operator.
test("a credential for the product area alone lands in the product room, with nothing of the floor", async ({ page }) => {
  await asWho(page, PRODUCT_OWNER);
  await page.goto("/");
  await expect(page).toHaveURL((url) => /^\/p\/[^/]+\/product$/.test(url.pathname));
  await expect(page.getByRole("region", { name: "The floor" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Production lines" })).toHaveCount(0);
  for (const name of ["Line", "Logs", "Costs"]) await expect(banner(page).getByRole("link", { name, exact: true })).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
});

test("a credential with no scopes named is an operator, and gets the floor", async ({ page }) => {
  await asWho(page, { scopes: null });
  await page.goto("/");
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(page.getByRole("region", { name: "Production lines" })).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
});

// The core's tests/test_the_address_decides_the_surface.py: the address picks the page. A product
// credential at a board's address reads that board, and only reads it.
test("a credential for the product area alone reads a board at its address, read only", async ({ page }) => {
  await asWho(page, PRODUCT_OWNER);
  await page.goto("/p/harbour-ledger/board");
  await expect(page.getByRole("region", { name: /^Backlog/ })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/p/harbour-ledger/board");
  await expect(page.getByRole("button", { name: "New card" })).toHaveCount(0);
  await expect(page.locator('[aria-roledescription="draggable"]')).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });

  // The same board, for an operator, can be written to: the read-only one lost nothing by accident.
  await page.goto("/p/harbour-ledger/board");
  await expect(page.getByRole("button", { name: "New card" })).toBeVisible();
  await expect(page.locator('[aria-roledescription="draggable"]').first()).toBeAttached();
});

// The core's tests/test_panel_modals_use_the_native_dialog.py: a dialog holds the focus, is named,
// closes on Escape and gives the focus back to what opened it.
test("a dialog opened from the keyboard is named, holds the focus, and gives it back on Escape", async ({ page }) => {
  await page.goto("/");
  const opener = page.getByRole("button", { name: "New production line" });
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "New production line" });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  // Every tab stop is inside: more presses than the dialog has controls never leave it.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement)), `tab ${i + 1} left the dialog`).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

// The core's tests/test_project_controls_work_with_the_keyboard.py: each line has a native link named
// by it and a named native switch, and a live update leaves the focus where the person put it.
test("each line has a link and a pickup switch by its name, and a live update keeps the focus", async ({ page }) => {
  const speed = await simSpeed();
  try {
    await page.goto("/");
    const cabinet = page.getByRole("region", { name: "Production lines" });
    const projects = (await (await page.request.get("/api/v1/projects")).json()) as { name: string }[];
    expect(projects.length).toBeGreaterThan(1);
    for (const { name } of projects) {
      await expect(cabinet.getByRole("link", { name, exact: true })).toHaveAttribute("href", `/p/${encodeURIComponent(name)}`);
      await expect(cabinet.getByRole("switch", { name: `Pickup for ${name}`, exact: true })).toHaveJSProperty("tagName", "BUTTON");
    }
    const pickup = cabinet.getByRole("switch", { name: "Pickup for harbour-ledger", exact: true });
    await pickup.focus();
    await simSpeed(20);
    await simStage("atlas-docs", "merge_human");
    // The staged line moves through its stations: the floor is redrawn under the focused switch.
    await expect.poll(async () => (await simLive()).find((j) => j.project === "atlas-docs")?.state, { timeout: 30_000 }).toBe("awaiting_your_merge");
    await expect(cabinet.getByRole("article", { name: /needs you/ }).first()).toBeVisible();
    await expect(pickup).toBeFocused();
  } finally {
    await simSpeed(speed);
  }
});

// The core's tests/test_the_panel_fits_a_phone.py measures 320, 360, 375, 390 and 414: the floor's
// own suite holds 320, 375 and 414 (e2e/floor.spec.ts, e2e/nav.spec.ts); these are the other two.
for (const width of [360, 390]) {
  test(`the floor and its bar fit a ${width}px phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.getByRole("region", { name: "Production lines" }).waitFor();
    await page.waitForLoadState("networkidle").catch(() => {});
    const over = await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      const out = Array.from(document.querySelectorAll("header a, header button, header [role=status], section[aria-label='Production lines'] a"))
        .map((el) => ({ el, box: el.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && (box.left < -0.5 || box.right > w + 0.5))
        .map(({ el }) => el.getAttribute("aria-label") || el.textContent);
      return { wide: Math.max(0, document.documentElement.scrollWidth - w), out };
    });
    expect(over).toEqual({ wide: 0, out: [] });
  });
}
