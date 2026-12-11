// Every word the panel shows a person is English (#14). The core's guard held `panel.html` to it
// (`tests/test_the_panel_speaks_one_language.py`, core #136): the whole cost dashboard had shipped
// in Portuguese once, because nothing asked. The page that replaces it is not in the core's tree, so
// this is what asks now.
//
// THE WORDS ARE THE CORE'S. `PT_WORDS` is read out of the guard as `contract/core-ref` has it
// (`npm run contract:pull` copies it into `contract/names/`), so a word the core adds is refused here
// from the next pull. The rule is the guard's too: a word counts only standing alone (no letter,
// digit, `_` or `-` beside it), any case, and an address is nobody's language, so web addresses and
// host names are taken out first (`com` is a Portuguese word and the commonest top-level domain).
//
// WHAT IS READ. What a person can read: the strings, the template pieces and the screens' text of
// the panel's shipped source, through the TypeScript parser, so comments are left out, as in the
// core (they quote the product owner in Portuguese on purpose). Identifiers are code, not text.
// Not read: tests and their helpers, and the types generated from the contract. The agent's voice
// is not the panel's: the tech lead and the product role answer in the project's language, and that
// text comes from the server at run time, so no file here holds it.
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { CORE_COPIES, definition, strings } from "./names.ts";

/** The core's guard the word list is read from, by its path in the core. */
export const MIRROR = "tests/test_the_panel_speaks_one_language.py";

/** `PT_WORDS` of the core's guard: Portuguese words with no English homograph. */
export function coreWords(read: (file: string) => string = (file) => readFileSync(`${CORE_COPIES}/${file}`, "utf8")): string[] {
  const file = MIRROR.split("/").at(-1)!;
  // The list's own comments say why each class is there; a quote inside one is not a word.
  const list = definition(read(file), "PT_WORDS", file).replace(/#[^\n]*/g, "");
  const words = strings(list);
  const odd = words.filter((w) => !/^\p{L}+$/u.test(w));
  if (!words.length || odd.length) throw new Error(`${file}: PT_WORDS no longer reads as a list of words (${odd.join(", ") || "none read"})`);
  return words;
}

/** A Portuguese word standing alone, as the core's `_PT` matches it. */
export function detector(words: string[]): RegExp {
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?<![\\p{L}\\p{N}_-])(${escaped.join("|")})(?![\\p{L}\\p{N}_-])`, "giu");
}

/** The core's `_strip_urls`: web addresses, then anything shaped like a host name. */
export const withoutAddresses = (text: string) => text.replace(/https?:\/\/\S+/g, " ").replace(/[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)+/gu, " ");

export interface Said {
  line: number;
  text: string;
}

/** What a script says to a person: its strings, template pieces and screen text, with their lines. */
export function said(fileName: string, source: string): Said[] {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const out: Said[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) || ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      // A module's name is where code comes from, not something a person reads.
      const imported = ts.isStringLiteral(node) && (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent));
      if (!imported && node.text.trim()) out.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, text: node.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

export interface Finding {
  path: string;
  line: number;
  word: string;
  text: string;
}

export function findings(path: string, source: string, words: RegExp): Finding[] {
  return said(path, source).flatMap(({ line, text }) =>
    [...withoutAddresses(text).matchAll(words)].map((m) => ({ path, line, word: m[1], text: text.trim().slice(0, 100) })),
  );
}

/** The panel's shipped scripts: not its tests, their helpers, or the types generated from the contract.
 *  `index.html` and `public/` are not read: their only words are a placeholder title the server's name
 *  replaces at once, and comments. A screen's text is written in `src/`. */
export function screens(): string[] {
  return readdirSync("src", { recursive: true, encoding: "utf8" })
    .map((path) => `src/${path.replaceAll("\\", "/")}`)
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) && !/^src\/(testing|api\/generated)\//.test(path))
    .sort();
}
