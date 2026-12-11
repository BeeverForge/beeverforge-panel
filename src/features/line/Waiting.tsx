// How many of the tech lead's questions wait on a person, as the conversation this page holds says
// (#264). The same on the line page's conversation and on the button that opens it elsewhere.
import type { UseQueryResult } from "@tanstack/react-query";
import type { MessagesRead } from "../../api/types";
import s from "./waiting.module.css";

export function Waiting({ read }: { read: Pick<UseQueryResult<MessagesRead>, "data" | "isError"> }) {
  // Never read is not none: a count is not made up for a conversation this page has not seen.
  if (!read.data) return read.isError ? <span className={s.unread}>not read</span> : null;
  const n = read.data.pending?.length ?? 0;
  if (!n) return null;
  const said = n === 1 ? "1 question waits on you" : `${n} questions wait on you`;
  return (
    <span className={s.waiting} title={said}>
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{said}</span>
    </span>
  );
}
