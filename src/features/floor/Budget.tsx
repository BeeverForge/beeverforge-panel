// The trackers' API budget: why a card can wait in TO-DO when nothing else stops it. The server says
// which of its four states the budget is in, and the numbers where the vendor reports any
// (`/api/v1/budget`, `floor.reading.budget_summary`); it decided `low` against the adapter's own
// floor, so the page compares no number with a threshold. Two more states are this page's alone:
// the read was refused, or it got no answer. Each is said as itself, because they mean different
// things to whoever reads them (A29, #81).
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import type { BudgetRead } from "../../api/types";
import { useLive } from "../../live/status";
import s from "./verdict.module.css";

export interface BudgetSaid {
  /** The server's state, or `refused` / `unasked` for a read this page did not get. */
  state: string;
  text: string;
}

type Row = NonNullable<BudgetRead["summary"]>;

const status = (error: unknown) => (error as { status?: unknown } | null)?.status;

/** `github core`: whose budget it is, as far as the row says. */
function whose(b: Row): string {
  return [b.vendor || b.kind, b.resource].filter(Boolean).join(" ");
}

function share(b: Row): string {
  if (typeof b.remaining !== "number") return "";
  return typeof b.limit === "number" && b.limit > 0 ? `${b.remaining} of ${b.limit} left` : `${b.remaining} left`;
}

/** When the budget refills, on the reader's clock; the server's own `HH:MM` is UTC. */
function refills(b: Row): string {
  if (typeof b.reset_epoch === "number" && b.reset_epoch > 0) {
    return `refills at ${new Date(b.reset_epoch * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  }
  return b.reset_at ? `refills at ${b.reset_at} UTC` : "";
}

const joined = (...parts: string[]) => parts.filter(Boolean).join(", ");

/** What the floor says of the budget, or null before the first read has answered. The newest read
 *  decides: one that failed is not covered by the answer before it (#64). */
export function budgetSaid(read: Pick<UseQueryResult<BudgetRead>, "data" | "error">): BudgetSaid | null {
  const { data, error } = read;
  if (error) {
    // A refusal is about this session, not the trackers: it says nothing of the poller.
    if (status(error) === 401 || status(error) === 403) return { state: "refused", text: "Tracker budget not shown — this session may not read it" };
    const said = error instanceof Error && error.message ? error.message : "no answer";
    return { state: "unasked", text: `Tracker budget not known — this page could not read it (${said})` };
  }
  if (!data) return null;
  const b = data.summary;
  if (!b?.state) return { state: "unasked", text: "Tracker budget not known — the server's answer named no state" };
  const who = whose(b);
  switch (b.state) {
    case "ok":
      return { state: "ok", text: `Tracker budget: ${joined(who, share(b)) || "ok"}` };
    case "low":
      return { state: "low", text: `Tracker budget low: ${joined(who, share(b), refills(b)) || "spent"}` };
    case "unread":
      // The poller fails open on a budget it cannot read: it scans anyway, so this is never "paused".
      return { state: "unread", text: `Tracker budget could not be read${who ? ` on ${who}` : ""} — the poller scans without that safety net${b.error ? ` (${b.error})` : ""}` };
    case "not_reported":
      // A vendor with no budget at all: a fact about the vendor, not a failure to fix.
      return { state: "not_reported", text: `Tracker budget: not reported${who ? ` by ${who}` : ""}` };
    default:
      // A state a newer server added: said as it is rather than taken for one of these.
      return { state: b.state, text: `Tracker budget: ${b.state.replaceAll("_", " ")}${who ? ` (${who})` : ""}` };
  }
}

/** The deployment's tracker budget, read where the floor is. While the jobs stream is up it is asked
 *  again with the floor's other reads (`live/engine.ts`), at most once a minute; the server keeps it
 *  for a minute too. While the stream is down it is read on a timer, as the floor is. */
export function Budget({ className }: { className?: string }) {
  const link = useLive((st) => st.engine);
  const budget = useQuery({ ...q.budget(), refetchInterval: link === "live" ? false : 60_000 });
  const said = budgetSaid(budget);
  const offered = useOffers();
  if (!said) return null;
  return (
    <p className={`${s.budget} ${className ?? ""}`} data-state={said.state}>
      {offered.said(said.text)}
    </p>
  );
}
