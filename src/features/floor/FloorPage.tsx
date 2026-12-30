// The floor: every production line at once, what needs you beside it, what finished below.
import { useEffect, useState } from "react";
import { useOffers } from "../../api/offers";
import { jobsReadOf } from "../../live/jobsRead";
import { JobsStale } from "../../live/JobsStale";
import { useLines } from "./model";
import { Cabinet } from "./Cabinet";
import { NeedsYou } from "./NeedsYou";
import { Shipped } from "./Shipped";
import { RegisterProject } from "./RegisterProject";
import { NEW_LINE, useLineOffer } from "./lineOffer";
import { OpensRuns } from "../line/OpensRuns";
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
  // With lines on the floor or with none, and never on a guess.
  const { offers } = useOffers();
  const offer = useLineOffer().state;
  const offered = offer === "allowed";
  // An open form goes with what let it be opened, and nothing typed in it is sent (#332). It waits while the
  // server is asked again, and sends nothing meanwhile. One it refused stays with its sentence until it is
  // closed (#338).
  const [refused, setRefused] = useState(false);
  if (adding && !offered && offer !== "unknown" && !refused) setAdding(false);
  return (
    <OpensRuns>
      <div className={s.grid}>
        <div className={s.main}>
          <JobsStale read={jobs} />
          <Cabinet lines={lines} loading={loading || !settled} error={projectsError} />
          {/* Read meanwhile, and shown where it will stay. */}
          <div hidden={!settled}>
            {offered && offers("register_project") && (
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
        {adding && <RegisterProject may={offered} onRefused={() => setRefused(true)} onClose={() => (setAdding(false), setRefused(false))} />}
      </div>
    </OpensRuns>
  );
}
