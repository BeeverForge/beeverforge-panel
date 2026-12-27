// Which of the things that wait are this person's to answer (#335), for the number on For you: one that counted
// what they can only read would send them to it for nothing. The tech lead's number is counted the same way (#334).
import { useRoomMay, useRoomMayOfCards } from "../../api/roomMay";
import type { May } from "../../api/useMay";
import type { AgendaItem } from "./WaitingProposals";

/** For each of `items`, what the server says of the act that answers it. Two answers cover the whole list,
 *  however long, but for a proposal on a card where the answer depends on the card. A parked card and a
 *  requirement to settle the core lists only to who may act on them (`_parked_for` and `unsettled_for`, at
 *  `contract/core-ref`), so each is theirs by being there. A proposal with its token is answered with a
 *  button; anything else is answered by saying so in its conversation. */
export function useMaySettle(project: string, items: AgendaItem[]): (item: AgendaItem) => May["state"] {
  const answer = useRoomMayOfCards(project, "product_answer", items.map((item) => (item.token && item.card) || ""));
  const say = useRoomMay(project, "product_say").state;
  return (item) => (item.opens === "card" || item.number ? "allowed" : item.token ? answer(item.card ?? "").state : say);
}
