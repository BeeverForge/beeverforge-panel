// A reason the server cut (#465). The note of a job that failed past its retries quotes the first 150 characters of
// the error, cut with "…"; the whole of it is in the run's details.
import { createContext } from "react";
import { splitNote } from "./Answers";

/** Whether the server cut the reason a note gives, which is its first line. Nothing beside a note says so, so it is
 *  told by where the core puts the "…" of its own cut (`workflow._quoted`): at the end, before the full stop of the
 *  quotation, or before the bracket that closes it. One anywhere else was in the text before, as in a forge's words. */
export const cutByServer = (note: string) => /…(?:$|\. |\): )/.test(splitNote(note).first);

/** What a line's page calls the control that opens the details of the run on it. */
export const RUN_DETAILS = "Run details";

/** Opens a run's details over the page, at the whole reason (`OpensRuns`); null on a page that has a control for
 *  it already (`RUN_DETAILS`), which a reason then names. */
export const OpenRun = createContext<((project: string, issue: string) => void) | null>(null);
