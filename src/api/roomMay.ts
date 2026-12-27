// What this person may do in the product's room (#335), wherever the room's conversation is: its page, the
// dock's drawer, and the button on a card that opens the dock. It is the server's answer (`useMay`), but for
// one credential: the one for the product area alone, whose room this is.
import { useScope } from "./scope";
import { useMayOfCards, type May } from "./useMay";

/** `useMay`, for a control of the product's room; with `card`, for one on a card of it.
 *
 *  A CREDENTIAL FOR THE PRODUCT AREA ALONE IS OFFERED THE ROOM AS ON A CORE THAT DOES NOT SAY WHAT A PERSON
 *  MAY DO: the core refuses it the version read, so it cannot learn that the answer exists, and `useMay` takes
 *  that for a no. On the board that is right, for the board is only its to read; here it would take the room
 *  from the people it is for. What it presses the core still decides. This goes, and `useMay` alone is asked,
 *  once the core lets that credential read the version. */
export const useRoomMay = (project: string, action: string, { card = "" }: { card?: string } = {}): May => useRoomMayOfCards(project, action, [card])(card);

/** The same of each of several cards (`useMayOfCards`). */
export function useRoomMayOfCards(project: string, action: string, cards: string[]): (card: string) => May {
  const may = useMayOfCards(project, action, cards);
  return useScope().productOnly ? () => ({ state: "allowed" }) : may;
}

/** Whether to draw a control of the room: only once it is known that this person may (`useAllowed`). */
export const useRoomAllowed = (project: string, action: string, on?: { card?: string }): boolean => useRoomMay(project, action, on).state === "allowed";
