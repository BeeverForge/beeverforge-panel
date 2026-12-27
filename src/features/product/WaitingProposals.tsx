// The proposals that wait for the person's yes, in any of their conversations, as For you draws them
// (#225, decision 4): what each would do, and the ask strip of the reply that asked, with its buttons.
import { useState } from "react";
import { ago, useNow } from "../../live/clock";
import type { Staged } from "../../live/productSocket";
import { conversationKey } from "../../live/unsent";
import { useRoomMayOfCards } from "../../api/roomMay";
import { Button } from "../../ui/Button";
import { Answer } from "./Answer";
import { buttonOf, type Given, settled, useAnswer, useAnswers } from "./answers";
import { AskStrip } from "./AskStrip";
import s from "./product.module.css";

/** One line of the agenda, as the server lists it. What only one kind of item carries is optional. */
export interface AgendaItem {
  kind?: string;
  /** Which item it is, among those of its kind. */
  subject?: string;
  what?: string;
  said?: string;
  when?: string;
  since?: string;
  direction?: string;
  chip?: string;
  card?: string;
  opens?: string;
  at?: string;
  session?: string;
  /** A proposal's: the whole of it, and, for the one its conversation offers buttons for, what the
   *  conversation's `staged` frame carries. */
  text?: string;
  token?: string;
  approve?: string;
  reject?: string;
  proposal?: Staged["proposal"];
  /** A requirement's. */
  number?: number;
}

const keyOf = (i: AgendaItem) => i.token || i.subject || i.text || "";

/** What the buttons answer. One the server lists without its two words is answered in its conversation. */
const stagedOf = (i: AgendaItem): Staged | undefined => (i.token && i.approve && i.reject ? { token: i.token, approve: i.approve, reject: i.reject, proposal: i.proposal } : undefined);

export function WaitingProposals({ project, items, readAt, onTalk }: { project: string; items: AgendaItem[]; /** When the server gave this list. */ readAt: number; onTalk: (at: string, session: string) => void }) {
  const answer = useAnswer(project);
  const given = useAnswers((st) => st.given);
  const now = useNow();
  const [openedAt] = useState(() => new Date().toISOString());
  const [whole, setWhole] = useState<Record<string, boolean>>({});
  // WHAT WAS ANSWERED WHILE THIS VIEW IS OPEN STAYS IN ITS PLACE, with what the answer came to: the
  // server lists it no more, and the person's eyes and focus are on it. Gone at the next opening.
  const [held, setHeld] = useState(() => new Map<string, AgendaItem>());
  const [listed, setListed] = useState<AgendaItem[]>([]);
  if (items.length !== listed.length || items.some((i, n) => i !== listed[n])) {
    setListed(items);
    setHeld(new Map([...held, ...items.map((i) => [keyOf(i), i] as const)]));
  }
  // On its way (the server takes a proposal off its list before the work it asked for is done), not
  // settled by its answer, or answered since the view was opened.
  const current = (one?: Given) => Boolean(one && (!one.came || !settled(one) || one.came.ts >= openedAt));
  const shown = [...held].filter(([key, i]) => items.includes(i) || current(given[key]));
  const mayAnswer = useRoomMayOfCards(project, "product_answer", shown.map(([, i]) => i.card ?? ""));
  if (!shown.length) return null;
  return (
    <section aria-labelledby="for-you-proposals">
      <h3 id="for-you-proposals" className={s.h3}>
        Proposals to confirm
      </h3>
      <ol className={s.reqs}>
        {shown.map(([key, i]) => {
          const staged = stagedOf(i);
          const one = given[key];
          const came = one?.came;
          // A list read before the answer still holds the proposal, and says nothing of whether it waits.
          const waits = items.includes(i) && (!settled(one) || readAt > Date.parse(came!.ts));
          return (
            <li key={key} className={s.req}>
              {i.proposal?.title && <b>{i.proposal.title}</b>}
              <p className={s.sub}>
                {i.said} · {i.when || i.since}
              </p>
              <Answer text={i.text || i.what || ""} open={whole[key] ?? false} onOpen={(open) => setWhole((was) => ({ ...was, [key]: open }))} onMoved={() => {}} />
              {staged && (
                <AskStrip
                  notch={false}
                  ask={{
                    ...(one && !came ? { sending: buttonOf(one) } : waits ? { staged } : {}),
                    // An answer from before this view was opened says nothing of a proposal that waits now.
                    ...(one && came && (!waits || current(one)) ? { said: { outcome: came.outcome, text: came.text, pressed: buttonOf(one), when: ago(came.ts, now) } } : {}),
                  }}
                  onAnswer={mayAnswer(i.card ?? "").state === "allowed" ? (yes) => answer({ yes, staged, where: conversationKey(project, i.at === "room", i.session ?? "") }) : undefined}
                />
              )}
              <span className={s.reqState} data-status="proposed">
                {i.chip}
              </span>
              <Button tier="quiet" size="sm" aria-label="Open the conversation it was asked in" onClick={() => onTalk(i.at ?? "", i.session ?? "")}>
                ↩
              </Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
