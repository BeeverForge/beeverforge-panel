// BeeverForge/beeverforge-panel#258 (part of #82). On the floor, every line says the server's
// sentence for it with a card on it or not, and the state of its box beside its pickup switch, with
// why; a line's page says the box and the whole reason as text. Against the simulator, whose boxes
// are proven; a refused box and an unread one are written over the server's own answer, since no
// box in the test bed is either.
import { type Page } from "@playwright/test";
import { expect, test } from "./test";
import { simLive, simSpeed, simStage } from "./sim";

interface Row {
  name: string;
  box?: { state?: string; detail?: string } | null;
}

const lineLabel = (page: Page, project: string) =>
  page.getByRole("region", { name: "Production lines" }).getByRole("link", { name: project, exact: true }).locator("..");
/** The box's mark in a line's label: its word, then the reason a screen reader is read after it. */
const boxMark = (label: ReturnType<typeof lineLabel>, state: string) => label.getByText(new RegExp(`^Box ${state}( — |$)`));

/** The simulator's boxes, each with the sentence it gives them: a reason to compare against. */
async function provenRows(page: Page) {
  const rows = (await (await page.request.get("/api/v1/projects")).json()) as Row[];
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(row.box?.detail, `${row.name}'s box carries the simulator's sentence`).toBeTruthy();
  return rows;
}

test("every line says its box beside its pickup switch, as the server gives it", async ({ page }) => {
  const rows = await provenRows(page);
  await page.goto("/");
  for (const row of rows) {
    const label = lineLabel(page, row.name);
    const mark = boxMark(label, row.box!.state!);
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAttribute("title", row.box!.detail!);
    // Beside the switch: one foot holds both.
    await expect(mark.locator("..").getByRole("switch", { name: `Pickup for ${row.name}` })).toBeVisible();
  }
});

test("a box the poller refuses and one nobody could read are told apart, in word and in colour", async ({ page }) => {
  const rows = (await (await page.request.get("/api/v1/projects")).json()) as Row[];
  const [refused, unread] = [rows[0]!.name, rows[1]!.name];
  const rewrite = (list: Row[]) =>
    list.map((row) =>
      row.name === refused
        ? { ...row, box: { state: "unproven", detail: `the box for ${refused} has never been proven — run \`beeverforge box prove ${refused}\`` } }
        : row.name === unread
          ? { ...row, box: { state: "unknown", detail: "the proof could not be read from here" } }
          : row,
    );
  await page.route("**/api/v1/projects", async (route) => route.fulfill({ json: rewrite((await (await route.fetch()).json()) as Row[]) }));
  // The floor's socket pushes the project list too (`live/floorSocket.ts`): its frames are rewritten
  // the same way, or the server's own rows replace the ones above as soon as one lands. On the first
  // run only Linux was slow enough for that to happen before the marks were read.
  await page.routeWebSocket(/\/api\/stream(\?|$)/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((message) => {
      if (typeof message !== "string") return ws.send(message);
      try {
        const frame = JSON.parse(message) as { projects?: Row[] | null };
        if (Array.isArray(frame.projects)) frame.projects = rewrite(frame.projects);
        ws.send(JSON.stringify(frame));
      } catch {
        ws.send(message);
      }
    });
    ws.onMessage((message) => server.send(message));
  });
  await page.goto("/");
  const unproven = boxMark(lineLabel(page, refused), "unproven");
  const unknown = boxMark(lineLabel(page, unread), "unknown");
  await expect(unproven).toBeVisible();
  await expect(unknown).toBeVisible();
  await expect(unknown).toHaveAttribute("title", "the proof could not be read from here");
  const colour = (el: Element) => getComputedStyle(el).color;
  const dot = (el: Element) => {
    const i = getComputedStyle(el.querySelector("i")!);
    return `${i.backgroundColor} ${i.borderStyle}`;
  };
  expect(await unproven.evaluate(colour)).not.toBe(await unknown.evaluate(colour));
  expect(await unproven.evaluate(dot)).not.toBe(await unknown.evaluate(dot));
});

test("a line's page says its box and the server's whole reason, as text", async ({ page }) => {
  const row = (await provenRows(page))[0]!;
  await page.goto(`/p/${encodeURIComponent(row.name)}`);
  const said = page.getByRole("region", { name: "How this line runs" }).locator("dt", { hasText: /^Box$/ }).locator("xpath=following-sibling::dd[1]");
  await expect(said).toContainText(row.box!.state!);
  await expect(said).toContainText(row.box!.detail!);
});

test("a line with a card on it says the server's sentence under its word", async ({ page }) => {
  const project = "atlas-docs";
  const speed = await simSpeed();
  try {
    // As slow as the simulator goes, so the card stays where it is while the page is read.
    await simSpeed(0.25);
    await simStage(project, "merge_human");
    expect((await simLive()).find((j) => j.project === project), "the staged line must be running").toBeDefined();
    const floor = (await (await page.request.get("/api/v1/floor")).json()) as { per_project: Record<string, { clause: string }> };
    const clause = floor.per_project[project]!.clause;
    await page.goto("/");
    const label = lineLabel(page, project);
    await expect(label.getByText(/^#\d+ at /)).toBeVisible();
    await expect(label.getByText(clause, { exact: true })).toBeVisible();
  } finally {
    await simSpeed(speed);
  }
});
