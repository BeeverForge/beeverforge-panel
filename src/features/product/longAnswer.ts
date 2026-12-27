// Where a long answer is cut (#225, decision 6): between two blocks of it, a paragraph or an item of a
// list, never inside one, at the place nearest to ABOUT words. It is read from the text as it was
// written, line by line, so that what is shown is a part of the answer and not a rewriting of it.

/** Words an answer is shown whole up to, and about how many a cut one shows. To be tuned on real answers. */
export const ABOUT = 120;
/** Fewer words than this are not worth a click: the answer is shown whole. */
export const WORTH_HIDING = 20;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ITEM = /^(?:[-*+]|\d{1,9}[.)])\s+/;
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;
/** Where a link written `[words][1]` points. Drawn nowhere, and needed wherever the link is. */
const DEFINITION = /^ {0,3}\[[^\]]+\]:\s*\S/;

/** The words a reader reads: not a bullet, a number of a list, a rule or a table's bars. */
const words = (line: string) => (DEFINITION.test(line) ? 0 : (line.replace(ITEM, "").match(/\S*[\p{L}\p{N}]\S*/gu)?.length ?? 0));

export interface Cut {
  /** The part shown while the answer is closed. */
  head: string;
  /** How many words are left out of it. */
  left: number;
}

/** The answer's first part and how much is left, or null for one that is shown whole. */
export function cutAnswer(text: string): Cut | null {
  const lines = text.split("\n");
  const total = lines.reduce((n, line) => n + words(line), 0);
  if (total <= ABOUT) return null;

  let best: { at: number; before: number } | null = null;
  let before = 0;
  let fence = "";
  let inList = false;
  let blank = true;
  let last = "";
  lines.forEach((line, i) => {
    const mark = FENCE.exec(line)?.[1] ?? "";
    if (!fence && line.trim()) {
      const item = ITEM.test(line);
      // A line set in from the margin goes on with the block above it, as an item's second paragraph does.
      const starts = !/^\s/.test(line) && (blank || (item && inList));
      // Nothing is cut under what leads into it: a heading, or "Two things are left:".
      const leadsIn = HEADING.test(last) || /:\W*$/.test(last);
      if (starts && before && !leadsIn && total - before >= WORTH_HIDING && (!best || Math.abs(before - ABOUT) < Math.abs(best.before - ABOUT))) best = { at: i, before };
      if (item) inList = true;
      else if (starts) inList = false;
    }
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = "";
    }
    before += words(line);
    blank = !line.trim();
    if (!blank) last = line;
  });
  // TypeScript does not follow an assignment made inside the callback.
  const cut = best as { at: number; before: number } | null;
  if (!cut) return null;
  const pointed = lines.slice(cut.at).filter((line) => DEFINITION.test(line));
  const head = lines.slice(0, cut.at).join("\n").trimEnd();
  return { head: pointed.length ? `${head}\n\n${pointed.join("\n")}` : head, left: total - cut.before };
}
