// How many of the tech lead's questions wait on this person, as the conversation this page holds says
// (#264): those they may answer (#334), or the number would send somebody to what they can only read. The
// same on the line page's conversation and on the button that opens it elsewhere.
import type { UseQueryResult } from "@tanstack/react-query";
import type { MessagesRead, PendingQuestion } from "../../api/types";
import s from "./waiting.module.css";

export function Waiting({ read, mayAnswer }: { read: Pick<UseQueryResult<MessagesRead>, "data" | "isError">; mayAnswer: (question: PendingQuestion) => boolean }) {
  // Never read is not none: a count is not made up for a conversation this page has not seen.
  if (!read.data) return read.isError ? <span className={s.unread}>not read</span> : null;
  const n = (read.data.pending ?? []).filter(mayAnswer).length;
  // The newest read failed: what is kept is the count as last read, and it says so, as the line
  // page's conversation says what is above it may be old. Nothing waiting is not said as none then.
  const stale = read.isError;
  if (!n) return stale ? <span className={s.unread}>not read again</span> : null;
  const said = stale
    ? `${n === 1 ? "1 question waited" : `${n} questions waited`} on you when last read; the conversation could not be read again`
    : n === 1
      ? "1 question waits on you"
      : `${n} questions wait on you`;
  return (
    <span className={s.waiting} data-stale={stale || undefined} title={said}>
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{said}</span>
    </span>
  );
}
