// @vitest-environment node
// BeeverForge/beeverforge-panel#340: every write of the panel's source is behind the server's answer about it.
// The rule, and what it cannot see, is at the head of `may-guard.ts`. The same rule on the screen, control by
// control, is `e2e/stage/read-only.spec.ts`.
import type ts from "typescript";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { OWN_ANSWERS, ROUTES, STAND_INS, reader, sourceOf, type Written } from "./may-guard.ts";

/** The compiler reads the whole source once, and once more with the fixtures. A test that follows every write
 *  again takes seconds too: over five of them on CI's machines, which is all that a test has by default. */
const COMPILING_MS = 60_000;
vi.setConfig({ testTimeout: COMPILING_MS, hookTimeout: COMPILING_MS });

let source: ts.Program;
let writes: Written[];
const refused = (all: Written[]) => all.filter((w) => w.problem).map((w) => `${w.rows.join("+")}: ${w.where} ${w.problem}`);

beforeAll(() => {
  source = sourceOf();
  writes = reader(source).writes();
});

describe("the panel's writes", () => {
  it("are what the guard reads: the acts, the routes of their own, the socket, by button, form, key, drop and switch", () => {
    const rows = new Set(writes.flatMap((w) => w.rows));
    for (const row of ["card_move", "card_create", "pr_merge", "stop", "resume", "skip", "approve_prod", "enable", "scan", "preview_start", "ask", "project_add", "product_say", "product_drop"]) expect(rows, row).toContain(row);
    expect(rows.size).toBeGreaterThan(30);
  });

  it("are each behind the server's answer about the row they run", () => {
    expect(refused(writes), "a write no `useMay` of that action decides: offer it only where the answer is \"allowed\"").toEqual([]);
  });
});

describe("what is decided by something other than `useMay`", () => {
  // Read once without all of a stand-in's rows, and not once for each: every row it is needed for is refused then.
  it.each(STAND_INS)("$name is still what decides each of its rows", ({ name, rows }) => {
    const now = refused(reader(source, STAND_INS.filter((s) => s.name !== name)).writes());
    const unneeded = rows.filter((row) => !now.some((said) => said.startsWith(`${row}:`)));
    expect(unneeded, `these no longer need ${name}: take them off \`STAND_INS\``).toEqual([]);
  });

  it("is said \"allowed\" by those named, and by nobody else", () => {
    expect(reader(source).ownAnswers(), "only the server says \"allowed\"; one that no longer does goes from `OWN_ANSWERS`").toEqual(OWN_ANSWERS.map(({ file, name }) => `${file} ${name}`).sort());
  });


  it("is not kept for an address nothing is written to any more", () => {
    const guard = reader(source);
    guard.writes();
    expect(guard.routes()).toEqual(Object.keys(ROUTES).sort());
  });
});

const HEAD = `
import { useState, type KeyboardEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { act, setPickup } from "./api/actions";
import { post } from "./api/http";
import { useAllowed, useMay } from "./api/useMay";
export const uses = [useState, useMutation, act, setPickup, post, useAllowed, useMay];
export type Key = KeyboardEvent;
const move = () => act("card_move", { project: "p" });
`;

/** What the fixtures of a question that waits need beside it. */
const EACH = `import { useMayOfEach } from "./api/useMay"; import { answerQuestion } from "./api/actions"; import type { PendingQuestion } from "./api/types";`;

/** Each a file of its own beside the panel's, which nothing draws: what it writes is refused unless it asks. */
const REFUSED: Record<string, { code: string; says: string[] }> = {
  "a question asked about by another row than the one it names": {
    code: `${EACH}
      const rowOf = (q: PendingQuestion) => (q.token ? "ask" : "product_answer");
      export function Fixture({ all }: { all: PendingQuestion[] }) {
        const may = useMayOfEach("p", rowOf, () => "", all);
        return all.map((q) => may(q).state === "allowed" && <button key={q.token} onClick={() => void answerQuestion("p", "t", "approve")}>Yes</button>);
      }`,
    says: ["PendingQuestion.action"],
  },
  "a write with no `useMay`": {
    code: `export function Fixture() { return <button onClick={() => void move()}>Move</button>; }`,
    says: ["card_move"],
  },
  "one that asks about another action": {
    code: `export function Fixture() { const may = useAllowed("p", "card_edit"); return may && <button onClick={() => void move()}>Move</button>; }`,
    says: ["card_move"],
  },
  "one that asks, and does not go by the answer": {
    code: `export function Fixture() { const may = useMay("p", "card_move"); return <button title={may.state} onClick={() => void move()}>Move</button>; }`,
    says: ["card_move"],
  },
  "a key that does what only the button asks about": {
    code: `export function Fixture() {
      const may = useAllowed("p", "card_move");
      const onKeyDown = (e: Key) => { if (e.key === "m") void move(); };
      return <div role="presentation" onKeyDown={onKeyDown}>{may && <button onClick={() => void move()}>Move</button>}</div>;
    }`,
    says: ["card_move onKeyDown"],
  },
  "a key the whole window listens to": {
    code: `export function Fixture() { const may = useAllowed("p", "card_move"); window.addEventListener("keydown", () => void move()); return may ? "yes" : "no"; }`,
    says: ["card_move"],
  },
  "one whose `useMay` is only in a comment": {
    code: `export function Fixture() {
      // const may = useAllowed("p", "card_move");
      return /* may && */ <button onClick={() => void move()}>Move</button>;
    }`,
    says: ["card_move"],
  },
  "a helper of `actions.ts`, held by a hook": {
    code: `function useIt() { return useMutation({ mutationFn: (on: boolean) => setPickup("p", on) }); }
      export function Fixture() { const it = useIt(); return <button onClick={() => it.mutate(true)}>On</button>; }`,
    says: ["enable"],
  },
  "one handed down to a control of another component": {
    code: `function Row({ onMove }: { onMove: () => void }) { return <button onClick={onMove}>Move</button>; }
      export function Fixture() { return <Row onMove={() => void move()} />; }`,
    says: ["card_move"],
  },
  "one of two rows, where the other is asked about": {
    code: `export function Fixture() {
      const may = useAllowed("p", "card_close");
      const end = useMutation({ mutationFn: (row: "card_close" | "card_remove") => act(row, {}) });
      return may && <><button onClick={() => end.mutate("card_close")}>Close</button><button onClick={() => end.mutate("card_remove")}>Remove</button></>;
    }`,
    says: ["card_remove"],
  },
  "a state that is set without asking": {
    code: `export function Fixture() {
      const [asking, setAsking] = useState(false);
      return asking ? <button onClick={() => void move()}>Yes</button> : <button onClick={() => setAsking(true)}>Move</button>;
    }`,
    says: ["card_move"],
  },
  "an address no row is known for": {
    code: `export function Fixture() { const may = useAllowed("p", "scan"); return may && <button onClick={() => void post("/api/projects/p/rounds", {})}>Rounds</button>; }`,
    says: ["an address no row is known for"],
  },
  "what is said on the socket": {
    code: `export function Fixture({ socket }: { socket: WebSocket }) { return <button onClick={() => socket.send(JSON.stringify({ kind: "say", text: "hello" }))}>Send</button>; }`,
    says: ["product_say"],
  },
};

const ALLOWED: Record<string, string> = {
  "a control drawn on the answer": `export function Fixture() { const may = useAllowed("p", "card_move"); return may && <button onClick={() => void move()}>Move</button>; }`,
  "nothing drawn before the answer": `export function Fixture() { const may = useMay("p", "card_move"); if (may.state !== "allowed") return null; return <button onClick={() => void move()}>Move</button>; }`,
  "a control that is off": `export function Fixture() { const may = useAllowed("p", "card_move"); return <button disabled={!may} onClick={() => void move()}>Move</button>; }`,
  "a key that asks": `export function Fixture() { const may = useAllowed("p", "card_move"); return <div role="presentation" onKeyDown={(e) => { if (may && e.key === "m") void move(); }} />; }`,
  "the answer handed down with the write": `function Row({ may, onMove }: { may: boolean; onMove: () => void }) { return may && <button onClick={onMove}>Move</button>; }
    export function Fixture() { const may = useAllowed("p", "card_move"); return <Row may={may} onMove={() => void move()} />; }`,
  "a question asked about by the row it names, or by another where it names none": `${EACH}
    const rowOf = (q: PendingQuestion) => q.action || (q.token ? "ask" : "product_answer");
    export function Fixture({ all }: { all: PendingQuestion[] }) {
      const may = useMayOfEach("p", rowOf, () => "", all);
      return all.map((q) => may(q).state === "allowed" && <button key={q.token} onClick={() => void answerQuestion("p", "t", "approve")}>Yes</button>);
    }`,
  "a question that only who may can open": `export function Fixture() {
      const may = useAllowed("p", "card_move");
      const [asking, setAsking] = useState(false);
      return asking ? <button onClick={() => void move()}>Yes</button> : may && <button onClick={() => setAsking(true)}>Move</button>;
    }`,
  "a row that only reads": `export function Fixture() { return <button onClick={() => void act("product_status", {}, { reads: true })}>Read</button>; }`,
  "a write in a comment alone": `// act("card_move", {})
    export function Fixture() { return <p>move</p>; }`,
  "what the socket only reads": `export function Fixture({ socket }: { socket: WebSocket }) { return <button onClick={() => socket.send(JSON.stringify({ kind: "earlier", before: "1" }))}>Earlier</button>; }`,
};

describe("the guard", () => {
  const cases = [...Object.entries(REFUSED).map(([name, { code, says }]) => ({ name, code, says })), ...Object.entries(ALLOWED).map(([name, code]) => ({ name, code, says: [] as string[] }))];
  // `move` of the head is a write nobody offers in the fixtures that do not call it.
  const files = cases.map(({ code }, n) => [`src/n${n}.fixture.tsx`, `${code.includes("move()") ? HEAD : HEAD.replace(/const move = .*\n/, "")}${code}`] as const);
  let said: string[];

  beforeAll(() => {
    said = refused(reader(sourceOf(Object.fromEntries(files), source)).writes()).filter((one) => one.includes(".fixture.tsx"));
  });

  it.each(cases.map((c, n) => ({ ...c, file: files[n]![0] })))("$name", ({ file, says }) => {
    const here = said.filter((one) => one.includes(`(${file}:`));
    expect(here).toHaveLength(says.length);
    says.forEach((words, n) => words.split(" onKey").forEach((part, i) => expect(here[n]).toContain(i ? `onKey${part}` : part)));
  });
});
