// @vitest-environment node
// BeeverForge/beeverforge-panel#226: no audio leaves the person's computer. `src/ui/speech.ts` holds that for the
// recogniser it starts (`src/ui/Dictate.test.tsx`), and this holds that there is no other: a second way to a
// microphone, or to a recogniser, would be behind none of it. The source is read as it is parsed, so a comment that
// names one is no way to it, and one reached through a string is.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { screens } from "./one-language.ts";

/** What gives a page a recogniser, or the sound of a microphone. */
const WAYS = ["SpeechRecognition", "webkitSpeechRecognition", "getUserMedia", "webkitGetUserMedia", "mediaDevices", "MediaRecorder"];
const HOME = "src/ui/speech.ts";

function waysIn(path: string, source = readFileSync(path, "utf8")): string[] {
  const found = new Set<string>();
  const visit = (node: ts.Node) => {
    if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && WAYS.includes(node.text)) found.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return [...found].sort();
}

describe("the ways to a microphone", () => {
  it("are one recogniser, without a vendor's prefix, named in one file", () => {
    const all = screens().map((path) => [path, waysIn(path)] as const);
    expect(all.filter(([, ways]) => ways.length)).toEqual([[HOME, ["SpeechRecognition"]]]);
  });

  it.each([
    ["by its name", "const it = new webkitSpeechRecognition();", ["webkitSpeechRecognition"]],
    ["through a string", 'const it = window["webkitSpeechRecognition" as never];', ["webkitSpeechRecognition"]],
    ["as the sound itself", "navigator.mediaDevices.getUserMedia({ audio: true });", ["getUserMedia", "mediaDevices"]],
  ])("are seen %s", (_, source, ways) => {
    expect(waysIn("src/x.ts", source)).toEqual(ways);
  });

  it("are not what a comment says", () => {
    expect(waysIn("src/x.ts", "// SpeechRecognition sends the audio away\nexport const a = 1;")).toEqual([]);
  });
});
