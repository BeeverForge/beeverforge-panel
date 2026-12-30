// No address the panel builds names the credential. An address is written where a header and a cookie are
// not: in the log of every hop it passes, in the browser's history, in a page's `Referer`. The floor's
// socket opened with the credential in its address, so whoever read a server's log held it.
//
// Two things are refused, read through the TypeScript parser so a comment is not code: an address given a
// parameter a credential goes by, and the credential itself read outside `src/api/http.ts`, which sends it in
// a header. The one exception is a function with a name of its own, `nameCredentialIn`: its caller is said
// too, so the test holds the whole list.
import ts from "typescript";

export interface Finding {
  line: number;
  what: string;
}

/** The file that keeps the credential: what it reads is its own. */
const KEEPER = "src/api/http.ts";
/** What reads or places the credential, by the name `http.ts` exports it under. */
const READS = new Set(["token"]);
const PLACES = "nameCredentialIn";
/** Where the browser keeps it. */
const KEPT = /^(?:__Host-)?beeverforge_token/;

const NAMES = "(?:access|auth|id|session|panel)?[_-]?token|credentials?|bearer|authorization|api[_-]?key|secret|passw(?:or)?d|jwt";
const NAMED = new RegExp(`^(?:${NAMES})$`, "i");
/** `?token=`, `&token=`, `#token=`, or a query that starts with it. */
const WRITTEN = new RegExp(`(?:^|[?&#])(${NAMES})=`, "i");

export function scan(fileName: string, source: string): Finding[] {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const found: Finding[] = [];
  const report = (node: ts.Node, what: string) => found.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, what });
  const text = (node: ts.Node | undefined) => (node && (ts.isStringLiteralLike(node) || ts.isIdentifier(node)) ? node.text : "");
  const isHttp = (from: ts.Expression) => ts.isStringLiteral(from) && /(?:^|\/)http(?:\.ts)?$/.test(from.text);

  /** The names given to `new URLSearchParams(…)`: an object's keys, or the first of each pair. */
  const given = (node: ts.Node): string[] => {
    if (ts.isObjectLiteralExpression(node)) return node.properties.map((p) => text(p.name));
    if (ts.isArrayLiteralExpression(node)) return node.elements.map((e) => (ts.isArrayLiteralExpression(e) ? text(e.elements[0]) : ""));
    return [];
  };

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ["set", "append"].includes(node.expression.name.text)) {
      // `headers.set("authorization", …)` is where it belongs.
      const onHeaders = /headers$/i.test(node.expression.expression.getText(file));
      const first = node.arguments[0];
      if (!onHeaders && first && ts.isStringLiteralLike(first) && NAMED.test(first.text)) report(node, `gives an address a credential (${first.text})`);
    }
    if (ts.isNewExpression(node) && text(node.expression) === "URLSearchParams") {
      for (const name of (node.arguments ?? []).flatMap(given)) if (NAMED.test(name)) report(node, `gives an address a credential (${name})`);
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const written = WRITTEN.exec(node.text);
      if (written) report(node, `writes an address with a credential (${written[1]})`);
      if (fileName !== KEEPER && KEPT.test(node.text)) report(node, "reads where the credential is kept");
    }
    if (ts.isImportDeclaration(node) && isHttp(node.moduleSpecifier)) {
      const named = node.importClause?.namedBindings;
      if (named && ts.isNamespaceImport(named)) report(node, "takes all of http.ts, the credential with it");
      for (const one of named && ts.isNamedImports(named) ? named.elements : []) {
        const name = (one.propertyName ?? one.name).text;
        if (READS.has(name)) report(one, `reads the credential (${name})`);
        if (name === PLACES) report(one, `names the credential in an address (${name})`);
      }
    }
    // `authHeaders()` is spread into a request's headers; a header taken out of it is the credential.
    if (ts.isCallExpression(node) && text(node.expression) === "authHeaders" && (ts.isPropertyAccessExpression(node.parent) || ts.isElementAccessExpression(node.parent))) {
      report(node, "reads the credential (authHeaders)");
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}
