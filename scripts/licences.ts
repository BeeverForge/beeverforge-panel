// Every package the lockfile installs is under a licence compatible with Apache-2.0, the panel's
// own (the core's ADR-0059 D3, #13). The core no longer sees this tree, so nothing else checks it.
//
// - A licence the Apache Software Foundation lists as compatible (its Category A) passes anywhere.
// - A weak-copyleft licence (its Category B: MPL, OFL, EPL, CDDL) binds only the files it covers,
//   so a package under one passes when used unmodified, and only by name: scripts/licence-reviews.json says
//   which package, under which licence, and why it is used as it is. A review for a package the tree
//   no longer holds, or that no longer needs one, fails too, so the list cannot outlive its reasons.
// - Anything else fails: a strong copyleft (GPL, LGPL, AGPL), a source-available licence, a
//   licence this file does not know, or a package that states none.
//
// The licence is read from the package itself where it is installed, and from the lockfile where
// it is not (a platform's optional binary): a lockfile that disagrees with what it installed fails.
//
//   node scripts/licences.ts
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The ASF's Category A, as SPDX identifiers: https://www.apache.org/legal/resolved.html#category-a */
export const COMPATIBLE = new Set([
  "0BSD",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "CC-BY-3.0",
  "CC-BY-4.0",
  "CC0-1.0",
  "ISC",
  "MIT",
  "MIT-0",
  "PSF-2.0",
  "Python-2.0",
  "Unlicense",
  "W3C",
  "Zlib",
]);

/** The ASF's Category B: compatible for a package used as it is, so each needs a review by name.
 *  https://www.apache.org/legal/resolved.html#category-b */
export const REVIEWABLE = new Set(["CDDL-1.0", "CDDL-1.1", "EPL-1.0", "EPL-2.0", "MPL-1.1", "MPL-2.0", "OFL-1.1"]);

export interface Review {
  package: string;
  licence: string;
  /** The tree the review was made for: a package reviewed as a build tool is reviewed again before
   *  it ships in the bundle. */
  tree: "development" | "runtime";
  reason: string;
}

/** One package of the tree: where it is installed, its name, its licence as stated, and whether only
 *  the development tree holds it (never in the bundle). The version is the lockfile's: the build's
 *  notices name it (scripts/notices.ts). */
export interface Installed {
  path: string;
  name: string;
  version?: string;
  licence: string | undefined;
  dev: boolean;
}

type Expr = { id: string } | { op: "AND" | "OR"; left: Expr; right: Expr };

/** An SPDX licence expression, or null when the text is not one ("SEE LICENSE IN …", a URL, a
 *  licence with an exception the rules here do not judge). */
export function parseSpdx(text: string): Expr | null {
  const tokens = text.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const peek = () => tokens[at]?.toUpperCase();
  const atom = (): Expr | null => {
    const token = tokens[at++];
    if (token === undefined) return null;
    if (token === "(") {
      const inner = or();
      return inner && tokens[at++] === ")" ? inner : null;
    }
    if (!/^[A-Za-z0-9.+-]+$/.test(token) || ["AND", "OR", "WITH"].includes(token.toUpperCase())) return null;
    // An exception changes what the licence allows: not judged here, so it is not compatible.
    if (peek() === "WITH") return null;
    return { id: token.replace(/\+$/, "") };
  };
  const and = (): Expr | null => {
    let left = atom();
    while (left && peek() === "AND") {
      at++;
      const right = atom();
      left = right && { op: "AND", left, right };
    }
    return left;
  };
  const or = (): Expr | null => {
    let left = and();
    while (left && peek() === "OR") {
      at++;
      const right = and();
      left = right && { op: "OR", left, right };
    }
    return left;
  };
  const expr = or();
  return expr && at === tokens.length ? expr : null;
}

/** Whether an expression can be taken under the licences `allowed` holds: one side of an OR is
 *  enough, every side of an AND is needed. SPDX identifiers are matched without regard to case. */
export function satisfies(expr: Expr, allowed: ReadonlySet<string>): boolean {
  if ("id" in expr) return [...allowed].some((id) => id.toLowerCase() === expr.id.toLowerCase());
  return expr.op === "OR" ? satisfies(expr.left, allowed) || satisfies(expr.right, allowed) : satisfies(expr.left, allowed) && satisfies(expr.right, allowed);
}

/** Every package of the tree whose licence is not compatible with Apache-2.0, every review that does
 *  not hold, each said in a sentence that names the package and what to do. Empty when the tree passes. */
export function judge(tree: Installed[], reviews: Review[]): string[] {
  const failures: string[] = [];
  const reviewed = new Map(reviews.map((r) => [r.package, r]));
  const used = new Set<string>();
  for (const p of tree) {
    const where = `${p.name} (${p.dev ? "development tree" : "runtime tree, in the bundle"}, ${p.path})`;
    if (!p.licence) {
      failures.push(`${where} states no licence: read its LICENSE file, and do not depend on it until it has one compatible with Apache-2.0`);
      continue;
    }
    const expr = parseSpdx(p.licence);
    if (!expr) {
      failures.push(`${where} states "${p.licence}", which is not an SPDX licence expression: read its licence, and replace the package if it is not compatible with Apache-2.0`);
      continue;
    }
    if (satisfies(expr, COMPATIBLE)) continue;
    const review = reviewed.get(p.name);
    const tree = p.dev ? "development" : "runtime";
    if (review && review.licence === p.licence && review.tree === tree && satisfies(expr, new Set([...COMPATIBLE, ...REVIEWABLE]))) {
      used.add(p.name);
      continue;
    }
    if (review && review.licence !== p.licence) {
      used.add(p.name);
      failures.push(`${where} is now under ${p.licence}, and its review in scripts/licence-reviews.json is for ${review.licence}: read the new licence and review it again`);
    } else if (review && review.tree !== "development" && review.tree !== "runtime") {
      // A review that names no tree is said below, with the review.
      used.add(p.name);
    } else if (review && review.tree !== tree) {
      used.add(p.name);
      failures.push(`${where} is in the ${tree} tree, and its review in scripts/licence-reviews.json is for the ${review.tree} tree: review it again for where it is now`);
    } else if (satisfies(expr, new Set([...COMPATIBLE, ...REVIEWABLE]))) {
      failures.push(`${where} is under ${p.licence}, which is compatible with Apache-2.0 only for a package used unmodified: add it to scripts/licence-reviews.json with the reason it is used as it is`);
    } else {
      failures.push(`${where} is under ${p.licence}, which is not compatible with Apache-2.0: replace it, or remove what depends on it`);
    }
  }
  const names = new Set(tree.map((p) => p.name));
  for (const r of reviews) {
    if (!r.reason?.trim()) failures.push(`the review of ${r.package} in scripts/licence-reviews.json gives no reason`);
    if (r.tree !== "development" && r.tree !== "runtime") failures.push(`the review of ${r.package} in scripts/licence-reviews.json names no tree: say "development" or "runtime"`);
    const expr = parseSpdx(r.licence ?? "");
    if (!expr || !satisfies(expr, new Set([...COMPATIBLE, ...REVIEWABLE]))) {
      failures.push(`the review of ${r.package} in scripts/licence-reviews.json is for ${r.licence}, which no review can make compatible with Apache-2.0: remove it`);
    } else if (!names.has(r.package)) {
      failures.push(`the review of ${r.package} in scripts/licence-reviews.json names a package the tree no longer holds: remove it`);
    } else if (!used.has(r.package)) {
      failures.push(`the review of ${r.package} in scripts/licence-reviews.json is not needed: its licence is compatible as it is, so remove it`);
    }
  }
  return failures;
}

/** What a package's own package.json states as its licence: an SPDX `license`, or the old
 *  `licenses` list (each one a choice, so an OR). */
function stated(manifest: { license?: unknown; licenses?: unknown }): string | undefined {
  if (typeof manifest.license === "string") return manifest.license;
  if (manifest.license && typeof manifest.license === "object" && typeof (manifest.license as { type?: unknown }).type === "string") return (manifest.license as { type: string }).type;
  if (Array.isArray(manifest.licenses)) {
    const types = manifest.licenses.map((l: { type?: unknown }) => (typeof l?.type === "string" ? l.type : "")).filter(Boolean);
    if (types.length) return types.length === 1 ? types[0] : `(${types.join(" OR ")})`;
  }
  return undefined;
}

/** The tree `npm ci` installs from `root`'s lockfile, each package's licence read from the package
 *  where it is installed. Returns the tree and every place the lockfile and the package disagree. */
export function readTree(root: string): { tree: Installed[]; disagreements: string[] } {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")) as { packages: Record<string, { name?: string; version?: string; license?: string; dev?: boolean; link?: boolean }> };
  const tree: Installed[] = [];
  const disagreements: string[] = [];
  for (const [path, meta] of Object.entries(lock.packages)) {
    // The panel itself, and a workspace link, are not dependencies.
    if (!path || meta.link) continue;
    const name = meta.name ?? path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    const manifest = join(root, path, "package.json");
    let licence = meta.license;
    if (existsSync(manifest)) {
      const own = stated(JSON.parse(readFileSync(manifest, "utf8")) as { license?: unknown; licenses?: unknown });
      if (meta.license && own !== meta.license) disagreements.push(`${name} (${path}): the lockfile says ${meta.license}, the installed package says ${own ?? "nothing"}; run npm install to record it again`);
      licence = own ?? meta.license;
    }
    tree.push({ path, name, version: meta.version, licence, dev: Boolean(meta.dev) });
  }
  return { tree, disagreements };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(import.meta.dirname, "..");
  if (!existsSync(join(root, "node_modules"))) {
    console.error("licences: nothing is installed, so no package's own licence can be read: run npm run setup first");
    process.exit(1);
  }
  const { tree, disagreements } = readTree(root);
  const { reviews = [] } = JSON.parse(readFileSync(join(root, "scripts/licence-reviews.json"), "utf8")) as { reviews?: Review[] };
  const failures = [...disagreements, ...judge(tree, reviews)];
  if (failures.length) {
    console.error(failures.map((f) => `- ${f}`).join("\n"));
    process.exit(1);
  }
  const byLicence = new Map<string, number>();
  for (const r of reviews) byLicence.set(r.licence, (byLicence.get(r.licence) ?? 0) + 1);
  const held = [...byLicence].map(([licence, n]) => `${n} under ${licence}`).join(", ");
  console.log(`licences: ${tree.length} packages, every one compatible with Apache-2.0${held ? `; used as published under a review in scripts/licence-reviews.json: ${held}` : ""}`);
}
