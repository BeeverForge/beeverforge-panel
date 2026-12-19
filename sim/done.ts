// The Done column as the core reads it (`floor/delivered.py` at core 9d040c7d, `done_of` and
// `done_window`): without `done=all` the cards delivered in the last 14 days, at most 30; with it,
// every delivered card newest first, 30 a page from `done_offset`, and `more` when another follows.
// The window says what it holds and how much there is, in one sentence the header shows.
//
// The rig's own board holds no card closed long ago, so the simulator keeps a record of cards
// delivered before the window for the projects named in `ARCHIVE`, as a project does whose board
// began after its first deliveries. They are cards of the record, not of the tracker: they can be
// listed and paged, never opened.

export const DELIVERED_SHOWN_DAYS = 14;
export const DELIVERED_SHOWN_AT_MOST = 30;

/** How many cards each project delivered before the window began. */
export const ARCHIVE: Record<string, number> = { "quarry-api": 44 };

export interface DoneCard {
  ref: string;
  column: string;
  title?: string;
  [key: string]: unknown;
}

export interface DoneWindow {
  shown: number;
  total: number | null;
  total_is_a_floor: boolean;
  days: number | null;
  at_most: number;
  offset: number;
  more: boolean;
  said: string;
}

/** `done_window`: the sentence is the core's, word for word. */
export function doneWindow(shown: number, total: number | null, everything: boolean, offset: number, more: boolean): DoneWindow {
  const days = everything ? null : DELIVERED_SHOWN_DAYS;
  const window =
    days !== null ? `${shown} delivered in the last ${days} days` : offset ? `${shown} delivered shown, from number ${offset + 1}, newest first` : `${shown} delivered shown, newest first`;
  const seen = shown + (everything ? offset : 0);
  const floor = total !== null && total < seen;
  if (floor) total = seen;
  const said = window + (floor ? `, at least ${total} in all (the record is younger than the board)` : total !== null ? `, ${total} in all` : ", the total could not be counted");
  return { shown, total, total_is_a_floor: floor, days, at_most: DELIVERED_SHOWN_AT_MOST, offset, more, said };
}

/** The cards delivered before the window began, newest first. */
export function archiveOf(project: string, column: string): DoneCard[] {
  const n = ARCHIVE[project] ?? 0;
  const day = 86_400_000;
  return Array.from({ length: n }, (_, i) => ({
    ref: String(9000 + i),
    column,
    title: `Delivered earlier, number ${i + 1}`,
    labels: [],
    updated_at: new Date(Date.now() - (DELIVERED_SHOWN_DAYS + 1 + i) * day).toISOString(),
  }));
}

/** The board's cards with the Done column read through its window. `recent` are the cards
 *  delivered within it, newest first; `unread` says the closed cards could not be read. */
export function readDone(project: string, cards: DoneCard[], column: string, { everything, offset, unread = false }: { everything: boolean; offset: number; unread?: boolean }) {
  const rest = cards.filter((c) => c.column !== column);
  if (unread) return { cards: rest, window: null };
  const recent = cards.filter((c) => c.column === column).slice(0, DELIVERED_SHOWN_AT_MOST);
  const earlier = archiveOf(project, column);
  const total = cards.filter((c) => c.column === column).length + earlier.length;
  if (!everything) return { cards: [...rest, ...recent], window: doneWindow(recent.length, total, false, 0, false) };
  const page = [...cards.filter((c) => c.column === column), ...earlier].slice(Math.max(0, offset), Math.max(0, offset) + DELIVERED_SHOWN_AT_MOST + 1);
  const more = page.length > DELIVERED_SHOWN_AT_MOST;
  const shown = page.slice(0, DELIVERED_SHOWN_AT_MOST);
  return { cards: [...rest, ...shown], window: doneWindow(shown.length, total, true, Math.max(0, offset), more) };
}
