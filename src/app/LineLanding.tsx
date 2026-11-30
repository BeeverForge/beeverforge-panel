// `/board` and `/costs` name no line: they open that page of the line visited last.
import { Navigate } from "@tanstack/react-router";
import { useProjects } from "../live/useLiveQueries";
import { Note, Skeleton } from "../ui/Button";
import { landingLine } from "./lines";

function LineLanding({ to, page }: { to: "/p/$project/board" | "/p/$project/costs"; page: string }) {
  const projects = useProjects();
  if (projects.isPending) return <Skeleton w="100%" h={300} />;
  const line = landingLine((projects.data ?? []).map((p) => p.name ?? "").filter(Boolean));
  if (line) return <Navigate to={to} params={{ project: line }} replace />;
  if (projects.isError) {
    return (
      <Note tone="alarm" icon="alert">
        The project list could not be read — this is not evidence that there are none. {projects.error.message}
      </Note>
    );
  }
  return <Note>No project is registered yet, so there is no {page} to show.</Note>;
}

export const BoardLanding = () => <LineLanding to="/p/$project/board" page="board" />;
export const CostsLanding = () => <LineLanding to="/p/$project/costs" page="spend" />;
