// A card whose work stopped and waits on a person (core #482), as the product room reads and answers
// it: `product_board`'s card carries `parked` and `comments`, `product_agenda` says when the parks
// could not be read, and `product_resume_parked` sends the card back to work or refuses in the
// product voice's words. The rig has no engine, so nothing there ever parks a card; a test parks one
// here (`/__sim/park`) and the rest follows as the core shapes it at 9d040c7d
// (`catalog._parked_on_the_card`, `ProductModule.parked_view` and `resume_parked`,
// `catalog._product_resume_parked`, `voice._PARKED_SAID` and `_PARKED_CONTROLS`, in English).
//
// THE VIEWER IS A PRODUCT ADMIN, who may send a card back: the simulator has no identity provider,
// and the read-only board's drawer draws the same park for any credential (it is the panel that
// takes its controls away there).
import { Refused } from "./factory.ts";

/** `adjust.INSTRUCTION_LIMIT`. */
const LIMIT = 2000;

interface Park {
  since: string;
  /** The options of a park that asks a question of its own: answered on the floor, never here. */
  asks: string[];
  /** The card's bar as the person last wrote it. */
  criteria: string[];
  /** Whether the engine's read of the parks fails (`parked.read` answering `None`). */
  unreadable: boolean;
  comments: { author: string; body: string; created_at: string }[];
}

const key = (project: string, ref: string) => `${project}#${ref.trim().replace(/^#/, "")}`;
const label = (ref: string) => `#${ref.trim().replace(/^#/, "")}`;

// `voice._PARKED_SAID`, the English of each sentence the room reads.
const SAID = {
  means: (n: string) => `The work on ${n} stopped and waits on a person's decision: it does not move until someone with permission to approve sends it back to work.`,
  needed: "What is needed from you: send it back with an instruction for the next attempt, or narrow what it must meet.",
  mayHere: (n: string) => `You can do that from ${n} on the product page.`,
  open: (n: string) => `Open ${n} on the product page`,
  sent: (n: string) => `${n} is back at work: the next attempt reads what you wrote on the card.`,
  notParked: (n: string) => `the work on ${n} is not stopped waiting on a person, so there is nothing to send back from here. If something is wrong with it, tell me in the conversation.`,
  unreadable: (n: string) => `whether the work on ${n} is stopped could not be read just now. Nothing changed — try again in a moment.`,
  decision: (n: string, options: string[]) =>
    `the work on ${n} stopped on a question with options of its own (${options.join(", ")}), and it is answered on the factory's question, not with an instruction. Nothing changed — ask whoever runs the factory to pick one.`,
  empty: "say what the next attempt must do differently, or what it must meet now. Nothing changed.",
  tooLong: (length: number) => `the instruction is ${length} characters; it may be at most ${LIMIT}. Nothing changed.`,
};
/** `voice._PARKED_CONTROLS["en"]`. */
const CONTROLS = {
  send_back: "Send it back with an instruction",
  narrow: "Narrow it",
  instruction: "What must the next attempt do differently?",
  criteria: "What must be true for it to be done — one per line",
  ask_instruction: "Write what the next attempt must do differently: it goes on the card, and the work restarts from it.",
  ask_narrow: "Keep only what must be true now: the card is corrected, and the work restarts from it.",
  send: "Send",
  cancel: "Cancel",
};
/** `voice._WAITING_PARKED_UNREAD["en"]`. */
export const PARKED_UNREAD = "Whether any card stopped and waits on you could not be read just now — that does not mean none did; try again in a moment.";

export interface ParkOptions {
  asks?: string[];
  criteria?: string[];
  unreadable?: boolean;
  comment?: string;
}

export class Parks {
  private parked = new Map<string, Park>();

  /** Parks a card, or changes how the one it has is read; a card already parked keeps its `since`. */
  park(project: string, ref: string, o: ParkOptions = {}) {
    const k = key(project, ref);
    const was = this.parked.get(k);
    const now = new Date().toISOString();
    this.parked.set(k, {
      since: was?.since ?? now,
      asks: o.asks ?? was?.asks ?? [],
      criteria: o.criteria ?? was?.criteria ?? ["The invoice list shows each supplier once."],
      unreadable: o.unreadable ?? was?.unreadable ?? false,
      comments: was?.comments ?? [{ author: "Ana", body: o.comment ?? "The same check failed on both attempts.", created_at: now }],
    });
  }

  clear(project: string, ref: string) {
    return this.parked.delete(key(project, ref));
  }

  /** Whether the engine could not read the project's parks, which `product_agenda` says. */
  unreadable(project: string) {
    return [...this.parked.entries()].some(([k, p]) => k.startsWith(`${project}#`) && p.unreadable);
  }

  /** `_parked_on_the_card`: the card as `product_board` read it, with its park and its comments. */
  overlay(project: string, card: Record<string, unknown>) {
    const ref = String(card.ref ?? "");
    const p = this.parked.get(key(project, ref));
    if (!ref || !p) return;
    const n = label(ref);
    const open = SAID.open(n);
    const view = p.asks.length
      ? { open, offered: false, note: SAID.decision(n, p.asks), may: SAID.decision(n, p.asks) }
      : { open, offered: true, may: SAID.mayHere(n), corrects: true, criteria: p.criteria, words: { ...CONTROLS } };
    // `_parked_line`: what the stop means, then what is needed from an admin who may act.
    const line = !p.asks.length ? `${SAID.means(n)} ${SAID.needed}` : SAID.means(n);
    // THE PARK COULD NOT BE READ: `parked.of_card` answers `None` for "not parked" and "not known"
    // alike, so `_parked_on_the_card` draws no `parked` on the card; its comments are read apart.
    const park = p.unreadable ? {} : { parked: { since: p.since, asks: [...p.asks], line, ...view } };
    Object.assign(card, { ...park, comments: p.comments.map((c) => ({ ...c })) });
  }

  /**
   * `_product_resume_parked`, in the order `resume_parked` checks: the instruction given, the engine's
   * read, the park, and a question with options of its own. An unreadable engine is nobody's
   * decision, so it is a failure (500), as `_write_outcome` answers a refusal with no word.
   */
  resume(project: string, params: Record<string, unknown>): [string, Record<string, unknown>] {
    const ref = String(params.number ?? "").trim().replace(/^#/, "");
    if (!ref) throw new Refused(400, "say which card.");
    const n = label(ref);
    const said = String(params.instruction ?? "").trim();
    const bar = String(params.criteria ?? "").split("\n").map((l) => l.trim().replace(/^[-*]\s*/, "")).filter(Boolean);
    if (!said && !bar.length) throw new Refused(400, SAID.empty);
    if (said.length > LIMIT) throw new Refused(400, SAID.tooLong(said.length));
    const p = this.parked.get(key(project, ref));
    if (p?.unreadable) throw new Refused(500, SAID.unreadable(n));
    if (!p) throw new Refused(409, SAID.notParked(n));
    if (p.asks.length) throw new Refused(409, SAID.decision(n, p.asks));
    // What the person wrote stands on the card, and the work restarts from it: the park is over.
    this.parked.delete(key(project, ref));
    return [SAID.sent(n), { project, issue: ref, ref: n, detail: SAID.sent(n), url: "", number: 0, merged: false, existed: false }];
  }
}
