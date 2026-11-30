import { expect, test } from "@playwright/test";
import { seriousViolations } from "./a11y";

for (const choice of [
  { button: "Do not record", answer: "reject", result: "Not recorded. Nothing was written." },
  { button: "Confirm and record", answer: "approve", result: "Recorded: a proposed requirement" },
]) test(`the product role sends ${choice.answer} for the person's choice`, async ({ page }) => {
  await page.goto("/p/tidepool-mobile/product");
  await page.getByRole("button", { name: /Your first conversation/ }).click();
  const box = page.getByLabel(/^Message /);
  await box.fill("I need the trail list to show which trails close today.");
  await box.press("Enter");
  await expect(page.getByRole("main").getByText("I need the trail list to show which trails close today.").first()).toBeVisible();
  const waiting = page.getByRole("group", { name: "Waiting for your answer" });
  await expect(waiting).toBeVisible({ timeout: 20_000 });
  const request = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/act/product_answer");
  await waiting.getByRole("button", { name: choice.button }).click();
  expect((await request).postDataJSON()).toMatchObject({ params: { answer: choice.answer, yes: true } });
  await expect(page.getByText(choice.result, { exact: false }).last()).toBeVisible();
});

test("the requirements are the product's own", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  await expect(page.getByText("Finance can download the week's reconciled lines")).toBeVisible();
  await expect(page.getByText("read from the code", { exact: false })).toBeVisible();
});

test("the product room has no serious accessibility violation", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  await page.getByText("Finance can download the week's reconciled lines").waitFor();
  expect(await seriousViolations(page)).toEqual([]);
});
