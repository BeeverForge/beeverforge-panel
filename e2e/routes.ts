// The addresses of `src/app/router.tsx`, for a spec that has to meet every page: read from its source, so that a page
// added there is met as well, or fails the spec that has nothing written down for it.
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

/** Every path the router has, each once: a line's layout and its first page are at one. */
export function routed(): string[] {
  const source = readFileSync("src/app/router.tsx", "utf8");
  const all = [...source.matchAll(/createRoute\(\{\s*getParentRoute: \(\) => (root|line),\s*path: "([^"]+)"/g)];
  expect(all.length, "each route of the router is read").toBe(source.match(/createRoute\(/g)!.length);
  return [...new Set(all.map(([, parent, path]) => (parent === "line" ? `/p/$project${path === "/" ? "" : `/${path}`}` : path!)))];
}

/** These name no line. They are drawn at their own address until the lines are read, and then open the line visited last,
 *  so what is asked of the page before that is asked of another one. */
const NAMES_NO_LINE = ["/board", "/costs", "/product"];

/** Opens the page at a path of the router, on `line`; whatever a path asks for by its number is number 1. A link to a
 *  card, a pull request or a preview opens the board with a drawer over it, under which the bar is out of reach: it is
 *  closed, and the board is left. */
export async function openPath(page: Page, path: string, line: string) {
  await page.goto(path.replace("$project", line).replace(/\$\w+/, "1"), { waitUntil: "commit" });
  if (NAMES_NO_LINE.includes(path)) await page.waitForURL((url) => url.pathname.startsWith("/p/"), { waitUntil: "commit" });
  if (!/\/(card|pr|preview)\/\$ref$/.test(path)) return;
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
