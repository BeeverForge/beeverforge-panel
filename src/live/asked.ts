// Which reply asked for the person's yes, so that the ask is drawn on it (#315).
import type { Staged, Turn } from "./productSocket";

const replies = (turns: readonly Turn[]) => turns.filter((t) => t.who === "agent" && !t.local);

/** The reply that asked about the proposal that waits. A reply that lands names it (`options.token`).
 *  The history does not say which row asked, so after a reload it is the reply that holds the proposal
 *  written whole, under the same title, or none: a later reply about something else is never guessed at. */
export function askedOn(turns: readonly Turn[], staged: Staged): Turn | undefined {
  const said = replies(turns);
  const title = staged.proposal?.title;
  return said.findLast((t) => t.asks === staged.token) ?? (title ? said.findLast((t) => t.proposes?.includes(title)) : undefined);
}

/** A line, known again after the conversation was read again: a reply that landed gets another id in
 *  the history, and what it answers stays the same. */
export interface LineRef {
  id: string;
  reply: string;
}

export const refOf = (t: Turn): LineRef => ({ id: t.id, reply: t.inReplyTo ?? "" });

export const lineOf = (turns: readonly Turn[], ref: LineRef): Turn | undefined =>
  turns.find((t) => t.id === ref.id) ?? (ref.reply ? replies(turns).findLast((t) => t.inReplyTo === ref.reply) : undefined);

/** Whether a click's outcome stands on the line that asked, where the history holds the click too: the
 *  recorded pair is then not drawn a second time. One that nobody could confirm gives way to it. */
export const standsOn = (turns: readonly Turn[], note: Turn) => Boolean(note.on && note.outcome && note.outcome !== "unknown" && lineOf(turns, note.on));
