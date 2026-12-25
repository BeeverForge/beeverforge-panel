// The tasks of a line that went badly in a window, each with why, in the server's own words (#19).
// Everything comes from `/api/v1/tasks/{project}`: the panel counts nothing of its own.
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { q } from "../../api/queries";
import type { TaskRow, TasksRead } from "../../api/types";
import { Button, Note, Skeleton } from "../../ui/Button";
import { Said } from "../../ui/text";
import { Figure } from "./Figure";
import type { Reason, TasksSearch } from "./search";
import { cost, count, filtersOf, spaced, unpriced, unreadSaid, when } from "./words";
import s from "./tasks.module.css";

const REASON_WORDS: Record<Reason, string> = {
  repair: "A repair pass",
  repeated: "Repeated repair (2 or more passes)",
  intervention: "A person stepped in",
  inconclusive_review: "A review that judged nothing",
  cost: "Cost at or above a figure",
};

const UNRECORDED: Record<string, string> = {
  repairs: "repair passes",
  interventions: "whether a person stepped in",
  inconclusive_reviews: "reviews",
  cost_usd: "cost",
};

export function TasksPage() {
  const { project } = useParams({ from: "/p/$project/costs/tasks" });
  const search = useSearch({ from: "/p/$project/costs/tasks" });
  const navigate = useNavigate();
  const narrow = (change: Partial<TasksSearch>) => void navigate({ to: "/p/$project/costs/tasks", params: { project }, search: { ...search, ...change }, replace: true });
  const awaitsCost = search.reason === "cost" && !search.cost;
  const read = useInfiniteQuery({ ...q.tasks(project, filtersOf(search)), enabled: !awaitsCost });
  const first = read.data?.pages[0];
  const tasks = read.data?.pages.flatMap((page) => page.tasks ?? []) ?? [];
  // Said from the first refusal, not after the last retry of a 503.
  const error = first ? null : (read.error ?? read.failureReason);
  const filtered = Object.values(search).some(Boolean);

  return (
    <div className={s.page}>
      <header className={s.head}>
        <p className={s.back}>
          <Link to="/p/$project/costs" params={{ project }}>
            Back to costs
          </Link>
        </p>
        <h1>Tasks that went badly</h1>
        {first?.said?.title && <p className={s.lede}>{first.said.title}</p>}
      </header>

      <form className={s.filters} aria-label="Filter the tasks" onSubmit={(e) => e.preventDefault()}>
        <label className={s.field}>
          <span>Why it is listed</span>
          <select value={search.reason ?? ""} onChange={(e) => narrow({ reason: (e.target.value || undefined) as Reason | undefined, cost: undefined })}>
            <option value="">Any reason</option>
            {Object.entries(REASON_WORDS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {search.reason === "cost" && (
          <label className={s.field}>
            <span>At least, in US$</span>
            {/* Uncontrolled: held to the address, a typed "0." was emptied before "0.5" could be written. */}
            <input type="number" min="0.01" step="0.01" defaultValue={search.cost} onChange={(e) => narrow({ cost: Number(e.target.value) > 0 ? Number(e.target.value) : undefined })} />
          </label>
        )}
        <label className={s.field}>
          <span>From (UTC)</span>
          <input type="date" value={search.from ?? ""} onChange={(e) => narrow({ from: e.target.value || undefined })} />
        </label>
        <label className={s.field}>
          <span>To (UTC)</span>
          <input type="date" value={search.to ?? ""} onChange={(e) => narrow({ to: e.target.value || undefined })} />
        </label>
        {filtered && (
          <Button tier="quiet" size="sm" onClick={() => narrow({ reason: undefined, from: undefined, to: undefined, cost: undefined })}>
            Clear filters
          </Button>
        )}
      </form>

      {awaitsCost ? (
        <Note>Name the cost in US$ a task is listed from.</Note>
      ) : error ? (
        <Note tone="alarm" icon="alert">
          {unreadSaid(error, "tasks")}
        </Note>
      ) : !first ? (
        <div className={s.stack} aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} w="100%" h={96} />
          ))}
        </div>
      ) : (
        <>
          <Summary read={first} shown={tasks.length} />
          {tasks.length ? (
            <ol className={s.tasks} aria-label="Tasks">
              {tasks.map((task) => (
                <Row key={task.ref} project={project} task={task} search={search} />
              ))}
            </ol>
          ) : (
            <Note>
              {!first.in_window
                ? "Nothing was recorded about any task in this window."
                : filtered
                  ? "No task recorded in this window matches these filters."
                  : "No task recorded in this window is listed as gone badly. That does not show they went well: see what was not recorded."}
            </Note>
          )}
          {read.hasNextPage && (
            <div className={s.moreRow}>
              <Button busy={read.isFetchingNextPage} onClick={() => void read.fetchNextPage()}>
                Show more tasks
              </Button>
            </div>
          )}
          {read.isFetchNextPageError && (
            <Note tone="alarm" icon="alert">
              The next tasks could not be read — {read.error.message}
            </Note>
          )}
        </>
      )}
    </div>
  );
}

function Summary({ read, shown }: { read: TasksRead; shown: number }) {
  const lacking = Object.entries(read.not_recorded ?? {}).filter(([, n]) => n > 0);
  return (
    <section className={s.summary} aria-label="What this list covers">
      {read.said?.store && <Note>{read.said.store}</Note>}
      <p role="status">
        {shown} shown of {count(read.total)} listed; {count(read.in_window)} with something recorded in the window.
      </p>
      {read.not_recorded == null ? (
        <p>How many tasks lack a fact was not recorded.</p>
      ) : lacking.length ? (
        <>
          <p>Of those in the window, not recorded:</p>
          <ul className={s.facts}>
            {lacking.map(([key, n]) => (
              <li key={key}>
                {UNRECORDED[key] ?? spaced(key)}: {n}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {read.said?.scope && <p className={s.muted}>{read.said.scope}</p>}
    </section>
  );
}

function Row({ project, task, search }: { project: string; task: TaskRow; search: TasksSearch }) {
  const ref = task.ref ?? "";
  const without = unpriced(task.unpriced_passes);
  return (
    <li className={s.task}>
      <h2>
        <Link to="/p/$project/costs/tasks/$ref" params={{ project, ref }} search={search}>
          #{ref} {task.title ?? "(title not recorded)"}
        </Link>
      </h2>
      <ul className={s.why} aria-label="Why it is listed">
        {(task.why ?? []).map((why) => (
          <li key={why.reason}>
            <Said text={why.said ?? spaced(why.reason)} />
          </li>
        ))}
      </ul>
      <dl className={s.figures}>
        <Figure k="Repair passes" v={count(task.repairs)} />
        <Figure k="A person stepped in" v={count(task.interventions)} />
        <Figure k="Reviews that judged nothing" v={count(task.inconclusive_reviews)} />
        <Figure k="Recorded cost" v={cost(task.cost_usd)} note={without} />
        <Figure k="State" v={spaced(task.state)} />
        <Figure k="Last recorded" v={when(task.last_recorded)} />
      </dl>
    </li>
  );
}
