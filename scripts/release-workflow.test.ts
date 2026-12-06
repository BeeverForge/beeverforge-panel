// @vitest-environment node
// What the release publishes, and that nothing else publishes it (BeeverForge/beeverforge-panel#58).
// The workflow needs a registry and a signed identity to run, so this reads what it says, parsed,
// and runs the one step whose behaviour is its script.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  id?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Job {
  needs?: string | string[];
  permissions?: Record<string, string>;
  steps: Step[];
}
interface Workflow {
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  jobs: Record<string, Job>;
}

const folder = new URL("../.github/workflows/", import.meta.url);
const workflows = Object.fromEntries(readdirSync(folder).map((name) => [name, parse(readFileSync(new URL(name, folder), "utf8")) as Workflow]));
const release = workflows["release.yml"]!;
/** Whether a job signs in to a registry, pushes to one, or holds the permission to. */
const publishes = (job: Job) =>
  job.permissions?.packages === "write" ||
  (job.steps ?? []).some((step) => step.uses?.startsWith("docker/login-action@") || step.with?.push === true || /docker\s+(push|login)|--push\b/.test(step.run ?? ""));
const using = (job: Job, action: string) => {
  const found = job.steps.filter((step) => step.uses?.startsWith(`${action}@`));
  expect(found, `one step uses ${action}`).toHaveLength(1);
  return found[0]!;
};
const publish = release.jobs.publish!;
const page = release.jobs.page!;

describe("the release", () => {
  it("runs for a version tag and nothing else", () => {
    expect(release.on).toEqual({ push: { tags: ["v*"] } });
  });

  it("is the only workflow that publishes an image, and one job of it", () => {
    const publishers = Object.entries(workflows).flatMap(([name, workflow]) =>
      Object.entries(workflow.jobs)
        .filter(([, job]) => publishes(job))
        .map(([job]) => `${name}: ${job}`),
    );
    expect(publishers).toEqual(["release.yml: publish"]);
    expect(Object.entries(workflows).filter(([, workflow]) => workflow.permissions?.packages === "write")).toEqual([]);
  });

  it("publishes only after the tag matches the package and the image's tests pass", () => {
    expect(publish.needs).toBe("checks");
    const runs = release.jobs.checks!.steps.map((step) => step.run ?? "");
    expect(runs).toContain('node scripts/release-version.mjs "$GITHUB_REF_NAME"');
    expect(runs).toContain("npm run test:image");
  });

  it("lets no job and no step run past a failure", () => {
    // `if: always()` on a later job, or `continue-on-error` anywhere, publishes what a check refused
    // or ends green where it failed.
    const past = Object.entries(release.jobs).flatMap(([name, job]) =>
      [job, ...job.steps].filter((part) => "if" in part || "continue-on-error" in part).map(() => name),
    );
    expect(past).toEqual([]);
  });

  it("publishes the panel's image for both architectures, with an SBOM and its provenance", () => {
    expect(release.env?.IMAGE).toBe("ghcr.io/beeverforge/beeverforge-panel");
    expect(using(publish, "docker/build-push-action").with).toMatchObject({
      file: "docker/Dockerfile",
      platforms: "linux/amd64,linux/arm64",
      push: true,
      sbom: true,
      provenance: "mode=max",
      tags: "${{ steps.meta.outputs.tags }}",
      labels: "${{ steps.meta.outputs.labels }}",
    });
    expect(using(publish, "docker/setup-qemu-action")).toBeDefined();
  });

  it("attests the digest it published, in the registry", () => {
    const build = using(publish, "docker/build-push-action");
    expect(using(publish, "actions/attest-build-provenance").with).toEqual({
      "subject-name": "${{ env.IMAGE }}",
      "subject-digest": `\${{ steps.${build.id}.outputs.digest }}`,
      "push-to-registry": true,
    });
    expect(publish.permissions).toEqual({ contents: "read", packages: "write", "id-token": "write", attestations: "write" });
    expect(release.permissions).toEqual({ contents: "read" });
  });

  it("tags the release's own name, X.Y and X for a final one only, and never latest", () => {
    const meta = using(publish, "docker/metadata-action").with as { images: string; tags: string; flavor: string };
    const final = "enable=${{ !contains(github.ref_name, '-') }}";
    expect(meta.images).toBe("${{ env.IMAGE }}");
    expect(meta.tags.trim().split("\n")).toEqual([
      "type=raw,value=${{ github.ref_name }}",
      `type=semver,pattern={{major}}.{{minor}},${final}`,
      `type=semver,pattern={{major}},${final}`,
    ]);
    expect(meta.flavor).toBe("latest=false");
  });

  it("pulls the published digest in a job that has not signed in", () => {
    const job = release.jobs.pullable!;
    expect(job.needs).toBe("publish");
    expect(publish).toMatchObject({ outputs: { digest: "${{ steps.build.outputs.digest }}" } });
    expect(job.permissions).toBeUndefined();
    expect(job.steps).toHaveLength(1);
    expect(job.steps[0]!.uses).toBeUndefined();
    expect(JSON.stringify(job)).not.toMatch(/docker\s+login|secrets\.|github\.token/);
    expect(job.steps[0]!.env?.REFERENCE).toBe("${{ env.IMAGE }}:${{ github.ref_name }}@${{ needs.publish.outputs.digest }}");
  });

  it("writes the release's page last, once the image pulls without signing in, and may write nothing else", () => {
    // #217: a tag the nightly release pushes has nobody to write its page, and Latest would stay behind.
    expect(page.needs).toEqual(["publish", "pullable"]);
    expect(page.permissions).toEqual({ contents: "write" });
    expect(Object.entries(release.jobs).filter(([, job]) => job.permissions?.contents === "write").map(([name]) => name)).toEqual(["page"]);
    expect(page.steps.find((step) => step.run)!.env?.REFERENCE).toBe("${{ env.IMAGE }}:${{ github.ref_name }}@${{ needs.publish.outputs.digest }}");
  });
});

// The page's own script, run by bash from the checkout with a stand-in for gh.
describe.skipIf(process.platform === "win32")("the page", () => {
  const write = (tag: string, exists = false) =>
    spawnSync("bash", ["-s"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
      input: [
        `export TAG='${tag}' GITHUB_REPOSITORY=acme/panel REFERENCE='ghcr.io/acme/panel:${tag}@sha256:0123'`,
        `gh() { if [ "$1" = release ]; then return ${exists ? 0 : 1}; fi; printf 'asked: gh'; printf ' [%s]' "$@"; printf '\\n'; }`,
        page.steps.find((step) => step.run)!.run,
      ].join("\n"),
    });
  const core = readFileSync(new URL("../contract/core-ref", import.meta.url), "utf8").trim();

  it("names the image by digest and the core it was built against, and a final is Latest by GitHub's rule", () => {
    const run = write("v1.2.3");
    expect(run.status).toBe(0);
    for (const field of ["tag_name=v1.2.3", "name=v1.2.3", "generate_release_notes=true", "prerelease=false", "make_latest=legacy"]) expect(run.stdout).toContain(`[${field}]`);
    expect(run.stdout).toContain("ghcr.io/acme/panel:v1.2.3@sha256:0123");
    expect(run.stdout).toContain("gh attestation verify oci://ghcr.io/acme/panel:v1.2.3 --repo acme/panel");
    expect(run.stdout).toContain(`https://github.com/BeeverForge/beeverforge-oss/commit/${core}`);
  });

  it("makes a candidate a pre-release, and never Latest", () => {
    const run = write("v1.3.0-rc.1");
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("[prerelease=true]");
    expect(run.stdout).toContain("[make_latest=false]");
  });

  it("leaves a page that exists as it is", () => {
    const run = write("v0.1.0", true);
    expect(run.status).toBe(0);
    expect(run.stdout).not.toContain("asked: gh");
    expect(run.stdout).toMatch(/^::notice [^\n]*left as it is/m);
  });
});

// The step's own script, run by bash with a stand-in for docker. Linux only, which is where the
// workflow runs: a Windows machine's `bash` may be anything.
describe.skipIf(process.platform === "win32")("the last step", () => {
  const reference = "ghcr.io/acme/panel:v1.0.0@sha256:0123";
  const pull = (docker: number) =>
    spawnSync("bash", ["-s"], {
      encoding: "utf8",
      input: [
        "summary=$(mktemp)",
        `export GITHUB_STEP_SUMMARY=$summary REFERENCE='${reference}'`,
        `docker() { printf 'asked: docker %s\\n' "$*"; return ${docker}; }`,
        `trap 'printf "summary:\\n"; cat "$summary"; rm -f "$summary"' EXIT`,
        release.jobs.pullable!.steps[0]!.run,
      ].join("\n"),
    });

  it("fails, saying the remedy, when the image cannot be pulled", () => {
    const run = pull(1);
    expect(run.status).toBe(1);
    expect(run.stdout).toContain(`asked: docker pull ${reference}`);
    expect(run.stdout).toMatch(/^::error [^\n]*Change visibility, Public/m);
  });

  it("passes when it can, with the reference in the run's summary", () => {
    const run = pull(0);
    expect(run.status).toBe(0);
    expect(run.stdout).not.toContain("::error");
    expect(run.stdout.split("summary:\n")[1]).toContain(reference);
  });
});
