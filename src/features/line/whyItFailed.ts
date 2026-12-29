// What a run's details make of a check that failed (#469).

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
