// A WAY INTO THE PRODUCT ROLE FROM THE CARD OR PULL REQUEST IN FRONT OF THE PERSON (#416). A card's
// or a pull request's drawer is modal (DESIGN.md: a drawer keeps the focus, and what is under it is
// inert), so the dock's button in the top bar cannot be reached while one is open. The drawer offers
// the way itself: it opens the dock's own drawer over it, and the address still names the card or the
// pull request, so a message sent there carries it as the core's page sends it (`pageContext`).
// Escape closes the dock and gives the focus back to this button, with the card still open.
import { useContext } from "react";
import { useRoomAllowed } from "../api/roomMay";
import { Button } from "../ui/Button";
import { AskTheProductContext } from "./askTheProductContext";

/** The button a card's or a pull request's drawer carries; nothing where the dock is not offered, nor for
 *  somebody who may not write there (#335), for whom it would open a box that takes nothing. `about` names what
 *  is asked about, for a screen reader ("#42", "pull request #9"). */
export function AskTheProduct({ project, about }: { project: string; about: string }) {
  const open = useContext(AskTheProductContext);
  const maySay = useRoomAllowed(project, "product_say");
  if (!open || !maySay) return null;
  return (
    <Button size="sm" icon="product" aria-label={`Ask the product about ${about}`} title={`Ask the product role about ${about}`} onClick={open}>
      Ask the product
    </Button>
  );
}
