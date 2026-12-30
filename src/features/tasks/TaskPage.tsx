// One task's records, from `/api/v1/tasks/{project}/{ref}` (#19): attempts, parks, reviews with
// their findings and the criteria each recorded, gates, and the way to its card, log and pull
// request. Nothing is read from the configuration in force now.
import type { ReactNode } from "react";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { q } from "../../api/queries";
import type { TaskAttempt, TaskCriteria, TaskFinding, TaskGate, TaskPark, TaskRead, TaskReview } from "../../api/types";
import { Note, Skeleton } from "../../ui/Button";
import { safeHref } from "../../ui/safeHref";
import { Said } from "../../ui/text";
import { Figure } from "./Figure";
import { cost, count, NOT_RECORDED, spaced, text, unpriced, unreadSaid, wall, when } from "./words";
import s from "./tasks.module.css";

export function TaskPage() {
  const { project, ref } = useParams({ from: "/p/$project/costs/tasks/$ref" });
  const search = useSearch({ from: "/p/$project/costs/tasks/$ref" });
  const read = useQuery(q.task(project, ref));
  const task = read.data;
  const error = task ? null : (read.error ?? read.failureReason);
  return (
    <div className={s.page}>
      <header className={s.head}>
        <p className={s.back}>
          <Link to="/p/$project/costs/tasks" params={{ project }} search={search}>
            Back to the tasks
          </Link>
        </p>
        <h1>
          Task #{ref}
          {task?.title ? ` — ${task.title}` : ""}
        </h1>
      </header>
      {error ? (
        <Note tone="alarm" icon="alert">
          {unreadSaid(error, "task records")}
        </Note>
      ) : !task ? (
        <div className={s.stack} aria-busy="true">
          <Skeleton w="100%" h={90} />
          <Skeleton w="100%" h={200} />
        </div>
      ) : (
        <Records project={project} issue={ref} task={task} />
      )}
    </div>
  );
}

function Records({ project, issue, task }: { project: string; issue: string; task: TaskRead }) {
  const pr = safeHref(task.pr_url, { rooted: false });
  const said = task.said ?? {};
  // The server's sentence for a journal that is not here or would not be read.
  const noJournal = task.journal === "read" ? "" : (said.journal ?? `The journal of this task was not read, so this is ${NOT_RECORDED}.`);
  return (
    <>
      <nav className={s.links} aria-label="This task elsewhere">
        <Link to="/p/$project/board" params={{ project }} search={{ card: issue }}>
          Open the card
        </Link>
        <Link to="/p/$project/logs/$issue" params={{ project, issue }}>
          Run log and journal
        </Link>
        {pr ? (
          <a href={pr} target="_blank" rel="noreferrer">
            Pull request
          </a>
        ) : (
          <span className={s.muted}>Pull request: {task.pr_url ?? NOT_RECORDED}</span>
        )}
      </nav>
      {task.title == null && <p className={s.muted}>Title: {NOT_RECORDED}.</p>}
      {task.store === "none" && <Note>This deployment keeps no readable metrics store, so repairs, people stepping in and cost are {NOT_RECORDED}.</Note>}

      <TaskSection title="Why it is listed">
        {task.why?.length ? (
          <ul className={s.why}>
            {task.why.map((why) => (
              <li key={why.reason}>
                <Said text={why.said ?? spaced(why.reason)} />
              </li>
            ))}
          </ul>
        ) : (
          <p>Nothing recorded lists it. That does not show it went well.</p>
        )}
        <dl className={s.figures}>
          <Figure k="Repair passes" v={count(task.repairs)} />
          <Figure k="A person stepped in" v={count(task.interventions)} />
          <Figure k="Reviews that judged nothing" v={count(task.inconclusive_reviews)} />
          <Figure k="Recorded cost" v={cost(task.cost_usd)} note={unpriced(task.unpriced_passes)} />
          <Figure k="State" v={spaced(task.state)} />
        </dl>
        {said.acceptance && task.acceptance == null && <p className={s.muted}>{said.acceptance}</p>}
      </TaskSection>

      <TaskSection title="Attempts" shown={task.attempts?.length} total={task.attempts_total}>
        <Attempts rows={(task.attempts ?? []) as TaskAttempt[]} total={task.attempts_total} />
      </TaskSection>

      <TaskSection title="Parks" shown={task.parks?.length} total={task.parks_total}>
        {task.parks_total == null ? (
          <p>Parks: {NOT_RECORDED}.</p>
        ) : !task.parks?.length ? (
          <p>The card record holds no park.</p>
        ) : (
          <ol className={s.entries}>
            {(task.parks as TaskPark[]).map((park, i) => (
              <li key={i}>
                <p className={s.muted}>
                  {when(park.ts)} · by {text(park.by)} · cause: {spaced(park.cause)}
                </p>
                <p className={s.wrap}>{park.note == null ? `Note ${NOT_RECORDED}.` : <Said text={park.note} />}</p>
              </li>
            ))}
          </ol>
        )}
      </TaskSection>

      <TaskSection title="Reviews" shown={task.reviews?.length} total={task.reviews_total}>
        {noJournal ? (
          <p>{noJournal}</p>
        ) : !task.reviews?.length ? (
          <p>The journal holds no review, so what a review found is {NOT_RECORDED}.</p>
        ) : (
          <ol className={s.entries}>
            {task.reviews.map((review, i) => (
              <Review key={i} review={review} />
            ))}
          </ol>
        )}
        {(noJournal || !task.reviews?.length) && said.criteria && <p className={s.muted}>Review criteria: {said.criteria}</p>}
      </TaskSection>

      <TaskSection title="Gates" shown={task.gates?.length} total={task.gates_total}>
        {noJournal ? (
          <p>{noJournal}</p>
        ) : !task.gates?.length ? (
          <p>The journal holds no gate result, so whether the gates passed is {NOT_RECORDED}.</p>
        ) : (
          <ol className={s.entries}>
            {(task.gates as TaskGate[]).map((gate, i) => (
              <li key={i}>
                <p className={s.wrap}>{text(gate.result)}</p>
                <p className={s.muted}>
                  {when(gate.ts)} · command: {gate.command ? <code>{gate.command}</code> : NOT_RECORDED} · exit code: {count(gate.exit_code)}
                </p>
              </li>
            ))}
          </ol>
        )}
      </TaskSection>
    </>
  );
}

function TaskSection({ title, shown, total, children }: { title: string; shown?: number; total?: number | null; children: ReactNode }) {
  return (
    <section className={s.box} aria-label={title}>
      <h2>{title}</h2>
      {total != null && shown != null && total > shown && (
        <p className={s.muted}>
          The newest {shown} of {total}.
        </p>
      )}
      {children}
    </section>
  );
}

function Attempts({ rows, total }: { rows: TaskAttempt[]; total: number | null | undefined }) {
  // No job row is not an attempt that did not happen: a card only a journal names has none.
  if (!rows.length) return <p>Attempts: {total ? "not sent by the server" : NOT_RECORDED}.</p>;
  return (
    // Focusable so a keyboard can scroll the columns a narrow screen hides.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className={s.tableWrap} role="region" aria-label="Attempts table" tabIndex={0}>
      <table className={s.table}>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">State</th>
            <th scope="col">Repair passes</th>
            <th scope="col">Review rounds</th>
            <th scope="col">Recoveries</th>
            <th scope="col">Time</th>
            <th scope="col">Cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a, i) => (
            <tr key={i}>
              <td>{when(a.ts)}</td>
              <td>{spaced(a.state)}</td>
              <td>{count(a.repair_passes)}</td>
              <td>{count(a.review_rounds)}</td>
              <td>{count(a.recoveries)}</td>
              <td>{wall(a.wall_s)}</td>
              <td>{cost(a.total_cost_usd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Review({ review }: { review: TaskReview }) {
  const findings = review.findings as TaskFinding[] | null | undefined;
  return (
    <li>
      <h3>
        {text(review.verdict)}
        {review.inconclusive && " · judged nothing"}
      </h3>
      <p className={s.muted}>
        {when(review.ts)} · findings: {count(review.findings_count)} · cost: {cost(review.cost_usd)}
      </p>
      {findings?.length ? (
        <ul className={s.findings} aria-label="Findings">
          {findings.map((f, i) => (
            <li key={i}>
              <p className={s.muted}>
                Severity: {text(f.severity)}
                {f.file && (
                  <>
                    {" · "}
                    <code>{f.line != null ? `${f.file}:${f.line}` : f.file}</code>
                  </>
                )}
                {f.criterion && ` · criterion: ${f.criterion}`}
                {f.in_scope === false && " · outside this pull request's scope"}
              </p>
              <p className={s.wrap}>{text(f.description)}</p>
            </li>
          ))}
        </ul>
      ) : review.findings_count !== 0 ? (
        <p className={s.muted}>The findings themselves: {NOT_RECORDED}.</p>
      ) : null}
      <Criteria criteria={review.criteria} />
    </li>
  );
}

/** What THIS attempt recorded, or the server's sentence that it recorded nothing. */
function Criteria({ criteria }: { criteria: TaskCriteria | null | undefined }) {
  if (!criteria?.recorded) return <p className={s.muted}>Review criteria: {criteria?.said ?? NOT_RECORDED}</p>;
  const link = safeHref(criteria.source, { rooted: false });
  return (
    <div>
      <h4>Review criteria used</h4>
      <dl className={s.figures}>
        <Figure k="Id" v={text(criteria.id)} />
        <Figure k="Version" v={text(criteria.version)} />
        <Figure k="Hash" v={text(criteria.hash)} />
        <div>
          <dt>Source</dt>
          <dd>
            {link ? (
              <a href={link} target="_blank" rel="noreferrer">
                {criteria.source}
              </a>
            ) : (
              text(criteria.source)
            )}
          </dd>
        </div>
      </dl>
      {criteria.said && <p className={s.muted}>{criteria.said}</p>}
    </div>
  );
}
