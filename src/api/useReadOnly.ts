// Whether this credential may only read a board: it is scoped to the product area and not the
// floor, so every write control is left out of the page (not drawn and refused). Until the
// credential is known the page is read-only, so no write control flashes up for one that may not.
import { useQuery } from "@tanstack/react-query";
import { q } from "./queries";

export function useReadOnly(): boolean {
  const me = useQuery(q.whoami());
  if (!me.data) return !me.isError;
  const scopes = me.data.scopes as string[] | null | undefined;
  return Array.isArray(scopes) && scopes.includes("product") && !scopes.includes("floor");
}
