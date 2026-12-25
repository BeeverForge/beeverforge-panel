// BeeverForge/beeverforge-panel#258 (part of #82). On the floor, every line says the server's
// sentence for it with a card on it or not, and the state of its box beside its pickup switch, with
// why; a line's page says the box and the whole reason as text. Every box of the stage was proven by
// the core (`box prove`); a refused box and an unread one are written over the server's own answer,
// since no line of the stage has either.
import { type Page } from "@playwright/test";
import { expect } from "../test";
import { test } from "./stage";

interface Row {
  name: string;
  box?: { state?: string; detail?: string; at?: string } | null;
}

const lineLabel = (page: Page, project: string) =>
  page.getByRole("region", { name: "Production lines" }).getByRole("link", { name: project, exact: true }).locator("..");
/** The box's mark in a line's label: its word, then the reason a screen reader is read after it. */
const boxMark = (label: ReturnType<typeof lineLabel>, state: string) => label.getByText(new RegExp(`^Box ${state}( — |$)`));

/** The stage's boxes, as the core proved them. A proven box has no sentence of the core's, which are
 *  about a box it refuses: what is said of it is when it was proven. */
async function provenRows(page: Page) {
  const rows = (await (await page.request.get("/api/v1/projects")).json()) as Row[];
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(row.box, `${row.name}'s box, as the core proved it`).toMatchObject({ state: "proven", at: expect.stringMatching(/^\d{4}-/) });
  return rows;
}

/** A moment the server gives, as the browser writes it in the reader's own calendar. */
const written = (page: Page, at: string) =>
  page.evaluate((iso) => new Date(iso).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }), at);

/** Rewrites the project list on its way to the page, in the read and in the floor's socket, which
 *  pushes the list too (`live/floorSocket.ts`): the server's own rows would otherwise replace the
 *  rewritten ones as soon as a frame lands. */
async function rewriteRows(page: Page, rewrite: (list: Row[]) => Row[]) {
  await page.route("**/api/v1/projects", async (route) => route.fulfill({ json: rewrite((await (await route.fetch()).json()) as Row[]) }));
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
}

test("every line says its box beside its pickup switch, as the server gives it", async ({ page }) => {
  const rows = await provenRows(page);
  await page.goto("/");
  for (const row of rows) {
    const label = lineLabel(page, row.name);
    const mark = boxMark(label, row.box!.state!);
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAttribute("title", `proven ${await written(page, row.box!.at!)}`);
    // Beside the switch: one foot holds both.
    await expect(mark.locator("..").getByRole("switch", { name: `Pickup for ${row.name}` })).toBeVisible();
  }
});

test("a box the poller refuses and one nobody could read are told apart, in word and in colour", async ({ page }) => {
  const rows = (await (await page.request.get("/api/v1/projects")).json()) as Row[];
  const [refused, unread] = [rows[0]!.name, rows[1]!.name];
  await rewriteRows(page, (list) =>
    list.map((row) =>
      row.name === refused
        ? { ...row, box: { state: "unproven", detail: `the box for ${refused} has never been proven — run \`beeverforge box prove ${refused}\`` } }
        : row.name === unread
          ? { ...row, box: { state: "unknown", detail: "the proof could not be read from here" } }
          : row,
    ),
  );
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
  const said = page.getByRole("region", { name: "How this line runs" }).locator("dt", { hasText: /^Box$/ }).locator("xpath=following-sibling::dd[1]");
  await page.goto(`/p/${encodeURIComponent(row.name)}`);
  await expect(said).toContainText(row.box!.state!);
  await expect(said).toContainText(await written(page, row.box!.at!));
  // A sentence of the server's, which it has for a box it refuses.
  const detail = `the box for ${row.name} has never been proven, so the poller refuses every card of this line until somebody proves it`;
  await rewriteRows(page, (list) => list.map((one) => (one.name === row.name ? { ...one, box: { state: "unproven", detail } } : one)));
  await page.reload();
  await expect(said).toContainText("unproven");
  await expect(said).toContainText(detail);
});

// On a line whose pickup is on, where the sentence is about the card.
test("a line with a card on it says the server's sentence under its word", async ({ page, stage }) => {
  const project = "stage";
  // It stays where it is while the page is read.
  const title = `On the line ${Date.now()}`;
  const card = await stage({ project, title, outcome: "hangs" });
  // The core names the card by its number at first, and by its title once the run has read it.
  let clause = "";
  await expect
    .poll(async () => {
      const floor = (await (await page.request.get("/api/v1/floor")).json()) as { per_project: Record<string, { clause: string }> };
      return (clause = floor.per_project[project]!.clause);
    }, { timeout: 30_000 })
    .toContain(title);
  await page.goto("/");
  const label = lineLabel(page, project);
  await expect(label.getByText(new RegExp(`^#${card.issue} at `))).toBeVisible();
  await expect(label.getByText(clause, { exact: true })).toBeVisible();
});
