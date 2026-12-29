// Whether the floor offers a new line, and by what name.
import { useQuery } from "@tanstack/react-query";
import { q } from "../../api/queries";
import type { WhoamiRead } from "../../api/types";
import { useMay, type May } from "../../api/useMay";

/** The words of the button that registers a line, and so the words any sentence names it by (#487). */
export const NEW_LINE = "New production line";

/** What the server says of `project_add` (#332). It is asked with no project: the one it names is the one it
 *  would make, so there is none to ask of. */
export function useLineOffer(): May {
  const me = useQuery(q.whoami()).data;
  const may = useMay(undefined, "project_add");
  return may.unsaid && me ? onAnOlderCore(me) : may;
}

/** A CORE THAT LEAVES THE ROW OUT OF THAT ANSWER, as each did up to 0.4.2, or that serves none. The floor goes by
 *  who the person is there, as it did before it could ask: the core refuses this act to a credential confined to
 *  some projects or areas, and to whoever does not hold the one role it asks for. A core that does not say `roles`
 *  said nothing of them, which is not an empty list. This goes once no such core is served. */
function onAnOlderCore({ projects, scopes, roles }: WhoamiRead): May {
  const refused = Array.isArray(projects) || Array.isArray(scopes) || (Array.isArray(roles) && !roles.includes("admin"));
  return refused ? { state: "refused" } : { state: "allowed", unsaid: true };
}
