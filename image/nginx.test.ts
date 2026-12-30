// The nginx the image runs, and what bringing its packages up to date leaves of the base's files
// (PANEL-22). The base, nginxinc/nginx-unprivileged:1.30-alpine-slim, stopped at nginx 1.30.6, below
// the fixes of 1.30.7; docker/Dockerfile takes nginx from nginx.org's repository, within the base's
// line, and Alpine's other packages from Alpine's.
import { readFileSync } from "node:fs";
import { describe, expect, inject, it } from "vitest";
import { docker, dockerSays } from "./docker.ts";

const panel = inject("panel");
const image = inject("image");
/** What the container says on both of its outputs: `nginx -V` writes to stderr. */
const says = (command: string) => docker("exec", panel, "sh", "-c", `${command} 2>&1`);
/** A command in a container of the image that starts nothing else: its files as built, before the
 *  entrypoint writes the panel's configuration. */
const inImage = (...command: string[]) => docker("run", "--rm", "--entrypoint", command[0]!, image, ...command.slice(1));
/** The first 1.30 that has the fixes of CVE-2026-113425, CVE-2026-118899, CVE-2026-121810,
 *  CVE-2026-123007, CVE-2026-123633 and CVE-2026-123634. */
const FIXED = "1.30.7";
/** apk's record of the nginx package it installed: one `X:value` per line. */
const record = () => {
  const found = inImage("cat", "/lib/apk/db/installed").split("\n\n").find((entry) => entry.split("\n").includes("P:nginx"));
  expect(found, "apk has no record of nginx").toBeDefined();
  return found!.split("\n");
};

const numbers = (version: string) => version.split(".").map(Number);
const atLeast = (version: string, floor: string) => {
  const [a, b] = [numbers(version), numbers(floor)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};

describe("the image's nginx", () => {
  // Alpine's own repository has a package named nginx too, built otherwise: its prefix is
  // /var/lib/nginx, where none of the files the image's configuration names would be. An upgrade
  // that let Alpine's repository answer for nginx could install it silently, on a later revision.
  it("is nginx.org's build, the one the base's configuration was written for", () => {
    expect(says("nginx -V")).toContain(" --prefix=/etc/nginx ");
    expect(record()).toContain("m:NGINX Packaging <nginx-packaging@f5.com>");
  });

  // As the base's world held its nginx: an `apk upgrade` in an image built from this one keeps it.
  it("is held at its own version in apk's world", () => {
    const version = record().find((line) => line.startsWith("V:"))!.slice(2);
    expect(version).toMatch(/^\d+\.\d+\.\d+-r\d+$/);
    expect(inImage("cat", "/etc/apk/world").split("\n").filter((line) => /^nginx\b/.test(line))).toEqual([`nginx=${version}`]);
  });

  it(`is of the base's line, and has the fixes of ${FIXED}`, () => {
    const env = JSON.parse(docker("image", "inspect", image, "--format", "{{json .Config.Env}}")) as string[];
    const base = env.find((line) => line.startsWith("NGINX_VERSION="))?.split("=")[1];
    expect(base, "the base image names its nginx in NGINX_VERSION").toMatch(/^\d+\.\d+\.\d+$/);
    const running = /nginx version: nginx\/(\d+\.\d+\.\d+)/.exec(says("nginx -v"))?.[1];
    expect(running).toBeDefined();
    expect(running!.split(".").slice(0, 2), "a new line of nginx is the base's to choose").toEqual(base!.split(".").slice(0, 2));
    expect(atLeast(running!, FIXED), `nginx ${running} is older than ${FIXED}`).toBe(true);
  });
});

describe("the base's files", () => {
  // apk replaces a file of a package it upgrades, as root and without the group's write, unless the
  // file was changed since; the base gives them to nginx's user and to group root, writable by the
  // group, and the image keeps them so.
  it("of nginx's package are owned by nginx's user and group root, and the group may write them", () => {
    const files = inImage("apk", "info", "-L", "nginx")
      .split("\n")
      .filter((file) => file.startsWith("etc/nginx/"))
      .map((file) => `/${file}`);
    expect(files).toContain("/etc/nginx/mime.types");
    const present = inImage("sh", "-c", 'for file; do if [ -e "$file" ] || [ -L "$file" ]; then stat -c "%u:%g %A %n" "$file"; fi; done', "sh", ...files).split("\n");
    expect(present.length).toBeGreaterThan(5);
    for (const line of present) {
      const [owner, mode, file] = line.split(" ");
      expect(owner, file).toBe("101:0");
      if (!mode!.startsWith("l")) expect(mode![5], `${file} is ${mode}`).toBe("w");
    }
  });

  // A file the base changed is kept, and apk writes the package's own beside it as `<file>.apk-new`.
  // The image's configuration is the one it has; no second one lies in /etc.
  it("leave no copy apk set aside", () => {
    expect(inImage("find", "/etc", "-name", "*.apk-new")).toBe("");
  });
});

// The Dockerfile's own step, run in a container of its base, where it meets what its checks are
// there for (PANEL-22). The image's own tests see only the nginx a build ended with: a check of the
// step that went missing would pass them for as long as nginx.org serves a good nginx.
describe("the step that brings the packages up to date", () => {
  // Docker's own reading of the file: a line ending in `\` goes on, and the backslash and the line
  // break go.
  const instructions = readFileSync(new URL("../docker/Dockerfile", import.meta.url), "utf8").replace(/\\\n/g, "").split("\n");
  const base = instructions.filter((line) => line.startsWith("FROM ")).at(-1)!.split(/\s+/).filter((word) => !word.startsWith("--"))[1]!;
  const step = instructions.find((line) => line.startsWith("RUN ") && line.includes("apk upgrade"))!.slice("RUN ".length);

  /** The step, as root in a container of the base, with `docker run`'s options before the image. */
  const runs = (script: string, ...options: string[]) => dockerSays("run", "--rm", "--user", "root", ...options, "--entrypoint", "sh", base, "-c", script);

  // apk only warns when it cannot fetch a repository's index, and installs from what it has: without a
  // step that fails then, the build went on with the base's nginx 1.30.6, which is nginx.org's too.
  it("stops the build when nginx.org's repository cannot be read", () => {
    expect(base).toMatch(/^nginxinc\/nginx-unprivileged:/);
    const run = runs(step, "--add-host", "nginx.org:127.0.0.1");
    expect(run.status, run.said).not.toBe(0);
    expect(run.said).toMatch(/https:\/\/nginx\.org\/packages\/alpine\/v[\d.]+\/main\b[^\n]*Connection refused/);
  });

  // The floor is the first nginx of the line with the fixes. Raised above any nginx there will be, it
  // is above what nginx.org serves, whatever the base's line and version, as 1.30.7 would be if
  // nginx.org served the base's 1.30.6.
  it("stops the build when the nginx it ends with is below the floor", () => {
    const floor = /apk version -t "\$nginx" (\d+\.\d+\.\d+)/.exec(step)?.[1];
    expect(floor, "the step compares the nginx it installed with a floor").toBeDefined();
    const above = "9999.0.0";
    const run = runs(step.replaceAll(floor!, above));
    expect(run.status, run.said).not.toBe(0);
    expect(run.said).toMatch(new RegExp(`nginx \\S+ is older than ${above.replaceAll(".", "\\.")}\\b`));
  });

  // Alpine's repository has an nginx of its own, built with another prefix, whose files are not where
  // the image's configuration names them. Here the base's nginx is Alpine's, with NGINX_VERSION naming
  // its line, and Alpine's repository answers in nginx.org's place: the step ends with Alpine's build
  // whatever either version is (only Alpine's are there to choose from), and the build stops on it, by
  // name. Reading Alpine's repository alone would not do: `apk add --upgrade` keeps an installed nginx
  // newer than the repository's, and finds none in a line Alpine does not carry.
  it("stops the build when the nginx it ends with is not nginx.org's", () => {
    const nginxOrg = "https://nginx.org/packages/alpine/v";
    expect(step).toContain(nginxOrg);
    const alpines = `apk del --no-cache -q nginx; apk add --no-cache -q nginx; export NGINX_VERSION="$(nginx -v 2>&1 | sed 's|.*/||')"`;
    const run = runs(`set -eu; ${alpines}; ${step.replaceAll(nginxOrg, "https://dl-cdn.alpinelinux.org/alpine/v")}`);
    expect(run.status, run.said).not.toBe(0);
    expect(run.said).toContain(" --prefix=/var/lib/nginx ");
    expect(run.said).toContain("the nginx installed is not nginx.org's build");
  });
});
