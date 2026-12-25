// What the list and a task's page say alike. A fact nothing recorded is said as that: never 0,
// never a dash that reads as nothing wrong.
import { Refusal } from "../../api/http";
import type { TaskFilters } from "../../api/queries";
import { duration, exactly, money } from "../../live/clock";
import type { TasksSearch } from "./search";

export const NOT_RECORDED = "not recorded";

export const count = (n: number | null | undefined) => (n == null ? NOT_RECORDED : String(n));
export const cost = (usd: number | null | undefined) => (usd == null ? NOT_RECORDED : money(usd));
export const wall = (seconds: number | null | undefined) => (seconds == null ? NOT_RECORDED : duration(seconds * 1000));
export const when = (iso: string | null | undefined) => (iso ? exactly(iso) : NOT_RECORDED);
export const text = (value: string | null | undefined) => value || NOT_RECORDED;
export const spaced = (value: string | null | undefined) => (value ? value.replaceAll("_", " ") : NOT_RECORDED);

export const unpriced = (passes: number | null | undefined) =>
  passes ? `${passes} ${passes === 1 ? "pass" : "passes"} without a price, not in this figure` : "";

/** A core from before these reads answers its router's own 404; a 404 the read itself gives says
 *  which project or card it does not hold. */
export const routeMissing = (error: unknown) => error instanceof Refusal && error.status === 404 && error.message === "Not Found";

/** Why a read gave nothing, in words that are not an empty list. */
export function unreadSaid(error: Error, what: string): string {
  if (routeMissing(error)) return `This server is older than the panel: it does not list ${what}. Upgrade it, then reload.`;
  if (error instanceof Refusal && error.status === 503) return `The store could not be read, so ${what} are unknown. ${error.message}`;
  return `${what.charAt(0).toUpperCase()}${what.slice(1)} could not be read — ${error.message}`;
}

/** The server's parameters for what the address asks. A cost reason with no figure yet asks
 *  nothing of the server, which refuses it. */
export function filtersOf({ reason, from, to, cost: floor }: TasksSearch): TaskFilters {
  const filters: TaskFilters = {};
  if (from) filters.since = `${from}T00:00:00Z`;
  if (to) filters.until = `${to}T23:59:59Z`;
  if (reason === "repeated") {
    filters.reason = "repair";
    filters.min_repairs = 2;
  } else if (reason === "cost") {
    if (floor) {
      filters.reason = "cost";
      filters.min_cost = floor;
    }
  } else if (reason) filters.reason = reason;
  return filters;
}
