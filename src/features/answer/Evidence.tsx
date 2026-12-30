// The lines a note carries under its question: the failing check, its step, a link to the run and
// an excerpt of its log, one to a line. They are the server's words, drawn as they were written,
// in a block of their own (the core's page does the same with `data-park-evidence`). An address
// among them is a link when it is a web address (`safeHref`, #228) and stays text when it is not.
import { Fragment, useContext } from "react";
import { useOffers } from "../../api/offers";
import type { EngineJob, InboxItem } from "../../api/types";
import { safeHref } from "../../ui/safeHref";
import { evidenceOf, splitNote } from "./Answers";
import { cutByServer, OpenRun, RUN_DETAILS } from "./cutReason";
import s from "./evidence.module.css";

// Anything written as an address; which of them may be followed is `safeHref`'s to say, not this.
const ADDRESS = /\b[a-z][a-z\d+.-]*:[^\s<>"']+/gi;
/** What ends a sentence, not an address: kept outside the link. */
const TRAILING = /[.,;:!?)\]}]+$/;

function Words({ line }: { line: string }) {
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const m of line.matchAll(ADDRESS)) {
    const at = m.index ?? 0;
    const sent = m[0].replace(TRAILING, "");
    const web = safeHref(sent, { rooted: false });
    if (!web) continue;
    if (at > from) parts.push(line.slice(from, at));
    parts.push(
      <a key={at} href={web} target="_blank" rel="noreferrer noopener">
        {sent}
      </a>,
    );
    from = at + sent.length;
  }
  parts.push(line.slice(from));
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>{p}</Fragment>
      ))}
    </>
  );
}

/** Says that a reason ends where the SERVER cut it, so that the cut is not taken for the end of the sentence, and
 *  opens the run's details, which have the whole of it (#465). It says "the rest", and not that there is one: a core
 *  up to 0.4.3 has no more to give, and the details then say so and hold the run's log. Where the deployment's sentence
 *  took the place of the clause that was cut (#364), no cut is drawn to point at, and the way to the rest stays. */
export function CutReason({ need, job, onPlate }: { need?: InboxItem; job?: EngineJob; onPlate?: boolean }) {
  const openRun = useContext(OpenRun);
  const { said } = useOffers();
  const project = need?.project ?? job?.project;
  const issue = need?.issue ?? job?.issue;
  const note = need?.note || job?.action?.note || "";
  if (!project || !issue || !cutByServer(note)) return null;
  const rest = "Read the rest in the run's details";
  return (
    <p className={s.cut} data-plate={onPlate || undefined}>
      {cutByServer(said(splitNote(note).first)) && "The server cut this reason where it says “…”. "}
      {openRun ? (
        // The key finds what stands for this button when its ask turned over to the plate meanwhile.
        <button type="button" aria-label={`${rest}: ${project} #${issue}`} data-focus-key={`rest:${project}#${issue}`} onClick={() => openRun(project, issue)}>
          {rest}
        </button>
      ) : (
        `Read the rest in ${RUN_DETAILS}.`
      )}
    </p>
  );
}

export function Evidence({ need, job, onPlate }: { need?: InboxItem; job?: EngineJob; onPlate?: boolean }) {
  const lines = evidenceOf(need, job);
  const cut = <CutReason need={need} job={job} onPlate={onPlate} />;
  if (!lines.length) return cut;
  return (
    <>
      {cut}
      <pre className={s.evidence} data-park-evidence data-plate={onPlate || undefined}>
        {lines.map((line, i) => (
          <Fragment key={i}>
            {i > 0 && "\n"}
            <Words line={line} />
          </Fragment>
        ))}
      </pre>
    </>
  );
}
