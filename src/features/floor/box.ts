// What a project row says of the box its cards run in (`box_prove.health`).
//
// FOUR STATES, and `unknown` is not `unproven`: one says the box has no proof, the other that the
// proof could not be read from here. They are drawn with different words and colours.
import type { BoxHealth } from "../../api/types";
import { exactly } from "../../live/clock";

export interface BoxSaid {
  /** The server's state, or `unknown` when the row it came from is not this moment's. */
  state: string;
  /** How the mark reads: "Box proven", "Box unproven"… */
  word: string;
  /** Why, in the server's words (`detail`, else `gate`), or when and on what a proven box was proven. */
  reason: string | undefined;
  /** `alarm` for a box the poller refuses, `quiet` for one it takes, `unknown` for one nobody read. */
  tone: "quiet" | "alarm" | "unknown";
}

// `health()` calls a box the poller refuses `expired` or `unproven`, a box it takes `proven`, and a
// proof it could not read `unknown`. A state this table does not know is drawn with its own name,
// in the colour of one nobody could read: the panel does not decide whether such a box is refused.
const TONE: Record<string, BoxSaid["tone"]> = { proven: "quiet", expired: "alarm", unproven: "alarm", unknown: "unknown" };

/** A box nobody can say anything of now: the project list's newest read failed. */
export const UNREAD_BOX: BoxSaid = {
  state: "unknown",
  word: "Box unknown",
  reason: "the project list could not be read just now, so whether this box is proven is not known",
  tone: "unknown",
};

/** What a project row says of its box. Null when the row carries no box: that says nothing either
 *  way, so nothing is drawn, and a failed read does not change it into a box nobody reported.
 *  `known` is false once the newest read of the project list failed: the row is then the last one
 *  read, and a box it reported is not repeated as this moment's (#64). */
export function boxOf(box: BoxHealth | null | undefined, known = true): BoxSaid | null {
  if (!box) return null;
  if (!known) return UNREAD_BOX;
  const state = box.state?.trim() || "unknown";
  // A proven box carries no sentence (`detail` is the reason the poller refuses one): when it was
  // proven and on which image are what the old page's chip said of it.
  const when = box.at ? exactly(box.at) : "";
  const proven = state === "proven" && (when || box.image) ? `proven${when ? ` ${when}` : ""}${box.image ? ` on ${box.image}` : ""}` : undefined;
  return {
    state,
    word: `Box ${state}`,
    reason: box.detail?.trim() || box.gate?.trim() || proven,
    tone: TONE[state] ?? "unknown",
  };
}
