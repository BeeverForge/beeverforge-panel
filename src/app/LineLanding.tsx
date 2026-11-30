// `/board` and `/costs` name no line: they open that page of the line visited last. Spend is kept
// on disk and read apart from the registry, so `/costs` still reaches it when the project list
// names no line.
import { Navigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { q } from "../api/queries";
import type { ProjectRow } from "../api/types";
import { useProjects } from "../live/useLiveQueries";
import { Note, Skeleton } from "../ui/Button";
import { landingLine } from "./lines";

const names = (rows: ProjectRow[] | undefined) => (rows ?? []).map((p) => p.name ?? "").filter(Boolean);

function Unlisted({ error }: { error: Error }) {
  return (
    <Note tone="alarm" icon="alert">
      The project list could not be read — this is not evidence that there are none. {error.message}
    </Note>
  );
}

export function BoardLanding() {
  const projects = useProjects();
  if (projects.isPending) return <Skeleton w="100%" h={300} />;
  const line = landingLine(names(projects.data));
  if (line) return <Navigate to="/p/$project/board" params={{ project: line }} replace />;
  if (projects.isError) return <Unlisted error={projects.error} />;
  return <Note>No project is registered yet, so there is no board to show.</Note>;
}

export function CostsLanding() {
  const projects = useProjects();
  const line = landingLine(names(projects.data));
  const kept = useQuery({ ...q.metrics(""), enabled: !projects.isPending && !line });
  if (projects.isPending) return <Skeleton w="100%" h={300} />;
  if (line) return <Navigate to="/p/$project/costs" params={{ project: line }} replace />;
  if (kept.isPending) return <Skeleton w="100%" h={300} />;
  const spent = landingLine(kept.data?.projects ?? []);
  if (spent) return <Navigate to="/p/$project/costs" params={{ project: spent }} replace />;
  if (kept.isError) {
    return (
      <Note tone="alarm" icon="alert">
        Spend could not be read — {kept.error.message}
      </Note>
    );
  }
  if (projects.isError) return <Unlisted error={projects.error} />;
  return <Note>No project is registered yet, so there is no spend to show.</Note>;
}
