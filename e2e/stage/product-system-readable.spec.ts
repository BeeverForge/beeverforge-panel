// BeeverForge/beeverforge-panel#266 (part of #16), the carrier of the core's
// tests/test_the_system_layer_is_read_through_the_api.py:
// test_the_system_tab_says_what_the_role_can_read_with_dates_or_none and
// test_the_system_tab_says_why_a_dated_item_could_not_be_read.
// The System tab says what the product role can read, from `product_status`'s `readable`, above the
// map. The stage's core answers the status; the answer's `readable` is written into the core's shape
// where a test needs a state the stage does not hold (a dated item with a reason).
import { type Page, type Route } from "@playwright/test";
import { expect, test } from "../test";
import { type Frame, productView } from "../conversation";

const PRODUCT = "harbour-ledger";

async function statusSays(page: Page, readable: unknown) {
  await page.route((url) => url.pathname === "/api/act/product_status", async (route: Route) => {
    const res = await route.fetch();
    const body = ((await res.json().catch(() => ({}))) ?? {}) as Frame;
    await route.fulfill({ response: res, json: { ...body, data: { ...((body.data as Frame) ?? {}), readable } } });
  });
  await page.route(`**/api/v1/product/${PRODUCT}/system`, (r) => r.fulfill({ json: { state: "not-published", why: "no system map is published yet" } }));
}

const system = async (page: Page) => {
  await page.goto(`/p/${PRODUCT}/product`);
  return productView(page, "System");
};

test("the System tab says what the role can read, each with its date or none, and the repositories the bundle lacks", async ({ page }) => {
  await statusSays(page, {
    documents: { count: 2, at: "2026-11-30" },
    bundle: { at: null, missing: ["acme/web"] },
    concepts: { count: 0, at: null },
  });
  const tab = await system(page);
  const readable = tab.getByRole("heading", { name: "What the role can read" }).locator("xpath=following-sibling::ul[1]");
  await expect(readable.getByRole("listitem").filter({ hasText: "Documents" })).toContainText("2026-11-30");
  await expect(readable.getByRole("listitem").filter({ hasText: "Knowledge bundle" })).toContainText("none");
  await expect(readable.getByRole("listitem").filter({ hasText: "Knowledge bundle" })).toContainText("acme/web");
  await expect(readable.getByRole("listitem").filter({ hasText: "Concepts" })).toContainText("none");
  // Above a map that is not published yet: an empty map is not "the role read nothing".
  await expect(tab.getByText("no system map is published yet")).toBeVisible();
});

// THE CORE'S OWN ANSWER, NOT A WRITTEN ONE: the other tests put `readable` into the status in the shape
// the panel expects; this one reads what the stage's core sends, so a shape the core does not send, or
// nests elsewhere, is red here and not "could not be read" on every deployment.
test("the core's own answer is drawn: its three items, none of them the fallback", async ({ page }) => {
  await page.goto(`/p/${PRODUCT}/product`);
  const tab = await productView(page, "System");
  const heading = tab.getByRole("heading", { name: "What the role can read" });
  await expect(heading).toBeVisible();
  await expect(tab.getByText("The server's answer carried nothing about what the role can read.")).toHaveCount(0);
  await expect(tab.getByText(/What the role can read could not be read —/)).toHaveCount(0);
  const rows = heading.locator("xpath=following-sibling::ul[1]").getByRole("listitem");
  await expect(rows).toHaveCount(3);
  // Documents: counted by the core, so "N read", or its date, or none; never the bare "could not be read".
  await expect(rows.filter({ hasText: "Documents" })).toContainText(/(\d+ read|\d{4}-\d{2}-\d{2}|none)/);
  await expect(rows.filter({ hasText: "Concepts" })).toContainText(/(\d+ read|\d{4}-\d{2}-\d{2}|none)/);
});

test("an item with a date and a reason shows the reason", async ({ page }) => {
  await statusSays(page, {
    documents: { count: 1, at: "2026-11-30" },
    bundle: { at: "2026-11-29", why: "acme/api's manifest could not be read", missing: [] },
    concepts: { count: 0, at: null },
  });
  const bundle = (await system(page)).getByRole("listitem").filter({ hasText: "Knowledge bundle" });
  await expect(bundle).toContainText("acme/api's manifest could not be read");
  await expect(bundle).toContainText("2026-11-29");
});
