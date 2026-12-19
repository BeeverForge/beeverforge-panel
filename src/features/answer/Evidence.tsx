// The lines a note carries under its question: the failing check, its step, a link to the run and
// an excerpt of its log, one to a line. They are the server's words, drawn as they were written,
// in a block of their own (the core's page does the same with `data-park-evidence`). An address
// among them is a link when it is a web address (`safeHref`, #228) and stays text when it is not.
import { Fragment } from "react";
import type { EngineJob, InboxItem } from "../../api/types";
import { safeHref } from "../../ui/safeHref";
import { evidenceOf } from "./Answers";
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

export function Evidence({ need, job, onPlate }: { need?: InboxItem; job?: EngineJob; onPlate?: boolean }) {
  const lines = evidenceOf(need, job);
  if (!lines.length) return null;
  return (
    <pre className={s.evidence} data-park-evidence data-plate={onPlate || undefined}>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && "\n"}
          <Words line={line} />
        </Fragment>
      ))}
    </pre>
  );
}
