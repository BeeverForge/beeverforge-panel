// What a person deciding at a merge gate is told beside Merge: what this platform's own review
// found (the verdict, the server's sentence and every point it sent), whether the requester has
// tried the change and accepted it, and whether a preview of it is up or out of date. One piece,
// drawn the same on the red plate, on a strip, in the Needs you column, on a line's page and in the
// card's drawer, so that a pull request the review rejected and one it approved are never the same
// pixels (#65).
// Every word is the server's: this decides nothing, and shows what it was sent.
import { Link } from "@tanstack/react-router";
import type { EngineJob, InboxItem } from "../../api/types";
import { Icon } from "../../ui/Icon";
import { safeHref } from "../../ui/safeHref";
import { useWords } from "../../api/words";
import { acceptedOf, linkOfLook, lookOf, usePreviewAtGate, type Ground } from "./gate";
import { useGateRun, type GateRun } from "./gateRun";
import { Looked } from "./Looked";
import s from "./gateFacts.module.css";

const clockTime = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

interface Props {
  project: string;
  issue: string;
  need?: InboxItem;
  job?: EngineJob;
  /** Whether Merge is on offer here: the preview is only asked about at a gate. */
  atMerge: boolean;
  /** Drawn on the card itself, whose own Preview section says all this would of it: not asked, not said. */
  onCard?: boolean;
  ground?: Ground;
}

/** The pull request's address as the server sent it: a usable one to open, one that cannot be
 *  read (said, never linked), or nothing sent. Only http(s) is ever linked. */
function prOf(need?: InboxItem, job?: EngineJob): { href: string } | { unreadable: true } | null {
  const sent = need?.pr_url || job?.action?.pr_url;
  if (!sent) return null;
  // An address on the forge, or a path on this origin (the pull request's own page).
  const href = safeHref(sent);
  return href ? { href } : { unreadable: true };
}

export function GateFacts({ project, issue, need, job, atMerge, onCard = false, ground = "page" }: Props) {
  const review = need?.review;
  const accepted = acceptedOf(need, job);
  const preview = usePreviewAtGate(project, issue, atMerge && !onCard);
  const run = useGateRun(project, issue, job);
  const points = review?.points ?? [];
  const pr = atMerge ? prOf(need, job) : null;
  // The question beside these facts is the server's note, which says what was verified: only the
  // address to follow is added here.
  const look = lookOf(need, job);
  const where = linkOfLook(look);
  if (!where && !review?.word && !accepted && !preview && !pr && !run) return null;
  return (
    <div className={s.facts} data-ground={ground}>
      {look && where && <Looked look={look} linkOnly />}
      {pr && (
        <p className={s.line} data-pr={"href" in pr ? "link" : "unreadable"}>
          {"href" in pr ? (
            <a href={pr.href} target="_blank" rel="noopener noreferrer" className={s.pr}>
              Open the pull request<span className={s.sr}> and its review (opens in a new tab)</span>
            </a>
          ) : (
            <>
              <Icon name="alert" size={12} />
              <span>The pull request's link could not be read, so it cannot be opened from here.</span>
            </>
          )}
        </p>
      )}
      {review?.word && (
        <div className={s.review} data-level={review.level}>
          <p>
            <b className={s.word}>{review.word}</b>
            {review.clause ? ` — ${review.clause}` : ""}
          </p>
          {points.length > 0 && (
            <ul className={s.points} aria-label="What the review found">
              {points.map((point, i) => (
                <li key={`${i}${point}`}>{point}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {run && <GateRunLine run={run} />}
      {accepted && (
        // The requester's "that's it". Another head than the one they accepted is a warning, and
        // the sentence says so itself.
        <p className={s.line} data-tone={accepted.current === false ? "warn" : undefined} data-accepted>
          <Icon name={accepted.current === false ? "alert" : "check"} size={12} />
          <span>{accepted.said}</span>
        </p>
      )}
      {preview && (
        <p className={s.line} data-tone={preview.kind === "stale" ? "warn" : undefined} data-preview={preview.kind}>
          <Icon name={preview.kind === "stale" ? "alert" : "check"} size={12} />
          {preview.kind === "stale" ? (
            <span title={preview.all}>Preview stale — {preview.said}</span>
          ) : (
            <span>
              Preview up —{" "}
              <Link to="/p/$project/board" params={{ project }} search={{ card: issue, preview: true }}>
                open it from the card
              </Link>
            </span>
          )}
        </p>
      )}
    </div>
  );
}

/** The answer given here last, and what became of it: this stays when its toast has gone (#466). */
function GateRunLine({ run }: { run: GateRun }) {
  const word = useWords().gate.get(run.answer);
  const label = word?.label ?? run.answer;
  const at = clockTime(run.at);
  const said = {
    running: `${word?.doing ?? run.answer}, asked at ${at}.`,
    unanswered: `${label} got no clear answer at ${at}, so it is not known whether it was taken. ${run.said}`,
    refused: `${label} was refused at ${at}. ${run.said}`,
    ended: `${label} ended at ${at}. ${run.said}`,
  };
  return (
    <p className={s.line} data-tone={run.tone === "warn" ? "warn" : undefined} data-gate-run={run.phase}>
      <Icon name={run.phase === "running" ? "clock" : run.tone === "warn" ? "alert" : "check"} size={12} />
      <span>{said[run.phase]}</span>
    </p>
  );
}
