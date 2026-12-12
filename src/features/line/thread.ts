// The tech lead's conversation, as the server's rows make it. The core writes `told` for a person
// speaking to the factory and `said` for the factory speaking, and nothing else is a turn of the
// conversation: `asked` is the question a pending entry already draws, `answered` carries no words
// (the person's yes or no travels in `answer`), and `held` is the product role's own wait. A row of
// a kind this does not know is not drawn: it is not the reader's to guess whose it is (#67).
import type { MessagesRead, PendingQuestion } from "../../api/types";

export type ThreadItem =
  | {
      kind: "turn";
      /** `you` is a person's own turn (`told`); `tl` is the factory's (`said`). */
      who: "you" | "tl";
      key: string;
      text: string;
      ts: string;
      /** What a staged suggestion is matched to: it hangs off the row it was proposed in. */
      token: string;
    }
  | { kind: "pending"; key: string; question: PendingQuestion; ts: string };

/** A question with no time is one somebody is waiting on right now: it goes last. */
const LAST = "￿";

export function threadOf(data: MessagesRead | undefined): ThreadItem[] {
  const turns: ThreadItem[] = [];
  (data?.messages ?? []).forEach((m, i) => {
    if (m.kind !== "told" && m.kind !== "said") return;
    if (!m.text?.trim()) return;
    turns.push({ kind: "turn", who: m.kind === "told" ? "you" : "tl", key: `${m.ts ?? ""}#${i}`, text: m.text, ts: m.ts ?? "", token: m.token ?? "" });
  });
  const waiting: ThreadItem[] = (data?.pending ?? []).map((question, i) => ({ kind: "pending", key: `pending:${question.token ?? i}`, question, ts: question.ts ?? "" }));
  // One clock for both halves: by time, and rows with the same time keep the order they came in.
  return [...turns, ...waiting].sort((a, b) => (a.ts || LAST).localeCompare(b.ts || LAST));
}

/** A question this page asked, kept until the conversation the server holds has it (#262). The
 *  core writes the question down before it works on it and the answer before it returns it, so a
 *  read after the answer holds both; until one does (it has not come yet, or it failed), this is
 *  the only place either is on screen. */
export interface Asked {
  id: number;
  question: string;
  /** When it was asked, by this browser's clock: how long the tech lead has been at it. */
  at: number;
  /** The conversation as this page held it when the question was asked. */
  before: MessagesRead | undefined;
  /** What the server answered, once it has, and when that reached this page. */
  answer?: { text: string; at: number };
}

/** A turn of this page's own asking that the server's conversation does not hold yet, or the wait
 *  for an answer. */
export type Mine = { kind: "turn"; who: "you" | "tl"; key: string; text: string; ts: string } | { kind: "working"; key: string; at: number };

const rowsSaying = (data: MessagesRead | undefined, kind: "told" | "said", text: string) => (data?.messages ?? []).filter((m) => m.kind === kind && m.text === text).length;

/** What of this page's asking is not in the server's conversation yet, in the order it happened:
 *  each question, then its answer or the wait for it. A turn is the server's once the conversation
 *  holds more rows of those words, on that side, than it did when the question was asked, so a
 *  question asked again in the same words is not taken for the earlier one. */
export function mineOf(asked: Asked[], data: MessagesRead | undefined): Mine[] {
  const out: Mine[] = [];
  for (const a of asked) {
    const held = (kind: "told" | "said", text: string) => rowsSaying(data, kind, text) > rowsSaying(a.before, kind, text);
    if (!held("told", a.question)) out.push({ kind: "turn", who: "you", key: `mine:${a.id}:asked`, text: a.question, ts: new Date(a.at).toISOString() });
    if (!a.answer) out.push({ kind: "working", key: `mine:${a.id}:working`, at: a.at });
    else if (a.answer.text.trim() && !held("said", a.answer.text)) out.push({ kind: "turn", who: "tl", key: `mine:${a.id}:answer`, text: a.answer.text, ts: new Date(a.answer.at).toISOString() });
  }
  return out;
}

/** What this page asked that the server's conversation does not hold in full yet. One it holds is
 *  forgotten: the server keeps only its newest rows, and a later read that no longer holds an older
 *  row of the same words must not bring a turn back that was already drawn as the server's. */
export const unsettled = (asked: Asked[], data: MessagesRead | undefined): Asked[] => asked.filter((a) => mineOf([a], data).length > 0);
