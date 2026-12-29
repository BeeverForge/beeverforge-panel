// What a run's details make of the two reasons the core gives: why a check failed (#469) and why the job itself
// did (#465).

/** Why a failed check comes with no reason, by the core's word for it (`contracts/checks.py`). A word that is not
 *  here, from a newer core, is not guessed at. */
export const NO_REASON: Readonly<Record<string, string>> = {
  "not-given": "The forge gives no reason.",
  "not-supported": "The server cannot ask this forge why.",
  unread: "The forge was asked why, and its answer could not be read.",
  "not-yet": "The forge has not said why yet.",
};

/** A reason that is `not-yet` goes on being read by the core, which gives the forge 20 s, and is in the next read
 *  of the details. Nothing else would ask for that read: a job that stands still sends no frame. So the details are
 *  read again this often, and for no longer than this, because each read is one more request to the forge. */
export const READ_AGAIN_MS = 5_000;
export const READ_AGAIN_FOR_MS = 30_000;

/** How much of a text has to be the same for it to be a quotation, and not a word that begins both. */
const QUOTED = 20;
const folded = (text: string) => text.replace(/\s+/g, " ").trim();

/** What `why` says before it quotes the beginning of `failure`, or null when it does not end in that quotation. The
 *  core writes the note of a job that failed as a few words and then the error, folded to one line and cut with "…"
 *  (`_the_park_of_a_failed_run_job`): with the whole error drawn under it, only the words before are left to say. */
export function leadInto(why: string, failure: string): string | null {
  const said = folded(why).replace(/…$/, "");
  const whole = folded(failure);
  const least = Math.min(whole.length, QUOTED);
  // The first place is the longest quotation. It begins at a word.
  for (let at = 0; said.length - at >= least; at++) {
    if ((at === 0 || said[at - 1] === " ") && whole.startsWith(said.slice(at))) return said.slice(0, at).trim();
  }
  return null;
}
