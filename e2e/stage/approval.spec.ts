// BeeverForge/beeverforge-panel#341. A production release approved as the person signed in: what is
// sent, a sign-in made again on the way with nothing typed lost, a catalogue that could not be read,
// and the dialog's own accessibility.
// The stage signs nobody in and its core takes no release from nobody, so these answer for it who is
// signed in, the card that waits, and the approval. The catalogue that decides the form, the versions
// and everything else on the page are the core's. The release a real job ends with is
// `release.spec.ts`'s. No wait here is on time, and the file runs in under 30 seconds.
import type { Page } from "@playwright/test";
import { expect, test } from "../test";
import { seriousViolations } from "../a11y";

const project = "release";
const issue = "9341";
const VERSION = "v9.3.41";
const COMMENT = "Fixes the export.\nNothing else changed.";
/** The floor, whose Needs you column draws the card from the inbox alone: no job has to stand at the gate. */
const PAGE = "/";

type Answer = { status: number; json: unknown };
const RELEASED: Answer = { status: 200, json: { ok: true, signaled: true } };

/** Ana is signed in and one card waits for a release. `answers` are the approval's, in turn; what is
 *  returned is every body the panel sent for one. */
async function anaApproves(page: Page, answers: Answer[] = []) {
  const sent: unknown[] = [];
  await page.route("**/api/v1/whoami", async (route) => {
    const who = (await (await route.fetch()).json()) as Record<string, unknown>;
    await route.fulfill({ json: { ...who, id: "ana", display: "Ana Lima", known: true, logout: "/auth/logout" } });
  });
  let released = false;
  await page.route("**/api/v1/inbox", async (route) => {
    const items = (await (await route.fetch()).json()) as unknown[];
    const waiting = { project, issue, title: "Export the report", kind: "approval", state: "awaiting_prod_approval", options: [] };
    await route.fulfill({ json: released ? items : [...items, waiting] });
  });
  await page.route(`**/api/temporal/approve/${project}/${issue}`, async (route) => {
    sent.push(route.request().postDataJSON());
    const { status, json } = answers.shift()!;
    released = status === 200;
    await route.fulfill({ status, json });
  });
  return sent;
}

const dialogOf = (page: Page) => page.getByRole("dialog", { name: `Release #${issue} to production` });
async function openRelease(page: Page) {
  const ask = page.getByRole("complementary", { name: "Needs you" }).locator("li").filter({ has: page.getByRole("link", { name: new RegExp(`^${project} #${issue}\\b`) }) });
  await ask.getByRole("button", { name: "Review and release…" }).click();
  return dialogOf(page);
}
async function fill(page: Page) {
  const dialog = dialogOf(page);
  await dialog.getByLabel("Version to release").fill(VERSION);
  await dialog.getByLabel("Comment (optional)").fill(COMMENT);
  return dialog.getByRole("button", { name: `Release ${VERSION}` });
}

test("a person signed in releases with a version and a comment, and no credential is asked for or sent", async ({ page }) => {
  const sent = await anaApproves(page, [RELEASED]);
  await page.goto(PAGE);
  const dialog = await openRelease(page);
  await expect(dialog).toContainText("Approving as Ana Lima");
  await expect(dialog.getByLabel(/login|password/i)).toHaveCount(0);
  await (await fill(page)).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText(`Releasing ${VERSION}`);
  await expect(dialog).toBeHidden();
  expect(sent).toEqual([{ version: VERSION, comment: COMMENT }]);
});

// The core refuses with a sentence that names its step-up page, and a session that ended with a 401
// that names the sign-in page: the first is a link the person follows, the second is followed at once.
const STALE = "production needs you to have proved who you are within the last 300 seconds, and your last proof is more than 300 seconds old (signed in 09:12) — sign in again at /auth/login?step_up=1, where your identity provider asks you to prove it is you, then approve again";
for (const { why, refusal, link, asked } of [
  { why: "a sign-in that is too old", refusal: { status: 403, json: { detail: STALE } }, link: true, asked: "1" },
  { why: "a session that ended", refusal: { status: 401, json: { detail: "unauthorized", login: "/auth/login" } }, link: false, asked: null },
]) {
  test(`${why} is made again and comes back to the dialog as it was left, and only the person's second press releases`, async ({ page }) => {
    const sent = await anaApproves(page, [refusal, RELEASED]);
    // The sign-in page is the deployment's: this one goes back where the panel asked it to.
    await page.route("**/auth/login?**", (route) =>
      route.fulfill({ contentType: "text/html", body: `<!doctype html><title>Sign in</title><button onclick="location.assign(new URLSearchParams(location.search).get('next'))">I am Ana</button>` }),
    );
    await page.goto(PAGE);
    await openRelease(page);
    await (await fill(page)).click();
    if (link) await dialogOf(page).getByRole("link", { name: "Sign in again" }).click();

    const me = page.getByRole("button", { name: "I am Ana" });
    await expect(me).toBeVisible();
    const at = new URL(page.url());
    expect(at.searchParams.get("next")).toBe(PAGE);
    expect(at.searchParams.get("step_up")).toBe(asked);
    await me.click();

    const dialog = dialogOf(page);
    await expect(dialog.getByLabel("Version to release")).toHaveValue(VERSION);
    await expect(dialog.getByLabel("Comment (optional)")).toHaveValue(COMMENT);
    await expect(page).toHaveURL(PAGE);
    expect(sent, "coming back sends nothing by itself").toHaveLength(1);
    await dialog.getByRole("button", { name: `Release ${VERSION}` }).click();
    await expect(dialog).toBeHidden();
    expect(sent).toEqual([
      { version: VERSION, comment: COMMENT },
      { version: VERSION, comment: COMMENT },
    ]);
  });
}

test("a catalogue that could not be read offers no form, and Read again brings it", async ({ page }) => {
  await anaApproves(page);
  let fails = true;
  await page.route("**/api/v1/actions", (route) => (fails ? route.fulfill({ status: 500, json: { detail: "the catalogue is locked" } }) : route.continue()));
  await page.goto(PAGE);
  const dialog = await openRelease(page);
  await expect(dialog.getByRole("alert")).toContainText("the catalogue is locked");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /^Release/ })).toHaveCount(0);
  fails = false;
  await dialog.getByRole("button", { name: "Read again" }).click();
  await expect(dialog.getByLabel("Version to release")).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
});

for (const theme of ["dark", "light"] as const) {
  test(`the dialog has no serious accessibility violations in ${theme}, before and after a refusal`, async ({ page }) => {
    await anaApproves(page, [{ status: 403, json: { detail: STALE } }]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
    await page.goto(PAGE);
    const dialog = await openRelease(page);
    await expect(dialog.getByRole("radio", { name: /^patch/ })).toBeChecked();
    await expect.poll(() => page.locator("html").getAttribute("data-theme")).toBe(theme === "light" ? "light" : null);
    expect(await seriousViolations(page)).toEqual([]);
    await (await fill(page)).click();
    await expect(dialog.getByRole("link", { name: "Sign in again" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
}
