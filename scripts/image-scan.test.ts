// @vitest-environment node
// The image's vulnerability scan (PANEL-22): where it runs, what it asks Trivy, and that it runs
// no Trivy but the one it pins. The script is run by bash, with a stand-in for Trivy or for its
// download, so nothing here needs the network or Docker.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  "continue-on-error"?: unknown;
}
interface Job {
  env?: Record<string, string>;
  steps: Step[];
}

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT = join(ROOT, "scripts/image-scan.bash");
/** What a finding is, as Trivy is asked: HIGH or CRITICAL, with a fix the image could have. */
const FLAGS = ["image", "--scanners", "vuln", "--severity", "HIGH,CRITICAL", "--ignore-unfixed", "--exit-code", "3", "--no-progress"];

describe("CI", () => {
  const image = (parse(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8")) as { jobs: Record<string, Job> }).jobs.image!;

  // So `main` never holds an image the release would refuse, and the nightly release, which starts
  // only from a commit whose CI passed, stops where everybody sees it.
  it("scans the image it built and tested, and fails on a finding", () => {
    const steps = image.steps;
    const build = steps.findIndex((step) => /^docker build -f docker\/Dockerfile -t "\$PANEL_IMAGE" \.$/.test(step.run ?? ""));
    const scan = steps.findIndex((step) => step.run === 'bash scripts/image-scan.bash "$PANEL_IMAGE"');
    expect(build, "a step builds the image").toBeGreaterThanOrEqual(0);
    expect(scan, "a step scans it").toBeGreaterThan(build);
    expect(steps[scan]!["continue-on-error"]).toBeUndefined();
    // It runs whatever the image's tests found, and only on an image that was built.
    expect(steps.findIndex((step) => step.run === "npm run test:image")).toBeGreaterThan(build);
    expect(steps[build]!.id).toBeDefined();
    expect(steps[scan]!.if).toBe(`\${{ !cancelled() && steps.${steps[build]!.id!}.outcome == 'success' }}`);
  });
});

// Trivy is a program downloaded from elsewhere, so a job that runs it keeps no credential in the
// checkout for it to read: `actions/checkout` writes the job's token into .git/config unless told not
// to, and the release's job holds `packages: write`.
describe("a job that scans", () => {
  const folder = join(ROOT, ".github/workflows");
  const scanning = readdirSync(folder)
    .filter((file) => /\.ya?ml$/.test(file))
    .flatMap((file) =>
      Object.entries((parse(readFileSync(join(folder, file), "utf8")) as { jobs: Record<string, Job> }).jobs)
        .filter(([, job]) => job.steps.some((step) => /\bscripts\/image-scan\.bash\b/.test(step.run ?? "")))
        .map(([name, job]) => ({ at: `${file}: ${name}`, job })),
    );

  it("are CI's image job and the release's publishing one", () => {
    expect(scanning.map(({ at }) => at).sort()).toEqual(["ci.yml: image", "release.yml: publish"]);
  });

  it("keeps no credential in its checkout", () => {
    for (const { at, job } of scanning) {
      const checkouts = job.steps.filter((step) => step.uses?.startsWith("actions/checkout@"));
      expect(checkouts.length, at).toBeGreaterThan(0);
      for (const checkout of checkouts) expect(checkout.with?.["persist-credentials"], at).toBe(false);
    }
  });
});

describe.skipIf(process.platform === "win32")("the script", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "panel-image-scan-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const stub = (name: string, body: string) => {
    const file = join(dir, name);
    writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const log = () => readFileSync(join(dir, "log"), "utf8").trim().split("\n");

  /** The script's own `main`, with a stand-in Trivy. It answers with ANSWER_<platform> (ANSWER_none
   *  without one), 0 when that is not set, and logs where it ran, what that directory holds, its
   *  arguments and the TRIVY_ variables it sees. */
  const scan = (args: string[], env: Record<string, string> = {}) => {
    const trivy = stub(
      "trivy",
      [
        `if [ "$1" = --version ]; then echo "Version: stand-in"; exit 0; fi`,
        `{ printf '%s|%s|' "$PWD" "$(ls -A)"; printf '%s ' "$@"; printf '|%s\\n' "$(env | grep '^TRIVY_' || true)"; } >> "${join(dir, "log")}"`,
        `platform=none previous=""`,
        `for arg; do if [ "$previous" = --platform ]; then platform=$arg; fi; previous=$arg; done`,
        `answer="ANSWER_\${platform//[^a-z0-9]/_}"`,
        `exit "\${!answer:-0}"`,
      ].join("\n"),
    );
    return spawnSync("bash", ["-s"], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, ...env },
      input: [`source ${JSON.stringify(SCRIPT)}`, `install_trivy() { trivy=${JSON.stringify(trivy)}; }`, `main ${args.map((arg) => JSON.stringify(arg)).join(" ")}`].join("\n"),
    });
  };

  it("asks Trivy for HIGH and CRITICAL vulnerabilities with a fix, and passes when it finds none", () => {
    const run = scan(["beeverforge-panel:ci"]);
    expect(run.status, run.stderr).toBe(0);
    const [where, holds, args] = log()[0]!.split("|");
    // `--` before the image: a reference is never read as one of Trivy's flags.
    expect(args!.trim().split(" ")).toEqual([...FLAGS, "--", "beeverforge-panel:ci"]);
    // Nothing of the checkout's is read: no `.trivyignore`, no `trivy.yaml`.
    expect(where).not.toBe(ROOT);
    expect(holds).toBe("");
  });

  it("scans each architecture from the registry, all of them even when the first has a finding", () => {
    const run = scan(["localhost:5000/panel@sha256:0123", "linux/amd64", "linux/arm64"], { ANSWER_linux_amd64: "3" });
    expect(run.status).toBe(3);
    expect(log().map((line) => line.split("|")[2]!.trim())).toEqual(
      ["linux/amd64", "linux/arm64"].map((platform) => [...FLAGS, "--image-src", "remote", "--platform", platform, "--", "localhost:5000/panel@sha256:0123"].join(" ")),
    );
    expect(run.stdout + run.stderr).toMatch(/^::error title=localhost:5000\/panel@sha256:0123 \(linux\/amd64\) has a vulnerability with a fix::[^\n]*docs\/IMAGE\.md/m);
    expect(run.stdout + run.stderr).not.toMatch(/linux\/arm64\) has a vulnerability/);
  });

  // A variable the job or a person set is not a way around it: TRIVY_SEVERITY, TRIVY_IGNOREFILE,
  // TRIVY_IGNORE_POLICY and the rest are Trivy's other spelling of its flags.
  it("lets no TRIVY_ variable of the caller's reach Trivy", () => {
    const run = scan(["beeverforge-panel:ci"], { TRIVY_SEVERITY: "CRITICAL", TRIVY_IGNOREFILE: "/etc/hostname", TRIVY_EXIT_CODE: "0" });
    expect(run.status, run.stderr).toBe(0);
    expect(log()[0]!.split("|")[3]).toBe("");
  });

  it("says a scan that did not finish is no pass", () => {
    const run = scan(["beeverforge-panel:ci"], { ANSWER_none: "1" });
    expect(run.status).toBe(1);
    expect(run.stdout + run.stderr).toMatch(/^::error title=The scan of beeverforge-panel:ci did not finish::/m);
  });

  // A platform that was not judged is not made good by another's finding: the status says the scan
  // did not finish, and each platform's own error says what happened to it.
  it("says a scan did not finish before it says one found something", () => {
    const run = scan(["localhost:5000/panel@sha256:0123", "linux/amd64", "linux/arm64"], { ANSWER_linux_amd64: "3", ANSWER_linux_arm64: "1" });
    expect(run.status).toBe(1);
    expect(run.stdout + run.stderr).toMatch(/^::error title=localhost:5000\/panel@sha256:0123 \(linux\/amd64\) has a vulnerability with a fix::/m);
    expect(run.stdout + run.stderr).toMatch(/^::error title=The scan of localhost:5000\/panel@sha256:0123 \(linux\/arm64\) did not finish::/m);
  });

  it("needs an image", () => {
    const run = spawnSync("bash", [SCRIPT], { cwd: ROOT, encoding: "utf8" });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("usage: bash scripts/image-scan.bash <image> [<platform>...]");
  });

  // The whole script, with a download that is not the pinned archive and a `trivy` on the PATH: it
  // runs neither.
  // On Linux alone, which is where Trivy is pinned: elsewhere the script refuses before any download.
  const pinned = process.platform === "linux" && ["x86_64", "aarch64"].includes(spawnSync("uname", ["-m"], { encoding: "utf8" }).stdout.trim());
  it.skipIf(!pinned)("runs no Trivy but the archive it pins", () => {
    stub("curl", `while [ $# -gt 0 ]; do if [ "$1" = -o ]; then printf 'not trivy' > "$2"; shift; else echo "curl $1" >> "${join(dir, "log")}"; fi; shift; done`);
    stub("trivy", `echo "the PATH's trivy ran" >> "${join(dir, "log")}"`);
    const run = spawnSync("bash", [SCRIPT, "beeverforge-panel:ci"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });
    expect(run.status).not.toBe(0);
    expect(log().join("\n")).not.toContain("trivy ran");
    const url = log().find((line) => line.startsWith("curl https://"))!.split(" ")[1]!;
    expect(url).toMatch(/^https:\/\/github\.com\/aquasecurity\/trivy\/releases\/download\/v(\d+\.\d+\.\d+)\/trivy_\1_Linux-(64bit|ARM64)\.tar\.gz$/);
    expect(run.stderr).toMatch(/^::error title=The scan did not run::[^\n]*is not the archive pinned in scripts\/image-scan\.bash/m);
  });
});
