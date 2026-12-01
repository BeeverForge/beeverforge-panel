// @vitest-environment node
// A release tag publishes only the version the package declares (BeeverForge/beeverforge-panel#58).
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("./release-version.mjs", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "panel-release-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

function release(tag: string, declared: string) {
  const file = join(folder, "package.json");
  writeFileSync(file, JSON.stringify({ version: declared }));
  const run = spawnSync(process.execPath, [script, tag, file], { encoding: "utf8" });
  return { status: run.status, said: `${run.stdout}${run.stderr}` };
}

describe("a release tag", () => {
  it.each(["0.1.0", "0.1.0-rc.1", "10.20.30", "1.0.0-rc.12"])("publishes the version the package declares: %s", (version) => {
    expect(release(`v${version}`, version)).toMatchObject({ status: 0 });
  });

  it.each([
    ["v0.1.0", "0.0.0"],
    ["v0.1.0", "0.1.0-rc.1"],
    ["v0.1.0-rc.1", "0.1.0"],
    ["v0.1.0-rc.2", "0.1.0-rc.1"],
  ])("publishes nothing when it says another version: %s against %s", (tag, declared) => {
    const run = release(tag, declared);
    expect(run.status).toBe(1);
    expect(run.said).toContain(`package.json declares ${declared}`);
    expect(run.said).toContain(`npm version ${tag.slice(1)} --no-git-tag-version`);
  });

  it.each(["0.1.0", "v0.1", "v0.1.0-beta.1", "v0.1.0-rc", "v01.1.0", "v0.1.0+build", "v0.1.0 ", "vnext", ""])("is refused when it is not one: %j", (tag) => {
    const run = release(tag, tag.replace(/^v/, ""));
    expect(run.status).toBe(1);
    expect(run.said).toContain("is not a release tag");
  });

  it("is read against this checkout's package.json when no file is named", () => {
    const run = spawnSync(process.execPath, [script, "v999.0.0"], { encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("package.json declares");
  });
});
