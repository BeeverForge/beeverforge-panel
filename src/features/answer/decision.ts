// What a parked decision's facts are made of, apart from how they are drawn (`DecisionFacts`): which
// copy of the decision is read, whether the tech lead's take is in it, and where a long context is
// folded. Kept out of the component's file, as `gate.ts` is, so a hot reload of the component does
// not drop the state of the page.
import type { Decision, DecisionAdvice, EngineJob, InboxItem } from "../../api/types";

/** The tech lead's take, once it says anything. The core sends every field, "" where its model
 *  said nothing, so an object whose fields are all empty is no take. */
export function adviceOf(d: Decision | null | undefined): DecisionAdvice | null {
  const a = d?.advice;
  if (!a) return null;
  return [a.summary, a.recommend, a.rationale, a.watch_outs].some((f) => f?.trim()) ? a : null;
}

/** The decision a person reads: the inbox's item, or the job's own row while the inbox is not read.
 *  The take is attached to a parked decision after it parks, and the job's row reaches the page on
 *  the engine's stream before the inbox is read again. When both copies name the same question,
 *  a take only the row carries is shown at once rather than after that read. Two different
 *  questions are two parks, and one is never shown with the other's take. */
export function decisionOf(need: InboxItem | undefined, job: EngineJob | undefined): Decision | null {
  const asked = need?.decision ?? null;
  const parked = job?.action?.decision ?? null;
  if (!asked) return parked;
  if (parked && !adviceOf(asked) && adviceOf(parked) && parked.question === asked.question) return { ...asked, advice: parked.advice };
  return asked;
}

/** A context longer than this is folded until the person asks for the rest. The core sends up to
 *  4000 characters. Unfolded, that would push the floor's other lines off a screen meant to be
 *  read at a glance. 240 characters are about four lines in the 340px Needs you column. */
export const CONTEXT_FOLD_AT = 240;

/** Where a context is cut while folded, at a word, or null when it is short enough to show whole.
 *  A text only a few words longer than the fold is shown whole, since a button would hide less
 *  than it costs. */
export function foldOf(text: string, at = CONTEXT_FOLD_AT): string | null {
  if (text.length <= at + 60) return null;
  const space = text.lastIndexOf(" ", at);
  return text.slice(0, space > at / 2 ? space : at).trimEnd();
}
