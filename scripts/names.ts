// Holds this repository to the names the core's guards hold `panel.html` to (#17). The page was
// in the core's tree, so those guards read it; the panel that replaces it is not (ADR-0059 D1), so
// this is what reads it now.
//
// EACH RULE IS THE CORE'S, READ FROM THE GUARD ITSELF. `npm run contract:pull` copies the guards
// into `contract/names/` at `contract/core-ref`, and the lists and patterns below are read out of
// those copies: a vendor or a spelling the core adds is held here from the next pull, and a guard
// that stops defining what is read fails here rather than holding nothing.
//
// WHAT IS READ. The panel's source, its simulator and scripts, its documents, what its image is
// built from, its workflows and, from `npm run names`, the built files in `dist/`. Comments are not
// read, as in the core: a TypeScript or JavaScript file is read through the TypeScript parser, so
// a `//` inside a string is not a comment and a name inside one is. Not read: tests and their
// helpers (they plant the names on purpose, as the core's tests do), the core's own files under
// `contract/`, the lockfile (other packages' names), and `node_modules`, which no root contains and
// the walk refuses to enter.
//
//   npm run names        the whole tree and the built files: build first
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/** Where the core's guards are copied, at `contract/core-ref`. */
export const CORE_COPIES = "contract/names";

/** The core files each rule is read from, by the path they have in the core. */
export const MIRRORS = {
  "heading-vendor": "tests/test_the_panel_names_no_vendor.py",
  "chat-vendor": "tests/test_the_core_names_no_vendor.py",
  "former-name": "tests/test_new_code_says_no_openfactory_name.py",
  "retired-name": "tests/test_the_namespace_is_the_products_name.py",
  "vendor-route": "tests/test_public_core_names_no_forge.py",
  "vendor-host": "tests/test_a_local_deployment_names_no_vendor.py",
} as const;

export type Rule = keyof typeof MIRRORS;

const SAID: Record<Rule, string> = {
  "heading-vendor": "a heading names a vendor the panel did not resolve; interpolate the one the server answers",
  "chat-vendor": "a chat vendor is named; the chat vendor is an add-on, and the panel names none",
  "former-name": "an OpenFactory 0.7 name; use the BeeverForge name",
  "retired-name": "the platform's former name; it left on 2026-08-25",
  "vendor-route": "a route the panel calls names a vendor; the core answers on a neutral route",
  "vendor-host": "the panel spells a vendor's address of its own; a link comes from the deployment",
};

// ── the core's names, read from its guards ──────────────────────────────────────────────────────

export interface CoreNames {
  /** `VENDORS` of the panel's heading guard: names a heading states as fact, wrong for some project. */
  headingVendors: string[];
  /** `VENDORS` and `VENDOR_PHRASES` of the core's chat-vendor guard, matched as words. */
  chatVendors: Set<string>;
  chatPhrases: [string, string][];
  /** `NAME`, an OpenFactory 0.7 name as code says it, and `PROSE`, the product named in a sentence. */
  formerName: RegExp;
  formerProse: string;
  /** `OLD_NAME`, the retired directory's name as a token. */
  retiredName: RegExp;
  /** The routes the forge guard holds absent from the page (`"…" not in page`). */
  refusedRoutes: string[];
  /** The hosts the local-deployment guard holds absent from the panel's code (`"…" not in code_only(…)`). */
  refusedHosts: string[];
  /** The keys of `deprecations.REMOVALS`: the old names the core still reads, each until a release. */
  removals: Set<string>;
}

/** The value assigned to `name` at the start of a line: to the end of that line, or, when a bracket
 *  opens on it, to the bracket that closes it. Strings are stepped over, so a bracket in a pattern
 *  is not counted. */
export function definition(source: string, name: string, file: string): string {
  const at = new RegExp(`^${name}\\s*(?::[^=\\n]*)?=[ \\t]*`, "m").exec(source);
  if (!at) throw new Error(`${file} no longer defines ${name}: the rule read from it would hold nothing`);
  const start = at.index + at[0].length;
  const eol = source.indexOf("\n", start);
  const open = source.slice(start, eol).search(/[([{]/);
  if (open < 0) return source.slice(start, eol);
  let depth = 0;
  for (let i = start + open; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'") {
      for (i++; i < source.length && source[i] !== c; i++) if (source[i] === "\\") i++;
    } else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c) && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`${file}: ${name} never closes`);
}

/** The Python string literals in `value`, in order, raw ones kept as written. */
export function strings(value: string): string[] {
  return [...value.matchAll(/(?<!\w)([rRuU]?)(["'])((?:\\.|(?!\2)[^\\])*)\2/g)].map(([, prefix, , body]) =>
    /r/i.test(prefix) ? body : body.replace(/\\(.)/g, "$1"),
  );
}

/** A `re.compile(...)` read as a JavaScript expression: its adjacent pieces joined, its flags kept. */
function pattern(value: string, file: string, name: string): RegExp {
  const source = strings(value).join("");
  if (!source) throw new Error(`${file}: ${name} is not a pattern this check can read`);
  return new RegExp(source, `g${/re\.(IGNORECASE|I)\b/.test(value) ? "i" : ""}`);
}

export function coreNames(read: (file: string) => string = (file) => readFileSync(join(CORE_COPIES, file), "utf8")): CoreNames {
  const of = (rule: Rule) => {
    const file = MIRRORS[rule].split("/").at(-1)!;
    return [read(file), file] as const;
  };
  const [panel, panelFile] = of("heading-vendor");
  const [chat, chatFile] = of("chat-vendor");
  const [former, formerFile] = of("former-name");
  const [retired, retiredFile] = of("retired-name");
  const [forge] = of("vendor-route");
  const [local] = of("vendor-host");
  const absent = (source: string, from: RegExp) => [...source.matchAll(from)].map((m) => m[1]);
  const names: CoreNames = {
    headingVendors: strings(definition(panel, "VENDORS", panelFile)),
    chatVendors: new Set(strings(definition(chat, "VENDORS", chatFile)).map((v) => v.toLowerCase())),
    chatPhrases: [...definition(chat, "VENDOR_PHRASES", chatFile).matchAll(/\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)/g)].map(([, a, b]) => [a, b]),
    formerName: pattern(definition(former, "NAME", formerFile), formerFile, "NAME"),
    formerProse: strings(definition(former, "PROSE", formerFile))[0] ?? "",
    retiredName: pattern(definition(retired, "OLD_NAME", retiredFile), retiredFile, "OLD_NAME"),
    // What the page held absent that is a route: the guard holds `VOCAB.rate_floor` beside it, a
    // name of the old page's own script that this panel has no counterpart of.
    refusedRoutes: absent(forge, /"([^"]+)" not in page\b/g).filter((s) => s.startsWith("/api/")),
    refusedHosts: absent(local, /"([^"]+)" not in code_only\(/g),
    removals: new Set([...read("deprecations.py").matchAll(/\bRemoval\(\s*"([^"]+)"/g)].map((m) => m[1])),
  };
  const empty = Object.entries(names).filter(([, v]) => (v instanceof Set ? v.size : Array.isArray(v) ? v.length : String(v).length) === 0);
  if (empty.length) throw new Error(`read nothing for ${empty.map(([k]) => k).join(", ")}: a guard changed shape`);
  return names;
}

// ── what a file says, without its comments ──────────────────────────────────────────────────────

/** A run of text the file says: an identifier (never prose), or a string, a template's piece, a
 *  regular expression, a screen's text or a line of a document (prose: a sentence may stand there). */
export interface Piece {
  at: number;
  text: string;
  identifier: boolean;
}

const SCRIPT = /\.(m?[jt]sx?|cjs|cts)$/;
/** Not text, or, for a source map, the sources again with their comments, the dependencies' too:
 *  the panel's own are read where they are written. */
const UNREAD = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|zip|gz|map)$/i;
const HASH_COMMENTED = /(^|\/)(Dockerfile[^/]*|\.[a-z]+rc|\.git\w*|\.dockerignore)$|\.(ya?ml|toml|conf|sh|bash|envsh|example)$/;
const TRAILING_HASH = /\.(ya?ml|toml|conf|example)$/;

function scriptKind(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  return /\.[mc]?ts$/.test(path) ? ts.ScriptKind.TS : ts.ScriptKind.JS;
}

function parse(path: string, source: string): ts.SourceFile {
  return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, scriptKind(path));
}

/** Every identifier and every piece of text in a script, or in one node of it: what its parser
 *  reads, comments aside. */
function scriptPieces(file: ts.SourceFile, root: ts.Node = file, skip: (node: ts.Node) => boolean = () => false): Piece[] {
  const out: Piece[] = [];
  const source = file.text;
  const visit = (node: ts.Node) => {
    if (skip(node)) return;
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) {
      out.push({ at: node.getStart(file), text: node.text, identifier: true });
    } else if (ts.isJsxText(node)) {
      out.push({ at: node.pos, text: source.slice(node.pos, node.end), identifier: false });
    } else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isRegularExpressionLiteral(node)
    ) {
      out.push({ at: node.getStart(file), text: source.slice(node.getStart(file), node.end), identifier: false });
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return out;
}

/** What replaces a comment: its line breaks, so every line keeps its number. */
const blank = (text: string) => text.replace(/[^\n]/g, "");

/** The lines of a file that is not a script, its comments removed by the file's own kind. */
function textPieces(path: string, source: string): Piece[] {
  let text = source;
  if (/\.(html|svg|md)$/.test(path)) text = text.replace(/<!--[\s\S]*?-->/g, blank);
  if (/\.(html|svg|css)$/.test(path)) text = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  const pieces: Piece[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    let said = line;
    if (path.endsWith(".html") && /^\s*\/\//.test(line)) said = "";
    if (HASH_COMMENTED.test(path)) {
      if (/^\s*#/.test(line)) said = "";
      else if (TRAILING_HASH.test(path)) said = said.split(" #")[0];
    }
    if (said.trim()) pieces.push({ at, text: said, identifier: false });
    at += line.length + 1;
  }
  return pieces;
}

// ── the rules ───────────────────────────────────────────────────────────────────────────────────

export interface Finding {
  path: string;
  line: number;
  rule: Rule;
  name: string;
}

interface Hit {
  at: number;
  name: string;
}

/** The chat vendors a piece names, as words: a camel case hump, `_`, `-` or `.` divides one, as in
 *  the core's `vendor_in`. The name is the whole token that carries the word. */
function chatVendorHits(piece: Piece, names: CoreNames): Hit[] {
  const tokens = [...piece.text.matchAll(/[A-Za-z0-9_$.~/*-]+/g)];
  const words = tokens.flatMap((t, token) =>
    (t[0].replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) ?? []).map((word) => ({ word, token })),
  );
  const hits: Hit[] = [];
  const taken = new Set<number>();
  const take = (first: number, last: number) => {
    if (taken.has(first)) return;
    for (let t = first; t <= last; t++) taken.add(t);
    const end = tokens[last].index + tokens[last][0].length;
    hits.push({ at: piece.at + tokens[first].index, name: piece.text.slice(tokens[first].index, end) });
  };
  for (const { word, token } of words) if (names.chatVendors.has(word)) take(token, token);
  for (let w = 0; w + 1 < words.length; w++) {
    if (names.chatPhrases.some(([a, b]) => words[w].word === a && words[w + 1].word === b)) take(words[w].token, words[w + 1].token);
  }
  return hits;
}

/** OpenFactory 0.7's names, as the core's `NAME` reads them; the product named alone in a sentence
 *  is prose, but never as an identifier. */
function formerNameHits(piece: Piece, names: CoreNames): Hit[] {
  return [...piece.text.matchAll(names.formerName)]
    .filter((m) => piece.identifier || m[0].replace(/^[*.]+|[*.]+$/g, "") !== names.formerProse)
    .map((m) => ({ at: piece.at + m.index, name: m[0] }));
}

/** The retired name, as the core's `OLD_NAME` reads it; the name is the token around it. */
function retiredNameHits(piece: Piece, names: CoreNames): Hit[] {
  return [...piece.text.matchAll(names.retiredName)].map((m) => {
    const before = /[\w.~/*:-]*$/.exec(piece.text.slice(0, m.index))![0];
    const after = /^[\w.~/*:-]*/.exec(piece.text.slice(m.index + m[0].length))![0];
    return { at: piece.at + m.index, name: before + m[0] + after };
  });
}

const vendorIn = (text: string, names: CoreNames) => names.headingVendors.some((v) => text.toLowerCase().includes(v.toLowerCase()));

/** A route under `/api/` the panel spells that the forge guard refuses, or that names any vendor
 *  of the heading guard's list: the forge guard names the one route it removed, and the next vendor
 *  route would not be that one. */
function vendorRouteHits(piece: Piece, names: CoreNames): Hit[] {
  if (piece.identifier) return [];
  return [...piece.text.matchAll(/\/api\/[^\s"'`$]*/g)]
    .filter((m) => names.refusedRoutes.some((r) => m[0].startsWith(r)) || vendorIn(m[0], names))
    .map((m) => ({ at: piece.at + m.index, name: m[0] }));
}

/** A host the local-deployment guard refuses, or one of it, or one whose name, its last label
 *  aside, carries a vendor of the heading guard's list: `dev.azure.com` as well as `github.com`. */
function vendorHostHits(piece: Piece, names: CoreNames): Hit[] {
  if (piece.identifier) return [];
  return [...piece.text.matchAll(/(?<![\w.-])(?:[a-z0-9-]+\.)+[a-z]{2,}(?![\w-])/gi)]
    .filter((m) => {
      const host = m[0].toLowerCase();
      return names.refusedHosts.some((r) => host === r || host.endsWith(`.${r}`)) || vendorIn(host.slice(0, host.lastIndexOf(".")), names);
    })
    .map((m) => ({ at: piece.at + m.index, name: m[0] }));
}

/** Elements drawn as a heading: `h1`–`h6`, and a dialog primitive's `Title` (Radix's is an `h2`). */
const HEADING_TAG = /^(h[1-6]|[A-Za-z_$][\w$]*\.Title)$/;

/** For each component, the props it draws as a heading. */
export type HeadingProps = Map<string, Set<string>>;

const tagOf = (file: ts.SourceFile, node: ts.JsxOpeningLikeElement) => node.tagName.getText(file);
const isHeading = (file: ts.SourceFile, node: ts.Node): node is ts.JsxElement => ts.isJsxElement(node) && HEADING_TAG.test(tagOf(file, node.openingElement));

/** Every attribute handed to a prop that its component draws as a heading. */
function headingAttributes(file: ts.SourceFile, node: ts.Node, props: HeadingProps): ts.JsxAttribute[] {
  if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return [];
  const drawn = props.get(tagOf(file, node));
  return drawn ? node.attributes.properties.filter((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && drawn.has(a.name.getText(file)) && !!a.initializer) : [];
}

/** The components a file defines (`function Name(…)`, `const Name = (…) =>`, a `memo` or
 *  `forwardRef` around one), each with the props its first parameter takes by name, or the name of
 *  the object it takes them in. */
function components(file: ts.SourceFile): { name: string; named: Map<string, string>; whole?: string; body: ts.Node }[] {
  const out: { name: string; named: Map<string, string>; whole?: string; body: ts.Node }[] = [];
  const add = (name: string, fn: ts.SignatureDeclaration & { body?: ts.Node }) => {
    const first = fn.parameters[0]?.name;
    if (!/^[A-Z]/.test(name) || !first || !fn.body) return;
    const named = new Map<string, string>();
    if (ts.isObjectBindingPattern(first)) {
      for (const e of first.elements) if (ts.isIdentifier(e.name)) named.set(e.name.text, e.propertyName?.getText(file) ?? e.name.text);
    }
    out.push({ name, named, whole: ts.isIdentifier(first) ? first.text : undefined, body: fn.body });
  };
  const fnOf = (node: ts.Node | undefined): (ts.SignatureDeclaration & { body?: ts.Node }) | undefined => {
    if (!node) return undefined;
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return node;
    return ts.isCallExpression(node) ? fnOf(node.arguments[0]) : undefined;
  };
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name) add(node.name.text, node);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const fn = fnOf(node.initializer);
      if (fn) add(node.name.text, fn);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

/** The props each component of the panel draws as a heading, read from the screens: a prop read
 *  inside a heading element, or handed on to another component's heading prop (`Dialog`'s `title`
 *  is drawn in its `D.Title`, so a dialog built on it that passes its own `title` draws it too).
 *  Read, not listed, so a component written tomorrow that draws a prop in an `h2` is held. A prop
 *  read through another value (`{job.title}`) is that value's, not the prop's. */
export function headingProps(sources: { path: string; source: string }[], known: HeadingProps = new Map()): HeadingProps {
  const props: HeadingProps = new Map([...known].map(([name, drawn]) => [name, new Set(drawn)]));
  const files = sources.map(({ path, source }) => parse(path, source));
  /** Adds to `into` the props of `c` read under `under`. */
  const drawn = (c: ReturnType<typeof components>[number], under: ts.Node, into: Set<string>) => {
    const visit = (node: ts.Node) => {
      if (ts.isJsxAttributes(node)) return;
      if (ts.isPropertyAccessExpression(node)) {
        if (c.whole && ts.isIdentifier(node.expression) && node.expression.text === c.whole) into.add(node.name.text);
        return;
      }
      if (ts.isIdentifier(node) && c.named.has(node.text)) into.add(c.named.get(node.text)!);
      ts.forEachChild(node, visit);
    };
    visit(under);
  };
  for (let grew = true; grew; ) {
    grew = false;
    for (const file of files) {
      for (const c of components(file)) {
        const found = new Set<string>();
        const visit = (node: ts.Node) => {
          if (isHeading(file, node)) node.children.forEach((child) => drawn(c, child, found));
          for (const a of headingAttributes(file, node, props)) drawn(c, a.initializer!, found);
          ts.forEachChild(node, visit);
        };
        visit(c.body);
        const known = props.get(c.name) ?? new Set<string>();
        for (const prop of found) {
          if (!known.has(prop)) {
            known.add(prop);
            grew = true;
          }
        }
        if (known.size) props.set(c.name, known);
      }
    }
  }
  return props;
}

/** The literal text of every heading in a screen: what a heading element's children spell, and
 *  what is handed to a prop drawn as one. A value read at run time (`{name}`) is the resolved one
 *  this rule wants to see, as `${…}` is in the core's `S("…")`; an attribute of an element inside a
 *  heading (`className`, `tone`) is not its text. `props` defaults to what this file alone shows. */
export function headings(path: string, source: string, props: HeadingProps = headingProps([{ path, source }])): { at: number; text: string }[] {
  const file = parse(path, source);
  const out: { at: number; text: string }[] = [];
  const literals = (node: ts.Node) => {
    for (const piece of scriptPieces(file, node, ts.isJsxAttributes).filter((p) => !p.identifier)) {
      const text = piece.text.replace(/^["'`}]|["'`]$|\$\{$/g, "").trim();
      if (text) out.push({ at: piece.at, text });
    }
  };
  const visit = (node: ts.Node) => {
    if (isHeading(file, node)) node.children.forEach(literals);
    for (const a of headingAttributes(file, node, props)) literals(a.initializer!);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

/** The screens' heading props, read from every screen of the panel. */
export function screenHeadingProps(): HeadingProps {
  return headingProps(files().filter((p) => holds("heading-vendor", p)).map((path) => ({ path, source: readFileSync(path, "utf8") })));
}

const RULES: [Rule, (piece: Piece, names: CoreNames) => Hit[]][] = [
  ["chat-vendor", chatVendorHits],
  ["former-name", formerNameHits],
  ["retired-name", retiredNameHits],
  ["vendor-route", vendorRouteHits],
  ["vendor-host", vendorHostHits],
];

/** Which rules hold a path. The names hold everything read; a route, the code that calls or serves
 *  one; an address and a heading, the panel's own screens. An address is not read in `dist/`: a
 *  dependency bundled there carries its own project's (`hast-util-to-jsx-runtime` names its
 *  repository in an error), which is not the panel linking a person anywhere. */
function holds(rule: Rule, path: string): boolean {
  switch (rule) {
    case "vendor-route":
      return SCRIPT.test(path) && /^(src|dist|sim)\//.test(path);
    case "vendor-host":
      return SCRIPT.test(path) && path.startsWith("src/");
    case "heading-vendor":
      return path.startsWith("src/") && path.endsWith(".tsx");
    default:
      return true;
  }
}

/** What `path` says that a rule holding it refuses. `props` are the components' heading props,
 *  read from every screen by `check`; alone, a file shows only its own. */
export function findings(path: string, source: string, names: CoreNames, props?: HeadingProps): Finding[] {
  const starts = [0];
  for (let i = source.indexOf("\n"); i >= 0; i = source.indexOf("\n", i + 1)) starts.push(i + 1);
  const line = (at: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= at) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const pieces = SCRIPT.test(path) ? scriptPieces(parse(path, source)) : textPieces(path, source);
  const found: Finding[] = [];
  for (const [rule, hits] of RULES) {
    if (!holds(rule, path)) continue;
    for (const piece of pieces) for (const hit of hits(piece, names)) found.push({ path, line: line(hit.at), rule, name: hit.name });
  }
  if (holds("heading-vendor", path)) {
    for (const h of headings(path, source, props)) if (vendorIn(h.text, names)) found.push({ path, line: line(h.at), rule: "heading-vendor", name: h.text });
  }
  return found;
}

// ── the tree ────────────────────────────────────────────────────────────────────────────────────

/** Where the panel's own files are. The root's own files are read too, but for the lockfile, which
 *  names other people's packages, and `.git`, which in a worktree is a file naming a directory. */
export const ROOTS = ["src", "sim", "scripts", "docs", "public", "docker", ".github", "contract/README.md"];
const NOT_ROOT_FILES = new Set(["package-lock.json", ".git"]);

/** Tests and their helpers plant the names on purpose; the core's are not held either. This file is
 *  the rule, and spells what it refuses, as each of the core's guards does. */
export const NOT_HELD = /(\.test\.[cm]?[jt]sx?$)|(^src\/testing\/)|(^scripts\/names\.ts$)/;

/** Adds to `out` every file this check reads under `path`, never entering a `node_modules`. */
export function walk(path: string, out: string[]): void {
  if (path.split("/").includes("node_modules")) throw new Error(`${path}: the walk reached node_modules`);
  if (!existsSync(path)) return;
  if (statSync(path).isDirectory()) {
    for (const name of readdirSync(path).sort()) if (name !== "node_modules") walk(`${path}/${name}`, out);
  } else if (!UNREAD.test(path) && !NOT_HELD.test(path)) out.push(path);
}

/** Every file this check reads, from the repository's root: the source, and `dist/` with `built`. */
export function files({ built = false }: { built?: boolean } = {}): string[] {
  const out: string[] = [];
  for (const name of readdirSync(".").sort()) {
    if (statSync(name).isFile() && !NOT_ROOT_FILES.has(name)) walk(name, out);
  }
  for (const root of ROOTS) walk(root, out);
  if (built) walk("dist", out);
  return out;
}

/** A name a file says on purpose, with the reason. Exact: another name in the same file is held like
 *  any other, and an entry the file no longer says is stale and fails. */
export interface Allowed {
  path: string;
  rule: Rule;
  name: string;
  why: string;
  /** The core's removal (`deprecations.REMOVALS`) after which the name is read no more. */
  until?: string;
}

export const ALLOWED: Allowed[] = [
  {
    path: "scripts/rig.bash",
    rule: "former-name",
    name: "OPENFACTORY_*",
    why: "the rig unsets them, so a 0.7 deployment's settings on the machine never reach the core it runs",
    until: "openfactory-environment",
  },
  {
    path: "scripts/stage.bash",
    rule: "former-name",
    name: "OPENFACTORY_*",
    why: "the stage refuses to start when one is in the caller's environment, so a 0.7 deployment's settings never reach the core it runs",
    until: "openfactory-environment",
  },
  {
    path: "scripts/pull-contract.mjs",
    rule: "former-name",
    name: "names/test_new_code_says_no_openfactory_name.py",
    why: "the core's guard this rule is read from, copied by its name",
  },
  {
    path: "scripts/pull-contract.mjs",
    rule: "former-name",
    name: "tests/test_new_code_says_no_openfactory_name.py",
    why: "the core's guard this rule is read from, copied by its name",
  },
  {
    path: "docs/PARITY.md",
    rule: "former-name",
    name: "test_new_code_says_no_openfactory_name.py",
    why: "the core's guard a row of the parity table maps, by its name",
  },
  {
    path: "docs/PARITY.md",
    rule: "chat-vendor",
    name: "test_the_product_role_lives_outside_slack.py",
    why: "the core's guard a row of the parity table maps, by its name",
  },
  {
    path: "docs/PARITY.md",
    rule: "chat-vendor",
    name: "the_product_role_lives_outside_slack",
    why: "the same guard, named by the rows that cite it",
  },
];

/** The findings no entry of `ALLOWED` names exactly. */
export function held(found: Finding[]): Finding[] {
  return found.filter((f) => !ALLOWED.some((a) => a.path === f.path && a.rule === f.rule && a.name === f.name));
}

export interface Verdict {
  read: string[];
  offenders: string[];
  stale: string[];
}

export function check({ built = false, names = coreNames() }: { built?: boolean; names?: CoreNames } = {}): Verdict {
  const read = files({ built });
  const props = screenHeadingProps();
  const said = read.flatMap((path) => findings(path, readFileSync(path, "utf8"), names, props));
  const offenders = held(said).map((f) => `${f.path}:${f.line} — ${f.name} — ${SAID[f.rule]} (${MIRRORS[f.rule]} in the core)`);
  const stale = ALLOWED.flatMap((a) => {
    const why: string[] = [];
    if (!said.some((f) => f.path === a.path && f.rule === a.rule && f.name === a.name)) why.push(`${a.path} no longer says ${a.name}: remove its entry`);
    if (a.until && !names.removals.has(a.until)) why.push(`the core no longer reads ${a.name} (${a.until} is gone from its register): stop saying it in ${a.path}`);
    return why;
  });
  return { read, offenders, stale };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!existsSync("dist/index.html")) {
    console.error("names: no dist/index.html to read; run `npm run build` first");
    process.exit(1);
  }
  const { read, offenders, stale } = check({ built: true });
  // A build this walk could not see would pass with nothing read: its scripts are counted.
  const scripts = read.filter((p) => /^dist\/assets\/.+\.js$/.test(p)).length;
  if (!scripts) stale.push("names: no script under dist/assets/ was read; the build moved, and the built files are not held");
  for (const line of [...offenders, ...stale]) console.error(line);
  console.log(`names: ${read.length} files read, ${scripts} of them built scripts; ${offenders.length + stale.length} problems`);
  process.exit(offenders.length + stale.length ? 1 : 0);
}
