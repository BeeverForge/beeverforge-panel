// What each column of a board is for, as the server says it: `column_keys`, one stage per column,
// and the names of the queue and the backlog. Never read from a column's name: every project calls
// its stages what it likes, and "To Do" is one project's queue and another's backlog.
import type { BoardRead } from "../../api/types";

/** What a person reads about a column, by the stage the server gives it. */
const HINT: Record<string, string> = {
  backlog: "Cards nobody has queued yet",
  todo: "The queue — pickup takes cards from here, in order",
  in_progress: "The factory is working on it",
  in_review: "Its pull request is open",
  needs_review: "Its pull request waits for a person",
  needs_action: "It stopped — its latest comment says why",
  done: "Merged, and nothing follows it",
};

export interface ColumnRole {
  /** The server's stage key; "" for a column mapped to no stage, or when the server said none. */
  key: string;
  hint: string;
  /** Pickup takes cards from this column. */
  queue: boolean;
  /** A person may put a card here; every other column is refused. */
  person: boolean;
}

/** Whether the server says what each column is. A core before BeeverForge/beeverforge-oss#229 does
 *  not, and then nothing is guessed: no hint, and the server judges every move. */
export const saysStages = (board: BoardRead | undefined) => Boolean(board?.column_keys);

/** The column pickup reads, when the board has it. */
export function queueOf(board: BoardRead | undefined): string | null {
  const name = board?.pickup_column;
  return name && board?.columns?.includes(name) ? name : null;
}

/** What turning pickup on comes to, naming the project's own queue when the board has it. */
export function pickupOnSentence(board: BoardRead | undefined): string {
  const queue = queueOf(board);
  if (queue) return `Pickup is on — the next card in ${queue} will be taken`;
  if (board?.pickup_column && board.columns) return `Pickup is on — it reads the column “${board.pickup_column}”, which this board does not have`;
  return "Pickup is on — the next card in the queue will be taken";
}

export function roleOf(board: BoardRead | undefined, column: string): ColumnRole {
  if (!saysStages(board)) return { key: "", hint: "", queue: false, person: true };
  const key = board?.column_keys?.[board.columns?.indexOf(column) ?? -1] ?? "";
  const queue = column === board?.pickup_column;
  return { key, hint: HINT[key] ?? "", queue, person: queue || column === board?.backlog_column };
}
