// The way from a line's costs to the tasks behind them (#19). Offered once the read has answered:
// a core without it, and a project the server does not have, are both a 404, and get no link. A
// store that would not answer keeps the link, and the page says so.
import { Link } from "@tanstack/react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Refusal } from "../../api/http";
import { q } from "../../api/queries";
import s from "./tasks.module.css";

export function TasksDoor({ project }: { project: string }) {
  const read = useInfiniteQuery(q.tasks(project));
  const error = read.error ?? read.failureReason;
  // By a field of the list's own: an answer of another shape is not the read.
  const offered = typeof read.data?.pages[0]?.in_window === "number" || (error !== null && !(error instanceof Refusal && error.status === 404));
  if (!offered) return null;
  return (
    <Link to="/p/$project/costs/tasks" params={{ project }} className={s.door}>
      Tasks that went badly
    </Link>
  );
}
