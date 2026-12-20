// Whether this credential may only read a board: it is scoped to the product area and not the
// floor, so every write control is left out of the page (not drawn and refused). Until the
// credential is known the page is read-only, so no write control flashes up for one that may not.
// A `whoami` that could not be read is not an answer either: the board is read-only on no guess,
// and says so with a way to ask again (#302).
import { useQuery } from "@tanstack/react-query";
import { q } from "./queries";
import { scopeOf } from "./scope";

export function useReadOnly(): boolean {
  const me = useQuery(q.whoami());
  if (!me.data) return true;
  return scopeOf(me.data, false).productOnly;
}
