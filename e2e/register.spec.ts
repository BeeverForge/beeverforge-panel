// BeeverForge/beeverforge-panel#63. The New production line form against the real core: every
// reading is the core's `/api/v1/address`, and a registration is answered by its `POST /api/projects`.
import { type Page } from "@playwright/test";
import { expect, test } from "./test";
import { seriousViolations } from "./a11y";

const SIM = process.env.SIM_URL ?? "http://127.0.0.1:8790";

async function openForm(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "New production line" }).click();
  return page.getByRole("dialog", { name: "New production line" });
}

test("the server reads each address, and a refusal is said before Register can be pressed", async ({ page }) => {
  const form = await openForm(page);
  const said = form.getByRole("status");
  const where = form.getByLabel(/^Where the code is/);
  await form.getByLabel("Name").fill("reading-only");

  await where.fill("https://gitlab.com/acme/ledger.git");
  await expect(said).toContainText("It would be refused: gitlab.com is not a forge this build implements");
  await expect(form.getByRole("button", { name: "Register it" })).toBeDisabled();

  await where.fill("https://github.com/acme/ledger.git");
  await expect(said).toHaveText(/^Read as github: on a host/);
  await expect(form.getByLabel("Repository (owner/name)")).toBeVisible();
  await expect(form.getByRole("button", { name: "Register it" })).toBeEnabled();
  expect(await seriousViolations(page)).toEqual([]);

  await where.fill("https://dev.azure.com/acme/ledger/_git/ledger");
  await expect(said).toHaveText(/^Read as azure_devops: on a host/);

  await where.fill("/srv/code/ledger");
  await expect(said).toHaveText(/^Read as local: a checkout on the machine the factory runs on/);
  await expect(form.getByLabel("Repository (owner/name)")).toHaveCount(0);
  await form.getByRole("button", { name: "This checkout is of a hosted repository" }).click();
  await form.getByLabel("Repository (owner/name)").fill("acme/ledger");
  await expect(said).toHaveText(/^Read as github: on a host/);
});

// The rig runs no engine, so the project's rounds cannot be scheduled: the core registers it and
// says which step is left. The project is removed again, whatever the test came to.
test("a project registered but not set up says so in the server's words", async ({ page }) => {
  const name = "panel-e2e-registered";
  try {
    const form = await openForm(page);
    await form.getByLabel("Name").fill(name);
    await form.getByLabel(/^Where the code is/).fill(`/srv/nowhere/${name}`);
    await expect(form.getByRole("status")).toHaveText(/^Read as local/);
    await form.getByRole("button", { name: "Register it" }).click();

    const toast = page.getByRole("region", { name: "Notifications" }).getByRole("listitem").filter({ hasText: `${name} is registered, not set up` });
    await expect(toast).toBeVisible();
    await expect(toast).toContainText(`beeverforge project init ${name}`);
    await expect(page.getByRole("region", { name: "Production lines" }).getByRole("link", { name, exact: true })).toBeVisible();
  } finally {
    await fetch(`${SIM}/api/act/project_remove`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ params: { project: name } }),
    });
  }
});
