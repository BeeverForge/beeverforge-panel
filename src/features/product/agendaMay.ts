// Which of the things that wait are this person's to answer (#335), for the number on For you: one that counted
// what they can only read would send them to it for nothing. The tech lead's number is counted the same way (#334).
import { useRoomMay } from "../../api/roomMay";
import type { May } from "../../api/useMay";
import type { AgendaItem } from "./WaitingProposals";

/** For each item, what the server says of the act that answers it. Two answers cover the whole list, however
 *  long. A parked card and a requirement to settle the core lists only to who may act on them (`_parked_for`
 *  and `unsettled_for`, at `contract/core-ref`), so each is theirs by being there. A proposal with its token
 *  is answered with a button; anything else is answered by saying so in its conversation. */
export function useMaySettle(project: string): (item: AgendaItem) => May["state"] {
  const answer = useRoomMay(project, "product_answer").state;
  const say = useRoomMay(project, "product_say").state;
  return (item) => (item.opens === "card" || item.number ? "allowed" : item.token ? answer : say);
}
