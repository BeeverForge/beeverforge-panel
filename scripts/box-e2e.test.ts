// @vitest-environment node
// A path that names no browser spec stops scripts/box-e2e.bash, the command of the factory's box:
// Playwright alone would leave it out beside one that does, and pass (BeeverForge/beeverforge-panel#21).
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const REACHED = "reached the browser's install";

describe.skipIf(process.platform === "win32")("box-e2e.bash", () => {
  let bin = "";
  beforeAll(() => {
    // The first command after the check: it says the check let the run through, and ends it there.
    bin = mkdtempSync(join(tmpdir(), "panel-box-"));
    writeFileSync(join(bin, "npx"), `#!/bin/sh\necho "${REACHED}"\nexit 99\n`);
    chmodSync(join(bin, "npx"), 0o755);
  });
  afterAll(() => rmSync(bin, { recursive: true, force: true }));

  // No preview listens on port 1, so the script's clean-up finds none of anybody's to stop.
  const box = (...args: string[]) =>
    spawnSync("bash", ["scripts/box-e2e.bash", ...args], { cwd: root, encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, HOME: bin, TMPDIR: bin, STAGE_PANEL_PORT: "1" } });

  const spec = readdirSync(join(root, "e2e", "stage")).find((name) => name.endsWith(".spec.ts"))!;

  it("says where a spec is now when it is given its old path, and starts nothing", () => {
    const run = box(`e2e/${spec}`);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain(`e2e/${spec} names no browser spec. They are all in e2e/stage/ now.`);
    expect(run.stderr).toContain(`This one is e2e/stage/${spec}`);
    expect(run.stdout).not.toContain(REACHED);
  });

  it.each([
    ["beside a path that does name one", [`e2e/stage/${spec}`, "e2e/jobs.spec.ts"]],
    ["with a line after it", ["e2e/jobs.spec.ts:12"]],
    ["after an option", ["--retries=0", "e2e/stage/no-such.spec.ts"]],
  ])("refuses a path that names none %s", (_, args) => {
    const run = box(...args);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("ls e2e/stage lists them.");
    expect(run.stdout).not.toContain(REACHED);
  });

  it.each([
    ["no argument", []],
    ["a spec", [`e2e/stage/${spec}`]],
    ["a spec and a line", [`./e2e/stage/${spec}:10`]],
    ["a spec's name alone", [spec]],
    ["options alone", ["--shard=1/2", "--grep", "a card"]],
  ])("runs with %s", (_, args) => {
    expect(box(...args).stdout).toContain(REACHED);
  });

  // The script's own `bash` is the stage's `down`, and this one fails.
  it("cleans up, and ends with the run's own verdict, when the stage does not stop cleanly", () => {
    const failing = join(bin, "failing");
    const tmp = join(bin, "tmp");
    for (const made of [failing, tmp]) mkdirSync(made);
    writeFileSync(join(failing, "bash"), "#!/bin/sh\nexit 7\n");
    chmodSync(join(failing, "bash"), 0o755);
    const run = spawnSync("/bin/bash", ["scripts/box-e2e.bash"], { cwd: root, encoding: "utf8", env: { PATH: `${failing}:${bin}:${process.env.PATH}`, HOME: bin, TMPDIR: tmp, STAGE_PANEL_PORT: "1" } });
    expect(run.stdout).toContain(REACHED);
    expect(run.stderr).toContain("the stage did not stop cleanly");
    expect(run.status).toBe(99);
    expect(readdirSync(tmp)).toEqual([]);
  });
});
