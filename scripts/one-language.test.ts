// @vitest-environment node
// BeeverForge/beeverforge-panel#14: every word the panel shows a person is English, held with the
// Portuguese words the core's guard holds `panel.html` to (`tests/test_the_panel_speaks_one_language.py`),
// read from it as `contract/core-ref` has it. Each claim about an absence has its positive twin, as in
// the core: a reader that read nothing would pass over an empty page for ever.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { coreWords, detector, findings, said, screens } from "./one-language.ts";

const words = coreWords();
const pt = detector(words);
const found = (source: string, path = "src/x.tsx") => findings(path, source, pt).map((f) => f.word);

describe("the core's word list", () => {
  it("is read from its guard, both of its classes", () => {
    // A function word a Portuguese sentence cannot avoid, and a content word a two-word label is
    // made of: `custo total` holds no function word, which is how the reported dashboard got past
    // the first version of the core's guard.
    expect(words).toEqual(expect.arrayContaining(["não", "para", "custo", "projeto"]));
    expect(words.length).toBeGreaterThan(50);
  });

  it("holds a word the core adds, from the next pull", () => {
    const copy = readFileSync("contract/names/test_the_panel_speaks_one_language.py", "utf8");
    const grown = coreWords(() => copy.replace('"histórico",', '"histórico", "painel",'));
    expect(findings("src/x.tsx", "const A = () => <h1>O painel</h1>;", detector(grown)).map((f) => f.word)).toEqual(["painel"]);
    expect(found("const A = () => <h1>O painel</h1>;")).toEqual([]);
  });

  it("fails by name when the guard stops defining it", () => {
    expect(() => coreWords(() => "WORDS = []\n")).toThrow(/no longer defines PT_WORDS/);
  });
});

describe("the panel's screens", () => {
  const sources = screens().map((path) => ({ path, source: readFileSync(path, "utf8") }));

  it("are what the check reads, every string and screen text of them", () => {
    expect(sources.map((s) => s.path)).toEqual(expect.arrayContaining(["src/app/Shell.tsx", "src/features/costs/CostsPage.tsx"]));
    expect(sources.map((s) => s.path).filter((p) => p.includes(".test."))).toEqual([]);
    const text = sources.flatMap(({ path, source }) => said(path, source).map((s) => s.text));
    expect(text.length).toBeGreaterThan(500);
    // Landmarks the panel itself owns, the cost dashboard's among them: it was the reported surface.
    for (const landmark of ["Production lines", "Sign out", "with the map", "per task"]) expect(text, landmark).toContain(landmark);
  });

  it("show no Portuguese", () => {
    const offenders = sources.flatMap(({ path, source }) => findings(path, source, pt)).map((f) => `${f.path}:${f.line} [${f.word}] ${f.text}`);
    expect(offenders).toEqual([]);
  });
});

describe("the check", () => {
  it.each([
    ["a screen's label", `const A = () => <dt>custo total</dt>;`, ["custo"]],
    ["a toast", `toast("não consegui");`, ["não"]],
    ["an option", `const o = <option value="">todos</option>;`, ["todos"]],
    ["a template's piece", "const t = `${n} tarefas`;", ["tarefas"]],
    ["in any case", `const t = "Custo";`, ["Custo"]],
  ])("refuses %s", (_name, source, said) => {
    expect(found(source)).toEqual(said);
  });

  it.each([
    ["an English screen", `const A = () => <dt>total cost</dt>;`],
    ["a word inside an identifier-like token", `const a = "data-since"; const b = "com-link"; const c = "sem_x";`],
    ["a web address", `const u = "https://dev.azure.com/acme/_git/repo";`],
    ["a host name", `const h = "github.com";`],
    ["a comment, which may quote the product owner", `// o custo esta todo em portugues\nconst a = 1;`],
    ["a module's name", `import x from "./para";`],
    ["an identifier", `const custo = 1;`],
  ])("allows %s", (_name, source) => {
    expect(found(source)).toEqual([]);
  });

  it("still reads the prose beside an address", () => {
    expect(found(`const t = "com mapa";`)).toEqual(["com", "mapa"]);
  });
});
