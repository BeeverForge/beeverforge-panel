import { useQuery } from "@tanstack/react-query";
import { q } from "../api/queries";

/** The lines that have a product role, by name; undefined until, and unless, the list is read. */
export function useProducts(enabled = true) {
  const read = useQuery({ ...q.productProjects(), enabled });
  return { names: read.data?.map((p) => p.name ?? "").filter(Boolean), read };
}
