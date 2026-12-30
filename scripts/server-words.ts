// Finds, in the panel's own source, a list or a sentence the core owns. The core's words are read
// from `contract/vocabulary.json`, so a list the core grows is held to from the next contract pull.
//
// What is refused is a list written down as data: two or more of one list's keys together in an
// array, an object's names or values, a type, a chain of comparisons, or cases that share one body.
// Comparing one key, and a `switch` that does something different for each, are behaviour and are
// allowed.
import ts from "typescript";

type Keyed = { key: string }[];

export interface Vocabulary {
  stations: (Keyed[number] & { label: string; what: string })[];
  states: (Keyed[number] & { now: string })[];
  needs: Keyed;
  board_stages: (Keyed[number] & { meaning: string })[];
  deploys: (Keyed[number] & { word: string })[];
  gate_answers: (Keyed[number] & { label: string; doing: string })[];
  knowledge_arms: (Keyed[number] & { what: string })[];
  attention: string[];
  not_offered: Keyed;
  merge_wait: { auto: string; human: string };
}

export interface Finding {
  line: number;
  what: string;
}

/** The brand a core answers with when nobody set another. It is the server's to say. */
const DEFAULT_BRAND = "BeeverForge";

function listsOf(v: Vocabulary): [string, Set<string>][] {
  const keys = (rows: Keyed) => new Set(rows.map((r) => r.key));
  return [
    ["stations", keys(v.stations)],
    ["states", keys(v.states)],
    ["needs", keys(v.needs)],
    ["board stages", keys(v.board_stages)],
    ["deploy outcomes", keys(v.deploys)],
    ["merge-gate answers", keys(v.gate_answers)],
    ["knowledge-map arms", keys(v.knowledge_arms)],
    ["attention states", new Set(v.attention)],
    ["features a deployment may leave out", keys(v.not_offered)],
  ];
}

const plain = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/** The published values long enough to be a sentence. A word or two ("Merge", "On hold") is
 *  ordinary English a screen may need; a list of them is caught as a list. */
function sentencesOf(v: Vocabulary): string[] {
  return [
    ...v.stations.map((s) => s.what),
    ...v.states.map((s) => s.now),
    ...v.board_stages.map((s) => s.meaning),
    ...v.deploys.map((d) => d.word),
    ...v.gate_answers.flatMap((a) => [a.label, a.doing]),
    ...v.knowledge_arms.map((a) => a.what),
    v.merge_wait.auto,
    v.merge_wait.human,
  ].filter((s) => plain(s).split(" ").length >= 3);
}

const text = (node: ts.Node | undefined) => (node && ts.isStringLiteralLike(node) ? node.text : undefined);
const nameOf = (name: ts.PropertyName | undefined) =>
  name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined;
const present = (values: (string | undefined)[]) => values.filter((s): s is string => s !== undefined);

const LOGICAL = new Set([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken]);
const EQUALITY = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);

const unwrapped = (node: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(node) ? unwrapped(node.expression) : node);
const isChain = (node: ts.Node): node is ts.BinaryExpression => ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind);

/** Every string a chain of `||` and `&&` compares something with. */
function compared(node: ts.Expression): string[] {
  const n = unwrapped(node);
  if (!ts.isBinaryExpression(n)) return [];
  if (LOGICAL.has(n.operatorToken.kind)) return [...compared(n.left), ...compared(n.right)];
  return EQUALITY.has(n.operatorToken.kind) ? present([text(n.left), text(n.right)]) : [];
}

/** The groups of strings a node writes down together. */
function groups(node: ts.Node): string[][] {
  if (ts.isArrayLiteralExpression(node)) {
    // A list of rows (`[{ key: "merged", … }, …]`) is a list of what its rows say.
    return [
      node.elements.flatMap((e) =>
        ts.isObjectLiteralExpression(e)
          ? present(e.properties.map((p) => (ts.isPropertyAssignment(p) ? text(p.initializer) : undefined)))
          : present([text(e)]),
      ),
    ];
  }
  if (ts.isObjectLiteralExpression(node)) {
    return [
      present(node.properties.map((p) => nameOf(p.name))),
      present(node.properties.map((p) => (ts.isPropertyAssignment(p) ? text(p.initializer) : undefined))),
    ];
  }
  if (ts.isTypeLiteralNode(node) || ts.isInterfaceDeclaration(node)) return [present(node.members.map((m) => nameOf(m.name)))];
  if (ts.isUnionTypeNode(node)) return [present(node.types.map((t) => (ts.isLiteralTypeNode(t) ? text(t.literal) : undefined)))];
  if (ts.isCaseBlock(node)) {
    // `case "a": case "b":` names its keys together: a run of cases up to the body they share.
    const runs: string[][] = [[]];
    for (const clause of node.clauses) {
      if (ts.isCaseClause(clause)) runs.at(-1)!.push(...present([text(clause.expression)]));
      if (clause.statements.length) runs.push([]);
    }
    return runs;
  }
  // Only the top of a chain: its parts would report the same keys again.
  if (isChain(node)) {
    let up: ts.Node = node.parent;
    while (ts.isParenthesizedExpression(up)) up = up.parent;
    if (!isChain(up)) return [compared(node)];
  }
  return [];
}

export function scan(fileName: string, source: string, vocabulary: Vocabulary): Finding[] {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const lists = listsOf(vocabulary);
  const sentences = sentencesOf(vocabulary);
  const found: Finding[] = [];
  const report = (node: ts.Node, what: string) =>
    found.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, what });

  const visit = (node: ts.Node) => {
    for (const group of groups(node)) {
      for (const [list, keys] of lists) {
        const spelled = [...new Set(group.filter((s) => keys.has(s)))];
        if (spelled.length > 1) report(node, `spells the core's ${list}: ${spelled.join(", ")}`);
      }
    }
    const said =
      ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)
        ? node.text
        : undefined;
    if (said !== undefined) {
      for (const sentence of sentences) {
        if (plain(said).includes(plain(sentence))) report(node, `copies the core's sentence "${sentence}"`);
      }
      if (said.trim() === DEFAULT_BRAND) report(node, "spells the brand, which the server says");
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}
