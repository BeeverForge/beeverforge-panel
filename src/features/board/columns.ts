// What each column of a board is for, as the server says it: `column_keys`, one stage per column,
// what each stage means, and the names of the queue and the backlog. Never read from a column's
// name: every project calls its stages what it likes, and "To Do" is one project's queue and
// another's backlog.
import type { BoardRead } from "../../api/types";
import type { Words } from "../../api/words";

export interface ColumnRole {
  /** The server's stage key; "" for a column mapped to no stage. */
  key: string;
  /** What a person reads about the column: what its stage means. */
  hint: string;
  /** Pickup takes cards from this column. */
  queue: boolean;
  /** A person may put a card here; every other column is refused. */
  person: boolean;
}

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

export function roleOf(words: Words, board: BoardRead | undefined, column: string): ColumnRole {
  const key = board?.column_keys?.[board.columns?.indexOf(column) ?? -1] ?? "";
  const queue = column === board?.pickup_column;
  return { key, hint: words.stages.get(key) ?? "", queue, person: queue || column === board?.backlog_column };
}
