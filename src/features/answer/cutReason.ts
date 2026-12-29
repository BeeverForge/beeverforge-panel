// A reason the server cut (#465). The note of a job that failed past its retries quotes the first 150 characters of
// the error and ends with "…"; the whole of it is in the run's details.
import { createContext } from "react";
import { splitNote } from "./Answers";

/** Whether the server cut the reason a note gives, which is its first line. */
export const cutByServer = (note: string) => splitNote(note).first.endsWith("…");

/** What a line's page calls the control that opens the details of the run on it. */
export const RUN_DETAILS = "Run details";

/** Opens a run's details over the page, at the whole reason (`OpensRuns`); null on a page that has a control for
 *  it already (`RUN_DETAILS`), which a reason then names. */
export const OpenRun = createContext<((project: string, issue: string) => void) | null>(null);
