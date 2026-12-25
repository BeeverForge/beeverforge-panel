import { type Page } from "@playwright/test";
import { expect, test } from "../test";

// BeeverForge/beeverforge-panel#228. Every link the panel builds from what the server sends or what a
// card says opens only over http(s). The reads are the real ones, rewritten on their way to the
// browser to carry the addresses a careless or hostile server could send.
const HOSTILE = "javascript:document.title='followed'";
const TEXT = [
  "Where to look:",
  "",
  `- [run me](${HOSTILE})`,
  "- [an inline page](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)",
  "- [write to us](mailto:ops@example.com)",
  "- [a relative page](docs/spec.md)",
  "- [the spec](https://docs.example.com/spec)",
].join("\n");

/** Every address a link on the page holds that is not on the web, a path of the panel's own, or a
 *  place on the page: read from the attribute, so an empty one counts too. */
const notWeb = (page: Page) =>
  page.locator("a[href], area[href]").evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? "").filter((href) => !/^(https?:\/\/|\/(?!\/)|#)/i.test(href)));

/** Answers `path` with what the server answered, changed by `change`. */
async function rewrite(page: Page, path: (url: URL) => boolean, change: (read: Record<string, unknown>) => unknown) {
  await page.route(path, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: change((await response.json()) as Record<string, unknown>) });
  });
}

test.afterEach(async ({ page }) => {
  // A read still being rewritten when the test ends fails whichever test runs next.
  await page.unrouteAll({ behavior: "wait" });
});

test("a card's text, its preview and signing out link to nothing but a web address", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => void (dialogs.push(dialog.message()), dialog.dismiss()));
  await rewrite(page, (url) => url.pathname === "/api/v1/whoami", (who) => ({ ...who, logout: HOSTILE }));
  await rewrite(page, (url) => url.pathname === "/api/v1/board/atlas-docs" && url.searchParams.has("card"), (read) => ({ ...read, card: { ...(read.card as object), body: TEXT } }));
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/preview/atlas-docs/"),
    (route) =>
      route.fulfill({
        json: {
          state: "live",
          live: true,
          starting: "",
          headline: "The change is running",
          services: [
            { name: "web", url: HOSTILE, from_change: true, health: "healthy" },
            { name: "api", url: "data:text/html,x", from_change: true, health: "healthy" },
          ],
        },
      }),
  );

  await page.goto("/p/atlas-docs/board");
  await page.getByRole("region", { name: /^Backlog/ }).locator("[data-card]").first().click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText("run me")).toBeVisible();
  await expect(drawer.getByRole("link", { name: "the spec" })).toHaveAttribute("href", "https://docs.example.com/spec");
  for (const words of ["run me", "an inline page", "write to us", "a relative page"]) await expect(drawer.getByRole("link", { name: words })).toHaveCount(0);
  await expect(drawer.getByText("write to us (mailto:ops@example.com)")).toBeVisible();

  await expect(drawer.getByText("The change is running")).toBeVisible();
  await expect(drawer.getByText("its address could not be read, so it cannot be opened from here")).toHaveCount(2);
  await expect(drawer.getByRole("link", { name: "Try it" })).toHaveCount(0);

  expect(await notWeb(page)).toEqual([]);

  // Signing out stays in the bar, says why it cannot be used, and has no address to follow. The
  // drawer is modal and hides the bar from the accessibility tree while it is open: close it first.
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  const signOut = page.getByRole("banner").getByRole("link", { name: /^Sign out\s*—\s*unavailable/ });
  await expect(signOut).toHaveAttribute("aria-disabled", "true");
  await expect(signOut).toHaveAttribute("title", "The server's sign-out address could not be read, so this page cannot sign you out.");
  expect(await signOut.getAttribute("href")).toBeNull();
  expect(await notWeb(page)).toEqual([]);
  expect(dialogs).toEqual([]);
  expect(await page.title()).not.toBe("followed");
});

test("a line's way into the engine opens nothing but a web address, on the floor and on the line", async ({ page }) => {
  await rewrite(page, (url) => url.pathname.startsWith("/api/factory/"), (read) => ({ ...read, links: { ...(read.links as object), temporal: HOSTILE } }));

  await page.goto("/p/atlas-docs");
  const panel = page.getByRole("region", { name: "How this line runs" });
  await expect(panel.getByText("The engine's link could not be read, so it cannot be opened from here.")).toBeVisible();
  // The engine's own row: the region holds other links now (the line's journals, the tracker's board),
  // and the promise is that this one is not drawn as a link when its address is not a web one.
  const engine = panel.locator("dt", { hasText: /^Engine$/ }).locator("xpath=following-sibling::dd[1]");
  await expect(engine).toContainText("could not be read");
  await expect(engine.getByRole("link")).toHaveCount(0);
  expect(await notWeb(page)).toEqual([]);

  await page.goto("/");
  await expect(page.getByTitle("The engine's link could not be read, so it cannot be opened from here.").first()).toBeAttached();
  expect(await notWeb(page)).toEqual([]);
});
