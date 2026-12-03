// The mark on a job list the page could not read just now: how old the one it kept is and why the
// newest read failed, or that none was ever read. Nothing is drawn over a list the engine answered.
import { duration, useNow } from "./clock";
import { Note } from "../ui/Button";
import type { JobsRead } from "./jobsRead";
import s from "./jobsStale.module.css";

export function JobsStale({ read }: { read: JobsRead }) {
  const now = useNow();
  if (read.state === "current" || read.state === "reading") return null;
  return (
    <div className={s.mark}>
      <Note tone="alarm" icon="alert">
        {read.state === "never" || read.at === null
          ? `The job list could not be read — nothing here says what is running (${read.why}).`
          : `The job list could not be read just now — what is shown is what the engine said ${duration(now - read.at)} ago, and it may have changed (${read.why}).`}
      </Note>
    </div>
  );
}
