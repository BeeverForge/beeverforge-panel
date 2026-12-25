// BeeverForge/beeverforge-panel#22, part 3 (#459). A project whose manifest declares a production
// waits there after a merge: the panel shows the release it asks for and takes an approver's answer.
// The project `release` declares that production and nothing before it (scripts/stage.bash), so its
// merge goes straight to the gate. A wrong password is refused and the gate stays open; the right one
// releases, and the job ends `done`. The login and password are the core's approver store, which at
// the pinned core still approves for a caller who is not signed in (#341).
import { expect } from "@playwright/test";
import { APPROVER, askOf, inboxItem, test } from "./stage";

const project = "release";

test("a merged change waits for a production approval, and a person releases it from the panel", async ({ page, request, stage }) => {
  // Three waits of up to 90 s: to the merge gate, to the production gate, and to the end.
  test.setTimeout(300_000);
  const card = await stage({ project, title: `Release ${Date.now()}`, outcome: "delivers" });
  await expect.poll(async () => card.state(), { timeout: 90_000 }).toBe("awaiting_your_merge");
  await page.goto("/");
  await askOf(page, card).getByRole("button", { name: "Merge", exact: true }).click();

  // The merge does not end the job: it waits for a person, and the inbox says what for.
  await expect.poll(async () => card.state(), { timeout: 90_000 }).toBe("awaiting_prod_approval");
  expect((await inboxItem(request, card))?.kind).toBe("approval");

  await page.goto("/");
  const ask = askOf(page, card);
  await ask.getByRole("button", { name: "Review and release…" }).click();
  const dialog = page.getByRole("dialog");
  // The release tags the stage's repository, and a tag is made once: a version of the card's own.
  const version = `1.2.${card.issue}`;
  // The core's suggestion first: until it is read the field is empty, and one that lands while the
  // version is being typed leaves both in the field ("0.0.11.2.1"), which no button is named after.
  await expect(dialog.getByRole("radio", { name: /^patch/ })).toBeChecked();
  await dialog.getByLabel("Version to release").fill(version);
  await dialog.getByLabel("Approver login").fill(APPROVER.approver);
  const answer = () => page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/temporal/approve/${project}/${card.issue}`);

  // Refused: the dialog says so and keeps what was typed, and the job goes on waiting.
  await dialog.getByLabel("Password").fill("not-the-password");
  const refusal = answer();
  await dialog.getByRole("button", { name: `Release ${version}` }).click();
  expect((await refusal).ok()).toBeFalsy();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("Version to release")).toHaveValue(version);
  expect(await card.state()).toBe("awaiting_prod_approval");

  await dialog.getByLabel("Password").fill(APPROVER.password);
  const accepted = answer();
  await dialog.getByRole("button", { name: `Release ${version}` }).click();
  const reply = await accepted;
  expect(reply.request().postDataJSON()).toMatchObject({ ...APPROVER, version });
  expect(await reply.json()).toMatchObject({ ok: true, signaled: true });
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText(`Releasing ${version}`);
  await expect(dialog).toBeHidden();

  await expect.poll(async () => card.state(), { timeout: 90_000 }).toBe("done");
  await expect(ask).toHaveCount(0);
});
