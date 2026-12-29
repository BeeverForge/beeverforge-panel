// The tech lead from a line's other pages (#264): its conversation opens in a drawer beside the
// board or the costs, to be asked and answered there as on the line's own page, and the button that
// opens it says how many of its questions wait on a person.
import { lazy, Suspense, useState } from "react";
import { useScope } from "../../api/scope";
import { MayUnread } from "../../app/MayUnread";
import { useMessages, useProjects } from "../../live/useLiveQueries";
import { Button, Skeleton } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { COUNTED_CARDS, useMayAnswer } from "./techLeadMay";
import { Waiting } from "./Waiting";

// The conversation, with its markdown, is loaded the first time somebody opens it: most visits to
// the board or the costs never do.
const TechLead = lazy(() => import("./TechLead").then((m) => ({ default: m.TechLead })));

export function TechLeadDoor({ project }: { project: string }) {
  // A credential for the product area alone reads a board and no floor: the tech lead is not its to
  // ask, so nothing is offered, and its conversation is not read for a count. Nor is it for a line
  // no longer registered, whose spend the costs page still shows: it has no tech lead now. Until
  // the project list has answered, neither is known, so nothing is offered or read yet; a list
  // that could not be read says nothing of the line, and the line's page offers its tech lead then.
  // The project list is the floor's too: it is asked only of a credential that reads the floor, and
  // only once the server has said who this is (#247).
  const floor = useScope().floor;
  const projects = useProjects(floor);
  const registered = projects.data ? projects.data.some((p) => p.name === project) : projects.isError;
  return floor && registered ? <Door project={project} /> : null;
}

/** Drawn, and so read for, only where the tech lead is this credential's to read. */
function Door({ project }: { project: string }) {
  const read = useMessages(project);
  const mayAnswer = useMayAnswer(project, read.data?.pending ?? [], COUNTED_CARDS);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        Tech lead <Waiting read={read} mayAnswer={mayAnswer} />
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        variant="drawer"
        title={
          <>
            Tech lead · {project} <Waiting read={read} mayAnswer={mayAnswer} />
          </>
        }
        description="What it told the floor, what it asks you, and a box to ask it about this line."
      >
        <MayUnread />
        <Suspense fallback={<Skeleton w="100%" h={120} />}>
          <TechLead project={project} inDrawer />
        </Suspense>
      </Dialog>
    </>
  );
}
