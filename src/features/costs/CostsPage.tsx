// What the factory cost, and what it bought: spend by day, model and harness, the time and cost of
// every task, how many cards merged untouched, and the knowledge-map A/B. Filters narrow spend by
// pass; autonomy is the card record's and is never re-filtered. Tokens and the share of the input the
// cache served are re-added from the runs, so they follow the same filters as the spend.
import { Fragment, useMemo, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { q } from "../../api/queries";
import type { Autonomy, MetricsProduct, MetricsRun, MetricsTask, TokenCounts } from "../../api/types";
import { useWords, type KnowledgeArm } from "../../api/words";
import { useProjects } from "../../live/useLiveQueries";
import { duration, money } from "../../live/clock";
import { Button, Note, Skeleton } from "../../ui/Button";
import { TechLeadDoor } from "../line/TechLeadDoor";
import { TasksDoor } from "../tasks/TasksDoor";
import { ArmBars, Bars, DayChart } from "./Charts";
import s from "./costs.module.css";

/** The arm a task ran in, as the server names it. A task with none on its record is the baseline's. */
const armOf = (arms: readonly KnowledgeArm[], knowledge?: string | null) =>
  arms.find((a) => (knowledge ? a.key === knowledge : a.part === "baseline"));

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q2) => p - q2);
  const m = a.length >> 1;
  return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
};
const tok = (v: number | null) => (v == null ? "—" : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v)));

/** Some runs' tokens, added as the core adds them (`metrics_view._tokens`): a run that did not report
 *  the cache is counted apart and left out of the share, top and bottom, never read as zero. */
function tokensOf(runs: MetricsRun[]): TokenCounts {
  const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const reported = (xs: (number | null | undefined)[]) => {
    const said = xs.filter((x): x is number => x != null);
    return said.length ? total(said) : null;
  };
  const measured = runs.filter((r) => r.input_tokens != null && r.cache_read_tokens != null && r.cache_creation_tokens != null);
  const of = total(measured.map((r) => r.input_tokens! + r.cache_read_tokens! + r.cache_creation_tokens!));
  return {
    input_tokens: total(runs.map((r) => r.input_tokens ?? 0)),
    output_tokens: total(runs.map((r) => r.output_tokens ?? 0)),
    cache_read_tokens: reported(runs.map((r) => r.cache_read_tokens)),
    cache_creation_tokens: reported(runs.map((r) => r.cache_creation_tokens)),
    cache_share: of ? total(measured.map((r) => r.cache_read_tokens!)) / of : null,
    cache_unmeasured_runs: runs.length - measured.length,
  };
}

/** A cache figure with the runs it leaves out: "not measured" and how many, never a zero for them. */
function withUnmeasured(value: string | null, n = 0) {
  if (!n) return value ?? "—";
  const runs = `${n} ${n === 1 ? "run" : "runs"}`;
  return value == null ? `not measured (${runs})` : `${value} · ${runs} not measured`;
}
const cacheRead = (c: TokenCounts) => withUnmeasured(c.cache_read_tokens == null ? null : tok(c.cache_read_tokens), c.cache_unmeasured_runs);
const cacheWritten = (c: TokenCounts) => withUnmeasured(c.cache_creation_tokens == null ? null : tok(c.cache_creation_tokens), c.cache_unmeasured_runs);
const cacheBoth = (c: TokenCounts) =>
  withUnmeasured(c.cache_read_tokens == null && c.cache_creation_tokens == null ? null : `${tok(c.cache_read_tokens ?? null)} / ${tok(c.cache_creation_tokens ?? null)}`, c.cache_unmeasured_runs);
const cacheShare = (c: TokenCounts) => withUnmeasured(c.cache_share == null ? null : `${Math.round(c.cache_share * 100)}%`, c.cache_unmeasured_runs);

type SortKey = "date" | "cost_usd" | "wall_s" | "turns" | "ticket";

export function CostsPage() {
  const { project } = useParams({ from: "/p/$project/costs" });
  const metrics = useQuery(q.metrics(project));
  const { arms } = useWords();
  const d = metrics.data;
  const lines = useProjects().data;
  const removed = lines ? (d?.projects ?? []).filter((name) => !lines.some((l) => l.name === name)) : [];
  const [f, setF] = useState({ model: "", harness: "", role: "", know: "", from: "", to: "" });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: -1 });

  const view = useMemo(() => {
    const runs = (d?.runs ?? []).filter(
      (r) => (!f.model || r.model === f.model) && (!f.harness || r.harness === f.harness) && (!f.role || r.role === f.role) && (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to),
    );
    // The server marks each run `board` or `product`. Only board runs make tasks; the product
    // role's calls are counted apart, and the map filter (a task's arm) never reaches them.
    let board = runs.filter((r) => r.kind !== "product");
    const product = runs.filter((r) => r.kind === "product");
    let tickets = new Set(board.map((r) => r.ticket));
    let tasks = (d?.tasks ?? []).filter((t) => tickets.has(t.ticket));
    if (f.know) {
      tasks = tasks.filter((t) => (armOf(arms, t.knowledge)?.part === "treatment") === (f.know === "with"));
      tickets = new Set(tasks.map((t) => t.ticket));
      board = board.filter((r) => tickets.has(r.ticket));
    }
    const kept = [...board, ...product];
    const sum = (rs: MetricsRun[]) => rs.reduce((n, r) => n + (r.cost_usd ?? 0), 0);
    const boardCost = sum(board);
    const cost = boardCost + sum(product);
    const walls = tasks.map((t) => t.wall_s ?? 0).filter((x) => x > 0);
    const keyOf = (r: MetricsRun, k: "date" | "model" | "harness") => String(r[k] ?? "unknown");
    const sumBy = (k: "date" | "model" | "harness") =>
      kept.reduce<Record<string, number>>((acc, r) => {
        const key = keyOf(r, k);
        acc[key] = (acc[key] ?? 0) + (r.cost_usd ?? 0);
        return acc;
      }, {});
    const cacheBy = (k: "date" | "model" | "harness") => (key: string) => {
      const of = kept.filter((r) => keyOf(r, k) === key);
      return of.length ? `from cache: ${cacheShare(tokensOf(of))}` : null;
    };
    return { runs: kept, tasks, cost, boardCost, product, count: tickets.size, avgWall: walls.length ? walls.reduce((a, b) => a + b, 0) / walls.length : null, byDay: sumBy("date"), byModel: sumBy("model"), byHarness: sumBy("harness"), boardTokens: tokensOf(board), cacheByDay: cacheBy("date"), cacheByModel: cacheBy("model"), cacheByHarness: cacheBy("harness") };
  }, [d, f, arms]);

  // A core that does not count the cache sends no such field, and the page shows what it did before.
  const cached = !!d?.runs?.some((r) => r.cache_read_tokens !== undefined);
  const labels = { ...PRODUCT_WORDS, ...(d?.product?.said?.labels ?? {}) };
  const filtered = Object.values(f).some(Boolean);
  const options = (k: "model" | "harness" | "role") => [...new Set((d?.runs ?? []).map((r) => r[k]).filter(Boolean))] as string[];
  const sorted = [...view.tasks].sort((a, b) => {
    const av = a[sort.key] ?? 0;
    const bv = b[sort.key] ?? 0;
    return (av > bv ? 1 : av < bv ? -1 : 0) * sort.dir;
  });
  const th = (key: SortKey, label: string, num = false) => (
    <th className={num ? s.num : undefined} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => setSort((st) => ({ key, dir: st.key === key ? (st.dir === 1 ? -1 : 1) : -1 }))}>
        {label}
        {sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );

  return (
    <div className={s.page}>
      <header className={s.head}>
        <div className={s.headRow}>
          <h1>Costs</h1>
          <TasksDoor project={project} />
          <TechLeadDoor project={project} />
        </div>
        {!!removed.length && (
          // The picker offers the registered lines; spend outlives a line that was removed.
          <p className={s.removed}>
            Spend is also kept for projects no longer registered:{" "}
            {removed.map((name, i) => (
              <Fragment key={name}>
                {i > 0 && ", "}
                <Link to="/p/$project/costs" params={{ project: name }} aria-current={name === project ? "page" : undefined}>
                  {name}
                </Link>
              </Fragment>
            ))}
          </p>
        )}
      </header>

      {metrics.isPending ? (
        <div className={s.figures}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} w={120} h={48} style={{ marginRight: 28 }} />
          ))}
        </div>
      ) : metrics.isError || !d ? (
        <Note tone="alarm" icon="alert">
          Spend could not be read — {(metrics.error as Error | null)?.message ?? "no answer"}.
        </Note>
      ) : (
        <>
          <div className={s.filters} role="group" aria-label="Filters">
            <Select label="Model" value={f.model} onChange={(v) => setF({ ...f, model: v })} options={options("model")} />
            <Select label="Harness" value={f.harness} onChange={(v) => setF({ ...f, harness: v })} options={options("harness")} />
            <Select label="Role" value={f.role} onChange={(v) => setF({ ...f, role: v })} options={options("role")} />
            {/* Which arm had the map is the server's to say, so one that names no arm gives nothing to filter by. */}
            {!!arms.length && (
              <Select label="Map" value={f.know} onChange={(v) => setF({ ...f, know: v })} options={["with", "without"]} names={{ with: "with the map", without: "without the map" }} />
            )}
            <label className={s.field}>
              <span>From</span>
              <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
            </label>
            <label className={s.field}>
              <span>To</span>
              <input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
            </label>
            {Object.values(f).some(Boolean) && (
              <Button tier="quiet" size="sm" onClick={() => setF({ model: "", harness: "", role: "", know: "", from: "", to: "" })}>
                Clear filters
              </Button>
            )}
          </div>

          <dl className={s.figures}>
            <Figure k="spent" v={money(view.cost)} />
            <Figure k="tasks" v={String(view.count)} />
            <Figure k="per task" v={money(view.count ? view.boardCost / view.count : 0)} />
            <Figure k="time per task" v={duration(view.avgWall ? view.avgWall * 1000 : null)} />
          </dl>
          {!!view.product.length && (
            <p className={s.said}>
              {labels.board} {money(view.boardCost)} · {labels.product} {money(view.cost - view.boardCost)}
            </p>
          )}

          {cached && (
            <section className={s.box} aria-labelledby="task-tokens">
              <h2 id="task-tokens">Tokens of the tasks</h2>
              <dl className={s.facts}>
                <Figure k="input, not cached" v={tok(view.boardTokens.input_tokens ?? 0)} />
                <Figure k="output" v={tok(view.boardTokens.output_tokens ?? 0)} />
                <Figure k="read from cache" v={cacheRead(view.boardTokens)} />
                <Figure k="written to cache" v={cacheWritten(view.boardTokens)} />
                <Figure k="input served by cache" v={cacheShare(view.boardTokens)} />
              </dl>
            </section>
          )}

          <div className={s.charts}>
            <section className={s.box}>
              <h2>Spend per day</h2>
              <DayChart byDay={view.byDay} note={cached ? view.cacheByDay : undefined} />
            </section>
            <section className={s.box}>
              <h2>By model</h2>
              <Bars data={view.byModel} note={cached ? view.cacheByModel : undefined} />
              <h2 className={s.second}>By harness</h2>
              <Bars data={view.byHarness} note={cached ? view.cacheByHarness : undefined} />
            </section>
          </div>

          <ProductBlock calls={view.product} labels={labels} server={filtered ? undefined : d.product ?? undefined} cached={cached} />
          {d.autonomy && <AutonomyBlock a={d.autonomy} />}
          <KnowledgeAB tasks={view.tasks} cached={cached} />

          <section className={s.box}>
            <h2>Tasks — the time and cost of each</h2>
            {!sorted.length ? (
              <p className={s.none}>No task matches these filters.</p>
            ) : (
              // Focusable so a keyboard can scroll the columns a narrow screen hides.
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
              <div className={s.tableWrap} role="region" aria-label="Tasks table" tabIndex={0}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      {th("ticket", "#")}
                      <th>Title</th>
                      {th("date", "Date")}
                      <th>Model</th>
                      <th>Harness</th>
                      <th>Map</th>
                      {th("turns", "Turns", true)}
                      {th("wall_s", "Time", true)}
                      {cached && <th className={s.num}>Input / output</th>}
                      {cached && <th className={s.num}>Cache read / written</th>}
                      {th("cost_usd", "Cost", true)}
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((t) => (
                      <tr key={`${t.ticket}${t.date}`}>
                        <td>#{t.ticket}</td>
                        <td className={s.title}>{t.title || "—"}</td>
                        <td>{t.date}</td>
                        <td>{t.model}</td>
                        <td>{t.harness}</td>
                        <td>
                          <ArmTag arm={armOf(arms, t.knowledge)} name={t.knowledge} />
                        </td>
                        <td className={s.num}>{t.turns ?? "—"}</td>
                        <td className={s.num}>{duration(t.wall_s ? t.wall_s * 1000 : null)}</td>
                        {cached && (
                          <td className={s.num}>
                            {tok(t.input_tokens ?? null)} / {tok(t.output_tokens ?? null)}
                          </td>
                        )}
                        {cached && <td className={s.num}>{cacheBoth(t)}</td>}
                        <td className={s.num}>{money(t.cost_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      {d && !d.projects?.includes(project) && <p className={s.none}>No spend recorded for “{project}”.</p>}
    </div>
  );
}

/** A figure and what it counts, read value first. */
function Figure({ k, v }: { k: string; v: string }) {
  return (
    <div className={s.figure}>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

function Select({ label, value, onChange, options, names }: { label: string; value: string; onChange: (v: string) => void; options: string[]; names?: Record<string, string> }) {
  return (
    <label className={s.field}>
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">any</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {names?.[o] ?? o}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Readable headings for a server that sent no `product.said.labels`; the server's own, when sent, replace them. */
const PRODUCT_WORDS: Record<string, string> = {
  board: "Board",
  product: "The product role",
  product_calls: "Calls",
  product_cost: "Cost",
  product_tokens: "Tokens",
  product_avg: "Cost per call",
  product_kind: "Kind",
};

/** The product role's calls, apart from the tasks: every heading the server's, in the project's language. */
function ProductBlock({ calls, labels: L, server, cached }: { calls: MetricsRun[]; labels: Record<string, string>; server?: MetricsProduct; cached: boolean }) {
  if (!calls.length) return null;
  const kinds: Record<string, { n: number; cost: number; tokens: number; counts: TokenCounts }> = {};
  // With no filter set the server's own totals are shown; a filter narrows the runs, so those are summed.
  const own = server && server.calls != null && server.cost_usd != null && server.tokens != null ? server : null;
  for (const [k, v] of Object.entries(own?.by_kind ?? {})) kinds[k] = { n: v.calls ?? 0, cost: v.cost_usd ?? 0, tokens: v.tokens ?? 0, counts: v };
  for (const r of own?.by_kind ? [] : calls) {
    const name = r.role || r.ticket;
    const k = (kinds[name] ??= { n: 0, cost: 0, tokens: 0, counts: tokensOf(calls.filter((c) => (c.role || c.ticket) === name)) });
    k.n += 1;
    k.cost += r.cost_usd ?? 0;
    k.tokens += (r.input_tokens ?? 0) + (r.output_tokens ?? 0);
  }
  const n = own ? own.calls! : calls.length;
  const cost = own ? own.cost_usd! : Object.values(kinds).reduce((a, k) => a + k.cost, 0);
  const tokens = own ? own.tokens! : Object.values(kinds).reduce((a, k) => a + k.tokens, 0);
  const counts: TokenCounts = own ?? tokensOf(calls);
  return (
    <section className={s.box} aria-labelledby="product-spend">
      <h2 id="product-spend">{L.product}</h2>
      <dl className={s.facts}>
        <Figure k={L.product_calls ?? ""} v={String(n)} />
        <Figure k={L.product_cost ?? ""} v={money(cost)} />
        <Figure k={L.product_tokens ?? ""} v={tok(tokens)} />
        <Figure k={L.product_avg ?? ""} v={money(cost / n)} />
      </dl>
      {cached && (
        <dl className={s.facts}>
          <Figure k="input, not cached" v={tok(counts.input_tokens ?? 0)} />
          <Figure k="output" v={tok(counts.output_tokens ?? 0)} />
          <Figure k="read from cache" v={cacheRead(counts)} />
          <Figure k="written to cache" v={cacheWritten(counts)} />
          <Figure k="input served by cache" v={cacheShare(counts)} />
        </dl>
      )}
      {/* Focusable so a keyboard can scroll the columns a narrow screen hides. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className={s.tableWrap} role="region" aria-label="Product spend table" tabIndex={0}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>{L.product_kind}</th>
              <th className={s.num}>{L.product_calls}</th>
              <th className={s.num}>{L.product_cost}</th>
              <th className={s.num}>{L.product_tokens}</th>
              {cached && <th className={s.num}>Input / output</th>}
              {cached && <th className={s.num}>Cache read / written</th>}
              {cached && <th className={s.num}>Served by cache</th>}
            </tr>
          </thead>
          <tbody>
            {Object.keys(kinds)
              .sort()
              .map((k) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td className={s.num}>{kinds[k]!.n}</td>
                  <td className={s.num}>{money(kinds[k]!.cost)}</td>
                  <td className={s.num}>{tok(kinds[k]!.tokens)}</td>
                  {cached && (
                    <td className={s.num}>
                      {tok(kinds[k]!.counts.input_tokens ?? null)} / {tok(kinds[k]!.counts.output_tokens ?? null)}
                    </td>
                  )}
                  {cached && <td className={s.num}>{cacheBoth(kinds[k]!.counts)}</td>}
                  {cached && <td className={s.num}>{cacheShare(kinds[k]!.counts)}</td>}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** How many cards merged untouched — every word the server's, in the project's language. */
function AutonomyBlock({ a }: { a: Autonomy }) {
  const said = a.said ?? {};
  const L = said.labels ?? {};
  if (a.readable === false) {
    return (
      <section className={s.box}>
        <h2>{L.title}</h2>
        <Note tone="alarm">{said.headline}</Note>
      </section>
    );
  }
  const pct = a.yield == null ? "—" : `${Math.round(a.yield * 100)}%`;
  const depth = Object.entries(a.repair_depth ?? {});
  const maxDepth = Math.max(...depth.map(([, n]) => n), 1);
  return (
    <section className={s.box}>
      <h2>{L.title}</h2>
      <dl className={s.facts}>
        {/* No English of the page's own under a figure: a server that names none leaves it unnamed,
            as the core's page did, rather than in a language the project may not speak. */}
        <Figure k={L.yield ?? ""} v={pct} />
        <Figure k={L.rework ?? ""} v={a.rework_rate == null ? "—" : a.rework_rate.toFixed(2)} />
        <Figure k={L.measured ?? ""} v={String(a.measured ?? 0)} />
        <Figure k={L.before ?? ""} v={String(a.before_the_record?.length ?? 0)} />
      </dl>
      <p className={s.said}>
        {said.headline} {said.rework} {said.before_the_record}
      </p>
      <p className={s.scope}>{said.scope}</p>
      <div className={s.pair}>
        <div>
          <h3>{L.depth}</h3>
          <ul className={s.bars}>
            {depth.map(([k, n]) => (
              <li key={k}>
                <span className={s.barLabel}>{k}</span>
                <span className={s.barTrack} aria-hidden="true">
                  <span className={s.barFill} data-tone={k === "0" ? "ok" : undefined} style={{ width: `${(n / maxDepth) * 100}%` }} />
                </span>
                <span className={s.barValue}>
                  {n} {L.cards}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3>{L.parks}</h3>
          {Object.keys(a.park_reasons ?? {}).length ? (
            <ul className={s.parks}>
              {Object.entries(a.park_reasons ?? {}).map(([c, n]) => (
                <li key={c}>
                  <span>{said.causes?.[c] ?? c}</span>
                  <b>{n}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.none}>{said.parks}</p>
          )}
        </div>
      </div>
    </section>
  );
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** One arm's figures, counted as the core's own readout counts them (`metrics_view._knowledge_ab`):
 *  tokens and their input / output split only over the tasks that recorded tokens, time only over
 *  the tasks that recorded one, cost and turns over every task, and the cache over the tasks whose
 *  every run reported it. */
function armStat(ts: MetricsTask[]) {
  const counted = ts.filter((t) => t.tokens);
  const tokens = counted.map((t) => t.tokens!);
  const turns = ts.map((t) => t.turns ?? 0);
  const whole = ts.filter((t) => t.all_tokens != null);
  return {
    read: median(whole.map((t) => t.cache_read_tokens ?? 0)),
    written: median(whole.map((t) => t.cache_creation_tokens ?? 0)),
    unmeasured: ts.length - whole.length,
    n: ts.length,
    tok: median(tokens),
    meanTok: mean(tokens),
    input: median(counted.map((t) => t.input_tokens ?? 0)),
    output: median(counted.map((t) => t.output_tokens ?? 0)),
    cost: median(ts.map((t) => t.cost_usd ?? 0)),
    wall: median(ts.map((t) => t.wall_s ?? 0).filter(Boolean)),
    turns: median(turns),
    meanTurns: mean(turns) ?? 0,
  };
}
type ArmStat = ReturnType<typeof armStat>;

/** An arm by the server's name for it. One it does not name is shown as it is written. */
function ArmTag({ arm, name }: { arm?: KnowledgeArm; name?: string | null }) {
  if (!arm && !name) return <>—</>;
  return (
    <span className={s.arm} data-arm={arm?.key ?? name} data-part={arm?.part} title={arm?.what}>
      {arm?.label ?? name}
    </span>
  );
}

/** The knowledge-map A/B, recomputed from the filtered tasks so it never contradicts the table. */
function KnowledgeAB({ tasks, cached }: { tasks: MetricsTask[]; cached: boolean }) {
  const { arms } = useWords();
  const ran: Record<string, MetricsTask[]> = {};
  const unrecorded: MetricsTask[] = [];
  // The tickets with no arm on their record are a baseline, not an arm: most predate the experiment
  // and what the platform counts, so they are said under the comparison and never stand in it.
  for (const t of tasks) (t.knowledge ? (ran[t.knowledge] ??= []) : unrecorded).push(t);
  const base = armOf(arms);
  // In the server's order; an arm it does not name comes after those it does.
  const named = arms.filter((a) => ran[a.key]);
  const names = [...named.map((a) => a.key), ...Object.keys(ran).filter((k) => !armOf(arms, k)).sort()];
  if (!names.length) return null;
  const st = Object.fromEntries(names.map((k) => [k, armStat(ran[k]!)]));
  const treatment = named.find((a) => a.part === "treatment");
  // The first control of the list that has tickets, as the core's readout picks it (`metrics_view._delta`).
  const control = named.find((a) => a.part === "control");
  const label = (k: string) => armOf(arms, k)?.label ?? k;
  const bars = (value: (a: ArmStat) => number | null, show: (v: number | null) => string) =>
    names.map((k) => ({ key: k, label: label(k), n: st[k]!.n, value: value(st[k]!), shown: show(value(st[k]!)) }));
  return (
    <section className={s.box} aria-labelledby="knowledge-ab">
      <h2 id="knowledge-ab">Knowledge map — A/B</h2>
      {treatment && control && <Delta t={st[treatment.key]!} c={st[control.key]!} control={control.label} />}
      {!arms.length && (
        <p className={s.scope}>
          The server does not say what these arms are, so they are shown by its own names and not compared. One newer than 0.4.3 says it.
        </p>
      )}
      {/* Two lists, each on its own scale from zero, where the core's page drew one chart on two
          axes: bars side by side on two axes invite comparing their heights across units. */}
      <div className={s.pair}>
        <ArmBars title="Median tokens per task" rows={bars((a) => a.tok, tok)} />
        <ArmBars title="Median cost per task" rows={bars((a) => a.cost, money)} />
      </div>
      {/* Focusable so a keyboard can scroll the columns a narrow screen hides. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className={s.tableWrap} role="region" aria-label="Knowledge map table" tabIndex={0}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Arm</th>
              <th className={s.num}>Tasks</th>
              <th className={s.num}>Median tokens</th>
              <th className={s.num}>Mean tokens</th>
              <th className={s.num}>Median input / output</th>
              {cached && <th className={s.num}>Median cache read / written</th>}
              <th className={s.num}>Median cost</th>
              <th className={s.num}>Median time</th>
              <th className={s.num}>Mean turns</th>
            </tr>
          </thead>
          <tbody>
            {names.map((k) => (
              <tr key={k}>
                <td>
                  <ArmTag arm={armOf(arms, k)} name={k} />
                </td>
                <td className={s.num}>{st[k]!.n}</td>
                <td className={s.num}>{tok(st[k]!.tok)}</td>
                <td className={s.num}>{tok(st[k]!.meanTok)}</td>
                <td className={s.num}>
                  {tok(st[k]!.input)} / {tok(st[k]!.output)}
                </td>
                {cached && (
                  <td className={s.num}>
                    {st[k]!.read == null ? "not measured" : `${tok(st[k]!.read)} / ${tok(st[k]!.written)}`}
                    {!!st[k]!.unmeasured && ` (${st[k]!.unmeasured} ${st[k]!.unmeasured === 1 ? "task" : "tasks"}${st[k]!.read == null ? "" : " not measured"})`}
                  </td>
                )}
                <td className={s.num}>{money(st[k]!.cost)}</td>
                <td className={s.num}>{duration(st[k]!.wall ? st[k]!.wall! * 1000 : null)}</td>
                <td className={s.num}>{st[k]!.meanTurns.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {base && !!unrecorded.length && (
        <p className={s.scope}>
          <b>{base.label}</b>: {unrecorded.length} {unrecorded.length === 1 ? "ticket" : "tickets"} · {tok(median(unrecorded.map((x) => x.tokens ?? 0).filter(Boolean)))} median tokens · {money(median(unrecorded.map((x) => x.cost_usd ?? 0)))} median cost. {base.what}. An order-of-magnitude reference, not comparable with the arms above: the oldest of these tickets were measured before review repairs began to be counted, so they look cheaper than they would have been.
        </p>
      )}
      <div className={s.notes}>
        <p>
          <b>Tokens are the primary measure</b>, not cost: the map is meant to make an agent read less to find the same code, and tokens measure that directly. Cost depends on each model's price, and a harness that reports no price has none.
        </p>
        <dl className={s.armNotes}>
          {named.map((a) => (
            <Fragment key={a.key}>
              <dt>{a.label}</dt>
              <dd>{a.what}</dd>
            </Fragment>
          ))}
        </dl>
        {/* The core chooses the arm per ticket only while a project runs its experiment
            (`knowledge/experiment.py`, `arm_for`); otherwise the arm is the project's setting. */}
        <p>While the project runs the experiment, the arm is chosen ticket by ticket, so the arms run on the same platform version, in the same weeks and on the same codebase: what difference is left is the map, not the calendar. Without it, an arm is what the project was set to at the time, and the calendar is in the difference too.</p>
        <p>Compare medians, not only means: ticket size varies widely, and one large ticket in a small arm moves its mean without proving anything.</p>
        <p>A difference is arithmetic, not a verdict: it holds only if the mix of tickets in the arms is similar, and nothing here knows whether it is.</p>
      </div>
    </section>
  );
}

const MEASURES = [
  ["tokens", "tok"],
  ["cost", "cost"],
  ["time", "wall"],
  ["turns", "turns"],
] as const;

/** The treatment against its control, measure by measure, on medians, with both counts beside it.
 *  Lower and higher are said in words, not colours: the page colours a state, and a difference
 *  between two arms is not one. */
function Delta({ t, c, control }: { t: ArmStat; c: ArmStat; control: string }) {
  return (
    <div className={s.delta}>
      <p>
        Medians with the map (n = {t.n}) against “{control}” (n = {c.n}):
      </p>
      <ul>
        {MEASURES.map(([name, key]) => {
          const got = t[key];
          const was = c[key];
          // A control with no figure, or a zero one, gives no percentage rather than a division by zero.
          const pct = got != null && was ? Math.round(((got - was) / was) * 1000) / 10 : null;
          return (
            <li key={name}>
              {name} <b>{pct == null ? "—" : pct === 0 ? "the same" : `${Math.abs(pct).toFixed(1)}% ${pct < 0 ? "lower" : "higher"}`}</b>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
