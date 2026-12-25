import { expect } from "../test";
import { seriousViolations } from "../a11y";
import { test } from "./stage";

const pages = [
  { name: "floor", url: "/", ready: "Production lines", role: "region" },
  { name: "line", url: "/p/tidepool-mobile", ready: "tidepool-mobile", role: "heading" },
  { name: "board", url: "/p/harbour-ledger/board", ready: "Backlog", role: "region" },
  { name: "logs", url: "/logs", ready: "Find a run", role: "searchbox" },
  { name: "costs", url: "/p/quarry-api/costs", ready: "Filters", role: "group" },
  { name: "tasks that went badly", url: "/p/quarry-api/costs/tasks", ready: "Filter the tasks", role: "form" },
  { name: "product room", url: "/p/harbour-ledger/product", ready: "Project room", role: "button" },
  // The view left open is opened again (#225): the room with its panel beside the conversation.
  { name: "product room with a view open", url: "/p/harbour-ledger/product", ready: "Finance can download the week's reconciled lines", role: "text", kept: { "bf.prod.panel": "reqs" } },
  { name: "requirements", url: "/p/harbour-ledger/product/requirements?open=1", ready: "REQ-0001 in detail", role: "region" },
] as const;

for (const theme of ["dark", "light"] as const) {
  for (const target of pages) {
    test(`${target.name} has no serious accessibility violations in ${theme}`, async ({ page, stage }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
      if ("kept" in target) await page.addInitScript((kept) => Object.entries(kept).forEach(([k, v]) => localStorage.setItem(k, v)), target.kept);
      // A card at its merge gate, so the line has a station lit and an ask on its page.
      if (target.name === "line") {
        const card = await stage({ project: "tidepool-mobile", title: `At the gate ${Date.now()}`, outcome: "flags" });
        await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
      }
      await page.goto(target.url);
      if (target.role === "text") {
        await expect(page.getByText(target.ready)).toBeVisible();
      } else {
        await expect(page.getByRole(target.role, { name: new RegExp(target.ready) }).first()).toBeVisible();
      }
      if (target.name === "floor") await expect(page.getByRole("link", { name: "harbour-ledger", exact: true }).first()).toBeVisible();
      if (target.name === "line") await expect(page.getByRole("list", { name: "Stations" })).toBeVisible();
      if (target.name === "logs") await expect(page.getByRole("complementary", { name: "Runs" }).locator("ol li").first()).toBeVisible();
      // What waits for the person, read and counted in the conversation's head.
      if (target.name.startsWith("product room")) await expect(page.getByRole("navigation", { name: "The product" }).getByRole("button", { name: /^For you \d+ waiting$/ })).toBeVisible();
      await expect.poll(() => page.locator("html").getAttribute("data-theme")).toBe(theme === "light" ? "light" : null);
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
}
