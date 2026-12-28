// Every write the panel's source makes is behind the server's answer about it (#340, the rule of #329):
// `useMay` says what this person may do, and a control that changes something is offered on that alone.
//
// THE RULE. A write is a call of `act` or `post`, any other request sent with a method, and what is said on
// the product's socket. From each one this follows the code outwards, through the helpers of `actions.ts`,
// the hooks that hold a mutation, the props it is handed down by and the handlers that call it, along EVERY
// way to it. Somewhere on each way there has to be a condition (`&&`, `?:`, `if`, a `return` before it, what a
// component draws its children under, a query's `enabled`, or the control being off) whose value comes from an ask about
// THAT row of the core's catalogue. So a key that moves a card is held apart from the drag that does, and one
// component may ask for one action and not for another. A way this cannot follow is a failure and no pass.
//
// The source of permission is `src/api/useMay.ts`: its hooks that take an `action`. A hook built on them
// (`useRoomMay`, `useMayAnswer`) is read through, and not listed here. What is decided by something else is
// named below, with the reason: `STAND_INS`, `OWN_ANSWERS`, and the question's answer among the `ROUTES`.
// `scripts/may-guard.test.ts` fails for one that is no longer needed, so these only get fewer.
//
// WHAT IT CANNOT SEE. Which way round a condition is, or what else it lets through (`may || other`, a `return`
// for a refusal but not for an answer still being read): it sees that the answer decides, not what. That a
// value belongs to this project and this card. A message that was said and is sent again once the connection is
// back. A write by a road the panel does not have today, a form's own post among them. And whether a row marked
// `reads: true` only reads: `markedReads` lists those. The browser's walk (`e2e/stage/read-only.spec.ts`) uses
// what a page draws, and so meets these where it draws them.
import ts from "typescript";
import { screens } from "./one-language.ts";

const SOURCE = "src/api/useMay.ts";

interface Named {
  file: string;
  name: string;
  why: string;
}

/** What says whether each of `rows` is offered in the place of `useMay`, by the name it is declared with. */
export type StandIn = Named & { rows: string[] };
export const STAND_INS: StandIn[] = [
  { file: "src/features/floor/lineOffer.ts", name: "useLineOffer", rows: ["project_add"], why: "The core cannot be asked about a new line: the project it names is the one it would make (#332)." },
  {
    file: "src/features/product/ProductCard.tsx",
    name: "offered",
    rows: ["product_resume_parked", "product_promote", "product_accept_change", "product_adjust"],
    why: "The core works the card's view out for the person who reads it, by the same decision as its answer, and says there whether each is offered (#335).",
  },
];

/** What says "allowed" where the core did not, beside `useMay` itself. */
export const OWN_ANSWERS: Named[] = [
  { file: "src/api/roomMay.ts", name: "useRoomMayOfCards", why: "The core refuses the version read to a credential for the product area alone, which so cannot learn that the answer exists (#335)." },
  { file: "src/features/answer/Answers.tsx", name: "useRelease", why: "Where nobody is signed in the core's answer is a no, and it still takes an approver's own login and password with the release (#333)." },
];

/** The row of the catalogue each write route runs, which the core's `docs/reference/the-front-end-api.md` says.
 *  `body` is the field of what is sent that names it, and `last` what the address's last part is put after. */
export const ROUTES: Record<string, string[] | { body: string } | { last: string }> = {
  "/api/projects": ["project_add"],
  "/api/projects/{}/enabled": ["enable"],
  "/api/projects/{}/scan": ["scan"],
  "/api/temporal/act/{}/{}": { body: "action" },
  "/api/temporal/approve/{}/{}": ["approve_prod"],
  "/api/preview/{}/{}/{}": { last: "preview_" },
  "/api/product/{}/attachments": ["product_say"],
  // A question is answered by `ask`, or by the row it staged. The question does not name that one, and
  // `product_answer` is asked in its place (#334): whoever offers the answer has to have asked about both.
  "/api/messages/{}/answer": ["ask", "product_answer"],
  // The row the proposal itself names.
  "/api/messages/{}/suggestion": ["StagedSuggestion.action"],
};

/** Rows the source calls with `reads: true` and the core does not mark so: held as a write is, until it does. */
export const READS_BY_NAME_ALONE = ["project_board_columns"];

/** Frames of the product's socket that only read. Any other is a write, and one kind is known: `say`. */
const SOCKET_READS = ["subscribe", "earlier"];

/** The panel's shipped source, with `changed` in the place of the files it names, or beside them. */
export function sourceOf(changed: Record<string, string> = {}, before?: ts.Program): ts.Program {
  const root = process.cwd().replaceAll("\\", "/");
  const { config } = ts.readConfigFile("tsconfig.app.json", ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const host = ts.createCompilerHost({ ...options, incremental: false, tsBuildInfoFile: undefined }, true);
  const { fileExists, readFile, getSourceFile } = host;
  const overlay = (name: string) => changed[name.replaceAll("\\", "/").replace(`${root}/`, "")];
  host.fileExists = (name) => overlay(name) !== undefined || fileExists(name);
  host.readFile = (name) => overlay(name) ?? readFile(name);
  host.getSourceFile = (name, target, ...rest) => {
    const text = overlay(name);
    if (text !== undefined) return ts.createSourceFile(name, text, target, true);
    return before?.getSourceFile(name) ?? getSourceFile(name, target, ...rest);
  };
  const files = [...new Set([...screens(), ...Object.keys(changed)])].map((path) => `${root}/${path}`);
  return ts.createProgram(files, { ...options, incremental: false, tsBuildInfoFile: undefined }, host);
}

/** An expression, with what the parameters it reads were given where it is read. */
interface At {
  node: ts.Node;
  env: Env;
}
type Env = ReadonlyMap<ts.Node, At>;
type Fn = ts.FunctionLikeDeclaration & { body: ts.Node };

/** One way out from a write. */
interface Way {
  /** The rows it runs, from what the callers met so far gave; null while that is for a caller to say, unless it is
   *  the `last` time of asking. */
  rows: (env: Env, last: boolean) => string[] | null;
  conditions: At[];
  env: Env;
  /** The functions gone into from a call or an element, which are left by the same one. */
  within: { fn: Fn; at: ts.Node }[];
  /** The function being handed around: what it is called with is what its parameters are. */
  fn?: Fn;
  /** The nearest call that makes the write and the handler it is reached by, for the report. */
  from: ts.Node;
  by: string;
  /** What is followed is drawn, and so can be kept in a variable. */
  drawn: boolean;
}

export interface Written {
  rows: string[];
  /** The component or hook, its handler where it is in one, and the line. */
  where: string;
  /** Why it is refused; undefined for a write that is behind the answer. */
  problem?: string;
}

const isFn = (node: ts.Node): node is Fn => ts.isFunctionLike(node) && "body" in node && Boolean(node.body);
const strip = (node: ts.Node): ts.Node =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node) || ts.isAwaitExpression(node) || (ts.isJsxExpression(node) && node.expression) ? strip((node as ts.ParenthesizedExpression).expression) : node;
const nameOf = (node: ts.Node | undefined) => (node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : "");
const opening = (node: ts.Node) => (ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node) ? node : undefined);
const is = (...kinds: ts.SyntaxKind[]) => (node: ts.Node): node is ts.BinaryExpression => ts.isBinaryExpression(node) && kinds.includes(node.operatorToken.kind);
const either = is(ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken);
const assigns = is(ts.SyntaxKind.EqualsToken);

/** What a function is called: its own name, or the constant's that holds it. */
const nameIn = (fn: Fn) => nameOf((fn as ts.NamedDeclaration).name) || (ts.isVariableDeclaration(fn.parent) ? nameOf(fn.parent.name) : "");

/** Whether nothing after a statement runs once it has: a `return` or its like, at its end. */
const leaves = (s: ts.Statement | undefined): boolean => Boolean(s) && (ts.isReturnStatement(s!) || ts.isThrowStatement(s!) || ts.isContinueStatement(s!) || ts.isBreakStatement(s!) || (ts.isBlock(s!) && leaves(s.statements.at(-1))));

export function reader(program: ts.Program, standIns = STAND_INS) {
  const checker = program.getTypeChecker();
  const root = process.cwd().replaceAll("\\", "/");
  const pathOf = (node: ts.Node) => node.getSourceFile().fileName.replaceAll("\\", "/").replace(`${root}/`, "");
  const ours = new Set(screens());
  // Not a test, nor what only tests use. What a fixture adds beside the source is read as the source is.
  const files = program.getSourceFiles().filter((f) => ours.has(pathOf(f)) || /^src\/[^/]*\bfixture\.tsx?$/.test(pathOf(f)));
  const read = new Set(files);
  const inSource = (node: ts.Node) => read.has(node.getSourceFile());

  /** Every place a name is written, and the other names it is imported by. */
  const written = new Map<string, ts.Identifier[]>();
  const renamed = new Map<string, Set<string>>();
  for (const file of files) {
    const visit = (node: ts.Node) => {
      if (ts.isIdentifier(node)) (written.get(node.text) ?? written.set(node.text, []).get(node.text)!).push(node);
      if (ts.isImportSpecifier(node) && node.propertyName) renamed.set(node.propertyName.text, (renamed.get(node.propertyName.text) ?? new Set()).add(node.name.text));
      ts.forEachChild(node, visit);
    };
    visit(file);
  }

  function symbolAt(id: ts.Node): ts.Symbol | undefined {
    const symbol = ts.isShorthandPropertyAssignment(id.parent) ? checker.getShorthandAssignmentValueSymbol(id.parent) : checker.getSymbolAtLocation(id);
    return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  }
  const declared = (id: ts.Node) => symbolAt(id)?.valueDeclaration;
  const isNamed = (id: ts.Node, file: string, name: string) => nameOf(id) === name && (symbolAt(id)?.declarations ?? []).some((d) => pathOf(d) === file);

  /** Where what `name` declares is used: the whole of `api.scan`, not its last word alone. */
  const usesOf = new Map<ts.Node, ts.Node[]>();
  function uses(name: ts.Identifier): ts.Node[] {
    const known = usesOf.get(name);
    if (known) return known;
    const symbol = symbolAt(name);
    const all = [name.text, ...(renamed.get(name.text) ?? [])]
      .flatMap((text) => written.get(text) ?? [])
      .filter((id) => id !== name && !ts.isImportSpecifier(id.parent) && !ts.isImportClause(id.parent) && !ts.isExportSpecifier(id.parent) && !(assigns(id.parent) && id.parent.left === id) && symbolAt(id) === symbol)
      .map((id) => (ts.isPropertyAccessExpression(id.parent) && id.parent.name === id ? id.parent : id));
    usesOf.set(name, all);
    return all;
  }

  /** The function an expression names, where it is one of the panel's. */
  function functionOf(node: ts.Node): Fn | undefined {
    const at = strip(node);
    if (isFn(at)) return at;
    const d = declared(ts.isPropertyAccessExpression(at) ? at.name : at);
    if (!d || !inSource(d)) return undefined;
    if (isFn(d)) return d;
    const init = ts.isVariableDeclaration(d) && d.initializer ? strip(d.initializer) : undefined;
    if (init && isFn(init)) return init;
    // `forwardRef(function Button(.) { . })`.
    const wrapped = init && ts.isCallExpression(init) && ["forwardRef", "memo"].includes(nameOf(init.expression)) ? init.arguments[0] : undefined;
    return wrapped && isFn(wrapped) ? wrapped : undefined;
  }
  const componentOf = (element: ts.Node) => functionOf(opening(element)!.tagName);

  /** What only a caller gives, given since: set while a way is judged, for what was read before it was known. */
  let given: Env = new Map();
  const bound = (param: ts.Node, env: Env) => env.get(param) ?? given.get(param);
  /** `env`, with the parameters of `fn` given `values`, which are read in `at`. The same one for the same call. */
  const binds = new Map<Env, Map<ts.Node, Env>>();
  function bind(env: Env, fn: Fn, values: readonly ts.Node[], at: Env): Env {
    if (!values.length) return env;
    const known = binds.get(env) ?? binds.set(env, new Map()).get(env)!;
    const before = known.get(values[0]!);
    if (before) return before;
    const next: Env = new Map([...env, ...fn.parameters.flatMap((p, n): [ts.Node, At][] => (values[n] ? [[p, { node: values[n]!, env: at }]] : []))]);
    known.set(values[0]!, next);
    return next;
  }
  /** Whether a caller of the panel's can still say what a parameter is. What a list or a control gives the
   *  function it calls (`rows.map((row) => .)`) nobody can. */
  function mayBeGiven(param: ts.ParameterDeclaration): boolean {
    let at: ts.Node = param.parent;
    while (strip(at.parent) !== at.parent) at = at.parent;
    return !ts.isCallExpression(at.parent) || at.parent.expression === at || Boolean(functionOf(at.parent.expression)) || ["useCallback", "useMemo"].includes(nameOf(at.parent.expression));
  }

  /** The parameter a name is declared by, and the properties of it that it is. A `.rest` is the whole. */
  function parameterOf(d: ts.Node): { param: ts.ParameterDeclaration; path: string[] } | undefined {
    if (ts.isParameter(d)) return { param: d, path: [] };
    if (!ts.isBindingElement(d) || !ts.isObjectBindingPattern(d.parent)) return undefined;
    const over = parameterOf(d.parent.parent);
    return over && { param: over.param, path: d.dotDotDotToken ? over.path : [...over.path, nameOf(d.propertyName ?? d.name)] };
  }

  /** What an expression is made of, one step back: what a constant was set to, or a parameter given. "open" for a
   *  parameter nobody has given yet. Empty where the source does not say. A property of such a thing is empty as
   *  well, or with `whole` the thing itself: an answer's `state` comes from the answer. */
  function made({ node, env }: At, whole = false): At[] | "open" {
    const at = strip(node);
    if (ts.isConditionalExpression(at)) return [at.whenTrue, at.whenFalse].map((n) => ({ node: n, env }));
    if (either(at)) return [at.left, at.right].map((n) => ({ node: n, env }));
    if (ts.isPropertyAccessExpression(at)) return select({ node: at.expression, env }, at.name.text, whole);
    if (ts.isCallExpression(at)) {
      const fn = functionOf(at.expression);
      return fn && pathOf(fn) !== SOURCE ? returned(fn).map((n) => ({ node: n, env: bind(env, fn, at.arguments, env) })) : [];
    }
    if (!ts.isIdentifier(at)) return [];
    const d = declared(at);
    if (!d) return [];
    const from = parameterOf(d);
    if (from) {
      const value = bound(from.param, env);
      if (!value) return mayBeGiven(from.param) ? "open" : [];
      return from.path.reduce<At[] | "open">((all, name) => (all === "open" ? all : all.flatMap((one) => found(select(one, name, whole)))), [value]);
    }
    if (ts.isVariableDeclaration(d) && d.initializer) return [{ node: d.initializer, env }];
    if (ts.isBindingElement(d) && ts.isVariableDeclaration(d.parent.parent) && d.parent.parent.initializer) {
      const all = { node: d.parent.parent.initializer, env };
      return ts.isObjectBindingPattern(d.parent) && !d.dotDotDotToken ? select(all, nameOf(d.propertyName ?? d.name), whole) : [all];
    }
    return [];
  }
  const found = (all: At[] | "open") => (all === "open" ? [] : all);

  /** What a property of an object is, where the object is written in the source. */
  function select(of: At, name: string, whole = false, deep = 0): At[] | "open" {
    const at = strip(of.node);
    const element = opening(at);
    if (ts.isObjectLiteralExpression(at) || element) {
      const all = ts.isObjectLiteralExpression(at) ? at.properties : element!.attributes.properties;
      for (const p of [...all].reverse()) {
        if (ts.isSpreadAssignment(p) || ts.isJsxSpreadAttribute(p)) {
          const inner = select({ node: p.expression, env: of.env }, name, false, deep + 1);
          if (inner === "open" || inner.length) return inner;
        } else if (nameOf(p.name as ts.Node) === name) {
          if (ts.isShorthandPropertyAssignment(p)) return [{ node: p.name, env: of.env }];
          if ((ts.isPropertyAssignment(p) || ts.isJsxAttribute(p)) && p.initializer) return [{ node: p.initializer, env: of.env }];
          return [];
        }
      }
      return [];
    }
    const parts = deep > 12 ? [] : made(of, whole);
    if (parts === "open") return parts;
    return parts.length ? parts.flatMap((one) => found(select(one, name, whole, deep + 1))) : whole ? [of] : [];
  }
  /** What a function gives back, not what the ones inside it do. */
  function returned(fn: Fn): ts.Expression[] {
    if (!ts.isBlock(fn.body)) return [fn.body as ts.Expression];
    const out: ts.Expression[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isReturnStatement(node) && node.expression) out.push(node.expression);
      if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
    };
    visit(fn.body);
    return out;
  }

  /** The rows an expression names. One the server gives (`o.key`) is named by where the contract declares it. */
  function rowsOf(at: At, last: boolean, deep = 0): string[] | null {
    const node = strip(at.node);
    if (ts.isStringLiteralLike(node)) return node.text ? [node.text] : [];
    if (ts.isCallExpression(node) && nameOf(node.expression) === "seg") return rowsOf({ node: node.arguments[0]!, env: at.env }, last, deep + 1);
    const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
    const of = deep > 12 || ts.isCallExpression(node) ? [] : made(at);
    if (of === "open" && !last) return null;
    if (of !== "open" && of.length) {
      const all = of.map((one) => rowsOf(one, last, deep + 1));
      if (all.includes(null)) return null;
      const rows = [...new Set(all.flatMap((one) => one!))];
      // What is around it may say which one it is where nothing else does: `asked === "product_drop" ? . : .`.
      return type.isStringLiteral() && rows.some((row) => !/^[\w.]+$/.test(row)) ? [type.value] : rows;
    }
    const each = type.isUnion() ? type.types : [type];
    if (each.every((t) => t.isStringLiteral())) return each.map((t) => (t as ts.StringLiteralType).value).filter(Boolean);
    if (!ts.isPropertyAccessExpression(node)) return [node.getText()];
    let over: ts.Node | undefined = symbolAt(node.name)?.declarations?.[0]?.parent;
    while (over && !nameOf((over as ts.NamedDeclaration).name)) over = over.parent;
    return [`${nameOf((over as ts.NamedDeclaration | undefined)?.name)}.${node.name.text}`];
  }

  /** The rows whose answer an expression's value comes from. */
  function asked(from: At): Set<string> {
    const out = new Set<string>();
    const seen = new Map<Env, Set<ts.Node>>();
    const add = (at: At, deep: number): void => {
      const node = strip(at.node);
      const here = seen.get(at.env) ?? seen.set(at.env, new Set()).get(at.env)!;
      if (deep > 60 || here.has(node)) return;
      here.add(node);
      const on = (n: ts.Node, env = at.env) => add({ node: n, env }, deep + 1);
      const word = ts.isPropertyAccessExpression(node) ? node.name : node;
      for (const s of standIns) if (ts.isIdentifier(word) && isNamed(word, s.file, s.name)) s.rows.forEach((row) => out.add(row));
      if (ts.isCallExpression(node)) {
        const fn = functionOf(node.expression);
        const action = fn && pathOf(fn) === SOURCE && /^use/.test(nameIn(fn)) ? fn.parameters.findIndex((p) => nameOf(p.name) === "action") : -1;
        if (action >= 0) return void rowsOf({ node: node.arguments[action]!, env: at.env }, true)?.forEach((row) => out.add(row));
        if (fn) returned(fn).forEach((n) => on(n, bind(at.env, fn, node.arguments, at.env)));
        // A library's hook answers for itself: what a mutation is made with does not say whether it may be run.
        else if (/^use(?!Memo$|Callback$)[A-Z]/.test(nameOf(node.expression))) return;
        else node.arguments.forEach((n) => on(n));
        // What is called may be what answers: `mayOf(card)`, or a stand-in, by its name.
        return on(node.expression);
      }
      if (ts.isIdentifier(node)) setBehind(node, at.env).forEach((row) => out.add(row));
      if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) return found(made(at, true)).forEach((one) => add(one, deep + 1));
      if (isFn(node)) return returned(node).forEach((n) => on(n));
      ts.forEachChild(node, (n) => on(n));
    };
    add(from, 0);
    return out;
  }

  /** The conditions being read below: a state may be set under one on itself. */
  const reading = new Set<ts.Node>();
  /** The rows asked about wherever a state is set to anything but nothing, which its being set then says:
   *  `renaming`, where `setRenaming(true)` is only ever done by who may rename. */
  function setBehind(id: ts.Identifier, env: Env): string[] {
    const d = declared(id);
    if (!d || !ts.isBindingElement(d) || !ts.isArrayBindingPattern(d.parent) || d.parent.elements[0] !== d) return [];
    const set = d.parent.elements[1];
    if (!set || !ts.isBindingElement(set) || !ts.isIdentifier(set.name)) return [];
    const nothing = (n: ts.Node | undefined) => !n || n.kind === ts.SyntaxKind.FalseKeyword || n.kind === ts.SyntaxKind.NullKeyword || (ts.isStringLiteralLike(n) && !n.text);
    const ways: Set<string>[] = [];
    for (const use of uses(set.name)) {
      if (ts.isCallExpression(use.parent) && use.parent.expression === use && nothing(use.parent.arguments[0])) continue;
      const rows = new Set<string>();
      for (const c of allOver(use, env)) {
        if (reading.has(c.node)) continue;
        reading.add(c.node);
        asked(c).forEach((row) => rows.add(row));
        reading.delete(c.node);
      }
      ways.push(rows);
    }
    return ways.length ? [...ways[0]!].filter((row) => ways.every((way) => way.has(row))) : [];
  }

  /** The conditions `node` is under in what holds it, `up`. */
  function over(node: ts.Node, up: ts.Node, env: Env): At[] {
    if (ts.isIfStatement(up) && node !== up.expression) return [{ node: up.expression, env }];
    if (ts.isConditionalExpression(up) && node !== up.condition) return [{ node: up.condition, env }];
    if (either(up) && node === up.right) return [{ node: up.left, env }];
    if (ts.isObjectLiteralExpression(up)) return found(select({ node: up, env }, "enabled"));
    if (ts.isBlock(up) || ts.isCaseClause(up)) return up.statements.slice(0, up.statements.indexOf(node as ts.Statement)).flatMap((s) => (ts.isIfStatement(s) && leaves(s.thenStatement) ? [{ node: s.expression, env }] : []));
    if (ts.isJsxElement(up) && up.children.includes(node as ts.JsxChild)) {
      // What a component draws its children under (`<IfMay>`), with what this element gives it.
      const fn = componentOf(up);
      const inside = fn && prop(fn, "children");
      if (!fn || !inside) return [];
      const its = bind(env, fn, [up], env);
      return uses(inside.name).flatMap((use) => allOver(use, its, fn));
    }
    return [];
  }
  /** Those of everything that holds it, out to `end`. */
  function allOver(node: ts.Node, env: Env, end?: ts.Node): At[] {
    const all: At[] = [];
    for (let n = node; n !== end && n.parent; n = n.parent) all.push(...over(n, n.parent, env));
    return all;
  }

  /** The name a function knows the property of its nth parameter by, as a component knows a prop; `whole` where it
   *  takes the parameter as one. */
  function prop(fn: Fn, name: string | undefined, nth = 0): { name: ts.Identifier; whole: boolean } | undefined {
    const param = fn.parameters[nth];
    if (!param) return undefined;
    if (ts.isIdentifier(param.name)) return { name: param.name, whole: true };
    const element = ts.isObjectBindingPattern(param.name) ? param.name.elements.find((e) => !e.dotDotDotToken && nameOf(e.propertyName ?? e.name) === name) : undefined;
    return element && ts.isIdentifier(element.name) ? { name: element.name, whole: false } : undefined;
  }

  const findings: Written[] = [];
  /** Whether a way needs following no further, and what is said of it then. `markedReads` asks another question. */
  let settle = (way: Way): boolean => {
    given = way.env;
    const rows = way.rows(way.env, false);
    if (!rows?.length) return false;
    const answered = new Set(way.conditions.flatMap((c) => [...asked(c)]));
    if (!rows.every((row) => answered.has(row))) return false;
    findings.push({ rows, ...placeOf(way) });
    return true;
  };

  /** The outermost function with a name: the component or the hook. */
  function ownerOf(node: ts.Node): string {
    let owner = "";
    for (let n = node; n.parent; n = n.parent) if (isFn(n)) owner = nameIn(n) || owner;
    return owner;
  }
  function placeOf({ from, by }: Way) {
    const file = from.getSourceFile();
    return { where: `${ownerOf(from)}${by && ` ${by}`} (${pathOf(from)}:${file.getLineAndCharacterOfPosition(from.getStart(file)).line + 1})` };
  }
  const refuse = (way: Way, problem: string) => {
    given = way.env;
    findings.push({ rows: way.rows(way.env, true) ?? [], ...placeOf(way), problem });
  };

  /** Follows what does the write one step out. `path` is where in the value of `node` the function that does it is,
   *  and null where `node` does it by being run or drawn. */
  function step(node: ts.Node, path: string[] | null, before: Way, deep = 0): void {
    const up = node.parent;
    const way: Way = { ...before, conditions: [...before.conditions, ...over(node, up, before.env)] };
    if (settle(way)) return;
    if (deep > 150) return refuse(way, "is reached by a way too long to follow");
    const go = (next: ts.Node, on: string[] | null = path, more: Partial<Way> = {}) => step(next, on, { ...way, ...more }, deep + 1);

    if (isFn(up) && up.body === node) return path === null ? does(up, way, deep) : gives(up, path, way, deep);
    if (path === null) {
      const kept = way.drawn && ts.isVariableDeclaration(up) && ts.isIdentifier(up.name) ? up.name : way.drawn && assigns(up) && ts.isIdentifier(up.left) ? up.left : undefined;
      if (kept) return uses(kept).forEach((use) => go(use));
      return ts.isSourceFile(up) ? refuse(way, "runs as the page is loaded") : go(up);
    }

    if (ts.isReturnStatement(up)) {
      let fn: ts.Node = up;
      const conditions = [...way.conditions];
      for (; !isFn(fn); fn = fn.parent) conditions.push(...over(fn, fn.parent, way.env));
      return gives(fn, path, { ...way, conditions }, deep);
    }
    if ((!ts.isJsxExpression(up) && strip(up) !== up) || (ts.isConditionalExpression(up) && node !== up.condition) || (either(up) && node === up.right) || (ts.isJsxExpression(up) && !ts.isJsxAttribute(up.parent) && !path.length)) {
      // A function drawn as a child (`{(close) => .}`) is run where it stands.
      return ts.isJsxExpression(up) ? go(up, null, { drawn: true }) : go(up);
    }
    if (ts.isVariableDeclaration(up)) return named(up.name, path, way, deep);
    if (assigns(up) && node === up.right && ts.isIdentifier(up.left)) return uses(up.left).forEach((use) => go(use));
    if (ts.isPropertyAssignment(up)) return go(up.parent, [nameOf(up.name), ...path]);
    if (ts.isShorthandPropertyAssignment(up)) return go(up.parent, [up.name.text, ...path]);
    if (ts.isSpreadAssignment(up)) return go(up.parent);
    if (ts.isPropertyAccessExpression(up) && up.expression === node) {
      const name = up.name.text === "mutateAsync" ? "mutate" : up.name.text;
      return name === path[0] ? go(up, path.slice(1)) : undefined;
    }
    if (ts.isElementAccessExpression(up) && up.expression === node) return go(up, path.slice(1));
    if (ts.isJsxExpression(up) && ts.isJsxAttribute(up.parent)) return handed(up.parent.parent.parent, [nameOf(up.parent.name), ...path], way, deep);
    if (ts.isJsxSpreadAttribute(up)) return handed(up.parent.parent, path, way, deep);
    if (ts.isCallExpression(up)) {
      if (up.expression === node) return path.length ? undefined : go(up, null, { env: way.fn ? bind(way.env, way.fn, up.arguments, way.env) : way.env, fn: undefined, from: up });
      return passed(up, up.arguments.indexOf(node as ts.Expression), path, way, deep);
    }
    // Looked at, and not called: a condition, a comparison, what a hook watches for a change.
    if (ts.isIfStatement(up) || ts.isConditionalExpression(up) || ts.isBinaryExpression(up) || ts.isPrefixUnaryExpression(up) || ts.isTypeOfExpression(up) || ts.isExpressionStatement(up) || ts.isTypeQueryNode(up)) return undefined;
    if (ts.isArrayLiteralExpression(up) && ts.isCallExpression(up.parent) && /^use/.test(nameOf(up.parent.expression)) && up.parent.arguments.at(-1) === up) return undefined;
    return refuse(way, `cannot be followed past \`${up.getText().slice(0, 60)}\``);
  }

  /** A function that does the write: on to whoever calls it, or draws it. */
  function does(fn: Fn, way: Way, deep: number): void {
    const inside = way.within.at(-1);
    if (inside?.fn === fn) return step(inside.at, null, { ...way, within: way.within.slice(0, -1), from: way.from }, deep + 1);
    const variable = ts.isVariableDeclaration(fn.parent) ? fn.parent.name : undefined;
    const name = ts.isFunctionDeclaration(fn) ? fn.name : variable && ts.isIdentifier(variable) ? variable : undefined;
    if (name && /^[A-Z]/.test(name.text)) {
      const drawn = uses(name).filter((use) => opening(use.parent)?.tagName === use);
      // A page, which the router draws, or a component that is handed on.
      if (!drawn.length || uses(name).some((use) => !drawn.includes(use) && !ts.isJsxClosingElement(use.parent) && !ts.isTypeQueryNode(use.parent))) refuse(way, "is offered without the server's answer about it");
      return drawn.forEach((use) => {
        const element = ts.isJsxOpeningElement(use.parent) ? use.parent.parent : use.parent;
        step(element, null, { ...way, env: bind(way.env, fn, [element], way.env), drawn: true }, deep + 1);
      });
    }
    if (ts.isFunctionDeclaration(fn)) return fn.name && uses(fn.name).forEach((use) => step(use, [], { ...way, fn }, deep + 1));
    return step(fn, [], { ...way, fn }, deep + 1);
  }

  /** A function that gives back what does the write: on to what each of its callers does with it. */
  function gives(fn: Fn, path: string[], way: Way, deep: number): void {
    const inside = way.within.at(-1);
    if (inside?.fn === fn) return step(inside.at, path, { ...way, within: way.within.slice(0, -1) }, deep + 1);
    const variable = ts.isVariableDeclaration(fn.parent) ? fn.parent.name : undefined;
    const name = ts.isFunctionDeclaration(fn) ? fn.name : variable && ts.isIdentifier(variable) ? variable : undefined;
    if (!name) return refuse(way, "is given back by a function with no name");
    for (const use of uses(name)) if (ts.isCallExpression(use.parent) && use.parent.expression === use) step(use.parent, path, { ...way, env: bind(way.env, fn, use.parent.arguments, way.env) }, deep + 1);
  }

  /** On to each use of a variable, or of the part of it that is taken out. */
  function named(name: ts.BindingName, path: string[], way: Way, deep: number): void {
    if (ts.isIdentifier(name)) return uses(name).forEach((use) => step(use, path, way, deep + 1));
    for (const e of name.elements) if (ts.isBindingElement(e) && (e.dotDotDotToken || nameOf(e.propertyName ?? e.name) === path[0])) named(e.name, e.dotDotDotToken ? path : path.slice(1), way, deep);
  }

  /** Given to a call: into the panel's own function, and through the library's. */
  function passed(call: ts.CallExpression, nth: number, path: string[], way: Way, deep: number): void {
    const fn = functionOf(call.expression);
    const called = nameOf(call.expression);
    if (fn) return into(fn, call, nth, path, bind(way.env, fn, call.arguments, way.env), way, deep);
    if (called === "useMutation" && path[0] === "mutationFn") return step(call, ["mutate", ...path.slice(1)], way, deep + 1);
    if (called === "useCallback" || called === "useMemo") return step(call, path, way, deep + 1);
    // An effect, a timer, a promise, a list: what it is given runs where it stands.
    return step(call, null, way, deep + 1);
  }

  /** Given to an element: into the panel's own component, or a handler of a control. */
  function handed(element: ts.JsxOpeningLikeElement, path: string[], way: Way, deep: number): void {
    const at = ts.isJsxOpeningElement(element) ? element.parent : element;
    const fn = functionOf(element.tagName);
    if (fn && prop(fn, path[0])) return into(fn, at, 0, path, bind(way.env, fn, [at], way.env), way, deep);
    // The control it is on may be off: `disabled`, or what `useReason` puts in the place of its press.
    const off = element.attributes.properties.flatMap((p): At[] => {
      if (ts.isJsxAttribute(p)) return nameOf(p.name) === "disabled" && p.initializer ? [{ node: p.initializer, env: way.env }] : [];
      const reason = ts.isPropertyAccessExpression(p.expression) ? found(made({ node: p.expression.expression, env: way.env })) : [];
      return reason.some(({ node }) => isNamed((strip(node) as ts.CallExpression).expression ?? node, "src/ui/useReason.tsx", "useReason")) ? [{ node: (strip(reason[0]!.node) as ts.CallExpression).arguments[0]!, env: way.env }] : [];
    });
    return step(at, null, { ...way, conditions: [...way.conditions, ...off], drawn: true, by: path[0] ?? "" }, deep + 1);
  }

  function into(fn: Fn, at: ts.Node, nth: number, path: string[], env: Env, way: Way, deep: number): void {
    const inside = prop(fn, path[0], nth);
    if (!inside || way.within.some((w) => w.fn === fn)) return refuse(way, `cannot be followed into \`${at.getText().slice(0, 60)}\``);
    for (const use of uses(inside.name)) step(use, inside.whole ? path : path.slice(1), { ...way, env, within: [...way.within, { fn, at }] }, deep + 1);
  }

  /** Every call and object of the source, once. */
  function each(look: (node: ts.Node) => void) {
    for (const file of files) {
      const visit = (node: ts.Node): void => {
        look(node);
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
  }
  const start = (node: ts.Node, rows: Way["rows"]) => {
    const way: Way = { rows, conditions: [], env: new Map(), within: [], from: node, by: "", drawn: false };
    const before = findings.length;
    step(node, null, way);
    if (findings.length === before) refuse(way, "is called from nowhere this can follow");
  };
  const isCallOf = (node: ts.Node, file: string, name: string): node is ts.CallExpression => ts.isCallExpression(node) && isNamed(ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression, file, name);
  const isIn = (node: ts.Node, name: string) => {
    for (let n = node; n.parent; n = n.parent) if (ts.isFunctionDeclaration(n)) return n.name?.text === name;
    return false;
  };
  /** `act(name, params, { reads: true })`. */
  const isMarked = (call: ts.CallExpression) => {
    const how = call.arguments[2] && strip(call.arguments[2]);
    return Boolean(how && ts.isObjectLiteralExpression(how) && how.properties.some((p) => ts.isPropertyAssignment(p) && nameOf(p.name) === "reads" && p.initializer.kind === ts.SyntaxKind.TrueKeyword));
  };

  /** The address a write is sent to, as the table names it, and what fills its last part. */
  function routeOf(address: ts.Node | undefined): { route: string; tail?: ts.Expression } {
    const at = address && strip(address);
    if (at && ts.isStringLiteralLike(at)) return { route: at.text };
    if (!at || !ts.isTemplateExpression(at)) return { route: at?.getText() ?? "" };
    return { route: (at.head.text + at.templateSpans.map((s) => `{}${s.literal.text}`).join("")).split("?")[0]!, tail: at.templateSpans.at(-1)!.expression };
  }
  const sentTo = new Set<string>();
  function send(call: ts.CallExpression, body?: ts.Node) {
    const { route, tail } = routeOf(call.arguments[0]);
    const row = ROUTES[route];
    sentTo.add(route);
    start(call, (env, last) => {
      if (!row) return last ? [`an address no row is known for, ${route}`] : null;
      if (Array.isArray(row)) return row;
      if ("last" in row) return rowsOf({ node: tail!, env }, last)?.map((verb) => row.last + verb) ?? null;
      const names = found(body ? select({ node: body, env }, row.body) : []).map((one) => rowsOf(one, last));
      return names.length && !names.includes(null) ? names.flatMap((one) => one!) : last ? [`${route} without ${row.body}`] : null;
    });
  }

  /** What a call writes, if it does, followed from there. */
  function write(node: ts.CallExpression): void {
    const file = pathOf(node);
    const called = nameOf(ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression);
    const [first, second] = node.arguments;
    if (isCallOf(node, "src/api/actions.ts", "act")) return isMarked(node) && !READS_BY_NAME_ALONE.includes(nameOf(first)) ? undefined : start(node, (env, last) => rowsOf({ node: first!, env }, last));
    // Without `about` a `post` says that it only reads (`http.ts`). Nothing could hold that, so it is a write too.
    if (isCallOf(node, "src/api/http.ts", "post")) return isIn(node, "act") ? undefined : send(node, second);
    if (called === "sendBeacon") return send(node);
    if (called === "fetch" && file !== "src/api/http.ts") {
      const how = second && strip(second);
      const method = how && ts.isObjectLiteralExpression(how) ? how.properties.find((p) => nameOf(p.name as ts.Node) === "method") : how;
      return method && !(ts.isPropertyAssignment(method) && nameOf(method.initializer) === "GET") ? send(node) : undefined;
    }
    if (called === "stringify" && first && ts.isObjectLiteralExpression(first)) {
      const kind = first.properties.find((p) => nameOf(p.name as ts.Node) === "kind");
      const said = kind && ts.isPropertyAssignment(kind) ? nameOf(kind.initializer) : "";
      if (said && !SOCKET_READS.includes(said)) start(node, () => [said === "say" ? "product_say" : `a frame no row is known for, ${said}`]);
    }
  }

  return {
    /** Every way to every write, and whether it is behind the answer. */
    writes(): Written[] {
      findings.length = 0;
      each((node) => ts.isCallExpression(node) && write(node));
      return [...new Map(findings.map((w) => [`${w.where}|${w.rows.join()}|${w.problem}`, w])).values()];
    },
    /** The addresses the source writes to, once `writes` has read it. */
    routes: () => [...sentTo].sort(),
    /** The rows the source says only read, which the core has to say too. */
    markedReads(): string[] {
      const rows = new Set<string>();
      const judge = settle;
      settle = (way) => {
        given = way.env;
        const names = way.rows(way.env, false);
        names?.forEach((row) => rows.add(row));
        return Boolean(names?.length);
      };
      each((node) => isCallOf(node, "src/api/actions.ts", "act") && isMarked(node) && start(node, (env, last) => rowsOf({ node: node.arguments[0]!, env }, last)));
      settle = judge;
      return [...rows].sort();
    },
    /** Who says "allowed" without `useMay`: `{ state: "allowed" }`, by the function it is written in. */
    ownAnswers(): string[] {
      const all = new Set<string>();
      each((node) => {
        if (!ts.isPropertyAssignment(node) || nameOf(node.name) !== "state" || nameOf(node.initializer) !== "allowed" || pathOf(node) === SOURCE) return;
        all.add(`${pathOf(node)} ${ownerOf(node)}`);
      });
      return [...all].sort();
    },
  };
}