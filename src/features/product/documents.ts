// The product's documents as one read, shared by the Documents view and the count on its button.
// The requirements have their own view, so a path under `requirements/` is not counted here.
import { useQuery } from "@tanstack/react-query";
import type { components } from "../../api/generated/openapi";
import { get, seg } from "../../api/http";

export type DocumentsRead = components["schemas"]["DocumentsRead"];

export const useDocuments = (project: string, staleTime?: number) =>
  useQuery({
    queryKey: ["product-docs", project],
    queryFn: () =>
      get<DocumentsRead>(`/api/v1/product/${seg(project)}/documents`),
    ...(staleTime === undefined ? {} : { staleTime }),
  });

const notRequirement = (path?: string | null) =>
  Boolean(path) && !String(path).startsWith("requirements/");

/** How many documents the role read and how many it could not, the client's and the role's own
 *  together; `null` before the server has read the repository at all ("not read yet" is no count). */
export function documentCounts(
  d: DocumentsRead | undefined,
): { read: number; unread: number } | null {
  if (!d?.checked_at) return null;
  const count = (
    a?: { path?: string | null }[] | null,
    b?: { path?: string | null }[] | null,
  ) =>
    [...(a ?? []), ...(b ?? [])].filter((x) => notRequirement(x.path)).length;
  return {
    read: count(d.documents, d.documents_internal),
    unread: count(d.unreadable, d.unreadable_internal),
  };
}
