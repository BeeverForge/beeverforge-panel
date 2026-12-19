// The reads that stay fresh by themselves: from a stream when it is up, from a timer only while it
// is down. The default panel polled all of these on fixed timers whatever the streams did.
// Each is the floor's: a part of the page that may be shown to a product-only credential passes
// `enabled` from `useScope().floor`, or is not drawn for it, so nothing of the floor is asked (#247).
import { useQuery } from "@tanstack/react-query";
import { q } from "../api/queries";
import { useLive } from "./status";

const whileDown = (link: string, ms: number) => (link === "live" ? false : ms);

export function useEngine(enabled = true) {
  const link = useLive((s) => s.engine);
  return useQuery({ ...q.engine(), enabled, refetchInterval: whileDown(link, 20_000) });
}

export function useFloor(project = "", enabled = true) {
  const link = useLive((s) => s.engine);
  return useQuery({ ...q.floor(project), enabled, refetchInterval: whileDown(link, 20_000) });
}

export function useInbox(enabled = true) {
  const link = useLive((s) => s.engine);
  return useQuery({ ...q.inbox(), enabled, refetchInterval: whileDown(link, 15_000) });
}

export function useProjects(enabled = true) {
  const link = useLive((s) => s.floor);
  return useQuery({ ...q.projects(), enabled, refetchInterval: whileDown(link, 30_000) });
}

export function useMessages(project: string) {
  const link = useLive((s) => s.floor);
  return useQuery({ ...q.messages(project), enabled: Boolean(project), refetchInterval: whileDown(link, 15_000) });
}

/** The tech-lead's narration has no stream of its own; engine changes ask for it, and a slow timer
 *  catches the rest. */
/** The tech lead's narration has no stream of its own: it is asked again when the engine stream's
 *  frames change something (`engine.ts`), and on a 30 s clock besides, for what changes nothing the
 *  engine says. `clock: false` leaves the clock out, for the product room, which reads nothing on a
 *  clock while its streams are up (#269). */
export function useCoordinator(clock = true) {
  return useQuery({ ...q.coordinator(), refetchInterval: clock ? 30_000 : false });
}
