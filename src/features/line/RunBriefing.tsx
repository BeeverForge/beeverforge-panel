// One run, explained: how long, how much, why it is where it is, what the review found, every
// gate and check, its preview when it has a pull request, and its log. Opened beside the floor,
// never instead of it.
import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import type { CiCheck, JobDetail } from "../../api/types";
import { useWords } from "../../api/words";
import { duration, money } from "../../live/clock";
import { Dialog } from "../../ui/Dialog";
import { Dot, Note, Skeleton, type Tone } from "../../ui/Button";
import { EngineLink, engineReadOf } from "../../ui/EngineLink";
import { safeHref } from "../../ui/safeHref";
import { useEngine } from "../../live/useLiveQueries";
import { Said } from "../../ui/text";
import { LogFeed } from "../logs/LogFeed";
import { NO_JOURNAL } from "../logs/workerOutput";
import { AskAgain } from "../board/AskAgain";
import { Preview } from "../board/Preview";
import { previewUnit } from "../board/previewUnit";
import { cutByServer } from "../answer/cutReason";
import { leadInto, NO_REASON, READ_AGAIN_FOR_MS, READ_AGAIN_MS } from "./whyItFailed";
import s from "./line.module.css";

// A check's state, in words. The core sends one of four buckets (`contracts/checks.py`: pass,
// fail, pending, skip), reading a cancelled check as a failure on purpose, so a cancelled required
// check never reads as green; `cancel` and `skipping` are the vendor spellings it reads them from,
// and an older core passed them through. Gold is for a card that moves, so nothing here is gold.
const BUCKETS: Record<string, { said: string; tone: Tone }> = {
  pass: { said: "passed", tone: "ok" },
  fail: { said: "failed", tone: "alarm" },
  cancel: { said: "cancelled", tone: "alarm" },
  pending: { said: "pending", tone: "idle" },
  skip: { said: "skipped", tone: "idle" },
  skipping: { said: "skipped", tone: "idle" },
};

/** What a check came to, in words and a tone. An advisory check cannot stop the merge, so it is
 *  never red, whatever it came to. A failure whose forge said it was cancelled says so. One the forge
 *  ended before its first step said nothing about the change, so it is neither called failed nor drawn
 *  as an alarm (#469): that a required one holds the merge is said in words, under it. */
function checkState(c: CiCheck): { said: string; tone: Tone } {
  if (c.never_started) return { said: "did not start", tone: "idle" };
  const bucket = (c.bucket ?? "").toLowerCase();
  const known = BUCKETS[bucket];
  const said = bucket === "fail" && /^cancel/i.test(c.state ?? "") ? "cancelled" : (known?.said ?? (bucket || "no state given"));
  const tone = known?.tone ?? "idle";
  return { said, tone: c.advisory && tone === "alarm" ? "idle" : tone };
}

/** Why the job is where it is, and the whole text it failed with where the core gives one (#465): its lines kept,
 *  and not cut, folded or scrolled in a box of its own. The sentence quotes the beginning of that text, which is
 *  then said once. `heading` takes the focus of whoever asked for the reason. The sentence is the server's, and names
 *  no command where nobody here can run one (#364); the text is the run's output, and stays as it was written. */
function Why({ detail: d, atReason, heading }: { detail: JobDetail; atReason: boolean; heading: React.RefObject<HTMLHeadingElement | null> }) {
  const id = useId();
  const { said } = useOffers();
  const why = d.why ?? "";
  if (!d.failure)
    return (
      <>
        {why && <p className={s.why}>{said(why)}</p>}
        {atReason && cutByServer(why) && <p className={s.sub}>The server cut this reason and gives no more of it. The log below may hold the rest.</p>}
      </>
    );
  // Told by the text it quotes, so before a command in that is anything else.
  const lead = leadInto(why, d.failure) ?? why;
  return (
    <section aria-labelledby={id}>
      <h3 id={id} ref={heading} tabIndex={-1} className={s.h3} data-opens-here={atReason ? "" : undefined}>
        Why it failed
      </h3>
      {lead && <p className={s.why}>{said(lead)}</p>}
      {d.failure_cut && <p className={s.sub}>The text was longer than the server keeps: this is its end.</p>}
      <pre className={s.failure}>{d.failure}</pre>
    </section>
  );
}

/** `atReason`: opened to read why the job failed, so that is where the focus goes. */
export function RunBriefing({ project, issue, atReason = false, onClose }: { project: string; issue: string; atReason?: boolean; onClose: () => void }) {
  const { said } = useOffers();
  const detail = useQuery(q.jobDetail(project, issue));
  const engine = useEngine();
  const events = useQuery(q.jobEvents(project, issue));
  const words = useWords();
  const d = detail.data;
  const pr = safeHref(d?.pr_url);

  const late = d?.ci_checks?.some((c) => c.no_reason === "not-yet") ?? false;
  const { refetch } = detail;
  useEffect(() => {
    if (!late) return;
    // One that is on its way is left to land: the details can take as long to read as the wait between two.
    const every = window.setInterval(() => void refetch({ cancelRefetch: false }), READ_AGAIN_MS);
    const enough = window.setTimeout(() => window.clearInterval(every), READ_AGAIN_FOR_MS + READ_AGAIN_MS / 2);
    return () => (window.clearInterval(every), window.clearTimeout(enough));
  }, [late, refetch]);

  // Details that are there already have the focus from the drawer, as it opens (`data-opens-here`). Those that
  // came after it did are given it here, once: the drawer held nothing else until then.
  const reason = useRef<HTMLHeadingElement>(null);
  const [waited] = useState(detail.isPending);
  const came = !detail.isPending;
  useEffect(() => {
    if (atReason && waited && came) reason.current?.focus();
  }, [atReason, waited, came]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} variant="drawer" title={`${project} #${issue}${d?.title ? ` — ${d.title}` : ""}`}>
      {detail.isPending ? (
        <div className={s.brief}>
          <Skeleton w="50%" h={18} />
          <Skeleton w="90%" h={14} />
          <Skeleton w="100%" h={160} />
        </div>
      ) : d?.error ? (
        <Note tone="alarm" icon="alert">
          {said(d.error)}. The run's journal may still have its log: <Link to="/p/$project/logs/$issue" params={{ project, issue }}>open the log</Link>.
        </Note>
      ) : d ? (
        <div className={s.brief}>
          <dl className={s.facts}>
            <div>
              <dt>State</dt>
              <dd>{(d.state ?? d.status ?? "").replaceAll("_", " ")}</dd>
            </div>
            <div>
              <dt>Took</dt>
              <dd>{duration(d.runtime_ms)}</dd>
            </div>
            <div>
              <dt>Cost</dt>
              <dd>{money(d.cost_usd)}</dd>
            </div>
            <div>
              <dt>Repairs</dt>
              <dd>{d.repair_attempts ?? "—"}</dd>
            </div>
            {d.deploy && (
              <div>
                <dt>Deploy</dt>
                <dd>{words.deploys.get(d.deploy) ?? d.deploy.replaceAll("_", " ")}</dd>
              </div>
            )}
          </dl>
          <Why detail={d} atReason={atReason} heading={reason} />
          {d.review && (
            <section>
              <h3 className={s.h3}>
                {/* The core scores a review from 0 to 100 (`contracts/review.py`). */}
                Review — {d.review.decision?.replaceAll("_", " ")} {d.review.score != null && `· score ${d.review.score}/100`}
              </h3>
              {d.review.summary && <p className={s.sub}>{d.review.summary}</p>}
              {!!d.review.findings?.length && (
                <ul className={s.findings}>
                  {d.review.findings.map((f, i) => (
                    <li key={i} data-sev={f.severity}>
                      <b>{f.severity}</b> {f.description}{" "}
                      {f.file && (
                        <code>
                          {f.file}
                          {f.line ? `:${f.line}` : ""}
                        </code>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {!!d.gates?.length && (
            <section>
              <h3 className={s.h3}>Gates</h3>
              <ul className={s.gatesList}>
                {d.gates.map((g) => (
                  <li key={g.name}>
                    <Dot tone={g.passed ? "ok" : "alarm"} /> {g.name} {g.passed ? "passed" : "failed"}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!!d.ci_checks?.length && (
            <section>
              <h3 className={s.h3}>CI checks{d.ci_provider ? ` (${d.ci_provider})` : ""}</h3>
              <ul className={s.checks}>
                {d.ci_checks.map((c, i) => {
                  const state = checkState(c);
                  const page = safeHref(c.url, { rooted: false });
                  const none = NO_REASON[c.no_reason ?? ""];
                  return (
                    <li key={`${c.name}-${i}`}>
                      <span className={s.checkHead}>
                        <Dot tone={state.tone} /> {c.name} <span className={s.checkState}>{state.said}</span>
                      </span>
                      {/* Somebody else's text, quoted as theirs: never markup, and no address in it is followed. */}
                      {c.reason ? <span className={s.checkWhy}>The forge says: “{c.reason}”</span> : none && <span className={s.sub}>{none}</span>}
                      {c.advisory && <span className={s.sub}>Advisory: it does not block the merge.</span>}
                      {c.never_started && c.blocking && <span className={s.sub}>Required: the merge needs it to run and pass.</span>}
                      {c.kind === "process" && <span className={s.sub}>Settled by a person on the forge, not by a change to the code.</span>}
                      {/* The rest of what it came to is the forge's to explain. */}
                      {page && (
                        <a className={s.sub} href={page} target="_blank" rel="noreferrer" aria-label={`Open it on the forge: ${c.name} (in a new tab)`}>
                          Open it on the forge
                        </a>
                      )}
                      {c.remedy && <span className={s.sub}>{said(c.remedy)}</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {!!d.suppressions?.length && (
            <section>
              <h3 className={s.h3}>Suppressions the change adds</h3>
              <ul className={s.findings}>
                {d.suppressions.map((x, i) => (
                  <li key={i}>
                    <b>{x.kind}</b> <code>{x.file}</code> {x.snippet}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className={s.briefLinks}>
            {d.pr_url &&
              (pr ? (
                <a href={pr} onClick={onClose}>
                  Pull request
                </a>
              ) : (
                // An address that is not a web one is said, never followed (#228).
                <span className={s.sub}>The pull request's link could not be read, so it cannot be opened from here.</span>
              ))}
            <Link to="/p/$project/logs/$issue" params={{ project, issue }} onClick={onClose}>
              The full log
            </Link>
            <EngineLink href={d.temporal_url} hint={engine.data?.ui_hint} read={engineReadOf(engine)} what={`run #${issue}`} label="Open in the engine" iconAfter size={12} className={s.briefEngine} offClassName={s.briefEngineOff} />
          </div>
          {/* A run with a pull request has a change to try: its preview is offered here as on its
              card, so the change can be tried where its review and checks are read. */}
          {d.pr_url && <Preview project={project} unit={previewUnit(issue)} />}
          <section>
            <h3 className={s.h3}>Log</h3>
            {events.isError ? (
              <Note tone="alarm">This run's log could not be read — {(events.error as Error).message}
                <AskAgain read={events} />
              </Note>
            ) : (
              <>
                {(events.data?.length ?? 0) > 400 && (
                  <Note>
                    Showing the last 400 of {events.data?.length} lines. The full log is linked above.
                  </Note>
                )}
                <LogFeed events={(events.data ?? []).slice(-400)} height={320} label={`Log of ${project} #${issue}`} empty={events.isPending ? "Reading the log…" : <Said text={NO_JOURNAL} aside />} />
              </>
            )}
          </section>
        </div>
      ) : (
        <Note tone="alarm">
          {(detail.error as Error | null)?.message ?? "This run could not be read."}
          <AskAgain read={detail} />
        </Note>
      )}
    </Dialog>
  );
}
