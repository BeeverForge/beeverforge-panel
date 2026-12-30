// The server's sentences, for people who cannot run a command on the server (`shell_remedy`, #364): the clause that
// names one gives way to the deployment's own sentence. THE REASON STAYS, for it is what they have to tell whoever can.
//
// THE SERVER DOES NOT SAY WHICH WORDS ARE A COMMAND, so they are told by how it writes one: in `backticks` with the
// program first, or bare and with an option (`docker compose up -d`). Only the programs an operator runs on the server
// count. What a PROJECT runs (`npm test`, `make check`) is evidence of a gate, and no remedy.
//
// Never asked of what people and agents write: a card, a question, a review, a log. They are read to decide by.
//
// EVERY EXPRESSION HERE READS A TEXT IN A TIME THAT GROWS WITH ITS LENGTH, whatever the text: it is the server's, it can
// quote anything, and it is read on the page's own thread. No two ways to match one character, and no run read again
// from each of its places. `commands.test.ts` times them.
const PROGRAM = "(?:beeverforge|docker|git|gh|pip|az|sudo|chmod|chown|chgrp|mv|temporal)";
const COMMAND = new RegExp(`\`(?:\\w+=[^\\s\`]* )*${PROGRAM} [^\`]|\\b${PROGRAM}(?: [a-z][\\w-]*){0,3} --?[a-zA-Z]`);

/** From a backtick to the next, which closes it. One that follows a space or a bracket and has a word after it opens a
 *  quotation of its own, so the one before it was never closed. */
const QUOTED = /`(?:[^`]*[^`\s(])?`|`[^`]*`(?!\S)/g;
const BRACKETED = /\([^()]*\)/g;
/** What ends a clause: the end of a sentence, a semicolon, a dash or a line. */
const END = /[.!?;]\s+| — |\n+/g;

/** Where each clause of `text` begins and ends, and where what ended it is over. Nothing ends one from inside a
 *  quotation or a bracket. One that is never closed holds nothing: it is a character like any other. */
function clauses(text: string) {
  const hidden = (part: string) => "x".repeat(part.length);
  const open = text.replace(QUOTED, hidden).replace(BRACKETED, hidden);
  const found: { from: number; to: number; next: number }[] = [];
  let from = 0;
  for (const { 0: end, index: to } of open.matchAll(END)) {
    found.push({ from, to, next: to + end.length });
    from = to + end.length;
  }
  return [...found, { from, to: text.length, next: text.length }];
}

/** `text` as a sentence that ends: without what joined it to the next, and with a stop. */
function ended(text: string): string {
  let to = text.length;
  while (to > 0 && /[\s;:,—]/.test(text.charAt(to - 1))) to--;
  return text.slice(0, to) + (to === 0 || /[.!?…]/.test(text.charAt(to - 1)) ? "" : ".");
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** `text` with `instead`, once, where it named commands; or with nothing there, for `instead` "". */
export function withoutCommands(text: string, instead: string): string {
  if (!COMMAND.test(text)) return text;
  const said: string[] = [];
  let stands = 0;
  let gone = false;
  for (const { from, to, next } of clauses(text)) {
    if (!COMMAND.test(text.slice(from, to))) continue;
    const before = ended(text.slice(stands, from));
    said.push(...(gone ? [capital(before)] : [before, capital(instead)]));
    stands = next;
    gone = true;
  }
  if (!gone) return text;
  said.push(capital(text.slice(stands).trim()));
  const all = said.filter(Boolean);
  return all.map((sentence, i) => (i < all.length - 1 ? ended(sentence) : sentence)).join(" ").trim();
}
