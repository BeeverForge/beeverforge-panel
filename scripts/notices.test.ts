// The build's third-party notices (#275): every package whose code or files are in the build, with
// the text of every licence and notice file it ships, and a build that fails, by name, on a package
// whose notice cannot be written.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readTree, type Installed } from "./licences.ts";
import { inBuild, licenceFiles, notices, NOTICES, packageOf, render, sections, textOf, type Output } from "./notices.ts";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A root whose lockfile installs each package at its path, with the files given. */
function fixture(packages: Record<string, { version?: string; license?: string; files?: Record<string, string | Buffer> }>): string {
  const root = mkdtempSync(join(tmpdir(), "panel-notices-"));
  made.push(root);
  const lock: { packages: Record<string, object> } = { packages: { "": { name: "panel" } } };
  for (const [path, { version = "1.0.0", license = "MIT", files = {} }] of Object.entries(packages)) {
    const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    lock.packages[path] = { version, license };
    for (const [file, text] of Object.entries({ "package.json": JSON.stringify({ name, version, license }), ...files })) {
      mkdirSync(dirname(join(root, path, file)), { recursive: true });
      writeFileSync(join(root, path, file), text);
    }
  }
  writeFileSync(join(root, "package-lock.json"), JSON.stringify(lock));
  return root;
}

const pkg = (path: string, version = "1.0.0"): Installed => ({ path, name: path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length), version, licence: "MIT", dev: false });
const MIT = "MIT License\n\nCopyright (c) 2024 Someone\n\nPermission is hereby granted…";

describe("what the build holds", () => {
  // Where nothing is read from disk: a root that need not exist, and ids as Vite writes them, with `/`.
  const root = resolve(tmpdir(), "panel");
  const id = (path: string) => join(root, path).split(sep).join("/");

  it("is every package a module of a chunk or the file of an asset comes from, as the lockfile installs it", () => {
    const tree = ["node_modules/react", "node_modules/@radix-ui/react-tabs", "node_modules/a/node_modules/b", "node_modules/styles", "node_modules/@fontsource-variable/archivo", "node_modules/unused"].map((p) => pkg(p));
    const outputs: Output[] = [
      { type: "chunk", moduleIds: [id("src/main.tsx"), id("node_modules/react/cjs/react.production.js"), id("node_modules/@radix-ui/react-tabs/dist/index.mjs"), id("node_modules/a/node_modules/b/index.js")] },
      { type: "chunk", moduleIds: [id("node_modules/styles/index.css?inline")] },
      // A package whose files only are copied: no module of it is in a chunk.
      { type: "asset", originalFileNames: ["node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2", "index.html", "src/features/board/BoardPage.tsx"] },
    ];
    const found = inBuild(outputs, root, tree);
    expect(found.failures).toEqual([]);
    expect(found.packages.map((p) => p.path).sort()).toEqual(["node_modules/@fontsource-variable/archivo", "node_modules/@radix-ui/react-tabs", "node_modules/a/node_modules/b", "node_modules/react", "node_modules/styles"]);
  });

  it("is, for code the bundler writes itself, its package, found from Vite as Node would find it", () => {
    const outputs: Output[] = [{ type: "chunk", moduleIds: ["\0vite/preload-helper.js", "\0rolldown/runtime.js"] }];
    const nested = [pkg("node_modules/vite"), pkg("node_modules/rolldown", "1.0.0"), pkg("node_modules/vite/node_modules/rolldown", "2.0.0")];
    expect(inBuild(outputs, root, nested).packages.map((p) => p.path)).toEqual(["node_modules/vite", "node_modules/vite/node_modules/rolldown"]);
    expect(inBuild(outputs, root, nested.slice(0, 2)).packages.map((p) => p.path)).toEqual(["node_modules/vite", "node_modules/rolldown"]);
  });

  it("fails, by name, on code it cannot place and on a file the lockfile installs nothing at", () => {
    const outputs: Output[] = [{ type: "chunk", moduleIds: ["\0some-plugin/helper.js", id("node_modules/stray/index.js")] }];
    expect(inBuild(outputs, root, [pkg("node_modules/vite")]).failures).toEqual([
      'the build holds "\\u0000some-plugin/helper.js", code a plugin wrote, and scripts/notices.ts does not know whose it is: name its package in GLUE',
      "node_modules/stray is in the build, and the lockfile installs nothing there: run npm run setup, and add what imports it to package.json",
    ]);
  });

  it.each([
    ["node_modules/react/index.js", "node_modules/react"],
    ["node_modules/@scope/name/dist/x.js?commonjs-es-import", "node_modules/@scope/name"],
    ["node_modules/a/node_modules/@s/b/x.js", "node_modules/a/node_modules/@s/b"],
    ["src/main.tsx", undefined],
  ])("places %s in %s", (file, dir) => {
    expect(packageOf(file, root)).toBe(dir);
    expect(packageOf(id(file), root)).toBe(dir);
  });
});

describe("the notices", () => {
  it("hold the text of every licence, copyright and notice file a package ships, and nothing else of it", () => {
    const root = fixture({
      "node_modules/apache": { license: "Apache-2.0", files: { LICENSE: "Apache License\nVersion 2.0", NOTICE: "Apache Thing\nCopyright 2020 The Thing Authors", "README.md": "not a notice" } },
      "node_modules/dual": { license: "(MIT OR Apache-2.0)", files: { "LICENSE-MIT": MIT, "LICENSE-APACHE": "Apache License" } },
      "node_modules/tslib-like": { license: "0BSD", files: { "LICENSE.txt": "0BSD text", "CopyrightNotice.txt": "Copyright (c) Microsoft Corporation." } },
      "node_modules/reuse": { files: { "LICENSES/MIT.txt": MIT, "LICENSES/CC0-1.0.txt": "CC0" } },
      "node_modules/windows": { files: { license: `\uFEFF${MIT.replace(/\n/g, "\r\n")}\r\n\r\n` } },
      "node_modules/latin1": { files: { LICENSE: Buffer.from("Copyright (c) 2021, Claudéric Demers", "latin1") } },
    });
    const { tree } = readTree(root);
    const { text, failures } = render(tree, root);
    expect(failures).toEqual([]);
    const notice = sections(text);
    expect([...notice.keys()]).toEqual(["apache 1.0.0", "dual 1.0.0", "latin1 1.0.0", "reuse 1.0.0", "tslib-like 1.0.0", "windows 1.0.0"]);
    expect(notice.get("apache 1.0.0")).toBe("Licence: Apache-2.0\n\n--- LICENSE ---\n\nApache License\nVersion 2.0\n\n--- NOTICE ---\n\nApache Thing\nCopyright 2020 The Thing Authors\n");
    expect(notice.get("dual 1.0.0")).toContain(`--- LICENSE-APACHE ---\n\nApache License\n\n--- LICENSE-MIT ---\n\n${MIT}\n`);
    expect(notice.get("tslib-like 1.0.0")).toContain("--- CopyrightNotice.txt ---\n\nCopyright (c) Microsoft Corporation.\n");
    expect(notice.get("reuse 1.0.0")).toContain(`--- LICENSES/MIT.txt ---\n\n${MIT}\n`);
    expect(notice.get("windows 1.0.0")).toBe(`Licence: MIT\n\n--- license ---\n\n${MIT}\n`);
    expect(notice.get("latin1 1.0.0")).toContain("Copyright (c) 2021, Claudéric Demers");
  });

  it("fail, by name, a package that ships no licence file, and write no notice for it", () => {
    const root = fixture({ "node_modules/bare": { version: "2.3.8", files: { "README.md": "MIT" } }, "node_modules/fine": { files: { LICENSE: MIT } } });
    const { text, failures } = render(readTree(root).tree, root);
    expect(failures).toEqual(["bare 2.3.8 (node_modules/bare) is in the build and ships no licence file, so its copyright and licence cannot go with it: use a release of it that ships one, or replace it"]);
    expect([...sections(text).keys()]).toEqual(["fine 1.0.0"]);
  });

  it("name a release installed in two places once, and every machine writes them in one order", () => {
    const root = fixture({
      "node_modules/b": { files: { LICENSE: "b" } },
      "node_modules/x/node_modules/b": { files: { LICENSE: "b" } },
      "node_modules/@s/a": { files: { LICENSE: "a" } },
      "node_modules/a": { version: "2.0.0", files: { LICENSE: "a2" } },
      "node_modules/y/node_modules/a": { version: "1.0.0", files: { LICENSE: "a1" } },
    });
    expect([...sections(render(readTree(root).tree, root).text).keys()]).toEqual(["@s/a 1.0.0", "a 1.0.0", "a 2.0.0", "b 1.0.0"]);
  });
});

describe("the plugin", () => {
  type Hooks = {
    configResolved: (config: { root: string }) => void;
    generateBundle: (this: { error: (message: string) => never; emitFile: (file: { fileName: string; source: string }) => void }, options: object, bundle: Record<string, Output>) => void;
  };
  const run = (root: string, bundle: Record<string, Output>) => {
    const plugin = notices() as unknown as Hooks;
    const emitted: { fileName: string; source: string }[] = [];
    plugin.configResolved({ root });
    plugin.generateBundle.call(
      {
        error: (message) => {
          throw new Error(message);
        },
        emitFile: (file) => void emitted.push(file),
      },
      {},
      bundle,
    );
    return emitted;
  };

  it("writes the notices into the build, beside index.html", () => {
    const root = fixture({ "node_modules/fine": { files: { LICENSE: MIT } } });
    const [file] = run(root, { "assets/index.js": { type: "chunk", moduleIds: [join(root, "node_modules/fine/index.js")] } });
    expect(file?.fileName).toBe(NOTICES);
    expect(sections(file!.source).get("fine 1.0.0")).toContain(MIT);
  });

  it("fails the build, naming every package it cannot write the notice of", () => {
    const root = fixture({ "node_modules/bare": { files: {} }, "node_modules/fine": { files: { LICENSE: MIT } } });
    const bundle: Record<string, Output> = { "assets/index.js": { type: "chunk", moduleIds: ["bare", "fine", "stray"].map((p) => join(root, "node_modules", p, "index.js")) } };
    expect(() => run(root, bundle)).toThrow(
      "the third-party notices cannot be written (#275):\n- node_modules/stray is in the build, and the lockfile installs nothing there: run npm run setup, and add what imports it to package.json\n- bare 1.0.0 (node_modules/bare) is in the build and ships no licence file, so its copyright and licence cannot go with it: use a release of it that ships one, or replace it",
    );
  });
});

// The build itself, read back by two readers that are not the plugin's: the source maps name every
// file whose code is in a script, and Vite's manifest every file it copied (the font's). About 1 s
// on Windows, measured.
describe("vite build", { timeout: 120_000 }, () => {
  const root = join(import.meta.dirname, "..");

  it("writes the notice of every package whose code or files are in it, with each licence and notice file it ships", () => {
    const tmp = join(root, "node_modules", ".tmp");
    mkdirSync(tmp, { recursive: true });
    const out = mkdtempSync(join(tmp, "notices-build-"));
    made.push(out);
    const build = spawnSync(process.execPath, [join(root, "node_modules", "vite", "bin", "vite.js"), "build", "--outDir", out, "--emptyOutDir", "--logLevel", "error"], { cwd: root, encoding: "utf8" });
    expect(build.status, `${build.stdout}${build.stderr}`).toBe(0);

    const inMaps = readdirSync(join(out, "assets"))
      .filter((f) => f.endsWith(".js.map"))
      .flatMap((map) => (JSON.parse(readFileSync(join(out, "assets", map), "utf8")) as { sources: string[] }).sources.map((source) => packageOf(resolve(out, "assets", source), root)));
    const manifest = JSON.parse(readFileSync(join(out, ".vite", "manifest.json"), "utf8")) as Record<string, { src?: string }>;
    const copied = Object.values(manifest).map((entry) => entry.src && packageOf(entry.src, root));
    const held = [...new Set([...inMaps, ...copied])].filter((p): p is string => Boolean(p)).sort();
    // Both readers read something: the code's packages, and the font, which is files only.
    expect(held).toContain("node_modules/react-dom");
    expect(held).toContain("node_modules/@fontsource-variable/archivo");

    const notice = sections(readFileSync(join(out, NOTICES), "utf8"));
    const missing = held.flatMap((path) => {
      const { name, version } = JSON.parse(readFileSync(join(root, path, "package.json"), "utf8")) as { name: string; version: string };
      const section = notice.get(`${name} ${version}`);
      if (!section) return [`${name} ${version} (${path}) has no notice`];
      return licenceFiles(join(root, path))
        .filter((f) => !section.includes(`--- ${f} ---\n\n${textOf(join(root, path, f))}\n`))
        .map((f) => `${name} ${version}'s notice lacks its ${f}`);
    });
    expect(missing).toEqual([]);
  });
});
