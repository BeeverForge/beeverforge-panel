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
