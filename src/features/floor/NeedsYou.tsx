// Everything that waits on a person, across every line, with its answers on it. The same answers
// the red plates carry; here they are in one column so nothing that needs you is off screen.
import { Link } from "@tanstack/react-router";
import { useOffers } from "../../api/offers";
import type { EngineJob, InboxItem } from "../../api/types";
import { needLabel, useWords } from "../../api/words";
import { duration, useNow } from "../../live/clock";
import { Dot, Note, Skeleton } from "../../ui/Button";
import { Answers, kindOf, questionOf } from "../answer/Answers";
import { Evidence } from "../answer/Evidence";
import { DecisionFacts } from "../answer/DecisionFacts";
import { GateFacts } from "../answer/GateFacts";
import { WaitedFor } from "../answer/WaitedFor";
import { useWaited } from "../answer/waiting";
import s from "./needs.module.css";

/** What the server said when a read of what needs you failed, as it said it. */
const reasonOf = (error: unknown) => (error instanceof Error && error.message ? error.message : "no answer");

export function NeedsYou({ items, jobs, error, loading, readAt }: { items: InboxItem[] | undefined; jobs: EngineJob[]; error: unknown; loading: boolean; readAt?: number }) {
  const count = items?.length ?? 0;
  const now = useNow();
  // A read that failed after a good one leaves the last list in place: that list may be old, and
  // an empty one is not "nothing needs you" either (#64).
  const failed = !loading && Boolean(error);
  return (
    <aside className={s.col} aria-labelledby="needs-title">
      <h2 id="needs-title" className={s.title}>
        Needs you
        <span className={s.count} data-some={count > 0} aria-label={failed && count === 0 ? "could not be checked" : `${count} waiting${failed ? ", as last read" : ""}`}>
          {count > 0 && <Dot tone="alarm" />}
          {loading ? "…" : failed && count === 0 ? "?" : count}
        </span>
      </h2>
      {failed && (
        <Note tone="alarm" icon="alert">
          Could not check what needs you — {reasonOf(error)}. This is not the same as nothing waiting.
          {items !== undefined && readAt
            ? ` ${count > 0 ? "Below is what it said" : "The last answer, from"} ${duration(now - readAt)} ago${count > 0 ? "" : ", was that nothing waited"}; it may have changed.`
            : ""}
        </Note>
      )}
      {loading ? (
        <div className={s.item} aria-hidden="true">
          <Skeleton w="60%" h={12} />
          <Skeleton w="90%" h={14} style={{ marginTop: 10 }} />
          <Skeleton w="50%" h={26} style={{ marginTop: 14 }} />
        </div>
      ) : count === 0 ? (
        failed ? null : <Note>Nothing needs you. The floor asks only when it cannot decide.</Note>
      ) : (
        <ol className={s.list}>
          {items!.map((it) => (
            <Item key={`${it.project}#${it.issue}`} it={it} job={jobs.find((j) => j.project === it.project && j.issue === it.issue && j.status === "running")} />
          ))}
        </ol>
      )}
    </aside>
  );
}

function Item({ it, job }: { it: InboxItem; job?: EngineJob }) {
  const { said } = useOffers();
  const now = useNow();
  const words = useWords();
  const kind = kindOf(it, job) ?? "impediment";
  const waited = useWaited(it.project ?? "", it.issue ?? "", it.parked_at);
  return (
    <li className={s.item}>
      <div className={s.top}>
        <Dot tone={kind === "rate_limit" ? "clock" : "alarm"} />
        <Link to="/p/$project" params={{ project: it.project ?? "" }} className={s.who}>
          {it.project} #{it.issue}
        </Link>
        <span className={s.kind}>{needLabel(words, kind)}</span>
        <WaitedFor waited={waited} now={now} className={s.when} />
      </div>
      {it.title && <p className={s.cardTitle}>{it.title}</p>}
      <p className={s.q}>{questionOf(kind, it, job, said)}</p>
      <Evidence need={it} job={job} />
      {kind === "decision" && <DecisionFacts need={it} job={job} />}
      <GateFacts project={it.project ?? ""} issue={it.issue ?? ""} need={it} job={job} atMerge={kind === "merge"} />
      <Answers project={it.project ?? ""} issue={it.issue ?? ""} kind={kind} need={it} job={job} />
    </li>
  );
}
