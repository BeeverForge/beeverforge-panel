// The build writes the notices of every package whose code or files it holds (#275): each package's
// version, the licence it states, and the text of every licence, copyright and notice file it ships,
// as it ships it. That is what the licences in the tree ask of a copy: MIT, ISC and the BSD licences
// their copyright and permission notice, Apache-2.0 its licence and the package's NOTICE, OFL-1.1
// (the Archivo font) the font's copyright and its licence. The image carries the file beside the
// panel's own LICENSE and NOTICE (docker/Dockerfile).
//
// THE LIST IS READ FROM THE BUILD, NOT KEPT BY HAND. A Vite plugin: once the bundle is written, every
// module of every chunk and the file every asset was copied from (the font's .woff2) is mapped to the
// package the lockfile installs there, as the licence check reads the tree (readTree). A dependency
// added tomorrow is in the file from its first build; one the panel lists but never imports is not.
// A package in the build that ships no licence file fails the build, by name: its notice cannot be
// written for it.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";
import { readTree, type Installed } from "./licences.ts";

/** The file's name, in `dist/` and beside the image's LICENSE and NOTICE. */
export const NOTICES = "THIRD-PARTY-NOTICES";

/** The line before each package's section. */
export const RULE = "=".repeat(80);

const PREAMBLE = `Third-party notices of the BeeverForge panel

The panel's build holds code or files of every package below. Each is named with its version and
the licence it states, then every licence, copyright and notice file it ships, as it ships it. The
build writes this file from what it bundles (scripts/notices.ts in
https://github.com/BeeverForge/beeverforge-panel); nobody writes it by hand.
`;

/** Code the bundler writes into the build itself, under a virtual module's id, and the package it is
 *  from: Vite's modulepreload polyfill and preload helper, Rolldown's runtime (1.2, 3.2 and 1.4 kB
 *  of the bundle at fd50e24). Looked up from Vite's place in the tree, as Node would from there. */
const GLUE: readonly (readonly [prefix: string, owner: string])[] = [
  ["\0vite/", "vite"],
  ["\0rolldown/", "rolldown"],
];

/** The package directory, from the root and with `/`, that a file of the build comes from: the one
 *  under the last `node_modules/` of its path. Undefined for the panel's own files. */
export function packageOf(file: string, root: string): string | undefined {
  const path = relative(root, resolve(root, file.replace(/\?.*$/, ""))).split(sep).join("/");
  return /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/.exec(path)?.[0];
}

/** Where Node finds `name` from the package installed at `from` ("" for the root): its own
 *  node_modules first, then each one above it. */
function installedFrom(from: string, name: string, tree: ReadonlyMap<string, Installed>): Installed | undefined {
  for (let at = from; ; ) {
    const found = tree.get(at ? `${at}/node_modules/${name}` : `node_modules/${name}`);
    if (found || !at) return found;
    const up = at.lastIndexOf("/node_modules/");
    at = up < 0 ? "" : at.slice(0, up);
  }
}

/** What the bundler wrote, as far as this reads it: Rolldown's OutputChunk and OutputAsset. */
export type Output = { type: "chunk"; moduleIds: readonly string[] } | { type: "asset"; originalFileNames: readonly string[] };

/** Every package of `tree` whose code or files are in the build, and every file of the build whose
 *  package cannot be told, each said in a sentence. */
export function inBuild(outputs: Iterable<Output>, root: string, tree: readonly Installed[]): { packages: Installed[]; failures: string[] } {
  const byPath = new Map(tree.map((p) => [p.path, p]));
  const found = new Map<string, Installed>();
  const failures = new Set<string>();
  const bundler = installedFrom("", "vite", byPath);
  for (const output of outputs) {
    for (const file of output.type === "chunk" ? output.moduleIds : output.originalFileNames) {
      if (file.startsWith("\0")) {
        const owner = GLUE.find(([prefix]) => file.startsWith(prefix))?.[1];
        const p = owner && bundler && installedFrom(bundler.path, owner, byPath);
        if (p) found.set(p.path, p);
        else failures.add(`the build holds ${JSON.stringify(file)}, code a plugin wrote, and scripts/notices.ts does not know whose it is: name its package in GLUE`);
        continue;
      }
      const path = packageOf(file, root);
      if (!path) continue;
      const p = byPath.get(path);
      if (p) found.set(path, p);
      else failures.add(`${path} is in the build, and the lockfile installs nothing there: run npm run setup, and add what imports it to package.json`);
    }
  }
  return { packages: [...found.values()], failures: [...failures] };
}

/** The licence, copyright and notice files a package ships in its own directory (a LICENSE, a
 *  LICENSE-MIT, a NOTICE, tslib's CopyrightNotice.txt, Rolldown's THIRD-PARTY-LICENSE, the files of a
 *  LICENSES directory), as paths from it. */
export function licenceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (!/licen[cs]e|copying|copyright|notice/i.test(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...readdirSync(path).sort().filter((f) => statSync(join(path, f)).isFile()).map((f) => `${name}/${f}`));
    else out.push(name);
  }
  return out;
}

/** A file's text as the notices hold it: one kind of line ending, nothing trailing. A file that is
 *  not UTF-8 is read as Latin-1, so a copyright holder's name is not written as U+FFFD. */
export function textOf(path: string): string {
  const bytes = readFileSync(path);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = bytes.toString("latin1");
  }
  // The decoder has dropped a byte-order mark already.
  return text.replace(/\r\n?/g, "\n").trimEnd();
}

/** The notices of `packages`, installed under `root`, and every package whose notice cannot be
 *  written because it ships no licence file. In code-point order, so every machine writes the same. */
export function render(packages: readonly Installed[], root: string): { text: string; failures: string[] } {
  const parts = [PREAMBLE];
  const failures: string[] = [];
  const written = new Set<string>();
  const heading = (p: Installed) => `${p.name} ${p.version ?? "unversioned"}`;
  for (const p of [...packages].sort((a, b) => (heading(a) < heading(b) ? -1 : heading(a) > heading(b) ? 1 : 0))) {
    const name = heading(p);
    // The same release installed in two places is one notice.
    if (written.has(name)) continue;
    written.add(name);
    const dir = join(root, p.path);
    const files = existsSync(dir) ? licenceFiles(dir) : [];
    if (!files.length) {
      failures.push(`${name} (${p.path}) is in the build and ships no licence file, so its copyright and licence cannot go with it: use a release of it that ships one, or replace it`);
      continue;
    }
    parts.push(`${RULE}\nPackage: ${name}\nLicence: ${p.licence ?? "none stated"}\n${files.map((f) => `\n--- ${f} ---\n\n${textOf(join(dir, f))}\n`).join("")}`);
  }
  return { text: parts.join("\n"), failures };
}

/** The notices' sections, by "name version": what follows each package's heading. */
export function sections(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of text.replace(/\r\n?/g, "\n").split(`\n${RULE}\nPackage: `).slice(1)) {
    const end = part.indexOf("\n");
    out.set(part.slice(0, end), part.slice(end + 1));
  }
  return out;
}

/** The plugin: writes NOTICES into the build, or fails it naming every package it cannot write. */
export function notices(): Plugin {
  let root = process.cwd();
  return {
    name: "beeverforge:notices",
    apply: "build",
    // After every other plugin: the assets Vite copies (the font) are in the bundle by then.
    enforce: "post",
    configResolved(config) {
      root = config.root;
    },
    generateBundle(_options, bundle) {
      const found = inBuild(Object.values(bundle), root, readTree(root).tree);
      const { text, failures } = render(found.packages, root);
      const all = [...found.failures, ...failures];
      if (all.length) this.error(`the third-party notices cannot be written (#275):\n${all.map((f) => `- ${f}`).join("\n")}`);
      this.emitFile({ type: "asset", fileName: NOTICES, source: text });
    },
  };
}
