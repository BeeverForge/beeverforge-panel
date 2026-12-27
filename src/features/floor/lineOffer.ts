// Whether the floor offers a new line, and by what name.
import { useQuery } from "@tanstack/react-query";
import { q } from "../../api/queries";
import type { WhoamiRead } from "../../api/types";

/** The words of the button that registers a line, and so the words any sentence names it by (#487). */
export const NEW_LINE = "New production line";

/** The role the core's catalogue asks of `project_add`. No other role stands in for it there, so whoever
 *  does not hold it is refused. `e2e/stage/register.spec.ts` holds this to the real catalogue. */
export const REGISTERS = "admin";

/** Whether the floor offers a new line to this person, from what `whoami` says:
 *
 *  - `confined`: the credential reaches only the projects it lists (`projects`, null for everybody
 *    else), and the core refuses it every act on the installation;
 *  - `may-not`: it is scoped to some areas (`scopes`), or `REGISTERS` is not among the roles it holds
 *    (`roles`), and the core refuses it that act too;
 *  - `may`: neither. The server still decides when the form is sent;
 *  - `pending`, `unread`: nobody has said.
 *
 *  THE ONE CONTROL `useMay` DOES NOT DECIDE YET (#332). It waits for the core to answer `project_add` from
 *  `GET /api/v1/may` asked with no project. That read leaves out every row that names one, and the project
 *  this row names is the one it would make, so there is none to ask of. Once the core answers it, the floor
 *  asks `useMay(undefined, "project_add")`, and `REGISTERS` goes. */
export type LineOffer = "may" | "may-not" | "confined" | "pending" | "unread";

export function offerOf(me: WhoamiRead | undefined, failed: boolean): LineOffer {
  if (!me) return failed ? "unread" : "pending";
  if (Array.isArray(me.projects)) return "confined";
  // A core that does not say `roles` said nothing of them, which is not an empty list.
  if (Array.isArray(me.scopes) || (Array.isArray(me.roles) && !me.roles.includes(REGISTERS))) return "may-not";
  return "may";
}

export function useLineOffer(): LineOffer {
  const me = useQuery(q.whoami());
  return offerOf(me.data, me.isError);
}
