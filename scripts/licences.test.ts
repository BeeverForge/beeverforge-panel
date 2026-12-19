// The dependency tree's licences, under the dependency policy (the core's ADR-0059 D3, #13): every
// package compatible with Apache-2.0, a weak copyleft only by a review that names it, and nothing
// the rules do not know.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { judge, parseSpdx, satisfies, COMPATIBLE, type Installed, type Review } from "./licences.ts";

const pkg = (name: string, licence: string | undefined, dev = true): Installed => ({ path: `node_modules/${name}`, name, licence, dev });
const review = (name: string, licence: string, tree: Review["tree"] = "development"): Review => ({ package: name, licence, tree, reason: "used as published, in the build only" });

describe("a licence expression", () => {
  it.each([
    ["MIT", true],
    ["mit", true],
    ["(MIT OR CC0-1.0)", true],
    ["(MIT OR GPL-3.0-only)", true],
    ["(MIT AND BSD-3-Clause)", true],
    ["(MIT AND GPL-3.0-only)", false],
    ["Apache-2.0 OR (MIT AND Zlib)", true],
    ["GPL-2.0+", false],
    ["LGPL-3.0-or-later", false],
    ["SSPL-1.0", false],
    ["BUSL-1.1", false],
    ["LicenseRef-Proprietary", false],
  ])("%s is compatible with Apache-2.0 as it is: %s", (text, compatible) => {
    expect(satisfies(parseSpdx(text)!, COMPATIBLE)).toBe(compatible);
  });

  it.each(["SEE LICENSE IN LICENSE.md", "GPL-2.0 WITH Classpath-exception-2.0", "(MIT", "MIT OR", "MIT AND AND ISC", "https://example.com/licence", ""])("is not one the rules judge: %j", (text) => {
    expect(parseSpdx(text)).toBeNull();
  });
});

describe("the tree", () => {
  it("passes when every package is under a licence compatible with Apache-2.0", () => {
    expect(judge([pkg("react", "MIT", false), pkg("tslib", "0BSD"), pkg("caniuse-lite", "CC-BY-4.0"), pkg("type-fest", "(MIT OR CC0-1.0)")], [])).toEqual([]);
  });

  it("fails on a strong copyleft, naming the package, its tree and what to do", () => {
    expect(judge([pkg("left-gpl", "GPL-3.0-only", false)], [])).toEqual([
      "left-gpl (runtime tree, in the bundle, node_modules/left-gpl) is under GPL-3.0-only, which is not compatible with Apache-2.0: replace it, or remove what depends on it",
    ]);
  });

  it.each([
    [undefined, /states no licence/],
    ["SEE LICENSE IN LICENSE", /is not an SPDX licence expression/],
    ["LicenseRef-Proprietary", /is not compatible with Apache-2.0/],
  ])("fails on a package whose licence is %s", (licence, said) => {
    const failures = judge([pkg("odd", licence)], []);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(said);
  });

  it("fails on a weak copyleft nobody reviewed, and says how to review it", () => {
    expect(judge([pkg("axe-core", "MPL-2.0")], [])).toEqual([
      "axe-core (development tree, node_modules/axe-core) is under MPL-2.0, which is compatible with Apache-2.0 only for a package used unmodified: add it to scripts/licence-reviews.json with the reason it is used as it is",
    ]);
  });

  it("passes a weak copyleft reviewed by name, for its licence and its tree", () => {
    expect(judge([pkg("axe-core", "MPL-2.0")], [review("axe-core", "MPL-2.0")])).toEqual([]);
  });

  it("fails a review that no longer matches the package's licence", () => {
    expect(judge([pkg("axe-core", "MPL-2.0 AND GPL-3.0-only")], [review("axe-core", "MPL-2.0")])).toEqual([
      "axe-core (development tree, node_modules/axe-core) is now under MPL-2.0 AND GPL-3.0-only, and its review in scripts/licence-reviews.json is for MPL-2.0: read the new licence and review it again",
    ]);
  });

  it("fails a review made for the build once the package ships in the bundle", () => {
    expect(judge([pkg("lightningcss", "MPL-2.0", false)], [review("lightningcss", "MPL-2.0")])).toEqual([
      "lightningcss (runtime tree, in the bundle, node_modules/lightningcss) is in the runtime tree, and its review in scripts/licence-reviews.json is for the development tree: review it again for where it is now",
    ]);
  });

  it("never lets a review make a strong copyleft compatible", () => {
    const failures = judge([pkg("left-gpl", "GPL-3.0-only")], [review("left-gpl", "GPL-3.0-only")]);
    expect(failures).toContain("left-gpl (development tree, node_modules/left-gpl) is under GPL-3.0-only, which is not compatible with Apache-2.0: replace it, or remove what depends on it");
    expect(failures).toContain("the review of left-gpl in scripts/licence-reviews.json is for GPL-3.0-only, which no review can make compatible with Apache-2.0: remove it");
  });

  it("fails a review the tree no longer needs, or of a package it no longer holds", () => {
    expect(judge([pkg("react", "MIT")], [review("react", "MIT"), review("gone", "MPL-2.0")])).toEqual([
      "the review of react in scripts/licence-reviews.json is not needed: its licence is compatible as it is, so remove it",
      "the review of gone in scripts/licence-reviews.json names a package the tree no longer holds: remove it",
    ]);
  });

  it("fails a review with no reason or no tree", () => {
    const bare = { package: "axe-core", licence: "MPL-2.0", reason: " " } as Review;
    expect(judge([pkg("axe-core", "MPL-2.0")], [bare])).toEqual([
      "the review of axe-core in scripts/licence-reviews.json gives no reason",
      'the review of axe-core in scripts/licence-reviews.json names no tree: say "development" or "runtime"',
    ]);
  });
});

// The script CI runs, on this checkout's own tree, then on a copy whose lockfile says something else.
// It reads every installed package's manifest: about 6 s on Windows, measured.
describe("node scripts/licences.ts", { timeout: 60_000 }, () => {
  const root = join(import.meta.dirname, "..");
  const run = (cwd: string) => spawnSync(process.execPath, [join(cwd, "scripts", "licences.ts")], { cwd, encoding: "utf8" });

  it("passes this repository's tree, reading what is installed", () => {
    const out = run(root);
    expect(out.stderr).toBe("");
    expect(out.status).toBe(0);
    expect(out.stdout).toMatch(/^licences: \d+ packages, every one compatible with Apache-2\.0/);
  });

  it("fails, by name, a package the lockfile records under an incompatible licence, and one the lockfile misstates", () => {
    const copy = mkdtempSync(join(tmpdir(), "panel-licences-"));
    try {
      for (const f of ["package-lock.json", "scripts/licence-reviews.json", "scripts/licences.ts"]) cpSync(join(root, f), join(copy, f));
      // Installed: one package whose lockfile entry is changed, so its own package.json is read too.
      cpSync(join(root, "node_modules", "react"), join(copy, "node_modules", "react"), { recursive: true });
      const lock = JSON.parse(readFileSync(join(copy, "package-lock.json"), "utf8")) as { packages: Record<string, { license?: string }> };
      lock.packages["node_modules/react"]!.license = "GPL-3.0-only";
      // Not installed: a platform binary, read from the lockfile alone.
      lock.packages["node_modules/lightningcss-darwin-arm64"]!.license = "AGPL-3.0-only";
      writeFileSync(join(copy, "package-lock.json"), JSON.stringify(lock));
      const out = run(copy);
      expect(out.status).toBe(1);
      expect(out.stderr).toContain("react (node_modules/react): the lockfile says GPL-3.0-only, the installed package says MIT");
      expect(out.stderr).toContain("lightningcss-darwin-arm64 (development tree, node_modules/lightningcss-darwin-arm64) is now under AGPL-3.0-only, and its review in scripts/licence-reviews.json is for MPL-2.0");
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });
});
