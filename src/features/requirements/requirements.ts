// A product's requirements as the core's `product_requirements` row lists them, and how the page
// narrows them. Nothing here decides what a requirement is: its state, what replaced it and why it
// was dropped are the server's words, carried as they came.

/** A card that executes a requirement: `stage` is the board's neutral key for the column it is in
 *  (`board.stages_for`), `""` for a column the factory has no stage for. */
export interface FiledCard {
  ref: string;
  /** Sent by the requirement read whole, not by the list's row. */
  title?: string;
  stage: string;
  closed: boolean;
}

/** What was filed for a requirement (`product/filed.py`). `cards` is `null` when the board could not
 *  be read, which is not the same as no card. */
export interface Filed {
  cards: FiledCard[] | null;
  not_filed: number;
  left_out: { front: string; why: string; found?: string }[];
}

/** One row of `product_requirements` (`catalog._product_requirements`). The catalogue row's `data`
 *  is an open object in the contract, so its fields are restated here from the core. */
export interface Requirement {
  number: number;
  title: string;
  status: string;
  asked_by?: string;
  date?: string;
  affects?: string[];
  has_decisions?: boolean;
  came_from_the_code?: boolean;
  evidence?: string;
  /** THE SERVER'S VERDICT on whether it still says what the product should do (`corpus.Requirement.is_live`). */
  live?: boolean;
  /** The requirement that replaced this one; `null` when none did. */
  superseded_by?: number | null;
  /** Why it was dropped, as the person who dropped it said; `""` when it was not dropped. */
  dropped_reason?: string;
  filed?: Filed;
}

export interface RequirementsRead {
  requirements?: Requirement[];
}

/** One thing that must be true. `met` is read from the cards' delivery: `true` when a card carrying
 *  it was delivered, `false` when cards carry it and none was, `null` when no card carries it or the
 *  board could not be read. */
export interface Criterion {
  text: string;
  met: boolean | null;
}

export interface Decision {
  date: string;
  who: string;
  text: string;
}

/** One requirement read whole (`product_requirement`, `product/requirement_view.read`), restated here
 *  from the core for the same reason as the row above. */
export interface RequirementWhole {
  number: number;
  why?: string;
  criteria?: Criterion[];
  out_of_scope?: string[];
  decisions?: Decision[];
  /** The questions still open. One a decision answered is in `answered_questions` instead. */
  questions?: string[];
  answered_questions?: string[];
  /** `null` when the board could not be read. */
  cards?: FiledCard[] | null;
  /** The product's documents its text names. */
  documents?: { id: string; name: string }[];
  /** What could not be read while composing it, in the server's sentences. */
  gaps?: string[];
}

/** The page's address carries what narrows it: the archived half, a state, a requester, the words
 *  typed, and the requirement opened. Read by the router, so kept apart from the page it loads. */
export interface RequirementsSearch {
  view?: "archived";
  state?: string;
  by?: string;
  q?: string;
  open?: number;
}

export function requirementsSearch(raw: Record<string, unknown>): RequirementsSearch {
  const text = (v: unknown) => (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : undefined);
  const open = Number(raw.open);
  return {
    view: raw.view === "archived" ? "archived" : undefined,
    state: text(raw.state),
    by: text(raw.by),
    q: text(raw.q),
    open: Number.isInteger(open) && open > 0 ? open : undefined,
  };
}

/** The writers' word for provenance nobody supplied (`corpus.UNRECORDED`). */
export const UNRECORDED = "unrecorded";

/** How the core names a requirement in its files and its sentences: `REQ-0007`. */
export const reqName = (n: number) => `REQ-${String(n).padStart(4, "0")}`;

/** ARCHIVED IS WHAT THE SERVER SAYS IS NO LONGER LIVE, and nothing else is read for it: a status word
 *  copied here would be the core's rule a second time (BeeverForge/beeverforge-oss#1119). */
export const isArchived = (r: Requirement) => r.live === false;

export interface Narrowing {
  archived: boolean;
  state: string;
  by: string;
  text: string;
}

/** Whether a requirement stays in view: in the chosen half (valid today or archived), in the chosen
 *  state, asked by the chosen person, and holding every word typed in its name, number, requester
 *  or the reason it was dropped. */
export function shows(r: Requirement, n: Narrowing): boolean {
  if (isArchived(r) !== n.archived) return false;
  if (n.state && r.status !== n.state) return false;
  if (n.by && (r.asked_by || UNRECORDED) !== n.by) return false;
  const words = n.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const said = [reqName(r.number), String(r.number), r.title, r.asked_by ?? "", r.dropped_reason ?? ""].join(" ").toLowerCase();
  return words.every((w) => said.includes(w));
}

/** The distinct values of one field among `rows`, with how many hold each, most first then by name. */
export function tally(rows: Requirement[], field: (r: Requirement) => string): [string, number][] {
  const by = new Map<string, number>();
  for (const r of rows) by.set(field(r), (by.get(field(r)) ?? 0) + 1);
  return [...by.entries()].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
}
