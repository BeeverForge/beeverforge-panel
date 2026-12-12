// The two properties the core's own tests hold its page to, held to the image in front of it (the
// core's ADR-0059 D4 and D6), under the names they have in `tests/test_a_card_can_be_previewed.py`;
// and the image's two settings.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, inject, it } from "vitest";
import { ask, docker, dockerSays, logsOf, startPanel, until } from "./docker.ts";

const port = inject("port");
const image = inject("image");
const PAGE = '<div id="root"></div>';

const bundle = () => /src="(\/assets\/[^"]+\.js)"/.exec(docker("exec", inject("panel"), "cat", "/usr/share/beeverforge-panel/index.html"))![1]!;

it("test_a_host_under_the_preview_domain_never_reaches_the_panel", async () => {
  const hosts = [
    "evil.preview.localhost",
    "web--acme--99.preview.localhost",
    "web--acme--12.preview.localhost:8787",
    "preview.localhost",
    "PREVIEW.LocalHost",
    "web--acme--12.preview.localhost.",
    "a.b.preview.localhost",
  ];
  for (const host of hosts) {
    for (const path of ["/", "/p/acme/board", "/logs", bundle(), "/layer-order.css", "/api/whoami"]) {
      const answer = await ask(port, path, { headers: { host } });
      expect(answer.headers["x-stand-in"], `${host}${path} was answered by the image`).toBe("core");
      expect(answer.text).not.toContain(PAGE);
      expect(JSON.parse(answer.text), "the Host reaches the core as received").toMatchObject({ url: path, headers: expect.arrayContaining([host]) });
    }
  }
  // Whole: the core's answer on a preview's host comes back with nothing of the image's added.
  const preview = await ask(port, "/framed", { headers: { host: "web--acme--12.preview.localhost" } });
  expect(preview.headers["x-frame-options"]).toBe("SAMEORIGIN");
  expect(preview.headers["content-security-policy"]).toBe("frame-ancestors 'self'");
});

it.each(["localhost:8787", "panel.example.com", "xpreview.localhost", "preview.localhost.example.com", "preview-localhost"])("serves the panel on %s, which is no preview", async (host) => {
  expect((await ask(port, "/", { headers: { host } })).text).toContain(PAGE);
});

it("test_the_panel_refuses_to_be_framed", async () => {
  const requests: [string, string, number][] = [
    ["GET", "/", 200],
    ["GET", "/p/acme/card/12", 200],
    ["GET", bundle(), 200],
    ["GET", "/assets/gone.js", 404],
    ["GET", "/layer-order.css", 200],
    ["GET", "/theme.js", 200],
    ["GET", "/favicon.svg", 200],
    ["POST", "/", 405],
    ["GET", "/api/v1/projects", 200],
    // The core's own say-so is not taken: nothing on the deployment's host may be framed.
    ["GET", "/framed", 200],
    ["GET", "/api/bad-gateway", 502],
  ];
  for (const [method, path, status] of requests) {
    const answer = await ask(port, path, { method, headers: { host: "localhost:8787" } });
    expect(answer.status, path).toBe(status);
    expect(answer.headers["x-frame-options"], path).toBe("DENY");
    expect(answer.headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
  }
});

describe("the settings", () => {
  const withPanel = async (settings: Record<string, string>, check: (port: number) => Promise<void>) => {
    const name = `${inject("panel")}-set`;
    try {
      const env = Object.entries(settings).flatMap(([key, value]) => ["-e", `${key}=${value}`]);
      const at = startPanel(name, image, "--network", inject("network"), ...env);
      await until("the panel serving", async () => (await ask(at, "/")).status === 200);
      await check(at);
    } finally {
      dockerSays("rm", "-f", name);
    }
  };
  const answeredBy = async (at: number, host: string) => ((await ask(at, "/", { headers: { host } })).headers["x-stand-in"] ? "core" : "panel");

  it("read the preview domain as the core does", async () => {
    await withPanel({ BEEVERFORGE_PREVIEW_DOMAIN: " .Previews.Example.COM. " }, async (at) => {
      expect(await answeredBy(at, "web--acme--12.previews.example.com")).toBe("core");
      expect(await answeredBy(at, "previews.example.com")).toBe("core");
      expect(await answeredBy(at, "previewsxexample.com")).toBe("panel");
      expect(await answeredBy(at, "web--acme--12.preview.localhost")).toBe("panel");
    });
  });

  it("route no host to the core whole when the preview domain is empty", async () => {
    await withPanel({ BEEVERFORGE_PREVIEW_DOMAIN: "" }, async (at) => {
      expect(await answeredBy(at, "web--acme--12.preview.localhost")).toBe("panel");
    });
  });

  it("say where the core is", async () => {
    await withPanel({ BEEVERFORGE_CORE_URL: `http://${inject("core")}:8787/` }, async (at) => {
      expect((await ask(at, "/api/v1/projects")).headers["x-stand-in"]).toBe("core");
    });
  });

  // The compose file starts the core listening on IPv4. Asked for IPv6 too, a name that has such an
  // address is tried there, from a container that may not reach it: seen on Docker Desktop, where
  // each of those attempts failed and was logged.
  it("look the core up over IPv4 only", async () => {
    const [dns, panel] = [`${inject("panel")}-dns`, `${inject("panel")}-v4`];
    const addressOf = (container: string) => docker("inspect", container, "--format", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}");
    try {
      const source = readFileSync(new URL("./stand-in-dns.mjs", import.meta.url), "utf8");
      docker("run", "-d", "--name", dns, "--network", inject("network"), "-e", `ADDRESS=${addressOf(inject("core"))}`, "node:24-alpine", "node", "--input-type=module", "-e", source);
      const at = startPanel(panel, image, "--network", inject("network"), "--dns", addressOf(dns), "-e", "BEEVERFORGE_CORE_URL=http://core.stand-in:8787");
      await until("the panel reaching the core by that name", async () => (await ask(at, "/api/ready")).status === 200);
      expect(logsOf(dns)).toContain("A core.stand-in");
      expect(logsOf(dns)).not.toContain("AAAA core.stand-in");
    } finally {
      dockerSays("rm", "-f", panel, dns);
    }
  });

  it.each([
    ["BEEVERFORGE_CORE_URL", "https://core:8787"],
    ["BEEVERFORGE_CORE_URL", "core:8787"],
    ["BEEVERFORGE_CORE_URL", ""],
    ["BEEVERFORGE_CORE_URL", "http://core:8787/api"],
    ["BEEVERFORGE_CORE_URL", "http://core:8787; return 200"],
    ["BEEVERFORGE_CORE_URL", "http://core\n}"],
    ["BEEVERFORGE_CORE_URL", "http://localhost:8787"],
    ["BEEVERFORGE_PREVIEW_DOMAIN", "preview localhost"],
    ["BEEVERFORGE_PREVIEW_DOMAIN", 'preview.localhost"; }'],
    ["BEEVERFORGE_PREVIEW_DOMAIN", "preview.localhost\n}"],
    ["BEEVERFORGE_PREVIEW_DOMAIN", "preview..localhost"],
  ])("stop the container, naming the setting, when %s is %j", (name, value) => {
    const run = dockerSays("run", "--rm", "-e", `${name}=${value}`, image);
    expect(run.status, run.said).not.toBe(0);
    expect(run.said).toContain(`beeverforge-panel: ${name}`);
  });
});

describe("the image that runs", () => {
  const inside = (script: string) => docker("run", "--rm", "--entrypoint", "sh", image, "-c", script);

  it("has no Node", () => {
    expect(inside("command -v node nodejs npm npx || true; find / -xdev \\( -name node -o -name nodejs -o -name node_modules \\) 2>/dev/null || true")).toBe("");
  });

  it("does not run as root, and says its licence and those of what it ships", () => {
    expect(inside("id -u")).not.toBe("0");
    expect(inside("ls /usr/share/doc/beeverforge-panel")).toBe("LICENSE\nNOTICE\nTHIRD-PARTY-NOTICES");
  });

  // The image's own bundle, read back from its source maps, against the notices it carries (#275).
  it("carries the notice of every package whose code it serves, and of its font", () => {
    const copy = mkdtempSync(join(tmpdir(), "panel-image-assets-"));
    try {
      docker("cp", `${inject("panel")}:/usr/share/beeverforge-panel/assets`, copy);
      const assets = join(copy, "assets");
      const served = new Set(
        readdirSync(assets)
          .filter((f) => f.endsWith(".js.map"))
          .flatMap((map) => (JSON.parse(readFileSync(join(assets, map), "utf8")) as { sources: string[] }).sources)
          .flatMap((source) => /^(?:.*\/)?node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(source)?.[1] ?? []),
      );
      expect([...served], "the source maps were read").toContain("react-dom");
      const notices = docker("exec", inject("panel"), "cat", "/usr/share/doc/beeverforge-panel/THIRD-PARTY-NOTICES");
      const section = (name: string) => notices.split(/\n={80}\nPackage: /).find((s) => s.startsWith(`${name} `));
      expect([...served].filter((name) => !section(name)), "packages whose code the image serves with no notice").toEqual([]);
      // The font is files, not code: no source map names it.
      expect(readdirSync(assets).filter((f) => f.endsWith(".woff2")), "the font's files").not.toEqual([]);
      expect(section("@fontsource-variable/archivo")).toMatch(/^@fontsource-variable\/archivo \S+\nLicence: OFL-1\.1\n[^]*SIL OPEN FONT LICENSE Version 1\.1/);
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });
});
