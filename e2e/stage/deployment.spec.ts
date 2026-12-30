import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { openPath, routed } from "../routes";
import { expect, test } from "../test";
import { asViewer, signOut } from "../viewer";

// BeeverForge/beeverforge-panel#365. What the server says of the deployment, in the bar and in the title. The stage's
// core sets none of it, so its `whoami` is answered here with the fields put in; what it says of signing out with
// nothing set is its own answer, on its second core, which has a sign-in page. What a server that says nothing leaves
// as it was is `deployment-unsaid.spec.ts`.
const LINE = "tidepool-mobile";
const NAME = "Acme staging";
const LONG = "The Very Long Name Of A Deployment That Somebody Gave Without A Thought For The Bar";
const PORTAL = "https://portal.example/factories?of=acme";

const banner = (page: Page) => page.getByRole("banner");
const deployment = (page: Page) => banner(page).getByTestId("deployment");

/** `/api/v1/whoami` as the core answers it, with `said` put over it. */
async function saying(page: Page, said: Record<string, unknown>) {
  await page.route("**/api/v1/whoami", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), ...said } });
  });
}

/** Nothing scrolls the page sideways, and nothing in the bar reaches past the screen or is over its neighbour. */
async function fits(page: Page, on = "") {
  const found = () => page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const all = [...document.querySelector("header")!.querySelectorAll("a, button, [role=status], [data-testid]")]
      .filter((el) => getComputedStyle(el).position !== "absolute")
      .map((el) => ({ el, name: el.getAttribute("aria-label") || el.textContent!, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0);
    const over = all.flatMap(({ el, name, box }, n) =>
      all.slice(n + 1).filter((b) => !el.contains(b.el) && box.top < b.box.bottom && b.box.top < box.bottom && box.right > b.box.left + 0.5 && b.box.right > box.left + 0.5).map((b) => `${name} / ${b.name}`),
    );
    return { wide: document.documentElement.scrollWidth - width, out: all.filter(({ box }) => box.left < -0.5 || box.right > width + 0.5).map(({ name }) => name), over };
  });
  await expect.poll(found, { message: `what does not fit ${on}`, intervals: [50, 100] }).toEqual({ wide: 0, out: [], over: [] });
}

test.afterEach(({ page }) => page.unrouteAll({ behavior: "wait" }));

for (const [which, name] of [["short", NAME], ["long", LONG]] as const) {
  test(`a deployment's ${which} name, the way back and what signing out ends are on every page's bar, from 320 to 1440px`, async ({ page }) => {
    const { brand } = (await (await page.request.get("/api/v1/vocabulary")).json()) as { brand: string };
    await saying(page, { id: "ana", display: "Ana Example", known: true, logout: "/auth/logout", deployment_name: name, return_to: PORTAL, logout_ends: "this_session" });
    // The core takes seconds over the list of lines, and gives every page the same one.
    const lines = (await (await page.request.get("/api/v1/projects")).json()) as unknown;
    await page.route((url) => url.pathname === "/api/v1/projects", (route) => route.fulfill({ json: lines }));
    const seen = new Set<string>();
    for (const path of routed()) {
      await test.step(path, async () => {
        await openPath(page, path, LINE);
        await expect(banner(page).getByRole("status")).toHaveAttribute("data-tone", "ok");
        await expect(page).toHaveTitle(path === "/" ? `${name} · ${brand}` : new RegExp(`^.+ · ${name} · ${brand}$`));
        // Several addresses lead to one page.
        const at = new URL(page.url()).pathname;
        if (seen.has(at)) return;
        seen.add(at);
        const line = banner(page).getByRole("button", { name: `${LINE} — choose another line` });
        const onLine = at.startsWith("/p/");
        if (onLine) await expect(banner(page).getByText(`Your role on ${LINE}`)).toBeAttached();
        for (const width of [320, 390, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 800 });
          const on = `on ${at} at ${width}px`;
          if (!onLine || width > 1180) {
            await expect(deployment(page), on).toBeInViewport({ ratio: 1 });
            expect((await deployment(page).boundingBox())!.width, `enough of the name to tell two apart, ${on}`).toBeGreaterThan(60);
          } else await expect(deployment(page), on).toBeHidden();
          if (onLine && width > 320) expect(await line.locator("span").evaluate((el) => el.scrollWidth - el.clientWidth), `the line's own name is whole, ${on}`).toBeLessThanOrEqual(0);
          await fits(page, on);
          await expect(page.getByText("Sign out", { exact: true }), on).toHaveCount(0);

          // Each is in the bar or under More, by name, and never in neither.
          const more = banner(page).getByRole("button", { name: "More" });
          const back = banner(page).getByRole("link", { name: "Back" });
          const ends = banner(page).getByRole("link", { name: "Close this session" });
          const [barHasBack, barHasEnds] = [await back.isVisible(), await ends.isVisible()];
          expect(barHasBack, `the way back is in the bar where there is room, ${on}`).toBe(onLine ? width >= 1280 : width > 700);
          if (await more.isVisible()) {
            await more.click();
            const menu = page.getByRole("dialog", { name: "More" });
            await expect(menu.getByText(`On ${name}`), on).toBeVisible();
            await expect(menu.getByRole("link", { name: "Back" }), on).toHaveAttribute("href", PORTAL);
            await expect(menu.getByRole("link", { name: "Close this session" }), on).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(menu).toHaveCount(0);
          } else expect([barHasBack, barHasEnds], on).toEqual([true, true]);
        }
      });
    }
    expect(seen.size, "the pages were met").toBeGreaterThan(8);
  });
}

test("Back goes to the page the server names, in the same tab", async ({ page, context }) => {
  await saying(page, { return_to: PORTAL });
  await context.route("https://portal.example/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>The portal</title><h1>The portal</h1>" }));
  await page.goto("/");
  await banner(page).getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(PORTAL);
  expect(context.pages()).toHaveLength(1);
});

test("an address the server names that is not on the web is no way back", async ({ page }) => {
  await saying(page, { return_to: "javascript:document.title='followed'", deployment_name: NAME });
  await page.goto("/");
  await expect(deployment(page)).toHaveText(NAME);
  await expect(page.getByRole("link", { name: "Back" })).toHaveCount(0);
  await expect(page.locator("a[href^=javascript]")).toHaveCount(0);
});

for (const theme of ["dark", "light"] as const) {
  test(`the bar that says them has no serious accessibility violation in ${theme}`, async ({ page }) => {
    if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
    await saying(page, { deployment_name: LONG, return_to: PORTAL });
    for (const path of ["/", `/p/${LINE}`]) {
      await page.goto(path);
      await expect(deployment(page)).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    }
  });
}

// BeeverForge/beeverforge-panel#366. The theme the server says, from the first paint of every load after the first, on which
// it is known only once the server answers: nothing on the page waits for it.
interface Frame {
  ground: string;
  /** Whether a page is drawn, and not only the frame around it. */
  page: boolean;
}

/** Notes what the browser paints at each frame, from the first one of each load. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const frames: Frame[] = ((window as unknown as { frames: Frame[] }).frames = []);
    (function look() {
      const root = document.documentElement;
      const ground = root ? getComputedStyle(root).backgroundColor : "";
      // Transparent is before the stylesheet, which the first paint waits for.
      if (ground && ground !== "rgba(0, 0, 0, 0)") frames.push({ ground, page: document.querySelector("main#main:not([aria-busy])") !== null });
      requestAnimationFrame(look);
    })();
  });
const painted = async (page: Page) => page.evaluate(() => (window as unknown as { frames: Frame[] }).frames);
const DARK = "rgb(21, 21, 24)";
const LIGHT = "rgb(243, 243, 241)";
const grounds = (frames: Frame[]) => [...new Set(frames.map(({ ground }) => ground))];

/** The colour of a screenshot's last corner, as a page of the browser reads the picture. */
async function corner(page: Page) {
  const picture = (await page.screenshot()).toString("base64");
  const reader = await page.context().newPage();
  const colour = await reader.evaluate(async (b64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const canvas = new OffscreenCanvas(1, 1).getContext("2d")!;
    canvas.drawImage(image, image.width - 4, image.height - 4, 1, 1, 0, 0, 1, 1);
    return `rgb(${[...canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(", ")})`;
  }, picture);
  await reader.close();
  return colour;
}
const firstPaint = (page: Page) => expect.poll(() => page.evaluate(() => performance.getEntriesByName("first-contentful-paint").length)).toBe(1);

for (const { said, os, ground } of [
  { said: "light", os: "dark", ground: LIGHT },
  { said: "dark", os: "light", ground: DARK },
  { said: "system", os: "light", ground: LIGHT },
  { said: "system", os: "dark", ground: DARK },
] as const) {
  test(`the server says ${said}, on a ${os} system: the page opens in it before the server has answered`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: os });
    await watch(page);
    await saying(page, { theme: said });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Production lines" })).toBeVisible();
    expect(await corner(page)).toBe(ground);
    expect((await painted(page)).filter((f) => f.page && f.ground !== ground), "no page was drawn in another").toEqual([]);

    // The next load, with `whoami` held back past the first paint.
    await page.unrouteAll({ behavior: "wait" });
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route("**/api/v1/whoami", async (route) => {
      await held;
      await route.fulfill({ json: { ...((await (await route.fetch()).json()) as object), theme: said } });
    });
    await page.reload({ waitUntil: "commit" });
    await firstPaint(page);
    expect(await corner(page), "the first paint").toBe(ground);
    answer();
    await expect(page.getByRole("region", { name: "Production lines" })).toBeVisible();
    expect(grounds(await painted(page)), "one colour from the first frame on").toEqual([ground]);
  });
}

test("a page that is slow to hear who this is is drawn at once all the same", async ({ page }) => {
  await page.route("**/api/v1/whoami", () => {});
  await page.goto("/", { waitUntil: "commit" });
  await expect(banner(page).getByRole("link", { name: / — the floor$/ })).toBeVisible();
  expect(await corner(page)).toBe(DARK);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a server that says no theme leaves the default, on a light system too", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await watch(page);
  for (const load of ["the first", "the next"]) {
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Production lines" })).toBeVisible();
    expect(grounds(await painted(page)), load).toEqual([DARK]);
  }
  expect(await page.evaluate(() => [localStorage.getItem("bf_theme"), localStorage.getItem("bf_theme_served"), document.documentElement.lang])).toEqual([null, null, "en"]);
});

test("a theme chosen in the panel wins over the server's, from the first paint of the next load", async ({ page }) => {
  await watch(page);
  await saying(page, { theme: "light" });
  await page.goto("/");
  await banner(page).getByRole("button", { name: "Switch to the dark theme" }).click();
  await expect.poll(() => corner(page)).toBe(DARK);
  await page.reload();
  await expect(page.getByRole("region", { name: "Production lines" })).toBeVisible();
  expect(grounds(await painted(page))).toEqual([DARK]);
  await expect(banner(page).getByRole("button", { name: "Switch to the light theme" })).toBeVisible();
});

test("a core with a sign-in page and nothing set says that signing out closes this session alone", async ({ page }) => {
  await asViewer(page);
  for (const path of ["/", `/p/${LINE}`]) {
    await page.goto(path);
    await expect(banner(page).getByRole("link", { name: "Close this session" })).toBeVisible();
    await expect(page.getByText("Sign out", { exact: true })).toHaveCount(0);
    await expect(deployment(page)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back" })).toHaveCount(0);
    await fits(page);
  }
  await signOut(page);
});
