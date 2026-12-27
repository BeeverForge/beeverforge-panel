// The floor: every production line at once, what needs you beside it, what finished below.
import { useEffect, useState } from "react";
import { jobsReadOf } from "../../live/jobsRead";
import { JobsStale } from "../../live/JobsStale";
import { useLines } from "./model";
import { Cabinet } from "./Cabinet";
import { NeedsYou } from "./NeedsYou";
import { Shipped } from "./Shipped";
import { RegisterProject } from "./RegisterProject";
import { NEW_LINE, useLineOffer } from "./lineOffer";
import { Button } from "../../ui/Button";
import s from "./page.module.css";

/** How long the lines wait for the reads that shape them before they are drawn with what there is. */
const SETTLE_MS = 1000;

/** Whether the floor may be laid out: once `read`, or after `SETTLE_MS` of waiting. For good, so a
 *  later read never takes the lines away. */
function useSettled(read: boolean) {
  const [settled, setSettled] = useState(read);
  if (read && !settled) setSettled(true);
  useEffect(() => {
    if (settled) return;
    const timer = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [settled]);
  return settled || read;
}

export function FloorPage() {
  const { lines, loading, projectsError, inbox, engine, floor } = useLines();
  // A row is a few words when its line is idle and a card or an ask when it is not. Drawn as each read
  // landed, the rows grew one after another and pushed what is under them down the page.
  const settled = useSettled(!loading && !engine.isPending && !inbox.isPending && !floor.isPending);
  const jobs = jobsReadOf(engine);
  const [adding, setAdding] = useState(false);
  // On a floor with lines the button stays for everyone, as before: which control each person is
  // offered there is the server's to say, and is not asked yet (#329, #332).
  const offer = useLineOffer();
  const offered = lines.length > 0 || Boolean(projectsError) || offer === "may" || offer === "unread";
  return (
    <div className={s.grid}>
      <div className={s.main}>
        <JobsStale read={jobs} />
        <Cabinet lines={lines} loading={loading || !settled} error={projectsError} />
        {/* Read meanwhile, and shown where it will stay. */}
        <div hidden={!settled}>
          {offered && (
            <div className={s.lineActions}>
              <Button size="sm" tier="quiet" icon="plus" onClick={() => setAdding(true)}>
                {NEW_LINE}
              </Button>
            </div>
          )}
          <Shipped />
        </div>
      </div>
      <NeedsYou items={inbox.data} jobs={jobs.jobs} error={inbox.error} loading={inbox.isPending} readAt={inbox.dataUpdatedAt} />
      {adding && <RegisterProject onClose={() => setAdding(false)} />}
    </div>
  );
}
