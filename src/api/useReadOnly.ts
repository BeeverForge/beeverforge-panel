// Whether a project's board is only read by this person: the server lets them neither move a card on it
// nor create one, so every write control is left out of the page (not drawn and refused). Until the
// server has said so the board is read only, and it stays so when that could not be read: no write
// control flashes up for one that may not, and none is offered on a guess (#302, #330).
import { useMay } from "./useMay";

export function useReadOnly(project: string): boolean {
  const move = useMay(project, "card_move");
  const create = useMay(project, "card_create");
  return move.state !== "allowed" && create.state !== "allowed";
}
