// How long the panel waits for each answer, and how often an unanswered read is asked again by itself
// (#344). A request can be lost between the browser and the core, and nobody else ends it: the browser
// waits for minutes and the image's proxy for a day (`docker/nginx/proxy.conf`), so the part of the page
// that asked would wait as long. `request` in `http.ts` is the one place that keeps these.
//
// EACH LIMIT IS ABOVE WHAT THE CORE GIVES ITSELF, read at `contract/core-ref`, so an answer that is on
// its way is not cut. A route that needs another limit is named here, with the reason, and nowhere else.
// What never comes through `request` has no limit: the event streams, the sockets, and a file on its way
// up or down.

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export interface Limit {
  ms: number;
  /** How many times a read nobody answered is asked again by itself. An action never is. */
  again: number;
  /** Whether it only reads. An action with no answer may have been done, and is told so. */
  reads: boolean;
}

/** The page draws nothing until the words are read and the server has said who this is (#247): both are
 *  answered from memory, so little is waited for them and they are asked twice more. On Windows CI a
 *  `whoami` was never answered while the words, sent 18 ms later, were in 16 ms. */
export const WAITED_FOR_MS = 8 * SECOND;

/** Any other read. The slowest the core bounds are the engine's (3 s each, a few in a row) and the
 *  tracker's budget (5 s). */
const READ: Limit = { ms: 30 * SECOND, again: 1, reads: true };

/** An action. The core counts on a connection that says nothing being cut after about a minute and a half,
 *  so what would take longer answers first and finishes after (`SLOW_ACT_SECONDS` in its `api/app.py`: a
 *  preview's start, a breakdown, a release), except the ones listed below. */
const ACTION: Limit = { ms: 2 * MINUTE, again: 0, reads: false };

/** The catalogued rows that write nothing: a POST by the contract's shape, and a read by what they do.
 *  One left out of here is treated as an action, which is the safe mistake: it is not asked again. */
const READING_ROWS = /^\/api\/act\/(card_check|project_board_columns|product_(agenda|board|pending|requirement|requirements|sessions|status|triage))$/;

/** The reads that need another limit; the first that matches is the one. */
const READS: { path: RegExp; ms: number; again: number }[] = [
  { path: /^\/api\/v1\/(whoami|vocabulary)$/, ms: WAITED_FOR_MS, again: 2 },
  // The boxes of every project, one git call after another: 20 s (`BEEVERFORGE_PROJECTS_DEADLINE`), beside
  // the engine's reads and the budget's for the floor's sentence, which come one after the other.
  { path: /^\/api\/v1\/(floor|projects)(\/|$)/, ms: MINUTE, again: 1 },
  // The product's context repository is fetched before it is read, and cloned on a host's first read. The
  // clone goes on when the wait for it ends, and asking again finds it made.
  { path: /^\/api\/act\/product_(agenda|requirement|requirements|status)$/, ms: MINUTE, again: 1 },
  { path: /^\/api\/v1\/product\/[^/]+\/system$|^\/api\/product\/[^/]+\/documents\/file\/|^\/api\/factory\//, ms: MINUTE, again: 1 },
  // Asked of the tracker or the forge while the page waits: the core gives the list of a board's cards
  // 120 s. Asking again by itself would spend the tracker's budget on a second list while the first is
  // still being read, so the person is told and asks.
  { path: /^\/api\/act\/(project_board_columns|product_(board|triage))$|^\/api\/v1\/(board|promote|preview)\//, ms: 2 * MINUTE, again: 0 },
];

/** What a person may do on ONE CARD, which reads that card from its tracker first (the core gives that
 *  60 s); on a project it is answered from the core's own records, as any other read. Told by the query,
 *  because the route is the same. */
const MAY_ON_A_CARD = /^\/api\/v1\/may\?(.*&)?card=/;

/** The actions whose answer is the work itself, done while the page waits: the tech lead reading a
 *  repository to answer (the core gives it 6 minutes), a proposal's answer (12 minutes: it may draft
 *  cards), a project set up on its host step by step, and a file read and committed into the product (90 s for the
 *  reading alone). */
const LONG_ACTIONS = /^\/api\/act\/(ask|product_answer|product_file_attachment)$|^\/api\/projects$/;
const LONG_MS = 15 * MINUTE;

export function limitOf(address: string, method = "GET"): Limit {
  const path = address.split("?", 1)[0]!;
  if (method.toUpperCase() !== "GET" && !READING_ROWS.test(path)) return LONG_ACTIONS.test(path) ? { ...ACTION, ms: LONG_MS } : ACTION;
  if (MAY_ON_A_CARD.test(address)) return { ms: 2 * MINUTE, again: 0, reads: true };
  const own = READS.find((read) => read.path.test(path));
  return own ? { ms: own.ms, again: own.again, reads: true } : READ;
}

/** A limit as a sentence says it. */
export const spoken = (ms: number) => (ms === MINUTE ? "a minute" : ms > MINUTE ? `${ms / MINUTE} minutes` : `${ms / SECOND} seconds`);
