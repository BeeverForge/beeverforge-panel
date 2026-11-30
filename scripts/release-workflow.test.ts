// @vitest-environment node
// What the release publishes, and that nothing else publishes it (BeeverForge/beeverforge-panel#58).
// The workflow needs a registry and a signed identity to run, so this reads what it says, parsed.
import { readdirSync, readFileSync } from "node:fs";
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
const stepsOf = (workflow: Workflow) => Object.values(workflow.jobs).flatMap((job) => job.steps ?? []);
const using = (job: Job, action: string) => {
  const found = job.steps.filter((step) => step.uses?.startsWith(`${action}@`));
  expect(found, `one step uses ${action}`).toHaveLength(1);
  return found[0]!;
};
const publish = release.jobs.publish!;

describe("the release", () => {
  it("runs for a version tag and nothing else", () => {
    expect(release.on).toEqual({ push: { tags: ["v*"] } });
  });

  it("is the only workflow that publishes an image", () => {
    const pushes = Object.entries(workflows).filter(([, workflow]) =>
      stepsOf(workflow).some((step) => step.uses?.startsWith("docker/login-action@") || step.with?.push === true || /docker\s+(push|login)|--push\b/.test(step.run ?? "")),
    );
    expect(pushes.map(([name]) => name)).toEqual(["release.yml"]);
    const writers = Object.entries(workflows).filter(([, w]) => [w.permissions, ...Object.values(w.jobs).map((job) => job.permissions)].some((p) => p?.packages === "write"));
    expect(writers.map(([name]) => name)).toEqual(["release.yml"]);
  });

  it("publishes only after the tag matches the package and the image's tests pass", () => {
    expect(publish.needs).toBe("checks");
    const runs = release.jobs.checks!.steps.map((step) => step.run ?? "");
    expect(runs).toContain('node scripts/release-version.mjs "$GITHUB_REF_NAME"');
    expect(runs).toContain("npm run test:image");
    expect(release.jobs.checks!.steps.filter((step) => "continue-on-error" in step || "if" in step)).toEqual([]);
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

  it("says the reference to name, and pulls it without signing in", () => {
    const job = release.jobs.pullable!;
    expect(job.needs).toBe("publish");
    expect(publish).toMatchObject({ outputs: { digest: "${{ steps.build.outputs.digest }}" } });
    expect(job.steps.some((step) => step.uses)).toBe(false);
    const [step] = job.steps;
    expect(step!.env?.REFERENCE).toBe("${{ env.IMAGE }}:${{ github.ref_name }}@${{ needs.publish.outputs.digest }}");
    expect(step!.run).toContain('docker pull "$REFERENCE"');
    expect(step!.run).toContain("GITHUB_STEP_SUMMARY");
  });
});
