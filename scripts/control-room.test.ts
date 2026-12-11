// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#14: the rules of the page's design that the core's
// tests/test_the_panel_reads_as_a_control_room.py held `panel.html` to and that are about its source:
// sizes are a scale of tokens, the tab icon is the deployment's own and draws, and the floor's verdict
// is the server's sentence, never a word the page makes up. (Contrast is measured by axe in the browser
// suite, on every page in both themes; the maximum width is #103.)
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const walk = (root: string) => readdirSync(root, { recursive: true, encoding: "utf8" }).map((p) => `${root}/${p.replaceAll("\\", "/")}`);
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the type", () => {
  const tokens = stripComments(readFileSync("src/styles/tokens.css", "utf8"));
  const sheets = walk("src").filter((p) => p.endsWith(".css") && !p.endsWith("/tokens.css"));

  it("is a scale of named sizes", () => {
    expect([...tokens.matchAll(/(--t-\d+)\s*:/g)].length).toBeGreaterThanOrEqual(5);
  });

  // The core's guard allows four sizes outside its scale; this panel's are counted the same way.
  it("is set from the scale, but for at most four sizes", () => {
    const literal = sheets.flatMap((path) => [...stripComments(readFileSync(path, "utf8")).matchAll(/font(?:-size)?\s*:\s*[^;]*?\b(\d+(?:\.\d+)?)(px|rem|em)\b[^;]*;/g)].map((m) => `${path}: ${m[0]}`));
    expect(sheets.length).toBeGreaterThan(10);
    expect(literal.length, literal.join("\n")).toBeLessThanOrEqual(4);
  });
});

describe("the tab icon", () => {
  const page = readFileSync("index.html", "utf8");
  const href = /<link[^>]*rel="icon"[^>]*href="([^"]+)"/.exec(page)?.[1];

  it("is the deployment's own file: no request leaves it", () => {
    expect(href).toBe("/favicon.svg");
  });

  it("draws: it parses as an SVG, in the SVG namespace", () => {
    const svg = readFileSync(`public${href}`, "utf8");
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
    expect(doc.documentElement.namespaceURI).toBe("http://www.w3.org/2000/svg");
  });
});

describe("the floor's verdict", () => {
  // Words a page would use if it made up its own verdict instead of drawing the server's.
  const INVENTED = ["degraded", "something is wrong", "problem detected"];
  const screens = walk("src").filter((p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) && !/^src\/(testing|api\/generated)\//.test(p));
  const said = (path: string) => {
    const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const out: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isJsxText(node) || ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) out.push(node.text);
      ts.forEachChild(node, visit);
    };
    visit(file);
    return out;
  };

  it("is never a word the page makes up", () => {
    expect(screens).toContain("src/app/Shell.tsx");
    const found = screens.flatMap((path) => said(path).filter((text) => INVENTED.some((w) => text.toLowerCase().includes(w))).map((text) => `${path}: ${text}`));
    expect(found).toEqual([]);
  });
});
