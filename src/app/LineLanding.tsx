// `/board` and `/costs` name no line: they open that page of the line visited last, and the floor,
// where a line is chosen, when there is none.
import { Navigate } from "@tanstack/react-router";
import { useProjects } from "../live/useLiveQueries";
import { Note, Skeleton } from "../ui/Button";
import { lastLine } from "./lines";

function LineLanding({ to }: { to: "/p/$project/board" | "/p/$project/costs" }) {
  const projects = useProjects();
  if (projects.isPending) return <Skeleton w="100%" h={300} />;
  const last = lastLine();
  if (projects.data?.some((p) => p.name === last)) return <Navigate to={to} params={{ project: last }} replace />;
  if (projects.isError) {
    return (
      <Note tone="alarm" icon="alert">
        The project list could not be read — this is not evidence that there are none. {projects.error.message}
      </Note>
    );
  }
  return <Navigate to="/" replace />;
}

export const BoardLanding = () => <LineLanding to="/p/$project/board" />;
export const CostsLanding = () => <LineLanding to="/p/$project/costs" />;
