// The tech lead from a line's other pages (#264): its conversation opens in a drawer beside the
// board or the costs, to be asked and answered there as on the line's own page, and the button that
// opens it says how many of its questions wait on a person.
import { lazy, Suspense, useState } from "react";
import { useReadOnly } from "../../api/useReadOnly";
import { useMessages, useProjects } from "../../live/useLiveQueries";
import { Button, Skeleton } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Waiting } from "./Waiting";

// The conversation, with its markdown, is loaded the first time somebody opens it: most visits to
// the board or the costs never do.
const TechLead = lazy(() => import("./TechLead").then((m) => ({ default: m.TechLead })));

export function TechLeadDoor({ project }: { project: string }) {
  // A credential for the product area alone reads a board and no floor: the tech lead is not its to
  // ask, so nothing is offered, and its conversation is not read for a count. Nor is it for a line
  // no longer registered, whose spend the costs page still shows: it has no tech lead now.
  const productOnly = useReadOnly();
  const projects = useProjects();
  const gone = projects.isSuccess && !projects.data.some((p) => p.name === project);
  const read = useMessages(productOnly || gone ? "" : project);
  const [open, setOpen] = useState(false);
  if (productOnly || gone) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        Tech lead <Waiting read={read} />
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        variant="drawer"
        title={
          <>
            Tech lead · {project} <Waiting read={read} />
          </>
        }
        description="What it told the floor, what it asks you, and a box to ask it about this line."
      >
        <Suspense fallback={<Skeleton w="100%" h={120} />}>
          <TechLead project={project} inDrawer />
        </Suspense>
      </Dialog>
    </>
  );
}
