// Every read the panel makes, as a query: one key per thing the server knows, so a stream frame
// can write the same entry a fetch would have filled. Reads use the versioned `/api/v1/` paths the
// contract says a front end of its own builds on.
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { mergeEngineFrame } from "../live/engineFrame";
import { act } from "./actions";
import { get, Refusal, seg } from "./http";
import { readyFor } from "./offers";
import { readWords, type VocabularyRead } from "./words";
import type {
  ActionRow,
  BoardRead,
  BudgetRead,
  Cockpit,
  CoordinatorMessage,
  EngineRead,
  FloorRead,
  InboxItem,
  JobDetail,
  JournalEvent,
  JournalJob,
  MayRead,
  MessagesRead,
  MetricsRead,
  PreviewRead,
  ProductProject,
  ProjectRow,
  PromoteRead,
  TaskRead,
  TasksRead,
  VersionRead,
  WhoamiRead,
} from "./types";

/** A refusal asks who this browser is (`refusalReread.ts`), and asks once for a burst: the answer does not change
 *  between the first refusal of a page of parallel reads and the sixth, and each new ask cancels the
 *  one in flight. After an answer it is not asked again for this long, as the core's page does
 *  (`WHO_AGAIN_MS` in `panel.html`); a refusal after that asks again (#243). */
export const WHO_AGAIN_MS = 5000;

/** What the task list is narrowed by, as the server's parameters name it. */
export interface TaskFilters {
  reason?: string;
  min_repairs?: number;
  min_cost?: number;
  since?: string;
  until?: string;
}

/** A page after the first: the server's cursor, and the window the first page was read in, so a
 *  window left open ("until now") does not move between pages and shift the cursor. */
interface TaskPage {
  cursor: string;
  since?: string;
  until?: string;
}

export const keys = {
  tasks: (project: string, filters: TaskFilters) => ["tasks", project, filters] as const,
  task: (project: string, ref: string) => ["task", project, ref] as const,
  vocabulary: ["vocabulary"] as const,
  whoami: ["whoami"] as const,
  actions: ["actions"] as const,
  version: ["version"] as const,
  // `who` last, so that `["may", project]` still names every answer about a project, its cards' included.
  may: (project = "", card = "", who = "") => ["may", project, card, who] as const,
  projects: ["projects"] as const,
  engine: ["engine"] as const,
  floor: (project = "") => ["floor", project] as const,
  inbox: ["inbox"] as const,
  coordinator: ["coordinator"] as const,
  budget: ["budget"] as const,
  cockpit: (project: string) => ["cockpit", project] as const,
  boardColumns: (project: string) => ["board-columns", project] as const,
  // `done` is the page of delivered cards read past the window (`done=all&done_offset=`): its own key, under the board's.
  board: (project: string, card?: string, pr?: string, done?: number) =>
    (done === undefined ? ["board", project, card ?? "", pr ?? ""] : ["board", project, card ?? "", pr ?? "", `done:${done}`]) as readonly (string | number)[],
  journal: ["journal"] as const,
  jobDetail: (project: string, issue: string) => ["job", project, issue] as const,
  jobEvents: (project: string, issue: string) => ["job-events", project, issue] as const,
  messages: (project: string) => ["messages", project] as const,
  metrics: (project: string) => ["metrics", project] as const,
  promote: (project: string, issue: string) => ["promote", project, issue] as const,
  preview: (project: string, unit: string) => ["preview", project, unit] as const,
  productProjects: ["product-projects"] as const,
};

/** The keys of the reads the core keeps for the floor (`app._scope_of_path`). A product credential
 *  reads a board too, but not with `pr`, which is a pull request's code. */
const FLOOR_KEYS = new Set<unknown>(["projects", "engine", "floor", "inbox", "coordinator", "budget", "cockpit", "journal", "job", "job-events", "messages", "metrics", "promote", "tasks", "task"]);

/** Whether a cached read is the floor's: what it holds is not shown to a credential refused the
 *  floor, even one read before the credential under the page changed (#247). */
export const isFloorRead = (key: readonly unknown[]) => FLOOR_KEYS.has(key[0]) || (key[0] === "board" && Boolean(key[3]));

/** A list the core answers bare, or as `{items, confined_to}` to a credential confined to some
 *  projects (its `_list_answer`). Every page takes `.data` as a list, and the floor of a confined
 *  person threw while it drew (#468). What confines them is in `whoami.projects`. */
const listed = <T>(answer: T[] | { items?: unknown; confined_to?: unknown }): T[] =>
  !Array.isArray(answer) && Array.isArray(answer?.items) && Array.isArray(answer.confined_to) ? (answer.items as T[]) : (answer as T[]);

const isObject = (answer: unknown): answer is Record<string, unknown> => typeof answer === "object" && answer !== null && !Array.isArray(answer);

async function readMay(project: string, card: string, signal: AbortSignal): Promise<MayRead> {
  const search = new URLSearchParams();
  if (project) search.set("project", project);
  if (card) search.set("card", card);
  const answer = await get<unknown>(`/api/v1/may${search.size ? `?${search}` : ""}`, signal);
  if (!isObject(answer) || !isObject(answer.actions)) throw new Error("the API answered something that is not what you may do");
  return answer as MayRead;
}

export const q = {
  // The words change when the deployment does, so one read lasts the visit.
  vocabulary: () =>
    queryOptions({
      queryKey: keys.vocabulary,
      queryFn: async ({ signal }) => readWords(await get<VocabularyRead>("/api/v1/vocabulary", signal)),
      staleTime: Infinity,
      gcTime: Infinity,
    }),
  whoami: () =>
    queryOptions({ queryKey: keys.whoami, queryFn: async ({ signal }) => readyFor(await get<WhoamiRead>("/api/v1/whoami", signal)),
      staleTime: 60_000,
      // A read that failed is asked again by the person (the board's button), not by every component that
      // mounts (retryOnMount): a refetch puts a failed query with no data back to pending, the page behind it goes back
      // to its skeleton and unmounts, and its next mount asked again, without end (#302).
      retryOnMount: false,
    }),
  // The catalogue: which parameters each action takes. It changes when the deployment does, as the
  // words do, so one read lasts the visit. Anything but a list is a read that failed.
  actions: () =>
    queryOptions({
      queryKey: keys.actions,
      queryFn: async ({ signal }) => {
        const answer = await get<unknown>("/api/v1/actions", signal);
        if (!Array.isArray(answer)) throw new Error("the API answered something that is not a list of actions");
        return answer as ActionRow[];
      },
      staleTime: Infinity,
      gcTime: Infinity,
    }),
  // Which typed reads this core serves (`reads`). It changes when the deployment does, so one read lasts
  // the visit. A core without the list is an older one; an answer of another shape is a read that failed,
  // or a proxy's page would read as an old core, and as permission (#330).
  //
  // `productOnly`: asked by a credential for the product area alone. A CORE UP TO 0.4.2 KEEPS THIS READ FOR THE
  // FLOOR AND ANSWERS THAT ONE 403. That is an older core's answer, with no typed read in it, and no read that
  // failed: its room would say so at every visit, with a button that changes nothing. It is kept under a name of
  // its own, for it is no answer to anybody else. This goes once no such core is served, with what `useMay.ts` and
  // `roomMay.ts` make of it.
  version: ({ productOnly = false } = {}) =>
    queryOptions({
      queryKey: productOnly ? [...keys.version, "product"] : keys.version,
      queryFn: async ({ signal }) => {
        const answer = await get<unknown>("/api/v1/version", signal).catch((e: unknown) => {
          if (productOnly && e instanceof Refusal && e.status === 403) return { reads: [] };
          throw e;
        });
        const reads = isObject(answer) ? (answer.reads ?? []) : null;
        if (!Array.isArray(reads)) throw new Error("the API answered something that is not its version");
        return answer as VersionRead;
      },
      staleTime: Infinity,
      gcTime: Infinity,
      retryOnMount: false,
    }),
  // What this person may do on a project, or on one card of it; with no project, what acts on none. One
  // read for every control that asks (`useMay`), under the name of whom it is about (`who`). One that
  // failed is asked again by the person, not by each control that mounts, as `whoami`'s is.
  may: ({ project = "", card = "", who = "" }: { project?: string; card?: string; who?: string } = {}) =>
    queryOptions({
      queryKey: keys.may(project, card, who),
      queryFn: ({ signal }) => readMay(project, card, signal),
      staleTime: 60_000,
      retryOnMount: false,
    }),
  // The same of a card that something else names, and nobody has open: a question that waits (#334). It may be
  // gone from the board since (404 `no_such_card`), or be no number where the core takes only those (400
  // `bad_ref`). Neither is a read that failed, for asking again would answer the same: the server has no answer
  // of that card, `null`. Under a name of its own: a card's own drawer does say that it could not be read.
  mayOfNamed: ({ project = "", card = "", who = "" }: { project?: string; card?: string; who?: string } = {}) =>
    queryOptions({
      queryKey: [...keys.may(project, card, who), "named"],
      queryFn: ({ signal }) =>
        readMay(project, card, signal).catch((e: unknown) => {
          if (e instanceof Refusal && ["bad_ref", "no_such_card"].includes(String((e.body as { code?: unknown } | null)?.code))) return null;
          throw e;
        }),
      staleTime: 60_000,
      retryOnMount: false,
    }),
  projects: () => queryOptions({ queryKey: keys.projects, queryFn: async ({ signal }) => listed(await get<ProjectRow[]>("/api/v1/projects", signal)) }),
  // A read is merged the way a stream frame is: one that could not read the jobs (`jobs: null`)
  // keeps the list the engine last gave, marked as that, instead of emptying the floor (#64).
  engine: () =>
    queryOptions({
      queryKey: keys.engine,
      queryFn: async ({ signal, client }) => {
        const answer = await get<EngineRead>("/api/v1/temporal/jobs", signal);
        // What is kept is read once the answer is in, not when the read was asked: a stream frame
        // that landed meanwhile is the newest list, and a read that could not read one keeps it.
        return mergeEngineFrame(client.getQueryData<EngineRead>(keys.engine), answer);
      },
    }),
  floor: (project = "") =>
    queryOptions({
      queryKey: keys.floor(project),
      queryFn: ({ signal }) => get<FloorRead>(project ? `/api/v1/floor/${seg(project)}` : "/api/v1/floor", signal),
    }),
  inbox: () => queryOptions({ queryKey: keys.inbox, queryFn: async ({ signal }) => listed(await get<InboxItem[]>("/api/v1/inbox", signal)) }),
  coordinator: () =>
    queryOptions({ queryKey: keys.coordinator, queryFn: async ({ signal }) => listed(await get<CoordinatorMessage[]>("/api/v1/coordinator/messages", signal)) }),
  budget: () => queryOptions({ queryKey: keys.budget, queryFn: ({ signal }) => get<BudgetRead>("/api/v1/budget", signal), staleTime: 60_000 }),
  cockpit: (project: string) =>
    queryOptions({ queryKey: keys.cockpit(project), queryFn: ({ signal }) => get<Cockpit>(`/api/factory/${seg(project)}`, signal), staleTime: 30_000 }),
  // The board as the platform reads it, through its catalogued row: a POST that writes nothing
  // (`project_board_columns`). Its answer is the whole outcome, the server's sentence with it. A
  // board's columns change only when somebody maps them, so one read lasts a minute.
  boardColumns: (project: string) =>
    queryOptions({
      queryKey: keys.boardColumns(project),
      queryFn: () => act("project_board_columns", { project }),
      staleTime: 60_000,
    }),
  board: (project: string, card?: string, pr?: string, done?: number) =>
    queryOptions({
      queryKey: keys.board(project, card, pr, done),
      queryFn: ({ signal }) => {
        const search = new URLSearchParams();
        if (card) search.set("card", card);
        if (pr) search.set("pr", pr);
        if (done !== undefined) {
          search.set("done", "all");
          search.set("done_offset", String(done));
        }
        const tail = search.size ? `?${search}` : "";
        return get<BoardRead>(`/api/v1/board/${seg(project)}${tail}`, signal);
      },
    }),
  // The journals are a list of runs. A 2xx that is anything else (a proxy's page, an older or
  // misbehaving server answering an object) is a read that failed, so it is said as one: the three
  // pages that read it take `.data` as a list, and a body that is not one threw while they drew (#252).
  journal: () =>
    queryOptions({
      queryKey: keys.journal,
      queryFn: async ({ signal }) => {
        const answer: unknown = listed(await get<JournalJob[]>("/api/v1/jobs", signal));
        if (!Array.isArray(answer)) {
          throw new Error("the API answered something that is not a list of runs — check that no proxy answers in its place, and that the API and this panel are of one release");
        }
        return answer as JournalJob[];
      },
    }),
  jobDetail: (project: string, issue: string) =>
    queryOptions({
      queryKey: keys.jobDetail(project, issue),
      queryFn: ({ signal }) => get<JobDetail>(`/api/v1/jobs/${seg(project)}/${seg(issue)}/detail`, signal),
    }),
  jobEvents: (project: string, issue: string) =>
    queryOptions({
      queryKey: keys.jobEvents(project, issue),
      queryFn: ({ signal }) => get<JournalEvent[]>(`/api/jobs/${seg(project)}/${seg(issue)}/events`, signal),
    }),
  messages: (project: string) =>
    queryOptions({ queryKey: keys.messages(project), queryFn: ({ signal }) => get<MessagesRead>(`/api/v1/messages/${seg(project)}`, signal) }),
  metrics: (project: string) =>
    queryOptions({
      queryKey: keys.metrics(project),
      queryFn: ({ signal }) => get<MetricsRead>(`/api/v1/metrics${project ? `?project=${seg(project)}` : ""}`, signal),
      staleTime: 30_000,
    }),
  tasks: (project: string, filters: TaskFilters = {}) =>
    infiniteQueryOptions({
      queryKey: keys.tasks(project, filters),
      initialPageParam: { cursor: "" } as TaskPage,
      queryFn: ({ pageParam, signal }) => {
        const search = new URLSearchParams();
        for (const [name, value] of Object.entries({ ...filters, ...pageParam })) if (value) search.set(name, String(value));
        const tail = search.size ? `?${search}` : "";
        return get<TasksRead>(`/api/v1/tasks/${seg(project)}${tail}`, signal);
      },
      getNextPageParam: (last): TaskPage | undefined => (last.next_cursor ? { cursor: last.next_cursor, since: last.since ?? undefined, until: last.until ?? undefined } : undefined),
      staleTime: 30_000,
    }),
  task: (project: string, ref: string) =>
    queryOptions({ queryKey: keys.task(project, ref), queryFn: ({ signal }) => get<TaskRead>(`/api/v1/tasks/${seg(project)}/${seg(ref)}`, signal), staleTime: 30_000 }),
  promote: (project: string, issue: string) =>
    queryOptions({ queryKey: keys.promote(project, issue), queryFn: ({ signal }) => get<PromoteRead>(`/api/v1/promote/${seg(project)}/${seg(issue)}`, signal) }),
  preview: (project: string, unit: string) =>
    queryOptions({ queryKey: keys.preview(project, unit), queryFn: ({ signal }) => get<PreviewRead>(`/api/v1/preview/${seg(project)}/${seg(unit)}`, signal) }),
  // The projects that have a product role: what a product credential may list.
  productProjects: () =>
    queryOptions({ queryKey: keys.productProjects, queryFn: async ({ signal }) => listed(await get<ProductProject[]>("/api/v1/product/projects", signal)), staleTime: 60_000 }),
};
