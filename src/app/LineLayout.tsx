// What every page of one line shares: the live socket points at the line, the line is remembered
// as the one visited last, and a name the registry does not hold says so.
import { Fragment, useEffect, useState } from "react";
import { Link, Outlet, useChildMatches, useNavigate, useParams } from "@tanstack/react-router";
import { Refusal } from "../api/http";
import { useScope } from "../api/scope";
import { useMay } from "../api/useMay";
import { useProjects } from "../live/useLiveQueries";
import { useFollowProject } from "../live/LiveProvider";
import { Note } from "../ui/Button";
import { rememberLine } from "./lines";

/** An address that opens a new card's form (`/p/<line>/board?create=1`), for a person the server does not let
 *  create one: the board stays, and the address drops what it asked for, with no step back to it (#337). It
 *  keeps it until the server has answered, a read that failed included, because a refusal is the server's to
 *  give. Taken back while the form is open, it is the form's to say, and the address keeps the draft there. */
function CreateAddress({ project }: { project: string }) {
  const navigate = useNavigate({ from: "/p/$project/board" });
  const may = useMay(project, "card_create").state;
  const [opened, setOpened] = useState(false);
  if (may === "allowed" && !opened) setOpened(true);
  const dropped = may === "refused" && !opened;
  useEffect(() => {
    if (dropped) void navigate({ search: (asked) => ({ ...asked, create: undefined }), replace: true });
  }, [dropped, navigate]);
  return null;
}

export function LineLayout() {
  const { project } = useParams({ from: "/p/$project" });
  const scope = useScope();
  // The list is the floor's: a product credential is not asked for it (#247).
  const projects = useProjects(scope.floor);
  const registered = Boolean(projects.data?.some((p) => p.name === project));
  // A removed line's journals and spend stay on disk, so those pages open without it.
  const outlivesItsLine = useChildMatches({ select: (matches) => matches.some((m) => m.staticData.outlivesItsLine) });
  // A credential that may not read the list, a product credential or one refused it, takes its
  // line as named. Any other name is followed and remembered only once the list holds it.
  const refused = scope.productOnly || (projects.error instanceof Refusal && projects.error.status === 403);
  const line = registered || refused ? project : "";
  const creates = useChildMatches({ select: (matches) => matches.some((m) => (m.search as { create?: boolean }).create) });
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
  return (
    <Fragment key={project}>
      {creates && <CreateAddress project={project} />}
      <Outlet />
    </Fragment>
  );
}
