// The API's shapes, named for the screen. `generated/openapi.ts` is the contract; these restate
// the fields the panel reads, because the contract types every model as `fields & {[k]: unknown}`
// and many nested objects as plain dicts the server fills (cited beside each).
import type { components } from "./generated/openapi";
import type { LogData } from "./generated/events";

type Schemas = components["schemas"];
type N<T> = T | null | undefined;

export type WhoamiRead = Schemas["WhoamiRead"];
export type ActionRow = Schemas["ActionRow"];
export type MayRead = Schemas["MayRead"];
export type PromoteRead = Schemas["PromoteRead"];
export type GateLook = Schemas["GateLook"];
export type BudgetRead = Schemas["BudgetRead"];
export type VersionRead = Schemas["VersionRead"];
export type ScanResult = Schemas["ScanResult"];
export type ProdApprovalResult = Schemas["ProdApprovalResult"];
export type ChannelAnswerResult = Schemas["ChannelAnswerResult"];
export type SuggestionResult = Schemas["SuggestionResult"];
export type PreviewActionResult = Schemas["PreviewActionResult"];
export type ProductProject = Schemas["ProductProject"];

/** `/api/v1/tasks/{project}` and `/{ref}` (`observability/task_problems.py`). A number nothing
 *  recorded is `null`, never zero. */
export type TasksRead = Schemas["TasksRead"];
export type TaskRow = Schemas["TaskRow"];
export type TaskRead = Schemas["TaskRead"];
export type TaskReview = Schemas["TaskReview"];
export type TaskCriteria = Schemas["TaskCriteria"];

/** The dicts of a task's detail, which the contract leaves open. */
export interface TaskAttempt {
  ts?: N<string>;
  state?: N<string>;
  repair_passes?: N<number>;
  review_rounds?: N<number>;
  recoveries?: N<number>;
  total_cost_usd?: N<number>;
  wall_s?: N<number>;
}
export interface TaskPark {
  ts?: N<string>;
  by?: N<string>;
  note?: N<string>;
  cause?: N<string>;
}
export interface TaskGate {
  ts?: N<string>;
  result?: N<string>;
  command?: N<string>;
  exit_code?: N<number>;
}
/** `contracts.review.Finding`, as the journal keeps it. */
export interface TaskFinding {
  severity?: N<string>;
  description?: N<string>;
  file?: N<string>;
  line?: N<number>;
  criterion?: N<string>;
  in_scope?: N<boolean>;
}

/** `box_prove.health` */
export interface BoxHealth {
  state?: string;
  gate?: string;
  detail?: string;
  at?: string;
  image?: string;
  sandbox?: string;
}

/** `/api/v1/projects` (`ProjectRow`) */
export interface ProjectRow {
  name?: N<string>;
  repo_path?: N<string>;
  tracker?: N<string>;
  forge?: N<string>;
  ci?: N<string>;
  board?: N<string | number>;
  enabled?: N<boolean>;
  box?: N<BoxHealth>;
}

/** The floor's levels (`floor.ladder.WORDS`). */
export type FloorLevel = "ok" | "clock" | "warn" | "err" | "unknown";

export interface FloorCause {
  level: FloorLevel;
  word: string;
  clause: string;
  cause: string;
  project: string;
  cmd: string;
  pinned: boolean;
}

export interface FloorAction {
  key: string;
  label: string;
  tone?: string;
  project?: string;
}

export interface FloorVerdict {
  word: string;
  short: string;
  level: FloorLevel;
  cause: string;
  clause: string;
  cmd: string;
  /** The project's lane, beside its verdict on the deployment's floor alone. Left out by a core that
   *  does not say it, and when the server could not read the jobs. */
  lane?: N<LaneReading>;
}

/** A project's lane on the floor's read (`runtime/lanes.reading`): `lane`, how many of its cards it
 *  builds at once (the project's own, else the deployment's jobs per project, else one), and
 *  `running`, how many hold a place in it now. A card that waits for a person holds none. */
export interface LaneReading {
  lane?: N<number>;
  running?: N<number>;
}

/** `/api/v1/floor[/{project}]` (`floor.ladder.FloorState`) */
export interface FloorRead {
  scope?: N<string>;
  word?: N<string>;
  short?: N<string>;
  level?: N<FloorLevel>;
  rung?: N<number>;
  cause?: N<string>;
  clause?: N<string>;
  line?: N<string>;
  detail?: N<string>;
  cmd?: N<string>;
  meta?: N<string>;
  actions?: N<FloorAction[]>;
  also?: N<FloorCause[]>;
  also_more?: N<number>;
  census?: N<Record<"working" | "needs" | "clock" | "armed" | "stopped" | "unknown" | "total", number>>;
  census_line?: N<string>;
  per_project?: N<Record<string, FloorVerdict>>;
  ok?: N<boolean>;
}

export interface DecisionOption {
  key: string;
  label: string;
  consequence?: string;
  recommended?: boolean;
}

/** The tech lead's take on a parked decision (`contracts/decision.py::CoordinatorAdvice`). The core
 *  sends every field, "" where its model said nothing; `recommend` is the key of one of the
 *  decision's options. */
export interface DecisionAdvice {
  summary?: string;
  recommend?: string;
  rationale?: string;
  watch_outs?: string;
}

/** `contracts/decision.py::DecisionRequest`. The contract publishes `decision` as an open object
 *  (`read_models.InboxItem`, `ParkedDecision`), so its fields are restated here from the core at
 *  `contract/core-ref`. `advice` is null when the decision parks and is attached later, when the
 *  tech lead's take arrives (`JobWorkflow.advise_decision`). */
export interface Decision {
  stage?: string;
  question?: string;
  context?: string;
  options?: DecisionOption[];
  default?: string;
  advice?: DecisionAdvice | null;
}

/** `JobWorkflow.awaiting_action` / `awaiting_merge` (`runtime/temporal/workflow.py`) */
export interface JobAction {
  kind?: string;
  state?: string;
  note?: string;
  cause?: string;
  parked_at?: N<string>;
  wakes_at?: N<string>;
  retry_at?: N<string>;
  decision?: N<Decision>;
  pr_url?: string;
  auto?: boolean;
  working?: boolean;
  /** Why the last answer to this gate was not acted on (`awaiting_merge`). */
  refused?: string;
  gate_live?: boolean;
  can_review?: boolean;
  can_address?: boolean;
  adjust_passes?: number;
  adjusts_left?: number;
  /** On a parked job: its pull request can be sent back for a pass, with `adjust`, from this park. */
  hears_adjust?: boolean;
}

/** One row of `/api/v1/temporal/jobs` (`view._enriched`). */
export interface EngineJob {
  workflow_id?: N<string>;
  run_id?: N<string>;
  project?: N<string>;
  issue?: N<string>;
  title?: N<string>;
  status?: N<string>;
  state?: N<string>;
  action?: N<JobAction>;
  attention?: N<boolean>;
  wedged?: N<boolean>;
  /** The job did not answer the engine's question: what this row says of its gate is not known. */
  unread?: N<boolean>;
  start_time?: N<string>;
  close_time?: N<string>;
  temporal_url?: N<string>;
  refused?: N<string>;
  deploy?: N<string>;
  /** Why it needs a person, one of the vocabulary's `needs`; null when nobody is asked. */
  need?: N<string>;
  /** The choices offered about it, as the inbox gives them. */
  options?: N<InboxOption[]>;
  /** The requester's acceptance, on a job at its merge gate; the inbox's item carries it too. */
  accepted?: N<Accepted>;
  /** What was looked at before the production gate; null anywhere else, and where the job could not be asked. */
  look?: N<GateLook>;
}

export interface EngineRead {
  connected?: N<boolean>;
  jobs?: N<EngineJob[]>;
  address?: N<string>;
  ui_base?: N<string>;
  ui_hint?: N<string>;
  error?: N<string>;
  intake?: N<Record<string, unknown>>;
  /** Which code each half runs (`namespace.build_agreement`): `agree` is null when it cannot be
   *  established, and `others` lists every half that announced, matching or not, by role. */
  build?: N<{ role?: string; agree?: N<boolean>; stamp?: string; built_at?: N<string>; others?: Record<string, { stamp?: string; built_at?: N<string> }> }>;
  /** When the list in `jobs` was read (ms epoch), or null when none ever was. The page's, written
   *  on every frame and read; the server never sends it. */
  jobs_read_at?: N<number>;
  /** Why the latest frame or read could not read the list in `jobs`, or null when it did. The
   *  page's, like `jobs_read_at`. */
  jobs_unread?: N<string>;
}

export interface ReviewVerdict {
  word?: string;
  level?: string;
  clause?: string;
  points?: string[];
}

export interface InboxOption {
  key: string;
  label?: string;
  consequence?: string;
  needs_text?: boolean;
  recommended?: boolean;
}

/** `/api/v1/inbox` — `kind` is `floor.ladder.need_kind`. */
export interface InboxItem {
  project?: N<string>;
  issue?: N<string>;
  title?: N<string>;
  state?: N<string>;
  kind?: N<string>;
  note?: N<string>;
  pr_url?: N<string>;
  review?: N<ReviewVerdict>;
  parked_at?: unknown;
  wakes_at?: unknown;
  decision?: N<Decision>;
  options?: N<InboxOption[]>;
  accepted?: N<Accepted>;
  /** As on the job's row, on an item at the production gate. */
  look?: N<GateLook>;
}

/** The requester's "that's it" at a merge gate: who accepted, on which head, and the server's own
 *  sentence (`product/accept.py`). `current` is false when the preview now shows another head than
 *  the one that was accepted, and null when the server could not tell. */
export interface Accepted {
  by?: string;
  head?: string;
  at?: unknown;
  current?: N<boolean>;
  said?: string;
}

/** One line of a run's journal (`observability/events.py::JobEvent`). */
export interface JournalEvent {
  ts?: string;
  kind?: LogData["kind"];
  message?: string;
  job_id?: string;
  ticket_id?: string;
  data?: {
    url?: string;
    role?: string;
    cost_usd?: number;
    gate?: string;
    passed?: boolean;
    score?: number;
    decision?: string;
    detail?: { severity?: string; description?: string; file?: string; line?: number }[];
    credential?: { index?: number; total?: number; id?: string; rotated?: boolean };
    [key: string]: unknown;
  };
}

/** `/api/v1/jobs` (`JournalJob`) */
export interface JournalJob {
  project?: N<string>;
  issue?: N<string>;
  state?: N<string>;
  updated?: N<string>;
  events?: N<number>;
  pr_url?: N<string>;
  cost_usd?: N<number>;
}

export interface Finding {
  severity?: string;
  description?: string;
  file?: string;
  line?: number;
}

/** One check on a run's pull request (`contracts/checks.py::as_rows`). `bucket` is the core's:
 *  `pass`, `fail` (a cancelled check included), `pending` or `skip`; `state` is the forge's own word,
 *  for display. `advisory` cannot stop the merge; `kind` `process` is settled by a person on the
 *  forge, with `remedy` saying how.
 *
 *  The last three are about a check that failed, and are absent on a core up to 0.4.3. `reason` is why, in the
 *  forge's words: one line that SOMEBODY ELSE WROTE, so it is only ever drawn as text. `no_reason` says which kind
 *  of none it is where it is empty (`not-given`, `not-supported`, `unread`, `not-yet`). `never_started` is a check
 *  the forge ended before its first step: nothing about the change was looked at, so it is not called failed. */
export interface CiCheck {
  name?: string;
  bucket?: string;
  state?: string;
  blocking?: boolean;
  advisory?: boolean;
  kind?: string;
  url?: string;
  remedy?: string;
  reason?: string;
  no_reason?: string;
  never_started?: boolean;
}

/** `/api/v1/jobs/{project}/{issue}/detail` (`view.job_detail`) */
export interface JobDetail {
  project?: string;
  issue?: string;
  workflow_id?: string;
  error?: string;
  connected?: boolean;
  status?: string;
  title?: string;
  state?: string;
  runtime_ms?: N<number>;
  cost_usd?: N<number>;
  review?: N<{ score?: number; decision?: string; summary?: string; findings?: Finding[] }>;
  repair_attempts?: N<number>;
  why?: string;
  note?: N<string>;
  /** The whole text a job that failed past its retries failed with, line breaks and all, its credentials withheld;
   *  null for one that did not fail this way. `failure_cut`: it was longer than the server keeps, and this is its
   *  end. Both are absent on a core up to 0.4.3, and where the job did not answer. */
  failure?: N<string>;
  failure_cut?: N<boolean>;
  suppressions?: { kind?: string; file?: string; snippet?: string }[];
  gates?: { name?: string; passed?: boolean }[];
  ci_provider?: string;
  ci_checks?: CiCheck[];
  pr_url?: N<string>;
  temporal_url?: string;
  deploy?: N<string>;
  action?: N<JobAction>;
}

export interface CardComment {
  author?: N<string>;
  body?: N<string>;
  created_at?: N<string>;
}

/** The card a person opened (`BoardRead.card`, plus `catalog.card_view`'s words and flags). */
export interface CardDetail {
  ref?: N<string>;
  readable?: N<boolean>;
  title?: N<string>;
  body?: N<string>;
  comments?: N<CardComment[]>;
  state?: N<string>;
  opened_by_product?: N<string>;
  started?: boolean;
  finished?: boolean;
  removes?: boolean;
  open?: boolean;
  words?: Record<string, string>;
}

/** One review a forge recorded on a pull request (`forge/local.py::review_pr`). */
export interface PullRequestEvent {
  /** `approve`, `comment` or `request-changes`. */
  event?: N<string>;
  body?: N<string>;
  at?: N<string>;
}

/** `BoardRead.pr` (`app._pr_detail`): each part is its own read, and `null` is one that failed —
 *  never the same as empty. `state` is "" when the forge did not answer it (`readable: false`);
 *  `refused` is the forge's own words for its last refused merge, "" when it left none. */
export interface PullRequest {
  ref?: N<string>;
  state?: N<string>;
  readable?: N<boolean>;
  body?: N<string>;
  diff?: N<string>;
  events?: N<PullRequestEvent[]>;
  refused?: N<string>;
  can_merge_here?: N<boolean>;
}

export interface BoardCard {
  ref?: N<string>;
  column?: N<string>;
  title?: N<string>;
  labels?: N<string[]>;
  updated_at?: N<string>;
  /** The areas the card is expected to touch, where they were read from, and the server's one
   *  sentence about both (`areas.area_fields`, core 9d040c7d). */
  areas?: N<string[]>;
  areas_source?: N<string>;
  areas_said?: N<string>;
}

/** What a column shows of everything it holds (`ColumnWindow`): Done reads the last `days` days,
 *  at most `at_most` cards, or with `days` null a page of every delivered card from `offset`.
 *  `total` is null when nobody could count them; `said` is the sentence the header shows. */
export interface ColumnWindow {
  shown?: N<number>;
  total?: N<number>;
  days?: N<number>;
  at_most?: N<number>;
  offset?: N<number>;
  more?: N<boolean>;
  said?: N<string>;
}

/** `/api/v1/board/{project}` — `columns`/`cards` are null when the board could not be read. */
export interface BoardRead {
  project?: N<string>;
  columns?: N<string[]>;
  /** The stage of each of `columns`, in order; "" for a column mapped to no stage. */
  column_keys?: N<string[]>;
  /** The column pickup reads, which a misconfigured board may not have. */
  pickup_column?: N<string>;
  /** The column of a card nobody queued; null on a board that has none. */
  backlog_column?: N<string>;
  cards?: N<BoardCard[]>;
  /** What a column shows of its whole, by stage (`done`). A stage with no entry could not be
   *  counted: that is not a column of none. Absent on a server that does not say. */
  windows?: N<Record<string, ColumnWindow>>;
  poll_seconds?: N<number>;
  board?: N<boolean>;
  card?: N<CardDetail>;
  pr?: N<PullRequest>;
  /** The server's sentence for a board it read and found with no columns, where `columns` is null:
   *  nothing can be placed on it, and it names the command that makes them (the core's #689). */
  why?: N<string>;
}

export interface CoordinatorMessage {
  project?: N<string>;
  id?: N<number>;
  text?: N<string>;
  kind?: N<string>;
}

export interface ChannelMessage {
  kind?: N<string>;
  text?: N<string>;
  ts?: N<string>;
  token?: N<string>;
  answer?: N<string>;
  by?: N<string>;
}

export interface PendingQuestion {
  token?: N<string>;
  text?: N<string>;
  ts?: N<string>;
  /** The row of the catalogue its answer runs, and the card that row's answer depends on, "" where it depends on
   *  none or on several (#334). Absent on a core up to 0.4.2. */
  action?: Schemas["PendingQuestion"]["action"];
  issue?: Schemas["PendingQuestion"]["issue"];
  options?: N<{ key?: N<string>; label?: N<string>; consequence?: N<string> }[]>;
}

export interface StagedSuggestion {
  token?: N<string>;
  action?: N<string>;
  issue?: N<string>;
  params?: N<Record<string, unknown>>;
  labels?: N<Record<string, string>>;
  live?: N<boolean>;
  reason?: N<string>;
}

/** `/api/v1/messages/{project}` */
export interface MessagesRead {
  project?: N<string>;
  messages?: N<ChannelMessage[]>;
  pending?: N<PendingQuestion[]>;
  suggestion?: N<StagedSuggestion>;
}

/** `/api/factory/{project}` — the cockpit (deliberately unversioned). */
export interface Cockpit {
  pickup_enabled?: N<boolean>;
  single_agent?: boolean;
  tokens?: { count?: number; source?: string; ids?: string[] };
  models?: Record<string, string>;
  harness?: string;
  /** The auth route the project declares (`declared_route`), else the token pool's format; "" when
   *  neither could be read. */
  auth_format?: string;
  /** Which credential the harness presents: `subscription`, `api key`, or "" when the API cannot see
   *  either from where it runs (`app._auth_credential`). */
  auth_credential?: string;
  review_mode?: string;
  /** "" on a deployment with no cloud: it has no region, and none is to be shown (`app.factory`). */
  region?: string;
  /** What `project set-box-image` wrote; "" while the deployment's default image is in force. */
  box_image?: string;
  links?: Record<string, string>;
  engine_ui_hint?: string;
  hosted_boards?: string[];
}

/** `project_board_columns`'s `data` (`actions/catalog.py`, `_project_board_columns`): the board as
 *  the platform reads it. `mapping` has every stage the core defines, in its order, with the column
 *  that is it, or null for a stage no column is. `board` is null for a project with no board. */
export interface BoardColumns {
  project?: string;
  board?: N<{ kind?: string; address?: string }>;
  columns?: string[];
  mapping?: Record<string, N<string>>;
  /** The column that dispatches work; `pickup_on_board` is false when the board has no such column. */
  pickup?: N<string>;
  pickup_on_board?: boolean;
  stages?: string[];
}

/** `POST /api/act/{name}` */
export interface ActResult {
  ok: boolean;
  message?: string;
  code?: string;
  data?: Record<string, unknown>;
  detail?: string;
}

/** The four token counts of one run, or of several, as the core counts them (`metrics_view._tokens`).
 *  A core that does not count the cache sends none of the cache fields. */
export interface TokenCounts {
  /** Input neither read from the cache nor written to it. */
  input_tokens?: number;
  output_tokens?: number;
  /** `null` where no run reported it: not measured, never zero. */
  cache_read_tokens?: N<number>;
  cache_creation_tokens?: N<number>;
  /** The share of the input the cache served, over the runs that reported it; `null` when none did. */
  cache_share?: N<number>;
  cache_unmeasured_runs?: number;
}

export interface MetricsTask extends TokenCounts {
  ticket: string;
  title?: string;
  date: string;
  model?: string;
  harness?: string;
  knowledge?: N<string>;
  turns?: number;
  wall_s?: N<number>;
  cost_usd?: number;
  tokens?: number;
  /** The four counts added; `null` unless every run behind the task reported the cache. */
  all_tokens?: N<number>;
}

export interface MetricsRun {
  model?: string;
  harness?: string;
  role?: string;
  /** `board` or `product`: which the server decided once (`metrics_view.run_kind`, core #605). */
  kind?: string;
  date: string;
  ticket: string;
  cost_usd?: number;
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: N<number>;
  cache_creation_tokens?: N<number>;
}

/** The product role's calls, apart from the board's; `said.labels` are its headings, in the project's language. */
export interface MetricsProduct extends TokenCounts {
  calls?: number;
  cost_usd?: number;
  tokens?: number;
  avg_cost_per_call?: number;
  by_kind?: Record<string, TokenCounts & { calls?: number; cost_usd?: number; tokens?: number }>;
  said?: { labels?: Record<string, string> };
}

export interface Autonomy {
  readable?: boolean;
  measured?: number;
  yield?: N<number>;
  rework_rate?: N<number>;
  repair_depth?: Record<string, number>;
  before_the_record?: string[];
  park_reasons?: Record<string, number>;
  said?: {
    title?: string;
    headline?: string;
    rework?: string;
    before_the_record?: string;
    scope?: string;
    parks?: string;
    labels?: Record<string, string>;
    causes?: Record<string, string>;
  };
}

export interface MetricsRead {
  projects?: N<string[]>;
  project?: N<string>;
  runs?: N<MetricsRun[]>;
  tasks?: N<MetricsTask[]>;
  product?: N<MetricsProduct>;
  totals?: N<{ cost_usd?: N<number>; board_cost_usd?: N<number>; product_cost_usd?: N<number>; tokens?: N<number>; tasks?: N<number>; avg_cost_per_task?: N<number>; avg_wall_s?: N<number>; agent_runs?: N<number> }>;
  autonomy?: N<Autonomy>;
}

/** `/api/v1/preview/{project}/{unit}` (`api/app.py::preview_link`). The contract types every field
 *  of it, its dicts included, so it is read as the contract has it rather than restated. */
export type PreviewRead = Schemas["PreviewRead"];
