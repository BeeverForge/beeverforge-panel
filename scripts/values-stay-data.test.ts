// @vitest-environment node
// BeeverForge/beeverforge-panel#14: a value the server sends stays data. The core's
// tests/test_a_hostile_value_stays_data.py keeps a ratchet of the sites where `panel.html` made markup
// from a string, held empty; this holds the panel's screens to the same empty list.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scan } from "./values-stay-data.ts";

/** Everything the panel ships: not its tests, their helpers, or the types generated from the contract. */
const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((path) => `src/${path.replaceAll("\\", "/")}`)
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) && !/^src\/(testing|api\/generated)\//.test(path));

const found = (source: string) => scan("example.tsx", source).map((f) => f.what);

describe("the panel's screens", () => {
  it("are what the check reads", () => {
    expect(sources).toEqual(expect.arrayContaining(["src/ui/Markdown.tsx", "src/features/floor/Cabinet.tsx"]));
    expect(sources.length).toBeGreaterThan(50);
  });

  it("make no markup and no code from a string", () => {
    const sites = sources.flatMap((path) => scan(path, readFileSync(path, "utf8")).map((f) => `${path}:${f.line} ${f.what}`));
    expect(sites).toEqual([]);
  });
});

describe("the check", () => {
  it.each([
    ["HTML handed to React", `const A = ({ t }) => <p dangerouslySetInnerHTML={{ __html: t }} />;`, "dangerouslySetInnerHTML"],
    ["a handler written as text", `const A = () => <button onClick="go()" />;`, "a handler written as text (onClick)"],
    ["a handler made of a template", "const A = ({ id }) => <button onClick={`open(${id})`} />;", "a handler written as text (onClick)"],
    ["an element's HTML written", `el.innerHTML = title;`, "innerHTML"],
    ["an element replaced by HTML", `el.outerHTML = "<b>" + title + "</b>";`, "outerHTML"],
    ["HTML inserted", `el.insertAdjacentHTML("beforeend", row);`, "insertAdjacentHTML"],
    ["a string run", `eval(code);`, "eval"],
    ["a function made of a string", `const f = new Function("x", body);`, "Function"],
    ["a timer given a string", `setTimeout("tick()", 10);`, "setTimeout"],
    ["the document written", `document.write(html);`, "document.write"],
  ])("refuses %s", (_name, source, said) => {
    expect(found(source).join("\n")).toContain(said);
  });

  it.each([
    ["a value drawn as text", `const A = ({ t }) => <p title={t}>{t}</p>;`],
    ["a handler that is a function", `const A = () => <button onClick={() => go()} />;`],
    ["an element's HTML read", `const html = el.innerHTML;`],
    ["a timer given a function", `setTimeout(() => tick(), 10);`],
    ["a comment that names them", `// el.innerHTML = t; eval(code)\nconst a = 1;`],
  ])("allows %s", (_name, source) => {
    expect(found(source)).toEqual([]);
  });
});
