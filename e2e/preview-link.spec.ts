import { expect, test } from "@playwright/test";

// BeeverForge/beeverforge-panel#91 (row C64). The preview link a card's comment carries,
// `/p/<project>/preview/<card>`, followed by someone who reads the floor: it walks into the preview
// when it runs, in this tab and once, and when it does not, the card is open and says why.
// The reads are rewritten to say what a running or a failed preview says; a real one needs a
// container runtime the rig does not run.
const PROJECT = "atlas-docs";

async function firstCard(page: import("@playwright/test").Page) {
  const board = (await (await page.request.get(`/api/v1/board/${PROJECT}`)).json()) as { cards: { ref: string }[] };
  return board.cards[0]!.ref;
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

test("a preview link walks into a running preview, and Back lands on the card without walking in again", async ({ page }) => {
  const ref = await firstCard(page);
  await page.route(`**/api/v1/preview/${PROJECT}/*`, (route) =>
    route.fulfill({
      json: {
        live: true,
        state: "live",
        headline: "The change is running",
        services: [
          { name: "web", url: "https://preview.invalid/try", from_change: false, health: "healthy" },
          { name: "api", url: "https://preview.invalid/api", from_change: true, health: "healthy" },
        ],
      },
    }),
  );
  await page.route("https://preview.invalid/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>The change</title><h1>The change, running</h1>" }));

  await page.goto(`/p/${PROJECT}/preview/${encodeURIComponent(ref)}`);
  await expect(page).toHaveURL("https://preview.invalid/try");
  await expect(page.getByRole("heading", { name: "The change, running" })).toBeVisible();

  await page.goBack();
  // The card is open, and the address keeps asking for the preview while it stays open.
  const onTheCard = (url: URL) => url.pathname === `/p/${PROJECT}/board` && url.searchParams.has("card") && url.searchParams.get("preview") === "true";
  await expect(page).toHaveURL(onTheCard);
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Preview" })).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page).toHaveURL(onTheCard);
});

test("a preview link to a preview that is not up leaves the card open and says why", async ({ page }) => {
  const ref = await firstCard(page);
  await page.route(`**/api/v1/preview/${PROJECT}/*`, (route) =>
    route.fulfill({
      json: { live: false, state: "failed", headline: "The preview did not come up.", why: "the build of the web image failed", can_start: true, services: [] },
    }),
  );
  await page.goto(`/p/${PROJECT}/preview/${encodeURIComponent(ref)}`);
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText("the build of the web image failed")).toBeVisible();
  await expect(drawer.getByRole("img", { name: "Preview failed" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Start again" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/p/${PROJECT}/board`));
});
