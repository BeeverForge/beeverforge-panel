// The run's details, opened over a page that shows what a run asks, at the whole of a reason the server cut (#465).
// What is open is the page's to hold, and not the ask's that was pressed: an ask that is answered, or that turns
// over to the plate, takes its button away, and must not close what is being read.
import { useCallback, useState, type ReactNode } from "react";
import { OpenRun } from "../answer/cutReason";
import { RunBriefing } from "./RunBriefing";

export function OpensRuns({ children }: { children: ReactNode }) {
  const [run, setRun] = useState<{ project: string; issue: string } | null>(null);
  const open = useCallback((project: string, issue: string) => setRun({ project, issue }), []);
  return (
    <OpenRun.Provider value={open}>
      {children}
      {run && <RunBriefing {...run} atReason onClose={() => setRun(null)} />}
    </OpenRun.Provider>
  );
}
