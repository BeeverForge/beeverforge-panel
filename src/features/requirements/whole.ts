// The read of one requirement whole (`product_requirement`), made when it is opened.
import { useQuery } from "@tanstack/react-query";
import { act } from "../../api/actions";
import type { ActResult } from "../../api/types";
import type { RequirementWhole } from "./requirements";

/** The key of every requirement of `project` read whole, or of one of them. Under `product-act`, so
 *  what a write made in the product room invalidates is asked again here too. */
export const wholeKey = (project: string, number?: number) => ["product-act", "product_requirement", project, ...(number === undefined ? [] : [{ number }])];

export const useWhole = (project: string, number: number) =>
  useQuery({
    queryKey: wholeKey(project, number),
    queryFn: () => act("product_requirement", { project, number: String(number) }, { reads: true }) as Promise<ActResult & { data?: RequirementWhole }>,
    staleTime: 10_000,
  });
