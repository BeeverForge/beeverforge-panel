// What this person may do in the product's room (#335), wherever the room's conversation is: its page, the
// dock's drawer, and the button on a card that opens the dock. It is the server's answer (`useMay`), for a
// credential for the product area alone as for everybody else.
import { useMayOfCards, type May } from "./useMay";

/** `useMay`, for a control of the product's room; with `card`, for one on a card of it. */
export const useRoomMay = (project: string, action: string, { card = "" }: { card?: string } = {}): May => useRoomMayOfCards(project, action, [card])(card);

/** The same of each of several cards (`useMayOfCards`).
 *
 *  A CORE UP TO 0.4.2 DOES NOT TELL A CREDENTIAL FOR THE PRODUCT AREA ALONE THAT THE ANSWER EXISTS (`q.version`).
 *  `useMay` takes that for a no, which is right for the board and here would take the room from the people it is
 *  for: they are offered it, as before the panel could ask, and what they press the core decides. This goes once
 *  no such core is served, and `useMay` is asked in its place. */
export function useRoomMayOfCards(project: string, action: string, cards: string[]): (card: string) => May {
  const may = useMayOfCards(project, action, cards);
  return (card) => {
    const said = may(card);
    return said.state === "refused" && said.unsaid ? { state: "allowed", unsaid: true } : said;
  };
}

/** Whether to draw a control of the room: only once it is known that this person may (`useAllowed`). */
export const useRoomAllowed = (project: string, action: string, on?: { card?: string }): boolean => useRoomMay(project, action, on).state === "allowed";
