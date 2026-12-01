// What every page of one line shares: the live socket points at the line, the line is remembered
// as the one visited last, and a name the registry does not hold says so.
import { useEffect } from "react";
import { Link, Outlet, useChildMatches, useParams } from "@tanstack/react-router";
import { Refusal } from "../api/http";
import { useProjects } from "../live/useLiveQueries";
import { useFollowProject } from "../live/LiveProvider";
import { Note } from "../ui/Button";
import { rememberLine } from "./lines";

export function LineLayout() {
  const { project } = useParams({ from: "/p/$project" });
  const projects = useProjects();
  const registered = Boolean(projects.data?.some((p) => p.name === project));
  // A removed line's journals and spend stay on disk, so those pages open without it.
  const outlivesItsLine = useChildMatches({ select: (matches) => matches.some((m) => m.staticData.outlivesItsLine) });
  // A product credential is refused the list, so its line is taken as named. Any other name is
  // followed and remembered only once the list holds it.
  const refused = projects.error instanceof Refusal && projects.error.status === 403;
  const line = registered || refused ? project : "";
  useFollowProject(line);
  useEffect(() => {
    if (line) rememberLine(line);
  }, [line]);

  if (projects.isSuccess && !registered && !outlivesItsLine) {
    return (
      <Note tone="alarm" icon="alert">
        No project named “{project}” is registered here. <Link to="/">Back to the floor</Link>.
      </Note>
    );
  }
  // Keyed by the line: nothing one line's page holds (a filter, a draft, an open run) follows to
  // the next.
  return <Outlet key={project} />;
}
