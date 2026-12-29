// BeeverForge/beeverforge-panel#465 and #469. A held card whose reason the core cut: the whole of it is one control
// away on the floor, in the run's details, which also say why each check failed. The stage's jobs do not fail past
// their retries and its forge runs no checks, so the words are put into the core's own answers about a job that is
// held for real. The fields are the core's: the spec fails where it does not send them.
import type { JobDetail } from "../../src/api/types";
import { seriousViolations } from "../a11y";
import { expect } from "../test";
import { type InboxItem, stagedForAll, test } from "./stage";

const PROJECT = "harbour-ledger";
const NOTE = "job errored after retries: RuntimeError: could not start the box (docker run exited 125): Unable to find image…";
const FAILURE = [
  "RuntimeError: could not start the box (docker run exited 125):",
  "Unable to find image 'acme-python:latest' locally",
  "docker: Error response from daemon: pull access denied for acme-python, repository does not exist or may require 'docker login'",
].join("\n");
const LOCKED = "The job was not started because your account is locked due to a billing issue.";

test.describe("a held card whose reason the core cut", () => {
  const card = stagedForAll({ project: PROJECT, title: `Cut short ${Date.now()}`, outcome: "holds" }, "on_hold");

  test.beforeEach(async ({ page }) => {
    await page.route("**/api/v1/inbox", async (route) => {
      const items = (await (await route.fetch()).json()) as InboxItem[];
      await route.fulfill({ json: items.map((item) => (item.project === PROJECT && item.issue === card().issue ? { ...item, note: NOTE } : item)) });
    });
    await page.route(`**/api/v1/jobs/${PROJECT}/${card().issue}/detail`, async (route) => {
      const said = (await (await route.fetch()).json()) as JobDetail;
      expect(said, "the core says that this job did not fail past its retries").toMatchObject({ failure: null, failure_cut: false });
      const gates = { name: "gates", bucket: "fail", state: "FAILURE", blocking: true, advisory: false, kind: "code", url: "", remedy: "", reason: LOCKED, no_reason: "", never_started: true };
      await route.fulfill({ json: { ...said, why: NOTE, failure: FAILURE, ci_checks: [gates] } });
    });
  });

  for (const theme of ["dark", "light"] as const)
    test(`is read whole over the floor, with why its check failed, in the ${theme} theme`, async ({ page }) => {
      if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
      await page.goto("/");
      const ask = page.getByRole("region", { name: "Production lines" }).getByRole("article", { name: new RegExp(`#${card().issue} needs you`) });
      const rest = ask.getByRole("button", { name: /^Read the rest in the run's details/ });
      await expect(rest).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);

      await rest.focus();
      await page.keyboard.press("Enter");
      const details = page.getByRole("dialog");
      await expect(details.getByRole("heading", { name: "Why it failed" })).toBeFocused();
      expect(await details.locator("pre").first().textContent()).toBe(FAILURE);
      const check = details.getByRole("listitem").filter({ hasText: LOCKED });
      await expect(check).toContainText("gates did not start");
      await expect(check).not.toContainText(/fail/i);
      expect(await seriousViolations(page)).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(details).toHaveCount(0);
      await expect(rest).toBeFocused();
    });
});
