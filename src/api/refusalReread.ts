// A refusal of who the person is, and not of what they asked for, contradicts what the page offered them
// (`mayNot`): a role was taken away since it was drawn, or a card changed hands. So who this is and what
// they may do on that project are asked again (#338), and what was refused goes by the new answer.
import type { QueryClient } from "@tanstack/react-query";
import { onAuth } from "./http";
import { keys, WHO_AGAIN_MS } from "./queries";

/** What the person may do on `project`, on it and on each of its cards that is on screen, asked again. The
 *  answer stands while it is asked, so nothing flickers. */
async function mayAgain(client: QueryClient, project: string) {
  const about = { queryKey: ["may", project] };
  // One nobody is looking at would be drawn as it was, for a moment, where it is next opened.
  client.removeQueries({ ...about, predicate: (query) => query.getObserversCount() === 0 });
  await client.invalidateQueries(about);
  // An answer read earlier stands when a later read of it fails. NOT ONE THE SERVER HAS JUST CONTRADICTED:
  // that one is dropped, so that nothing is offered on it and the page says it could not be read (`MayUnread`).
  for (const query of client.getQueryCache().findAll(about)) if (query.state.status === "error") query.setState({ data: undefined });
}

/** Asks again at each refusal, and ONCE FOR A BURST: not while it is being asked, nor for `WHO_AGAIN_MS`
 *  after an answer. An invalidation cancels the read in flight and starts another, so a page of requests
 *  refused together asked once per refusal (#243). Each project has a limit of its own. `now` is the
 *  app's clock (`app/clock.ts`). Returns what stops it. */
export function rereadOnRefusal(client: QueryClient, now: () => number) {
  const asking = new Set<string>();
  const answered = new Map<string, number>();
  const once = (what: string, ask: () => Promise<unknown>) => {
    if (asking.has(what) || now() - (answered.get(what) ?? -Infinity) < WHO_AGAIN_MS) return;
    asking.add(what);
    void ask().finally(() => {
      answered.set(what, now());
      asking.delete(what);
    });
  };
  return onAuth((e) => {
    if (e.kind !== "forbidden") return;
    once("who", () => client.invalidateQueries({ queryKey: keys.whoami }));
    // NO LOOP: a refused read names no project, and the read of what a person may do is one.
    const { project } = e;
    if (project !== undefined) once(`may ${project}`, () => mayAgain(client, project));
  });
}
