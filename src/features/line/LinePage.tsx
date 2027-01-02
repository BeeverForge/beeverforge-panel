// One production line in depth: where its card is and what it is doing this second, what it
// asks of you, its live log, how it is set up, and every run it finished. A line building several
// cards at once lists them, and the one picked is drawn in full (PANEL-21).
import { Fragment, useState } from "react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import { useMay } from "../../api/useMay";
import type { EngineJob, JobAction } from "../../api/types";
import { useEngine, useFloor, useInbox, useProjects } from "../../live/useLiveQueries";
import { useJobLog } from "../../live/jobLog";
import { runStartedAt } from "../../live/runClock";
import { DecisionFacts } from "../answer/DecisionFacts";
import { GateFacts } from "../answer/GateFacts";
import { useFloorHeard } from "../../live/heard";
import { jobsReadOf, scanOffered, workflowNote } from "../../live/jobsRead";
import { laneOf, runningSaid } from "../../live/lane";
import { JobsStale } from "../../live/JobsStale";
import { needLabel, useWords } from "../../api/words";
import { Refused } from "../../app/Refused";
import { nowOf, positionFromLog, stationsFor, toneOf } from "../../live/pipeline";
import { ago, duration, exactly, money, useNow } from "../../live/clock";
import { Button, Dot, Note, Skeleton } from "../../ui/Button";
import { Said } from "../../ui/text";
import { EngineLink, engineReadOf } from "../../ui/EngineLink";
import { safeHref } from "../../ui/safeHref";
import { Answers, kindOf, questionOf } from "../answer/Answers";
import { Evidence } from "../answer/Evidence";
import { RUN_DETAILS } from "../answer/cutReason";
import { WaitedFor } from "../answer/WaitedFor";
import { waitedFrom } from "../answer/waiting";
import { useGateRun } from "../answer/gateRun";
import { useScan } from "../answer/useAnswer";
import { cardsOn, placeOf, stationTimes } from "../floor/model";
import { AlsoCauses, besideOf, Command, Meta } from "../floor/Verdict";
import { boxOf, UNREAD_BOX } from "../floor/box";
import { PickupSwitch } from "../floor/PickupSwitch";
import { LogFeed } from "../logs/LogFeed";
import { StationStrip } from "./StationStrip";
import { TechLead } from "./TechLead";
import { BoardColumns } from "./BoardColumns";
import { HowToChange } from "./HowToChange";
import { RunBriefing } from "./RunBriefing";
import s from "./line.module.css";

export function LinePage() {
  const { project } = useParams({ from: "/p/$project" });
  const projects = useProjects();
  const row = projects.data?.find((p) => p.name === project);
  const floor = useFloor(project);
  // The line's lane is said beside its verdict on the deployment's floor alone (the line bar reads it too).
  const deployment = useFloor();
  const engine = useEngine();
  const inbox = useInbox();
  const cockpit = useQuery(q.cockpit(project));
  const scan = useScan(true);
  const mayScan = useMay(project, "scan").state === "allowed";
  const [brief, setBrief] = useState<string | null>(null);
  // The card picked, with its line's name: the page stays mounted when another line is opened.
  const [picked, setPicked] = useState<string | null>(null);

  const words = useWords();
  const singleAgent = cockpit.data?.single_agent ?? true;
  const stations = stationsFor(words, singleAgent);
  // The list the page has, marked when the newest read of it failed: it is the last one the engine
  // gave, or none (#64).
  const jobsRead = jobsReadOf(engine);
  // Every card the line is building, the one that started first first; the one picked is drawn, and
  // the first while none is, or once the one picked has left the line.
  const cards = cardsOn(jobsRead.jobs, project);
  const job = cards.find((j) => `${project}#${j.issue}` === picked) ?? cards[0];
  const log = useJobLog(project, job?.issue ?? "", Boolean(job?.issue));
  const position = placeOf(words, job, stations, log.events);
  const times = stationTimes(words, log.events, stations, position?.at);
  const fromLog = positionFromLog(words, log.events, stations);
  // The current attempt's clock: a job resumed or run again keeps its first start_time, so the age
  // of the job is not how long this run has been working.
  const runStart = runStartedAt(log.events, job?.start_time);
  const need = inbox.data?.find((it) => it.project === project && it.issue === job?.issue);
  const kind = kindOf(need, job);
  const now = useNow();
  // A project list that is loading, or whose newest read failed (the row it kept is the last one
  // read), says nothing of this line now: pickup is unknown, never on.
  const pickupWord = row && !projects.isError ? (row.enabled !== false ? "on" : "off") : "unknown";
  // The newest read of this line's verdict failed: the one it had is not repeated (#64).
  const heard = useFloorHeard(floor);
  const f = heard ? undefined : floor.data;
  const level = heard?.level ?? f?.level ?? "unknown";
  // The verdict is said once, under the line's name, whether a job is on the line or not: its
  // command, why, the poller's facts and the causes it demoted (#81). The command is written once,
  // and not again where the sentence or its detail already carries it.
  const offered = useOffers();
  const { cmd, detail } = besideOf(offered, { cmd: f?.cmd, clause: f?.clause, detail: heard?.detail ?? f?.detail });
  // How many of the line's cards run, where the line builds more than one at once or has more than
  // one on it: a line of one card at a time, with one card or none, is the page it was. In the
  // server's numbers where it says the lane (a newest read that failed says none); else the cards
  // listed, and nothing over a list never read.
  const lane = deployment.isError ? undefined : laneOf(deployment.data?.per_project?.[project]);
  const counted = lane?.running !== undefined || jobsRead.state === "current" || jobsRead.state === "kept";
  const count = counted && ((lane?.size ?? 1) > 1 || cards.length > 1) ? runningSaid(lane, cards.length) : undefined;

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div className={s.said}>
          <h1 className={s.title}>{project}</h1>
          <p className={s.verdict} data-level={level}>
            {floor.isPending ? <Skeleton w={300} h={14} /> : heard ? <><b>{heard.word}</b> — {heard.clause}</> : f ? <><b>{f.word}</b> — <Said text={f.clause ?? ""} /></> : "This line's verdict could not be read."}
          </p>
          {cmd && <Command cmd={cmd} />}
          {detail && (
            <p className={s.detail}>
              <Said text={detail} />
            </p>
          )}
          <Meta meta={f?.meta} />
          <AlsoCauses also={f?.also} more={f?.also_more} />
        </div>
        <div className={s.headerActions}>
          {count && (
            <span className={s.lane} title={lane ? `how many of this line's cards hold a place in its lane, of the ${lane.size} it builds at once, as the server counts them` : "the cards on this line now: the server did not say how many it builds at once"}>
              {count}
            </span>
          )}
          <PickupSwitch project={project} enabled={pickupWord === "unknown" ? undefined : pickupWord === "on"} className={s.pickup} title={pickupWord === "unknown" ? `The project list ${projects.isError ? `could not be read — ${(projects.error as Error).message}` : "has not been read yet"}, so this line's pickup is not known.` : undefined} />
          {mayScan && scanOffered(jobsRead, project, heard?.refused, lane?.size) && (
            <Button icon="scan" busy={scan.isPending} onClick={() => scan.mutate(project)} title="Read this line's queue now instead of waiting for the next pickup">
              Pick up the next card now
            </Button>
          )}
          <EngineLink href={cockpit.data?.links?.temporal} hint={cockpit.data?.engine_ui_hint} read={engineReadOf(cockpit)} what={`${project}'s workflows`} className={s.headerLink} offClassName={s.headerOff} />
        </div>
      </header>
      <Refused error={scan.error} />

      <JobsStale read={jobsRead} />
      <div className={s.grid}>
        <div className={s.main}>
          <section className={s.live} aria-labelledby="live-title">
            {cards.length > 1 && <CardPicker project={project} cards={cards} on={job} onPick={(issue) => setPicked(`${project}#${issue}`)} />}
            {engine.isPending ? (
              <div className={s.liveHead}>
                <Skeleton w="45%" h={20} />
                <Skeleton w="100%" h={64} style={{ marginTop: 14 }} />
              </div>
            ) : job ? (
              // Keyed by the card drawn, so nothing typed or scrolled for one card is left on another's.
              <Fragment key={job.issue ?? ""}>
                <div className={s.liveHead}>
                  <div className={s.liveTitle}>
                    <span className={s.issue}>#{job.issue}</span>
                    <h2 id="live-title">{job.title || "…"}</h2>
                  </div>
                  <div className={s.liveActions}>
                    <EngineLink href={job.temporal_url} hint={engine.data?.ui_hint} what={`run #${job.issue}`} label="Engine" iconAfter size={12} className={s.chipLink} offClassName={s.chipOff} />
                    <Button size="sm" tier="quiet" onClick={() => setBrief(job.issue ?? "")}>
                      {RUN_DETAILS}
                    </Button>
                  </div>
                </div>
                <p className={s.now} aria-live="polite">
                  {kind && kind !== "rate_limit" ? (
                    <>
                      <Dot tone="alarm" /> {needLabel(words, kind)}: {questionOf(kind, need, job, offered.said)}
                      <WaitedFor waited={waitedFrom(need?.parked_at ?? job.action?.parked_at, log.events)} now={now} className={s.waited} />
                    </>
                  ) : (
                    <>
                      <Dot tone={kind === "rate_limit" ? "clock" : "run"} pulse={!kind} /> {nowOf(words, job.state)}
                    </>
                  )}
                </p>
                {kind && kind !== "rate_limit" && <Evidence need={need} job={job} />}
                {job.action?.kind === "merge_wait" && (job.action.auto || job.action.working) && <MergeWatch project={project} job={job} action={job.action} />}
                <StationStrip stations={stations} position={position} times={times} singleAgent={singleAgent} />
                <dl className={s.tele}>
                  <div>
                    <dt>Running for</dt>
                    <dd title="time this attempt has been working: a run begins at its spec check, so a re-run starts over">{duration(runStart ? now - runStart : null)}</dd>
                  </div>
                  <div>
                    <dt>Spent</dt>
                    <dd>{money(fromLog.cost)}</dd>
                  </div>
                  <div>
                    <dt>Stations left</dt>
                    <dd>{position ? Math.max(0, stations.length - 1 - position.at) : "—"}</dd>
                  </div>
                  <div>
                    <dt>Credential</dt>
                    <dd title="which credential of the pool is live; ↻ when it just rotated">{fromLog.credential ?? "—"}</dd>
                  </div>
                </dl>
                {kind && (
                  <div className={s.ask}>
                    {kind === "decision" && <DecisionFacts need={need} job={job} />}
                    <GateFacts project={project} issue={job.issue ?? ""} need={need} job={job} atMerge={kind === "merge"} />
                    <Answers project={project} issue={job.issue ?? ""} kind={kind} need={need} job={job} />
                  </div>
                )}
                <div className={s.feedHead}>
                  <h3>Live log</h3>
                  <span className={s.feedState} data-link={log.link}>
                    {log.link === "live" ? "streaming" : log.link === "connecting" ? "connecting…" : log.link === "reconnecting" ? "reconnecting…" : "ended"}
                  </span>
                </div>
                <LogFeed events={log.events} follow height={340} label={`Live log of #${job.issue}`} empty={log.link === "connecting" ? "Connecting to the run's log…" : "The run has not written a line yet."} />
              </Fragment>
            ) : (
              // The header above says why and how to fix it; this card says only that no card is on
              // the line, and repeats none of it (B7 counted one command written three times here).
              <div className={s.idle}>
                <p className={s.idleWord} data-level={level}>
                  {heard?.word ?? f?.word ?? "…"}
                </p>
                {/* A list nobody could read says nothing of this line (the mark above says why). */}
                {jobsRead.state !== "never" && <p>No card is on this line.</p>}
              </div>
            )}
          </section>

          <RecentRuns project={project} onOpen={setBrief} />
        </div>

        <aside className={s.side}>
          <TechLead project={project} />
          <Cockpit project={project} />
          <BoardColumns project={project} />
        </aside>
      </div>
      {brief && <RunBriefing project={project} issue={brief} atReason={brief === job?.issue} onClose={() => setBrief(null)} />}
    </div>
  );
}

/** The cards a line is building, where it builds more than one: each says what it is doing, or what it
 *  asks, and is drawn in full below, with its live log, once it is picked. */
function CardPicker({ project, cards, on, onPick }: { project: string; cards: EngineJob[]; on: EngineJob | undefined; onPick: (issue: string) => void }) {
  const words = useWords();
  const inbox = useInbox();
  return (
    <ul className={s.cards} aria-label={`Cards on ${project}`}>
      {cards.map((j) => {
        const kind = kindOf(inbox.data?.find((it) => it.project === project && it.issue === j.issue), j);
        const asks = kind && kind !== "rate_limit" ? kind : null;
        return (
          <li key={j.issue ?? j.run_id ?? ""}>
            <button type="button" className={s.cardPick} aria-pressed={j === on} onClick={() => onPick(j.issue ?? "")}>
              <span className={s.issue}>#{j.issue}</span>
              <span className={s.cardPickTitle}>{j.title || "…"}</span>
              <span className={s.cardPickNow}>
                <Dot tone={asks ? "alarm" : kind ? "clock" : "run"} /> {asks ? needLabel(words, asks) : nowOf(words, j.state)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** While the platform lands a pull request by itself, or an agent rewrites it for a pass a person
 *  asked for with Adjust, nothing is asked of anybody, and the page says what is being waited on,
 *  where the pull request is and why it is not Merge's to press (#65). The note is the server's. */
function MergeWatch({ project, job, action }: { project: string; job: EngineJob; action: JobAction }) {
  const asked = useGateRun(project, job.issue ?? "", job);
  const { said } = useOffers();
  const reading = asked?.phase === "running" && asked.answer === "review";
  const pr = safeHref(action.pr_url);
  const number = pr && new URL(pr).pathname.split("/").filter(Boolean).pop();
  // Which pass, when the job says. The engine counts a pass before it starts it, so the budget less
  // what is left is the pass that is running. A pass in flight publishes only its note today (the
  // wait is replaced with `{pr_url, auto, working, note}`), whose words say who asked and for what.
  const budget = action.adjust_passes;
  const left = action.adjusts_left;
  const pass = typeof budget === "number" && typeof left === "number" && budget - left >= 1 && budget - left <= budget ? ` (pass ${budget - left} of ${budget})` : "";
  return (
    <div className={s.watch} data-working={action.working || undefined}>
      <p>{action.working ? (reading ? "A fresh review you asked for is reading this pull request. It will ask again when it ends." : `A repair pass you asked for${pass} is rewriting this pull request — it will ask again when the pass ends.`) : "Auto-merge is armed: nothing is asked of you."}</p>
      {action.note && <p>{said(action.note)}</p>}
      {pr ? (
        <a className={s.prLink} href={pr} target="_blank" rel="noreferrer">
          View the pull request{number && /^\d+$/.test(number) ? ` #${number}` : ""}
        </a>
      ) : action.pr_url ? (
        // An address that is not a web one is said, never followed (#228).
        <p>The pull request's link could not be read, so it cannot be opened from here.</p>
      ) : null}
    </div>
  );
}

/* What the journal still knows of a run the engine forgot: its cost and event count as the server read
   them, and a plain "not recorded" for one it does not carry. Nothing is computed or filled in. */
function journalKnows(cost: number | null, events: number | null): string {
  const spent = cost == null ? "cost not recorded" : money(cost);
  const count = events == null ? "event count not recorded" : `${events} ${events === 1 ? "event" : "events"}`;
  return `${spent} · ${count}`;
}

function RecentRuns({ project, onOpen }: { project: string; onOpen: (issue: string) => void }) {
  const words = useWords();
  const engine = useEngine();
  const journal = useQuery({ ...q.journal(), staleTime: 15_000 });
  const navigate = useNavigate();
  const [find, setFind] = useState("");
  const [shown, setShown] = useState(10);
  const now = useNow();
  const jobsRead = jobsReadOf(engine);
  const fromEngine = jobsRead.jobs.filter((j) => j.project === project && j.status !== "running");
  const seen = new Set(jobsRead.jobs.filter((j) => j.project === project).map((j) => j.issue));
  const forgotten = (journal.data ?? []).filter((j) => j.project === project && !seen.has(j.issue));
  const all = [
    ...fromEngine.map((j) => ({ issue: j.issue ?? "", title: j.title ?? "", state: j.state ?? j.status ?? "", when: j.close_time ?? "", took: j.start_time && j.close_time ? new Date(j.close_time).getTime() - new Date(j.start_time).getTime() : null, deploy: j.deploy, workflow: j.workflow_id ?? "", url: j.temporal_url, forgotten: false, cost: null as number | null, events: null as number | null })),
    ...forgotten.map((j) => ({ issue: j.issue ?? "", title: "", state: j.state ?? "", when: j.updated ?? "", took: null, deploy: null, workflow: "", url: null, forgotten: true, cost: j.cost_usd ?? null, events: j.events ?? null })),
  ].sort((a, b) => b.when.localeCompare(a.when));
  const term = find.trim().toLowerCase();
  const list = term ? all.filter((r) => `#${r.issue} ${r.title} ${r.state.replaceAll("_", " ")} ${r.workflow} ${r.when.slice(0, 10)}`.toLowerCase().includes(term)) : all;

  return (
    <section className={s.runs} aria-labelledby="runs-title">
      <div className={s.runsHead}>
        <h2 id="runs-title">
          Runs <span className={s.count}>{list.length}</span>
        </h2>
        <input className={s.find} type="search" placeholder="Find by number, title, state, date or workflow id" value={find} onChange={(e) => { setFind(e.target.value); setShown(10); }} aria-label="Find a run" />
      </div>
      {!list.length ? (
        <Note>
          {term
            ? "No run matches."
            : journal.isError || jobsRead.state === "never"
              ? "The engine has no runs and the journals could not be read — this is not evidence that nothing ran."
              : "Nothing ran on this line yet."}
        </Note>
      ) : (
        <ol className={s.runList}>
          {list.slice(0, shown).map((r) => (
            <li key={`${r.issue}${r.when}`} className={s.runItem}>
              <button type="button" className={s.run} onClick={() => (r.forgotten ? void navigate({ to: "/p/$project/logs/$issue", params: { project, issue: r.issue } }) : onOpen(r.issue))}>
                <span className={s.runNo}>#{r.issue}</span>
                <span className={s.runTitle}>{r.title || (r.forgotten ? "past retention — the log is on disk" : `card #${r.issue}`)}</span>
                <span className={s.runState} data-state={r.state}>
                  <Dot tone={toneOf(words, r.state, "idle")} />
                  {r.state.replaceAll("_", " ")}
                  {r.deploy ? ` · ${words.deploys.get(r.deploy) ?? r.deploy.replaceAll("_", " ")}` : ""}
                </span>
                <span className={s.runWhen} title={r.when ? exactly(r.when) : undefined}>
                  {ago(r.when, now)}
                  {r.when ? ` · ${exactly(r.when)}` : ""}
                </span>
                {/* Always drawn, so every row has the same cells: a run the engine no longer lists
                    has no id to show, and says so rather than leaving the place empty. */}
                <span className={s.runWorkflow} title={r.forgotten ? `${workflowNote(r.workflow, jobsRead.state)} · ${journalKnows(r.cost, r.events)}` : r.workflow || undefined}>
                  {workflowNote(r.workflow, jobsRead.state)}
                  {r.forgotten ? ` · ${journalKnows(r.cost, r.events)}` : ""}
                </span>
                <span className={s.runTook}>{r.took ? duration(r.took) : ""}</span>
              </button>
              <EngineLink
                href={r.url}
                hint={r.forgotten ? "The engine no longer lists this run — its log is on disk." : engine.data?.ui_hint}
                what={`run #${r.issue}`}
                iconOnly
                size={14}
                className={s.runEngine}
                offClassName={s.runEngineOff}
              />
            </li>
          ))}
        </ol>
      )}
      {shown < list.length && (
        <Button tier="quiet" onClick={() => setShown((n) => n + 20)}>
          Show {Math.min(20, list.length - shown)} more of {list.length - shown}
        </Button>
      )}
    </section>
  );
}

/** A setting the server left empty, said as that rather than as a blank (`what` is how). */
const Unsaid = ({ what }: { what: string }) => <span className={s.sub}>{what}</span>;

/** A console or a tracker page the server gave an address for. An address that is not a web one is
 *  said, never followed (the rule of the engine's link, #228). */
function Outside({ href, label, what }: { href: string; label: string; what: string }) {
  const to = safeHref(href, { rooted: false });
  return to ? (
    <a href={to} target="_blank" rel="noreferrer" title={`Open ${what} in a new tab`}>
      {label}
    </a>
  ) : (
    <span className={s.sub}>{what} came with an address that is not a web one, so it is not offered as a link.</span>
  );
}

function Cockpit({ project }: { project: string }) {
  const { offers, shell } = useOffers();
  const c = useQuery(q.cockpit(project));
  const d = c.data;
  // The tracker, the forge, the board and the box are the project row's, not the cockpit's: they
  // are said whether or not the line's settings could be read. The box, which changes while the page
  // is open, is unknown once the newest read of the project list failed (#64).
  const projects = useProjects();
  const row = projects.data?.find((p) => p.name === project);
  const board = row?.board;
  // A list never read (its first read failed) reported nothing: the box is unknown, not "not
  // reported", which would say the server was read and named none.
  const box = projects.data ? boxOf(row?.box, !projects.isError) : projects.isError ? UNREAD_BOX : null;
  // A box the poller refuses is the line's verdict too ("<line> will be refused — <reason>"), and a
  // line's page writes a stopped box's command once (#81). Where the verdict above already says the
  // reason, the Box row points there rather than writing it, and its command, a second time.
  const floor = useFloor(project);
  const verdict = floor.isError ? undefined : floor.data;
  const echoed = Boolean(box?.reason && [verdict?.clause, verdict?.detail].some((t) => t?.includes(box.reason!)));
  return (
    <section className={s.panel} aria-labelledby="cockpit-title">
      <h2 id="cockpit-title" className={s.panelTitle}>
        How this line runs
      </h2>
      <dl className={s.cockpit}>
        {(
          [
            ["Tracker", row?.tracker],
            ["Forge", row?.forge],
          ] as const
        ).map(([label, kind]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{projects.isPending ? <Skeleton w="40%" h={12} /> : kind || <Unsaid what="unknown" />}</dd>
          </div>
        ))}
        <div>
          <dt>Board</dt>
          {/* The tracker's board option as the registry holds it, a number or a name; a tracker
              with no such option (the panel's own board) has none. */}
          {/* "None named" is the registry's answer, so it needs the row: a list never read, or one
              without this line, says nothing of the board (#64). */}
          <dd>{projects.isPending ? <Skeleton w="40%" h={12} /> : !row ? <Unsaid what="unknown" /> : board != null && board !== "" ? String(board) : <Unsaid what="none named" />}</dd>
        </div>
        <div>
          <dt>Box</dt>
          <dd>
            {projects.isPending ? (
              <Skeleton w="60%" h={12} />
            ) : box ? (
              // The whole reason, not a title: on this page it is read by whoever cannot hover.
              <>
                <span className={s.boxState} data-tone={box.tone}>
                  {box.state}
                </span>
                {box.reason && <span className={s.boxWhy}>{echoed ? "the reason is the line's verdict, above" : <Said text={box.reason} />}</span>}
              </>
            ) : (
              <span className={s.sub}>not reported by the server</span>
            )}
          </dd>
        </div>
      </dl>
      {c.isPending ? (
        <Skeleton w="100%" h={90} />
      ) : !d ? (
        <Note tone="alarm">The line's settings could not be read. {(c.error as Error | null)?.message}</Note>
      ) : (
        <dl className={s.cockpit}>
          <div>
            <dt>Agent</dt>
            <dd>{d.harness ?? "—"}</dd>
          </div>
          <div>
            <dt>Shape</dt>
            {/* A field the server did not send is not "false", "none" or "0": an answer thinner than
                this page expects (an older core) is said as unknown, never drawn as a value (#238). */}
            <dd>{typeof d.single_agent !== "boolean" ? <Unsaid what="unknown" /> : d.single_agent ? "one agent plans and codes" : "a planner, then the executor"}</dd>
          </div>
          {d.models ? (
            Object.entries(d.models).map(([role, model]) => (
              <div key={role}>
                <dt>{role}</dt>
                <dd>{model}</dd>
              </div>
            ))
          ) : (
            <div>
              <dt>Models</dt>
              <dd>
                <Unsaid what="unknown" />
              </dd>
            </div>
          )}
          <div>
            <dt>Auth route</dt>
            <dd>{d.auth_format || <Unsaid what="unknown" />}</dd>
          </div>
          <div>
            <dt>Credentials</dt>
            <dd>
              {typeof d.tokens?.count !== "number" ? (
                <Unsaid what="unknown" />
              ) : (
                <>
                  {d.tokens.count} in the pool {d.tokens.source ? `· ${d.tokens.source}` : ""}
                </>
              )}
            </dd>
          </div>
          <div>
            {/* Which of them pays: a subscription and an API key are two very different bills.
                Empty when the API cannot see which one is set from where it runs. */}
            <dt>Paid with</dt>
            <dd>{d.auth_credential || <Unsaid what="unknown" />}</dd>
          </div>
          <div>
            <dt>Review</dt>
            <dd>{d.review_mode ?? "—"}</dd>
          </div>
          <div>
            <dt>Box image</dt>
            <dd>{d.box_image ? <code>{d.box_image}</code> : <Unsaid what="the deployment's default" />}</dd>
          </div>
          {/* A region is a cloud's word. A deployment with none sends "", and nothing is drawn:
              filling it with somebody else's region would name a cloud this one never configured
              (the core's tests/test_a_local_deployment_names_no_vendor.py). */}
          {d.region ? (
            <div>
              <dt>Region</dt>
              <dd>{d.region}</dd>
            </div>
          ) : null}
          {/* Drawn by the one renderer of every way into the engine (#255): an address that is not a
              web one is said, never followed (#228), and one nobody gave says the server's sentence.
              A deployment that gave neither has no row, as before. */}
          {offers("engine_link") && (d.links?.temporal || d.engine_ui_hint) ? (
            <div>
              <dt>Engine</dt>
              <dd>
                <EngineLink href={d.links?.temporal} hint={d.engine_ui_hint} what={`${project}'s workflows`} label="open" iconAfter size={12} said offClassName={s.sub} />
              </dd>
            </div>
          ) : null}
          {/* Each of these is a console the server offers where this deployment has one. Where it
              gave none, the thing is on this machine and the row says where: the capability does not
              depend on a cloud account (the core's tests/test_a_free_deployment_can_read_its_logs.py). */}
          <div>
            <dt>Tracker's board</dt>
            <dd>{d.links?.board ? <Outside href={d.links.board} label="open" what={`${project}'s board`} /> : <>none offered; this panel's own Board page is the board</>}</dd>
          </div>
          <div>
            <dt>Logs</dt>
            <dd>
              <Link to="/p/$project/logs" params={{ project }}>
                every run's journal
              </Link>
              {d.links?.cloudwatch ? (
                <>
                  {" · "}
                  <Outside href={d.links.cloudwatch} label="cloud log console" what={`${project}'s cloud logs`} />
                </>
              ) : null}
            </dd>
          </div>
          <div>
            <dt>Parameters</dt>
            <dd>{d.links?.ssm ? <Outside href={d.links.ssm} label="open" what={`${project}'s parameters`} /> : <><code>.env.compose</code> on this machine</>}</dd>
          </div>
          <div>
            <dt>Tasks</dt>
            <dd>{d.links?.ecs ? <Outside href={d.links.ecs} label="open" what={`${project}'s tasks`} /> : shell === null ? <><code>docker ps</code> on this machine: the boxes run here</> : <>on this machine: the boxes run here</>}</dd>
          </div>
        </dl>
      )}
      <HowToChange project={project} hostedBoards={d?.hosted_boards} />
    </section>
  );
}
