// @vitest-environment node
// BeeverForge/beeverforge-panel#428: a browser test that ends while a `route.fetch()` handler is
// still running fails with "Test ended", which is not what it is about (#427). `e2e/test.ts` is the
// `test` that lets every page's handlers go when the test's steps are done, so a spec must take its
// `test` from it. This check reads the sources (a vitest test over `e2e/`, not an ESLint rule: it
// needs the whole directory and the one allowed exception, and it runs in `npm test` like the other
// source checks here) and fails for a spec that takes `test` from `@playwright/test` directly.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** The e2e sources: path (with `/`) -> text. */
export function e2eSources(dir = "e2e"): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) Object.assign(out, e2eSources(path));
    else if (entry.name.endsWith(".ts")) out[path] = readFileSync(join(path), "utf8");
  }
  return out;
}

const imports = (source: string) => [...source.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"([^"]+)"/g)].map((m) => ({ names: m[1]!.split(",").map((n) => n.trim().split(/\s+as\s+/)[0]!), from: m[2]! }));
const SHARED = "e2e/test.ts";

/** The files that take `test` from `@playwright/test` (a value import: not `type`), other than the
 *  shared module itself. */
export function takeTestFromPlaywright(sources: Record<string, string>): string[] {
  return Object.entries(sources)
    .filter(([path]) => path !== SHARED)
    .filter(([, source]) => imports(source).some((i) => i.from === "@playwright/test" && i.names.includes("test")))
    .map(([path]) => path)
    .sort();
}

/** The specs that call `route.fetch()` (or `.fetch(` on a route) and do not take `test` from the
 *  shared module (directly, or through `./stage`, which is built on it). */
export function fetchWithoutShared(sources: Record<string, string>): string[] {
  return Object.entries(sources)
    .filter(([path, source]) => path.endsWith(".spec.ts") && /\broute\.fetch\(|\(await route\)\.fetch\(/.test(source))
    .filter(([, source]) => !imports(source).some((i) => i.names.includes("test") && /^(\.\.?\/)(test|stage)$/.test(i.from)))
    .map(([path]) => path)
    .sort();
}

describe("the browser specs let their route handlers go when a test ends", () => {
  const sources = e2eSources();

  it("take their `test` from e2e/test.ts, not from @playwright/test", () => {
    expect(takeTestFromPlaywright(sources)).toEqual([]);
  });

  it("none calls route.fetch() without it", () => {
    expect(fetchWithoutShared(sources)).toEqual([]);
  });

  it("e2e/test.ts lets the handlers of every page of the context go, whatever the test's verdict", () => {
    const shared = sources[SHARED]!;
    expect(shared).toContain("context.pages()");
    expect(shared).toContain('unrouteAll({ behavior: "ignoreErrors" })');
    expect(shared).toMatch(/await provide\(context\);\s*await Promise\.all/);
  });

  it("the check sees a spec that does not (so it is not green for lack of reading)", () => {
    const bad = { "e2e/x.spec.ts": 'import { expect, test } from "@playwright/test";\ntest("a", async ({ page }) => { await page.route("**", async (route) => { await route.fetch(); }); });' };
    expect(takeTestFromPlaywright(bad)).toEqual(["e2e/x.spec.ts"]);
    expect(fetchWithoutShared(bad)).toEqual(["e2e/x.spec.ts"]);
    const good = { "e2e/x.spec.ts": 'import { type Page } from "@playwright/test";\nimport { expect, test } from "./test";\nawait route.fetch();' };
    expect(takeTestFromPlaywright(good)).toEqual([]);
    expect(fetchWithoutShared(good)).toEqual([]);
  });
});