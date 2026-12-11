// Every address under `/api/` the panel's source writes is a route of the core's contract (#14). The
// core's guard held `panel.html` to it (`tests/test_the_front_end_api_is_a_contract.py`, "nothing in
// it is private to the core"): an address the contract does not list is a route the contract forgot,
// or one the page reaches past it. The page that replaces it is not in the core's tree, so this is
// what holds it now, against `contract/openapi.json` as `contract/core-ref` has it.
//
// The reads go through `get<T>(path)` with a string, so the compiler does not hold the path to the
// contract the way a typed client would: this reads the strings themselves. What it reads is an
// address that starts with `/api/` where it is written: a string, a template, or a string something
// is added to. One built from a base kept elsewhere (`${API}/v1/…`) is not read; the panel writes none.
import ts from "typescript";

/** The two WebSocket routes. OpenAPI describes HTTP only, so `openapi.json` cannot list them; the
 *  core's contract (`docs/reference/the-front-end-api.md`) lists them as its `WS` rows. */
export const SOCKETS = ["/api/stream", "/api/product/stream"];

/** Where the code fills a part of an address (`${…}`). */
const FILLED = "\u0000";

export interface Called {
  line: number;
  /** As written, `${…}` shown as `{}`. */
  written: string;
  /** The segments the address is checked by: `null` where the code fills the whole segment. */
  segments: (string | null)[];
}

/** An address as the code writes it, read as the core's guard reads the page's: the query dropped,
 *  a `${…}` that fills a whole segment read as any one segment. A `${…}` written straight after a
 *  segment's own text appends to it (`/api/v1/metrics${query}`), so the address is what comes before. */
export function segmentsOf(address: string): (string | null)[] {
  const path = address.split("?")[0]!;
  const out: (string | null)[] = [];
  for (const segment of path.replace(/^\/+|\/+$/g, "").split("/")) {
    if (segment.split(FILLED).join("") === "") {
      out.push(null);
      continue;
    }
    const filled = segment.indexOf(FILLED);
    if (filled < 0) {
      out.push(segment);
      continue;
    }
    if (filled > 0 && !segment.slice(filled).split(FILLED).join("")) {
      out.push(segment.slice(0, filled));
      break;
    }
    // Text after a filled part (`a${x}b`): kept whole, so it matches no route and is said.
    out.push(segment);
  }
  return out;
}

/** Every address under `/api/` a script writes: a string, or a template whose first piece starts one. */
export function called(fileName: string, source: string): Called[] {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const out: Called[] = [];
  const add = (node: ts.Node, address: string) => {
    if (!address.startsWith("/api/")) return;
    out.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, written: address.replaceAll(FILLED, "{}"), segments: segmentsOf(address) });
  };
  const visit = (node: ts.Node) => {
    // `"/api/v1/floor/" + name`: what is added to the string fills the segment it opens.
    const added = (n: ts.Node) => ts.isBinaryExpression(n.parent) && n.parent.operatorToken.kind === ts.SyntaxKind.PlusToken && n.parent.left === n;
    if (ts.isStringLiteralLike(node) && !ts.isImportDeclaration(node.parent)) add(node, added(node) ? node.text + FILLED : node.text);
    else if (ts.isTemplateExpression(node)) {
      add(node, node.head.text + node.templateSpans.map((span) => FILLED + span.literal.text).join(""));
      // A template inside a filled part is a piece of this address (`?project=${p}`), not another.
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

/** Whether a written address can be `route`, segment by segment: a filled segment may be any of the
 *  route's, and a route's `{parameter}` any segment the code writes. */
export function reaches(segments: (string | null)[], route: string): boolean {
  const theirs = route.replace(/^\/+|\/+$/g, "").split("/");
  return segments.length === theirs.length && theirs.every((segment, n) => segments[n] === null || /^\{[^}]+\}$/.test(segment) || segments[n] === segment);
}

/** The routes of the contract under `/api/`: the HTTP ones `openapi.json` describes, and the sockets. */
export function contractRoutes(openapi: { paths: Record<string, unknown> }): string[] {
  return [...Object.keys(openapi.paths).filter((path) => path.startsWith("/api/")), ...SOCKETS];
}
