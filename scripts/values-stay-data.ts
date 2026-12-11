// No screen of the panel turns a string into markup or code (#14). The core's guard held `panel.html`
// to it (`tests/test_a_hostile_value_stays_data.py`): its page built HTML from strings, so a value the
// server sent could close an attribute and run; that guard keeps a ratchet of such sites, held empty.
// This panel draws through React, which writes every value as text and every handler as a function,
// so the one way back to that defect is to step around React: hand it HTML, or reach the DOM's own
// parsers. That is what this refuses, read through the TypeScript parser so a comment is not code.
import ts from "typescript";

export interface Finding {
  line: number;
  what: string;
}

/** DOM members that parse a string as HTML when written to, or called. */
const PARSING = new Set(["innerHTML", "outerHTML", "insertAdjacentHTML", "createContextualFragment", "setHTMLUnsafe", "parseHTMLUnsafe"]);
/** Globals that run a string as code. */
const RUNNING = new Set(["eval", "Function"]);
/** Timers run a string argument as code; a function is fine. */
const TIMERS = new Set(["setTimeout", "setInterval"]);

const isString = (node: ts.Node | undefined) => !!node && (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node));

export function scan(fileName: string, source: string): Finding[] {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const found: Finding[] = [];
  const report = (node: ts.Node, what: string) => found.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, what });
  const name = (node: ts.Expression) => (ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : "");

  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node)) {
      const attr = node.name.getText(file);
      if (attr === "dangerouslySetInnerHTML") report(node, "hands React HTML to write (dangerouslySetInnerHTML)");
      // A handler written as a string is code the browser compiles from text.
      if (/^on[A-Z]/.test(attr) && node.initializer && (ts.isStringLiteral(node.initializer) || (ts.isJsxExpression(node.initializer) && isString(node.initializer.expression)))) {
        report(node, `a handler written as text (${attr})`);
      }
    }
    if (ts.isPropertyAccessExpression(node) && PARSING.has(node.name.text)) {
      const write = ts.isBinaryExpression(node.parent) && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      const call = ts.isCallExpression(node.parent) && node.parent.expression === node;
      if (write || call) report(node, `parses a string as HTML (${node.name.text})`);
    }
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && RUNNING.has(name(node.expression))) report(node, `runs a string as code (${name(node.expression)})`);
    if (ts.isCallExpression(node) && TIMERS.has(name(node.expression)) && isString(node.arguments[0])) report(node, `runs a string as code (${name(node.expression)})`);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "write" && name(node.expression.expression) === "document") {
      report(node, "writes markup into the document (document.write)");
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}
