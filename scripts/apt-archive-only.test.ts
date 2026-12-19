// @vitest-environment node
// Chromium's system dependencies come from Ubuntu's archive alone, so a source that the runner
// carries and the panel does not use cannot fail CI (BeeverForge/beeverforge-panel#251). This reads
// the workflows parsed. It runs the script with bash against an apt configuration of its own, and
// asks apt itself which sources that configuration reads.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  "continue-on-error"?: unknown;
}
interface Job {
  "runs-on": string | string[];
  strategy?: { matrix?: { os?: string[] } };
  steps?: Step[];
}

const SCRIPT = "scripts/apt-archive-only.bash";
const NARROWS = `sudo bash ${SCRIPT}`;
const folder = new URL("../.github/workflows/", import.meta.url);
const jobs = readdirSync(folder).flatMap((file) =>
  Object.entries((parse(readFileSync(new URL(file, folder), "utf8")) as { jobs: Record<string, Job> }).jobs).map(([name, job]) => ({ at: `${file}: ${name}`, job })),
);
/** On Linux, `install --with-deps` and `install-deps` both run `apt-get update` over every source apt reads. */
const installsDependencies = (step: Step) => /\bplaywright\s+(install\b[^\n]*\s--with-deps\b|install-deps\b)/.test(step.run ?? "");
/** The runners a job may run on: its own label, or each one in its matrix. */
const runners = (job: Job) => [job["runs-on"]].flat().flatMap((label) => (label === "${{ matrix.os }}" ? (job.strategy?.matrix?.os ?? []) : [label]));
const installers = jobs.filter(({ job }) => runners(job).some((label) => label.startsWith("ubuntu")) && (job.steps ?? []).some(installsDependencies));

describe("the workflows", () => {
  it("install Chromium's system dependencies on Linux in e2e, image and stage, the jobs the next test reads", () => {
    expect(installers.map(({ at }) => at)).toEqual(["ci.yml: e2e", "ci.yml: image", "ci.yml: stage"]);
  });

  it("have apt read Ubuntu's archive only first, and never install past a failure to", () => {
    for (const { at, job } of installers) {
      const steps = job.steps!;
      const install = steps.findIndex(installsDependencies);
      const narrow = steps.findIndex((step) => step.run === NARROWS);
      expect(narrow, `${at}: a step runs ${NARROWS}`).toBeGreaterThanOrEqual(0);
      expect(narrow, `${at}: before Chromium's install`).toBeLessThan(install);
      for (const step of [steps[narrow]!, steps[install]!]) expect(step["continue-on-error"], `${at}: ${step.name}`).toBeUndefined();
      // If it were skipped on Linux, `e2e` would install Chromium from every source again, and `image`
      // would skip Chromium's install and the browser suite and pass. So its `if` may wait for Linux,
      // or for earlier steps to succeed, and for nothing else.
      const gate: unknown = steps[narrow]!.if;
      if (gate !== undefined) {
        expect(gate, `${at}: the narrowing step's if`).toMatch(/^\$\{\{ (runner\.os == 'Linux'|!cancelled\(\)( && steps\.[\w-]+\.outcome == 'success')+) \}\}$/);
        // A step that is misspelt, or that comes later, has no outcome yet. `success` would never
        // match it, so the step would always be skipped.
        const earlier = steps.slice(0, narrow).flatMap((step) => (step.id ? [step.id] : []));
        for (const [, id] of (gate as string).matchAll(/steps\.([\w-]+)\.outcome/g)) expect(earlier, `${at}: the narrowing step waits for steps.${id}`).toContain(id);
      }
      // A step whose `if` has no status function runs only when every step before it passed. One
      // with `always()`, `cancelled()` or `failure()` must ask for the narrowing's success itself.
      const condition = steps[install]!.if ?? "";
      if (/\b(always|cancelled|failure)\(\)/.test(condition)) {
        expect(steps[narrow]!.id, `${at}: the narrowing step has an id to ask for`).toBeDefined();
        expect(condition, at).toContain(`steps.${steps[narrow]!.id}.outcome == 'success'`);
      }
    }
  });
});

// `apt-get update --print-uris` names every index apt would fetch and fetches none, so apt says which
// sources a configuration reads without a network or root. Where there is no apt, as on Windows,
// this is skipped. CI's ubuntu-latest has apt.
const hasApt = spawnSync("apt-get", ["--version"]).status === 0;

describe.skipIf(!hasApt)("the script", () => {
  let root = "";
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "apt-archive-only-"));
    for (const dir of ["etc/apt.conf.d", "etc/sources.list.d", "state/lists/partial", "cache/archives/partial"]) mkdirSync(join(root, dir), { recursive: true });
    // The runner's layout: the archive in deb822, a third-party source in one-line format, and a
    // sources.list. Here sources.list names a source too, which the runner's does not.
    writeFileSync(
      join(root, "etc/sources.list.d/ubuntu.sources"),
      ["Types: deb", "URIs: http://archive.example/ubuntu/", "Suites: resolute resolute-updates", "Components: main universe", "Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg", ""].join("\n"),
    );
    writeFileSync(join(root, "etc/sources.list.d/microsoft-prod.list"), "deb [arch=amd64] http://forbidden.example/ubuntu/26.04/prod resolute main\n");
    writeFileSync(join(root, "etc/sources.list"), "# Ubuntu sources have moved to ubuntu.sources\ndeb http://one-line.example/ubuntu resolute main\n");
    writeFileSync(join(root, "apt.conf"), [`Dir::Etc "${root}/etc";`, `Dir::State "${root}/state";`, `Dir::Cache "${root}/cache";`, `Debug::NoLocking "true";`, ""].join("\n"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** The hosts that apt says it would fetch from. */
  const hosts = () => {
    const asked = spawnSync("apt-get", ["update", "--print-uris"], { encoding: "utf8", env: { ...process.env, APT_CONFIG: join(root, "apt.conf") } });
    expect(asked.status, asked.stderr).toBe(0);
    return [...new Set([...asked.stdout.matchAll(/^'https?:\/\/([^/']+)\//gm)].map((found) => found[1]!))].sort();
  };
  const narrow = () => spawnSync("bash", [SCRIPT, join(root, "etc")], { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8" });

  it("leaves out every source but Ubuntu's archive, says which, and keeps the runner's files", () => {
    expect(hosts()).toEqual(["archive.example", "forbidden.example", "one-line.example"]);
    const run = narrow();
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain("apt reads sources.list.d/ubuntu.sources only, for the rest of this job. Left out: sources.list sources.list.d/microsoft-prod.list.");
    expect(hosts()).toEqual(["archive.example"]);
    expect(readFileSync(join(root, "etc/sources.list.d/microsoft-prod.list"), "utf8")).toContain("forbidden.example");
    expect(readFileSync(join(root, "etc/sources.list"), "utf8")).toContain("one-line.example");
  });

  it("refuses, by name, a runner whose archive is not where Ubuntu keeps it, and changes nothing", () => {
    rmSync(join(root, "etc/sources.list.d/ubuntu.sources"));
    const run = narrow();
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/^::error [^\n]*ubuntu\.sources names no Ubuntu archive/m);
    expect(existsSync(join(root, "etc/apt.conf.d/99-archive-only"))).toBe(false);
    expect(hosts()).toEqual(["forbidden.example", "one-line.example"]);
  });
});
