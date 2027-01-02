// The kanban post: one row per production line, one pigeonhole per station. A live card sits in
// the slot of the station it is at and travels to the next one when the server says it moved; a
// card that needs a person turns over to its red side, with the answer on it. A line building
// several cards at once gives each a row of its own under the line's name (PANEL-21).
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { AnimatePresence, LayoutGroup, m, useReducedMotion } from "motion/react";
import { useOffers } from "../../api/offers";
import type { JournalEvent } from "../../api/types";
import { needLabel, useWords, type Station } from "../../api/words";
import { nowOf } from "../../live/pipeline";
import { duration, money, short, useNow } from "../../live/clock";
import { Skeleton, Note } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { capitalise, Said } from "../../ui/text";
import { EngineLink } from "../../ui/EngineLink";
import { boxOf } from "./box";
import { BoxMark } from "./BoxMark";
import { Answers, kindOf, questionOf } from "../answer/Answers";
import { CutReason, Evidence } from "../answer/Evidence";
import { DecisionFacts } from "../answer/DecisionFacts";
import { GateFacts } from "../answer/GateFacts";
import { runStartedAt } from "../../live/runClock";
import { WaitedFor } from "../answer/WaitedFor";
import { waitedFrom } from "../answer/waiting";
import { useGateRun } from "../answer/gateRun";
import { placeOf, stationTimes, useLineLog, type Line, type Track } from "./model";
import { NoLines } from "./NoLines";
import { PickupSwitch } from "./PickupSwitch";
import s from "./floor.module.css";

const STREAM_CAP = 4;

export function Cabinet({ lines, loading, error }: { lines: Line[]; loading: boolean; error: unknown }) {
  const reduce = useReducedMotion();
  const { stations } = useWords();
  if (error && !lines.length) {
    return (
      <Note tone="alarm" icon="alert">
        The project list could not be read — this is not evidence that there are none. {(error as Error).message}
      </Note>
    );
  }
  let streamed = 0;
  return (
    <section className={s.cabinet} aria-label="Production lines" style={{ "--stations": stations.length } as React.CSSProperties}>
      <div className={s.head} aria-hidden="true">
        <div className={s.headCell}>Line</div>
        {stations.map((st) => (
          <div key={st.key} className={s.headCell} title={st.what}>
            {st.label}
          </div>
        ))}
      </div>
      <LayoutGroup>
        {loading
          ? [0, 1, 2].map((i) => <SkeletonRow key={i} />)
          : lines.flatMap((line) => tracksOf(line).map((track) => {
              const stream = Boolean(track.job) && streamed++ < STREAM_CAP;
              // The first row keeps the line's own key, so a line of one card is the row it always was.
              return <LineRow key={track.at ? `${line.name}#${track.job?.issue}` : line.name} line={track} stream={stream} reduce={Boolean(reduce)} />;
            }))}
      </LayoutGroup>
      {!loading && !lines.length && (
        <div className={s.emptyRow}>
          <NoLines />
        </div>
      )}
    </section>
  );
}

/** A row for each card the line is building, the line's name on the first; one idle row for none. */
function tracksOf(line: Line): Track[] {
  if (!line.cards.length) return [{ ...line, job: undefined, need: undefined, first: false, at: 0 }];
  return line.cards.map((card, at) => ({ ...line, ...card, at }));
}

/** How long a finished station took; null while it runs, or when its log does not say. */
const tookOf = (t: { from: number; to: number | null } | undefined) => (t?.to ? t.to - t.from : null);

function SkeletonRow() {
  const { stations } = useWords();
  return (
    <div className={s.row} aria-hidden="true">
      <div className={s.label}>
        <Skeleton w="70%" h={14} />
        <Skeleton w="40%" h={10} style={{ marginTop: 8 }} />
      </div>
      {stations.map((st) => (
        <div key={st.key} className={s.cell}>
          <span className={s.slot} />
        </div>
      ))}
    </div>
  );
}

function LineRow({ line, stream, reduce }: { line: Track; stream: boolean; reduce: boolean }) {
  const words = useWords();
  // Every line shares the cabinet's columns, one per station; its own stations may skip some.
  const columns = words.stations;
  const { job, stations } = line;
  const events = useLineLog(line.name, job?.issue ?? undefined, stream);
  const position = placeOf(words, job, stations, events);
  const now = useNow();
  const kind = kindOf(line.need, job);
  const held = Boolean(job && position?.mode === "held" && kind && kind !== "rate_limit");
  const running = Boolean(job && position?.mode === "moving" && kind !== "rate_limit");
  // The line's word is gold while any of its cards moves, not only the one on its first row.
  const lineMoving = line.cards.length > 1 ? line.cards.some((c) => placeOf(words, c.job, stations, [])?.mode === "moving" && kindOf(c.need, c.job) !== "rate_limit") : running;
  // A state that names no station (a run just starting) still puts its card on the line.
  if (position && position.at < 0) position.at = 0;
  const times = stationTimes(words, events, stations, position?.at);
  const atKey = position ? stations[position.at]?.key : undefined;
  const atCol = columns.findIndex((x) => x.key === atKey);
  const level = line.verdict?.level ?? "unknown";

  const cells: React.ReactNode[] = [];
  for (let c = 0; c < columns.length; c++) {
    const st = columns[c]!;
    if (st.twoStageOnly && line.singleAgent) {
      cells.push(
        <div key={st.key} className={`${s.cell} ${s.na}`} title="A single-agent line has no separate planner">
          —
        </div>,
      );
      continue;
    }
    const idx = stations.findIndex((x) => x.key === st.key);
    if (job && position && idx >= 0 && idx < position.at) {
      const t = times.get(idx);
      cells.push(
        <div key={st.key} className={`${s.cell} ${s.done}`}>
          <i className={s.tick} role="img" aria-label={`${st.label} passed`}>
            <Icon name="check" size={11} strokeWidth={2.2} />
          </i>
          {tookOf(t) !== null && <span className={s.took}>{duration(tookOf(t))}</span>}
        </div>,
      );
      continue;
    }
    if (job && position && idx === position.at) {
      cells.push(
        <div key={st.key} className={s.cell}>
          <Card line={line} events={events} station={st} since={times.get(idx)?.from} now={now} kind={kind} held={held} reduce={reduce} />
        </div>,
      );
      continue;
    }
    if (!job && c === 0) {
      cells.push(
        <div key="idle" className={`${s.cell} ${s.idleCell}`} style={{ gridColumn: `span ${columns.length}` }}>
          <span className={s.idleSlot} data-level={level}>
            {line.verdict?.clause ? <Said text={capitalise(line.verdict.clause)} /> : "Reading this line…"}
          </span>
        </div>,
      );
      break;
    }
    cells.push(
      <div key={st.key} className={s.cell}>
        <span className={s.slot} />
      </div>,
    );
  }

  // A held card keeps its own slot; what it asks opens beneath the stations, notched under it.
  // Only the oldest ask turns over to the full red plate; every other one is a single strip, so
  // the whole cabinet and the plate stay in one screen.
  if (held) {
    const atLabel = stations[position!.at]?.label ?? "the start";
    cells.push(
      <div key="plate" className={s.drawer} style={{ "--notch": (atCol + 0.5) / columns.length } as React.CSSProperties}>
        {line.first ? (
          <Plate line={line} kind={kind!} atLabel={atLabel} events={events} reduce={reduce} />
        ) : (
          <Strip line={line} kind={kind!} atLabel={atLabel} events={events} reduce={reduce} />
        )}
      </div>,
    );
  }

  const pips = job && position
    ? stations.map((st, i) => ({ key: st.key, label: st.label, took: i < position.at ? tookOf(times.get(i)) : null, state: i < position.at ? "passed" : i > position.at ? "ahead" : held ? "held" : "here" }))
    : null;

  return (
    <div className={s.row} data-held={held || undefined} data-idle={!job || undefined} data-more={line.at > 0 || undefined}>
      {line.at > 0 ? <TrackLabel line={line} atLabel={columns[atCol]?.label} pips={pips} /> : <LineLabel line={line} atLabel={columns[atCol]?.label} running={lineMoving} pips={pips} />}
      {cells}
    </div>
  );
}

type Pips = { key: string; label: string; state: string; took: number | null }[] | null;

function LineLabel({ line, atLabel, running, pips }: { line: Track; atLabel?: string; running: boolean; pips: Pips }) {
  // The project list's newest read failed: this row is the last one read, and pickup is not known.
  const known = line.pickupKnown;
  const level = line.verdict?.level ?? "unknown";
  const box = boxOf(line.row.box, known);
  // An idle line says its sentence across the stations; a card on the line takes those, so the
  // sentence moves here. It is not always the card's own news: pickup switched off, or a box the
  // poller refuses, outranks a running card in the server's verdict and is said only here.
  const clause = line.job ? line.verdict?.clause : undefined;
  const { said } = useOffers();
  return (
    <div className={s.label}>
      <Link to="/p/$project" params={{ project: line.name }} className={s.name}>
        {line.name}
      </Link>
      <span className={s.word} data-level={level} data-running={running || undefined}>
        {line.verdict?.short?.toLowerCase() ?? "reading…"}
      </span>
      {line.job && atLabel && (
        <span className={s.where}>
          #{line.job.issue} at {atLabel}
        </span>
      )}
      {clause && (
        // Three lines at most, so a long sentence cannot stretch every row: the whole of it is in
        // the title, read in full to a screen reader, and on the line's own page. As the server
        // wrote it, not capitalised: it often starts with the project's own name.
        <p className={s.clause} data-level={level} title={said(clause).replaceAll("`", "")}>
          <Said text={clause} />
        </p>
      )}
      <PipList line={line} pips={pips} />
      <div className={s.labelFoot}>
        <PickupSwitch project={line.name} enabled={known ? line.row.enabled !== false : undefined} className={s.pickup} />
        {box && <BoxMark box={box} />}
        <EngineLink href={line.engineUrl} hint={line.engineHint} read={line.engineRead} what={`${line.name}'s workflows`} size={12} className={s.projEngine} offClassName={s.engineOff} />
      </div>
    </div>
  );
}

/** The label of a line's second card and after: which card the row carries and where, the line's
 *  name for a screen reader, and its stations in small. What is the line's own is on its first row. */
function TrackLabel({ line, atLabel, pips }: { line: Track; atLabel?: string; pips: Pips }) {
  return (
    <div className={s.label}>
      {line.job && atLabel && (
        <span className={s.where}>
          <span className="sr-only">{line.name} </span>#{line.job.issue} at {atLabel}
        </span>
      )}
      <PipList line={line} pips={pips} />
    </div>
  );
}

/** The cabinet's stations in small, for the narrow screen where the slots are folded away, and with
 *  them the time each finished station took: it is printed here too (#463). Not drawn at all where the
 *  slots are, so nobody is read the stations twice. Named for the card where the line has several. */
function PipList({ line, pips }: { line: Track; pips: Pips }) {
  if (!pips) return null;
  return (
    <ol className={s.pips} aria-label={`Stations of ${line.name}${line.cards.length > 1 ? ` #${line.job?.issue}` : ""}`}>
      {pips.map((p) => (
        <li key={p.key} data-state={p.state} title={p.label}>
          <i aria-hidden="true" />
          <span className="sr-only">
            {p.label}: {p.state}
          </span>
          {p.took !== null && <span className={s.pipTook}>{short(p.took)}</span>}
        </li>
      ))}
    </ol>
  );
}

/** What the card says under its title: the newest line of its log, or the gates as they pass. */
function cardDetail(events: JournalEvent[], stationKey: string) {
  let start = 0;
  events.forEach((e, i) => {
    if (e.kind === "state") start = i;
  });
  const current = events.slice(start + 1);
  if (stationKey === "validating") {
    const gates = current.filter((e) => e.kind === "validation" && e.data?.gate);
    if (gates.length) return { gates: gates.map((g) => ({ name: String(g.data!.gate), passed: Boolean(g.data!.passed) })) };
  }
  const last = [...current].reverse().find((e) => e.kind === "agent_action" || e.kind === "note" || e.kind === "warning" || e.kind === "review");
  return { line: last?.message };
}

function Card({
  line,
  events,
  station,
  since,
  now,
  kind,
  held,
  reduce,
}: {
  line: Track;
  events: JournalEvent[];
  station: Station;
  since?: number;
  now: number;
  kind: ReturnType<typeof kindOf>;
  held: boolean;
  reduce: boolean;
}) {
  const words = useWords();
  const job = line.job!;
  const cost = events.reduce((sum, e) => sum + (typeof e.data?.cost_usd === "number" ? e.data.cost_usd : 0), 0);
  // The attempt on screen, not the job: a run that started over is not as old as the job that holds it.
  const runStart = runStartedAt(events, job.start_time);
  const total = runStart ? now - runStart : null;
  const here = since ? now - since : null;
  const detail = cardDetail(events, station.key);
  const paused = kind === "rate_limit";
  // A re-review reads and rewrites nothing. The job does not say which of the two is working, but this
  // browser knows what it asked for.
  const asked = useGateRun(line.name, job.issue ?? "", job);
  const reading = asked?.phase === "running" && asked.answer === "review";
  const merging = job.action?.kind === "merge_wait" && (job.action.auto || job.action.working);
  return (
    <m.article
      layoutId={job.run_id ?? job.workflow_id ?? `${line.name}#${job.issue}`}
      layout={!reduce}
      transition={{ type: "spring", stiffness: 420, damping: 38, mass: 0.9 }}
      className={s.card}
      data-paused={paused || undefined}
      data-held={held || undefined}
      aria-label={`#${job.issue} ${job.title ?? ""}, ${held ? "held" : "at"} ${station.label}`}
    >
      <div className={s.cardTop}>
        <Link to="/p/$project" params={{ project: line.name }} className={s.cardNo}>
          #{job.issue}
        </Link>
        <span>{cost ? money(cost) : ""}</span>
      </div>
      <p className={s.cardTitle}>{job.title || "…"}</p>
      <AnimatePresence mode="popLayout" initial={false}>
        <m.div
          key={detail.line ?? detail.gates?.map((g) => g.name + g.passed).join() ?? station.key}
          className={s.cardDetail}
          initial={reduce ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? undefined : { opacity: 0 }}
          transition={{ duration: 0.22 }}
        >
          {held ? null : paused ? (
            <span className={s.pausedLine}>
              <Icon name="clock" size={11} /> paused — retries by itself
            </span>
          ) : merging ? (
            <span>{job.action?.working ? (reading ? "the pull request is being reviewed again" : "a pass is rewriting the pull request") : nowOf(words, "merging")}</span>
          ) : detail.gates ? (
            <span className={s.gates}>
              {detail.gates.map((g) => (
                <span key={g.name} data-passed={g.passed}>
                  {g.name}
                  <Icon name={g.passed ? "check" : "close"} size={10} strokeWidth={2.4} />
                  <span className="sr-only">{g.passed ? "passed" : "failed"}</span>
                </span>
              ))}
            </span>
          ) : (
            <span>{detail.line ?? nowOf(words, job.state)}</span>
          )}
        </m.div>
      </AnimatePresence>
      <div className={s.cardFoot}>
        <span className={s.band} aria-hidden="true" />
        <EngineLink href={job.temporal_url} hint={line.runHint} what={`run #${job.issue}`} label="engine" iconAfter size={10} className={s.cardEngine} offClassName={s.engineOff} />
        <span title="time at this station">{short(here)}</span>
        <span className={s.cardTotal} title="time since the run started">
          / {short(total)}
        </span>
      </div>
      {paused && <Answers project={line.name} issue={job.issue ?? ""} kind="rate_limit" need={line.need} job={job} />}
    </m.article>
  );
}

function Plate({ line, kind, atLabel, events, reduce }: { line: Track; kind: string; atLabel: string; events: JournalEvent[]; reduce: boolean }) {
  const label = needLabel(useWords(), kind);
  const job = line.job!;
  const now = useNow();
  const waited = waitedFrom(line.need?.parked_at ?? job.action?.parked_at, events);
  return (
    <m.article
      initial={reduce ? false : { rotateX: -70, opacity: 0.6 }}
      animate={{ rotateX: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 300, damping: 30 }}
      className={s.plate}
      aria-label={`#${job.issue} needs you first: ${label}${job.title ? ` — ${job.title}` : ""}`}
    >
      <div className={s.plateTop}>
        <span>
          <b>{label}</b> · #{job.issue} {job.title}
        </span>
        <span className={s.plateWhen}>
          held at {atLabel} · <WaitedFor waited={waited} now={now} />
        </span>
      </div>
      <p className={s.question}>{questionOf(kind, line.need, job, useOffers().said)}</p>
      <Evidence need={line.need} job={job} onPlate />
      {kind === "decision" && <DecisionFacts need={line.need} job={job} ground="plate" />}
      <GateFacts project={line.name} issue={job.issue ?? ""} need={line.need} job={job} atMerge={kind === "merge"} ground="plate" />
      <Answers project={line.name} issue={job.issue ?? ""} kind={kind} need={line.need} job={job} onPlate />
    </m.article>
  );
}

/** What a strip's one line holds for certain on the narrowest cabinet that is not a phone's. */
const ONE_LINE = 60;

/** An ask waiting its turn: one line on the card's own stock — what, how long, the answers. */
function Strip({ line, kind, atLabel, events, reduce }: { line: Track; kind: string; atLabel: string; events: JournalEvent[]; reduce: boolean }) {
  const label = needLabel(useWords(), kind);
  const job = line.job!;
  const now = useNow();
  const waited = waitedFrom(line.need?.parked_at ?? job.action?.parked_at, events);
  // A pull request the review did not approve says so beside its Merge button: the verdict, the
  // server's sentence and every point it sent, under the line (`GateFacts`).
  const review = line.need?.review;
  const warning = kind === "merge" && review?.word && review.level !== "ok";
  const question = questionOf(kind, line.need, job, useOffers().said);
  // One line, whose end is out of sight when it is long: a title is no way to read it by touch or by
  // keyboard, so a long one opens where it is (#465).
  const [whole, setWhole] = useState(false);
  const long = question.length > ONE_LINE;
  return (
    <m.article
      initial={reduce ? false : { opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className={s.strip}
      aria-label={`#${job.issue} needs you: ${label}, held at ${atLabel}${job.title ? ` — ${job.title}` : ""}`}
    >
      <div className={s.stripBody}>
        <p className={s.stripTitle}>
          #{job.issue} {job.title}
        </p>
        <p className={s.stripText} title={question} data-warn={Boolean(warning) || undefined} data-whole={whole || undefined}>
          <b>{label}</b>
          {question}
        </p>
        {long && (
          <button type="button" className={s.stripMore} aria-expanded={whole} onClick={() => setWhole((w) => !w)}>
            {whole ? "Show one line" : "Read all of it"}
          </button>
        )}
        <CutReason need={line.need} job={job} />
        <GateFacts project={line.name} issue={job.issue ?? ""} need={line.need} job={job} atMerge={kind === "merge"} ground="card" />
        {kind === "decision" && <DecisionFacts need={line.need} job={job} ground="card" folded />}
      </div>
      <WaitedFor waited={waited} now={now} className={s.stripWhen} />
      <Answers project={line.name} issue={job.issue ?? ""} kind={kind} need={line.need} job={job} compact />
    </m.article>
  );
}
