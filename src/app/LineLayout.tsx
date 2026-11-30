// What every page of one line shares: the live socket points at the line, the line is remembered
// as the one visited last, and a name the registry does not hold says so.
import { useEffect } from "react";
import { Link, Outlet, useChildMatches, useParams } from "@tanstack/react-router";
import { useProjects } from "../live/useLiveQueries";
import { useFollowProject } from "../live/LiveProvider";
import { Note } from "../ui/Button";
import { rememberLine } from "./lines";

export function LineLayout() {
  const { project } = useParams({ from: "/p/$project" });
  useFollowProject(project);
  const projects = useProjects();
  const registered = Boolean(projects.data?.some((p) => p.name === project));
  // A removed line's journals and spend stay on disk, so those pages open without it.
  const outlivesItsLine = useChildMatches({ select: (matches) => matches.some((m) => m.staticData.outlivesItsLine) });
  // A list that could not be read (a product credential is refused it) says nothing about the line.
  const remember = registered || projects.isError;
  useEffect(() => {
    if (remember) rememberLine(project);
  }, [remember, project]);

  if (projects.isSuccess && !registered && !outlivesItsLine) {
    return (
      <Note tone="alarm" icon="alert">
        No project named “{project}” is registered here. <Link to="/">Back to the floor</Link>.
      </Note>
    );
  }
  return <Outlet />;
}
