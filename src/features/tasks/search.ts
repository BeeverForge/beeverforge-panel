// The task list's filters, kept in the address so a task opened and left returns to the same list,
// and a filtered list can be linked. In the entry bundle with the router: no more than this.

export const REASONS = ["repair", "repeated", "intervention", "inconclusive_review", "cost"] as const;
export type Reason = (typeof REASONS)[number];

export interface TasksSearch {
  reason?: Reason;
  /** `YYYY-MM-DD`, UTC, inclusive. Neither named is the server's own window. */
  from?: string;
  to?: string;
  /** US dollars, what `reason=cost` lists from. */
  cost?: number;
}

const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export function tasksSearch(s: Record<string, unknown>): TasksSearch {
  const cost = Number(s.cost);
  return {
    reason: REASONS.find((r) => r === s.reason),
    from: day(s.from),
    to: day(s.to),
    cost: Number.isFinite(cost) && cost > 0 ? cost : undefined,
  };
}
